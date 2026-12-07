// ==============================================================================
// Mobile sync pull — incremental snapshot for Flutter/SQLite clients.
//
// The Flutter app keeps a local SQLite copy of the data it needs at the gate and
// pushes queued scans through the existing idempotent `POST /events/{eid}/edge/sync`
// endpoint (client_scan_id). This endpoint supplies the other half: a cursor-based
// pull so the app can refresh its local tables without downloading everything.
// ==============================================================================

use axum::{
    extract::{Query, State},
    Extension, Json,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;

use crate::{
    error::{AppError, AppResult},
    models::user::Claims,
    AppState,
};

#[derive(Debug, Deserialize)]
pub struct PushMutation {
    /// Client-generated, globally unique per device. Drives idempotency.
    pub client_id: String,
    #[serde(rename = "type")]
    pub mutation_type: String,
    pub event_id: Option<Uuid>,
    pub payload: Value,
}

#[derive(Debug, Deserialize)]
pub struct PushRequest {
    pub device_id: String,
    pub mutations: Vec<PushMutation>,
}

#[derive(Debug, Deserialize)]
pub struct PullQuery {
    /// ISO-8601 timestamp from a previous pull. Omit for a full snapshot.
    pub since: Option<String>,
    /// Optional event filter. Without it, all events assigned to the caller are pulled.
    pub event_id: Option<Uuid>,
}

fn parse_since(raw: Option<String>) -> AppResult<Option<DateTime<Utc>>> {
    match raw {
        None => Ok(None),
        Some(s) if s.trim().is_empty() => Ok(None),
        Some(s) => DateTime::parse_from_rfc3339(&s)
            .map(|d| Some(d.with_timezone(&Utc)))
            .map_err(|_| AppError::BadRequest("Invalid since timestamp".to_string())),
    }
}

/// GET /api/v1/sync/pull?since=<ISO>&event_id=<uuid>
///
/// Returns only rows changed since `since`, plus a `cursor` to pass on the next
/// call. Scoped to the caller's assigned events so a scanner never receives data
/// for events they do not staff.
pub async fn pull(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Query(q): Query<PullQuery>,
) -> AppResult<Json<Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let user_id = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;
    let since = parse_since(q.since)?;

    let mut event_ids: Vec<Uuid> = sqlx::query_scalar(
        r#"
        SELECT e.id
        FROM event_assignments ea
        JOIN events e ON e.id = ea.event_id
        WHERE ea.user_id = $1
          AND e.organization_id = $2
          AND e.deleted_at IS NULL
          AND ($3::uuid IS NULL OR e.id = $3)
        "#,
    )
    .bind(user_id)
    .bind(org_id)
    .bind(q.event_id)
    .fetch_all(state.db.pool())
    .await?;

    event_ids.sort();
    event_ids.dedup();

    let mut events = Vec::new();
    let mut guests = Vec::new();
    let mut invitations = Vec::new();
    let mut gates = Vec::new();
    let mut ticket_types = Vec::new();

    if !event_ids.is_empty() {
        let rows = sqlx::query(
            r#"SELECT to_jsonb(e) AS doc FROM events e
               WHERE e.id = ANY($1) AND ($2::timestamptz IS NULL OR e.updated_at > $2)"#,
        )
        .bind(&event_ids)
        .bind(since)
        .fetch_all(state.db.pool())
        .await?;
        for row in rows {
            events.push(row.try_get::<Value, _>("doc")?);
        }

        let rows = sqlx::query(
            r#"SELECT to_jsonb(g) AS doc FROM guests g
               WHERE g.event_id = ANY($1) AND ($2::timestamptz IS NULL OR g.updated_at > $2)"#,
        )
        .bind(&event_ids)
        .bind(since)
        .fetch_all(state.db.pool())
        .await?;
        for row in rows {
            guests.push(row.try_get::<Value, _>("doc")?);
        }

        // Invitations have no updated_at; derive a change time from creation and
        // the last scan so status/scan_count changes are still pulled.
        let rows = sqlx::query(
            r#"
            SELECT to_jsonb(i) || jsonb_build_object(
                'changed_at', GREATEST(i.created_at, COALESCE(i.last_scanned_at, i.created_at))
            ) AS doc
            FROM invitations i
            WHERE i.guest_id IN (SELECT id FROM guests WHERE event_id = ANY($1))
              AND ($2::timestamptz IS NULL OR
                   GREATEST(i.created_at, COALESCE(i.last_scanned_at, i.created_at)) > $2)
            "#,
        )
        .bind(&event_ids)
        .bind(since)
        .fetch_all(state.db.pool())
        .await?;
        for row in rows {
            invitations.push(row.try_get::<Value, _>("doc")?);
        }

        let rows = sqlx::query(
            r#"SELECT to_jsonb(g) AS doc FROM event_gates g
               WHERE g.event_id = ANY($1) AND ($2::timestamptz IS NULL OR g.updated_at > $2)"#,
        )
        .bind(&event_ids)
        .bind(since)
        .fetch_all(state.db.pool())
        .await?;
        for row in rows {
            gates.push(row.try_get::<Value, _>("doc")?);
        }

        let rows = sqlx::query(
            r#"SELECT to_jsonb(t) AS doc FROM ticket_types t
               WHERE t.event_id = ANY($1) AND ($2::timestamptz IS NULL OR t.updated_at > $2)"#,
        )
        .bind(&event_ids)
        .bind(since)
        .fetch_all(state.db.pool())
        .await?;
        for row in rows {
            ticket_types.push(row.try_get::<Value, _>("doc")?);
        }
    }

    let cursor = Utc::now();
    Ok(Json(json!({
        "success": true,
        "data": {
            "events": events,
            "guests": guests,
            "invitations": invitations,
            "gates": gates,
            "ticket_types": ticket_types,
            "cursor": cursor.to_rfc3339(),
            "server_time": cursor.to_rfc3339(),
            "push_endpoint": "/api/v1/sync/push"
        }
    })))
}

/// POST /api/v1/sync/push — apply a batch of queued mutations in one request.
///
/// Each mutation is claimed by inserting a ledger row with a unique
/// (device_id, client_id) key. The claim and the mutation are applied in the same
/// transaction, so a retry is either acknowledged as a duplicate or applied
/// exactly once — never twice. Scans also carry the client_id as their
/// client_scan_id, so the existing edge-sync path cannot create a duplicate
/// either.
pub async fn push(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Json(payload): Json<PushRequest>,
) -> AppResult<Json<Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let actor_id = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;

    if payload.device_id.trim().is_empty() {
        return Err(AppError::BadRequest("device_id is required".to_string()));
    }

    let mut results = Vec::new();
    let mut accepted = 0usize;
    let mut duplicates = 0usize;
    let mut rejected = 0usize;

    for mutation in &payload.mutations {
        if mutation.client_id.trim().is_empty() {
            results.push(json!({
                "client_id": mutation.client_id,
                "status": "rejected",
                "reason": "client_id is required"
            }));
            rejected += 1;
            continue;
        }

        // Reject unknown types without claiming them, so a later release can
        // support them without the ledger blocking a legitimate retry.
        if !mutation.mutation_type.eq_ignore_ascii_case("scan") {
            results.push(json!({
                "client_id": mutation.client_id,
                "status": "rejected",
                "reason": "Mutation type not supported yet"
            }));
            rejected += 1;
            continue;
        }
        if mutation.event_id.is_none() {
            results.push(json!({
                "client_id": mutation.client_id,
                "status": "rejected",
                "reason": "event_id is required for scan mutations"
            }));
            rejected += 1;
            continue;
        }

        // Validate event ownership before claiming the mutation.
        if let Some(event_id) = mutation.event_id {
            let owner: Option<Uuid> = sqlx::query_scalar(
                "SELECT organization_id FROM events WHERE id=$1 AND deleted_at IS NULL",
            )
            .bind(event_id)
            .fetch_optional(state.db.pool())
            .await?;
            if owner != Some(org_id) {
                results.push(json!({
                    "client_id": mutation.client_id,
                    "status": "rejected",
                    "reason": "Event not found or not in your organization"
                }));
                rejected += 1;
                continue;
            }
        }

        let mut tx = state.db.pool().begin().await?;
        let ledger_id: Option<Uuid> = sqlx::query_scalar(
            r#"INSERT INTO mobile_sync_mutations
                   (device_id, client_id, mutation_type, event_id, payload)
               VALUES ($1,$2,$3,$4,$5)
               ON CONFLICT (device_id, client_id) DO NOTHING
               RETURNING id"#,
        )
        .bind(&payload.device_id)
        .bind(&mutation.client_id)
        .bind(&mutation.mutation_type)
        .bind(mutation.event_id)
        .bind(&mutation.payload)
        .fetch_optional(&mut *tx)
        .await?;

        let Some(ledger_id) = ledger_id else {
            tx.rollback().await?;
            results.push(json!({
                "client_id": mutation.client_id,
                "status": "duplicate",
                "reason": "Already applied on this device"
            }));
            duplicates += 1;
            continue;
        };

        let status = apply_scan(
            &mut tx,
            mutation.event_id.unwrap(),
            &mutation.payload,
            &mutation.client_id,
            actor_id,
        )
        .await?;

        if status != "applied" {
            sqlx::query("UPDATE mobile_sync_mutations SET status=$2 WHERE id=$1")
                .bind(ledger_id)
                .bind(&status)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;

        let reason = match status.as_str() {
            "applied" => None,
            "duplicate" => Some("Scan already recorded"),
            _ => Some("Invitation not found for this event"),
        };
        results.push(json!({
            "client_id": mutation.client_id,
            "status": status,
            "reason": reason
        }));
        match status.as_str() {
            "applied" => accepted += 1,
            "duplicate" => duplicates += 1,
            _ => rejected += 1,
        }
    }

    Ok(Json(json!({
        "success": true,
        "data": {
            "accepted": accepted,
            "duplicates": duplicates,
            "rejected": rejected,
            "results": results
        }
    })))
}

/// Apply a single scan mutation inside the caller's transaction. Returns the
/// resulting status string so the caller can update the ledger and response.
async fn apply_scan(
    tx: &mut sqlx::PgConnection,
    event_id: Uuid,
    payload: &Value,
    client_id: &str,
    actor_id: Uuid,
) -> AppResult<String> {
    let short_link = payload.get("short_link").and_then(|v| v.as_str()).unwrap_or("");
    let when = payload
        .get("scanned_at")
        .and_then(|v| v.as_str())
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.with_timezone(&chrono::Utc))
        .unwrap_or_else(chrono::Utc::now);
    let gate_id = payload
        .get("gate_id")
        .and_then(|v| v.as_str())
        .and_then(|s| Uuid::parse_str(s).ok());
    let scan_source = payload
        .get("scan_source")
        .and_then(|v| v.as_str())
        .unwrap_or("qr_offline");
    let notes = payload.get("notes").and_then(|v| v.as_str());

    let row = sqlx::query(
        r#"SELECT i.id AS invitation_id, g.id AS guest_id
           FROM invitations i JOIN guests g ON g.id=i.guest_id
           WHERE i.short_link=$1 AND g.event_id=$2"#,
    )
    .bind(short_link)
    .bind(event_id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = row else { return Ok("rejected".to_string()) };

    let inserted: Option<Uuid> = sqlx::query_scalar(
        r#"INSERT INTO entry_scans
               (id,event_id,guest_id,invitation_id,scanned_by_user_id,scanned_at,scan_source,notes,
                attendance_source,trust_level,gate_id,client_scan_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'scanned_qr_offline','verified',$9,$10)
           ON CONFLICT (client_scan_id) WHERE client_scan_id IS NOT NULL DO NOTHING
           RETURNING id"#,
    )
    .bind(Uuid::new_v4())
    .bind(event_id)
    .bind(row.try_get::<Uuid, _>("guest_id")?)
    .bind(row.try_get::<Uuid, _>("invitation_id")?)
    .bind(actor_id)
    .bind(when)
    .bind(scan_source)
    .bind(notes)
    .bind(gate_id)
    .bind(client_id)
    .fetch_optional(&mut *tx)
    .await?;

    Ok(if inserted.is_some() { "applied" } else { "duplicate" }.to_string())
}
