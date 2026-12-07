// ==============================================================================
// FILE: crates/cloud/src/handlers/gates.rs
// ==============================================================================
// Gates/zones with capacity, edge-hub scan sync, registration + badges and
// staff assignment to gates/zones.
// ==============================================================================
use axum::{extract::{Path, State}, Extension, Json};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;
use crate::{error::{AppError, AppResult}, models::user::Claims, AppState};

fn org(c: &Claims) -> AppResult<Uuid> { Uuid::parse_str(&c.org_id).map_err(|_| AppError::InvalidToken) }
fn actor(c: &Claims) -> AppResult<Uuid> { Uuid::parse_str(&c.sub).map_err(|_| AppError::InvalidToken) }
async fn owned(s: &Arc<AppState>, e: Uuid, o: Uuid) -> AppResult<()> {
    let ok: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM events WHERE id=$1 AND organization_id=$2)")
        .bind(e).bind(o).fetch_one(s.db.pool()).await?;
    if !ok { return Err(AppError::Forbidden); }
    Ok(())
}

// ── Gates & zones ────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct GateRequest {
    pub name: String,
    pub zone: Option<String>,
    pub capacity: Option<i32>,
    pub is_open: Option<bool>,
    pub notes: Option<String>,
}
pub async fn create_gate(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<GateRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    if payload.name.trim().is_empty() { return Err(AppError::ValidationError("Gate name is required".to_string())); }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO event_gates (id,event_id,name,zone,capacity,is_open,notes) VALUES ($1,$2,$3,$4,$5,$6,$7)")
        .bind(id).bind(event_id).bind(payload.name.trim()).bind(payload.zone)
        .bind(payload.capacity).bind(payload.is_open.unwrap_or(true)).bind(payload.notes)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "id": id } })))
}

pub async fn list_gates(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let rows = sqlx::query(
        r#"SELECT g.*,
                  (SELECT COUNT(*) FROM entry_scans es WHERE es.gate_id=g.id)::BIGINT AS scans
           FROM event_gates g WHERE g.event_id=$1 ORDER BY g.name"#,
    ).bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| {
        let cap = r.try_get::<Option<i32>,_>("capacity").ok().flatten();
        let scans: i64 = r.try_get("scans").unwrap_or(0);
        json!({
            "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
            "name": r.try_get::<String,_>("name").unwrap_or_default(),
            "zone": r.try_get::<Option<String>,_>("zone").ok().flatten(),
            "capacity": cap,
            "scans": scans,
            "occupancy_percent": cap.map(|c| if c > 0 { (scans * 100 / i64::from(c)).min(100) } else { 0 }),
            "is_open": r.try_get::<bool,_>("is_open").unwrap_or(false),
            "notes": r.try_get::<Option<String>,_>("notes").ok().flatten(),
        })
    }).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

pub async fn update_gate(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, gate_id)): Path<(Uuid, Uuid)>, Json(payload): Json<GateRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    sqlx::query("UPDATE event_gates SET name=$3, zone=$4, capacity=$5, is_open=$6, notes=$7, updated_at=NOW() WHERE id=$1 AND event_id=$2")
        .bind(gate_id).bind(event_id).bind(payload.name.trim()).bind(payload.zone)
        .bind(payload.capacity).bind(payload.is_open.unwrap_or(true)).bind(payload.notes)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}

pub async fn delete_gate(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, gate_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    sqlx::query("DELETE FROM event_gates WHERE id=$1 AND event_id=$2")
        .bind(gate_id).bind(event_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}

// ── Edge hub sync ────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct EdgeScan {
    pub client_scan_id: String,
    pub short_link: String,
    pub scanned_at: Option<String>,
    pub gate_id: Option<Uuid>,
    pub scan_source: Option<String>,
    pub notes: Option<String>,
}
#[derive(Debug, Deserialize)]
pub struct EdgeSyncRequest {
    pub device_id: String,
    pub scans: Vec<EdgeScan>,
}

/// POST /events/{eid}/edge/sync — replay offline scans from the edge hub.
/// Idempotent on client_scan_id so retries never double-count attendance.
pub async fn edge_sync(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<EdgeSyncRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; let a = actor(&claims)?; owned(&state, event_id, o).await?;
    let batch_id = Uuid::new_v4();
    sqlx::query("INSERT INTO edge_sync_batches (id,event_id,device_id) VALUES ($1,$2,$3)")
        .bind(batch_id).bind(event_id).bind(&payload.device_id).execute(state.db.pool()).await?;
    let mut accepted = 0; let mut duplicates = 0; let mut rejected = 0;
    for scan in &payload.scans {
        let row = sqlx::query(
            r#"SELECT i.id AS invitation_id, g.id AS guest_id
               FROM invitations i JOIN guests g ON g.id=i.guest_id
               WHERE i.short_link=$1 AND g.event_id=$2"#,
        ).bind(&scan.short_link).bind(event_id).fetch_optional(state.db.pool()).await?;
        let Some(row) = row else { rejected += 1; continue; };
        let when = scan.scanned_at.as_deref()
            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|d| d.with_timezone(&chrono::Utc))
            .unwrap_or_else(chrono::Utc::now);
        // Atomic insert: the unique client_scan_id index decides accepted vs
        // duplicate in one round trip, so concurrent retries cannot race.
        let inserted: Option<Uuid> = sqlx::query_scalar(
            r#"INSERT INTO entry_scans
                   (id,event_id,guest_id,invitation_id,scanned_by_user_id,scanned_at,scan_source,notes,
                    attendance_source,trust_level,gate_id,client_scan_id)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'scanned_qr_offline','verified',$9,$10)
               ON CONFLICT (client_scan_id) WHERE client_scan_id IS NOT NULL DO NOTHING
               RETURNING id"#,
        ).bind(Uuid::new_v4()).bind(event_id).bind(row.try_get::<Uuid,_>("guest_id")?)
            .bind(row.try_get::<Uuid,_>("invitation_id")?).bind(a).bind(when)
            .bind(scan.scan_source.as_deref().unwrap_or("qr_offline")).bind(scan.notes.as_deref())
            .bind(scan.gate_id).bind(&scan.client_scan_id)
            .fetch_optional(state.db.pool()).await?;
        if inserted.is_some() { accepted += 1; } else { duplicates += 1; }
    }
    sqlx::query("UPDATE edge_sync_batches SET accepted=$2, duplicates=$3, rejected=$4 WHERE id=$1")
        .bind(batch_id).bind(accepted).bind(duplicates).bind(rejected).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "batch_id": batch_id, "accepted": accepted, "duplicates": duplicates, "rejected": rejected } })))
}

/// GET /events/{eid}/edge/used-tickets — short links already used, so an edge
/// hub can reject a forwarded QR locally before it reaches the cloud.
pub async fn edge_used_tickets(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let rows: Vec<String> = sqlx::query_scalar(
        r#"SELECT i.short_link FROM entry_scans es
           JOIN invitations i ON i.id=es.invitation_id
           WHERE es.event_id=$1 ORDER BY es.scanned_at DESC LIMIT 5000"#,
    ).bind(event_id).fetch_all(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": rows })))
}

// ── Registration & badges ────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct RegistrationRequest {
    pub full_name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub organization: Option<String>,
    pub role: Option<String>,
    pub form_data: Option<serde_json::Value>,
    pub ticket_id: Option<Uuid>,
}
pub async fn submit_registration(
    State(state): State<Arc<AppState>>, Path(event_id): Path<Uuid>, Json(payload): Json<RegistrationRequest>,
) -> AppResult<Json<serde_json::Value>> {
    if payload.full_name.trim().is_empty() { return Err(AppError::ValidationError("Name is required".to_string())); }
    let reference = format!("REG-{}-{}", chrono::Utc::now().format("%Y%m%d"), Uuid::new_v4().simple().to_string().chars().take(8).collect::<String>().to_uppercase());
    let id = Uuid::new_v4();
    sqlx::query(
        r#"INSERT INTO event_registrations
               (id,event_id,ticket_id,reference,full_name,email,phone,organization,role,form_data)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)"#,
    ).bind(id).bind(event_id).bind(payload.ticket_id).bind(&reference)
        .bind(payload.full_name.trim()).bind(payload.email).bind(payload.phone)
        .bind(payload.organization).bind(payload.role)
        .bind(payload.form_data.unwrap_or_else(|| json!({})))
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "id": id, "reference": reference } })))
}

pub async fn list_registrations(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let rows = sqlx::query("SELECT * FROM event_registrations WHERE event_id=$1 ORDER BY created_at DESC LIMIT 500")
        .bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "reference": r.try_get::<String,_>("reference").unwrap_or_default(),
        "full_name": r.try_get::<String,_>("full_name").unwrap_or_default(),
        "email": r.try_get::<Option<String>,_>("email").ok().flatten(),
        "phone": r.try_get::<Option<String>,_>("phone").ok().flatten(),
        "organization": r.try_get::<Option<String>,_>("organization").ok().flatten(),
        "role": r.try_get::<Option<String>,_>("role").ok().flatten(),
        "status": r.try_get::<String,_>("status").unwrap_or_default(),
        "created_at": r.try_get::<chrono::DateTime<chrono::Utc>,_>("created_at").ok(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

#[derive(Debug, Deserialize)]
pub struct ReviewRegistrationRequest { pub status: String }
pub async fn review_registration(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, registration_id)): Path<(Uuid, Uuid)>, Json(payload): Json<ReviewRegistrationRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; let a = actor(&claims)?; owned(&state, event_id, o).await?;
    if !matches!(payload.status.as_str(), "approved"|"rejected") {
        return Err(AppError::ValidationError("Status must be approved or rejected".to_string()));
    }
    sqlx::query("UPDATE event_registrations SET status=$3, reviewed_by=$4, reviewed_at=NOW() WHERE id=$1 AND event_id=$2")
        .bind(registration_id).bind(event_id).bind(&payload.status).bind(a)
        .execute(state.db.pool()).await?;
    if payload.status == "approved" {
        let row = sqlx::query("SELECT full_name, role, zone FROM event_registrations r LEFT JOIN ticket_types t ON t.id=r.ticket_id WHERE r.id=$1")
            .bind(registration_id).fetch_optional(state.db.pool()).await?;
        if let Some(row) = row {
            let name: String = row.try_get("full_name").unwrap_or_default();
            let category: Option<String> = row.try_get("role").ok();
            let zone: Option<String> = row.try_get("zone").ok();
            let number = format!("BADGE-{}-{}", chrono::Utc::now().format("%Y%m%d"), Uuid::new_v4().simple().to_string().chars().take(8).collect::<String>().to_uppercase());
            sqlx::query("INSERT INTO badges (id,event_id,registration_id,badge_number,holder_name,category,zone,issued_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
                .bind(Uuid::new_v4()).bind(event_id).bind(registration_id).bind(number)
                .bind(name).bind(category).bind(zone).bind(a)
                .execute(state.db.pool()).await?;
        }
    }
    Ok(Json(json!({ "success": true })))
}

pub async fn list_badges(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let rows = sqlx::query("SELECT * FROM badges WHERE event_id=$1 ORDER BY created_at DESC LIMIT 500")
        .bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "badge_number": r.try_get::<String,_>("badge_number").unwrap_or_default(),
        "holder_name": r.try_get::<String,_>("holder_name").unwrap_or_default(),
        "category": r.try_get::<Option<String>,_>("category").ok().flatten(),
        "zone": r.try_get::<Option<String>,_>("zone").ok().flatten(),
        "printed_at": r.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("printed_at").ok().flatten(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

#[derive(Debug, Deserialize)]
pub struct StaffZoneRequest { pub gate_id: Option<Uuid>, pub zone: Option<String> }
pub async fn assign_staff_zone(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, user_id)): Path<(Uuid, Uuid)>, Json(payload): Json<StaffZoneRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    sqlx::query("UPDATE event_assignments SET gate_id=$3, zone=$4 WHERE event_id=$1 AND user_id=$2")
        .bind(event_id).bind(user_id).bind(payload.gate_id).bind(payload.zone)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}
