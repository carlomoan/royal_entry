// ==============================================================================
// FILE: crates/cloud/src/handlers/attendance.rs
// ==============================================================================
// Attendance reconciliation: provenance, bulk import with unmatched queue and
// undo, walk-ins, gate headcounts and close-event sign-off.
// ==============================================================================
use axum::{extract::{Path, State}, Extension, Json};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;
use crate::{error::{AppError, AppResult}, models::user::Claims, AppState};

fn org_id_from(c: &Claims) -> AppResult<Uuid> {
    Uuid::parse_str(&c.org_id).map_err(|_| AppError::InvalidToken)
}
async fn owned(state: &Arc<AppState>, event_id: Uuid, org_id: Uuid) -> AppResult<()> {
    let ok: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM events WHERE id=$1 AND organization_id=$2)")
        .bind(event_id).bind(org_id).fetch_one(state.db.pool()).await?;
    if !ok { return Err(AppError::Forbidden); }
    Ok(())
}
async fn frozen(state: &Arc<AppState>, event_id: Uuid) -> AppResult<bool> {
    Ok(sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM event_closures WHERE event_id=$1)")
        .bind(event_id).fetch_one(state.db.pool()).await?)
}

#[derive(Debug, Deserialize)]
pub struct AttendanceRow {
    pub full_name: Option<String>,
    pub phone: Option<String>,
    pub code: Option<String>,
    pub arrived_at: Option<String>,
}
#[derive(Debug, Deserialize)]
pub struct ImportAttendanceRequest {
    pub rows: Vec<AttendanceRow>,
    pub source: Option<String>,
}

/// POST /events/{eid}/attendance/import — match pasted/CSV rows to guests by
/// phone or name, record attendance with provenance, queue unmatched rows.
pub async fn import_attendance(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
    Json(payload): Json<ImportAttendanceRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?;
    let actor = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;
    owned(&state, event_id, org_id).await?;
    if frozen(&state, event_id).await? {
        return Err(AppError::BadRequest("Attendance is frozen — the event has been closed".to_string()));
    }
    if payload.rows.is_empty() {
        return Err(AppError::ValidationError("No rows supplied".to_string()));
    }
    let source = payload.source.unwrap_or_else(|| "paper_list".to_string());
    let trust = if source == "paper_list" || source == "bulk_import" { "reconciled" } else { "verified" };
    let batch_id = Uuid::new_v4();
    sqlx::query("INSERT INTO attendance_import_batches (id,event_id,created_by,source,total_rows) VALUES ($1,$2,$3,$4,$5)")
        .bind(batch_id).bind(event_id).bind(actor).bind(&source).bind(payload.rows.len() as i32)
        .execute(state.db.pool()).await?;

    let mut matched = 0i32; let mut unmatched = 0i32;
    for row in &payload.rows {
        let phone = row.phone.as_deref().map(crate::models::guest::normalize_phone).filter(|p| !p.is_empty());
        let name = row.full_name.as_deref().map(str::trim).filter(|n| !n.is_empty());
        let guest_id: Option<Uuid> = if let Some(ref p) = phone {
            sqlx::query_scalar("SELECT id FROM guests WHERE event_id=$1 AND phone=$2 LIMIT 1")
                .bind(event_id).bind(p).fetch_optional(state.db.pool()).await?
        } else { None };
        let guest_id = if guest_id.is_none() {
            if let Some(ref n) = name {
                sqlx::query_scalar("SELECT id FROM guests WHERE event_id=$1 AND LOWER(full_name)=LOWER($2) LIMIT 1")
                    .bind(event_id).bind(n).fetch_optional(state.db.pool()).await?
            } else { None }
        } else { guest_id };

        if let Some(gid) = guest_id {
            let arrival = row.arrived_at.as_deref()
                .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
                .map(|d| d.with_timezone(&chrono::Utc));
            sqlx::query(
                r#"INSERT INTO entry_scans
                       (id,event_id,guest_id,scanned_at,scan_source,notes,attendance_source,trust_level,arrival_time,import_batch_id)
                   VALUES ($1,$2,$3,COALESCE($4,NOW()),$5,$6,$7,$8,$9,$10)"#,
            )
            .bind(Uuid::new_v4()).bind(event_id).bind(gid).bind(arrival)
            .bind(&source).bind(Some(format!("Imported from {}", source)))
            .bind(&source).bind(trust).bind(arrival).bind(batch_id)
            .execute(state.db.pool()).await?;
            matched += 1;
        } else {
            sqlx::query(
                "INSERT INTO attendance_unmatched (id,batch_id,event_id,raw_name,raw_phone,raw_code,reason) VALUES ($1,$2,$3,$4,$5,$6,'No guest matched by phone or name')",
            )
            .bind(Uuid::new_v4()).bind(batch_id).bind(event_id)
            .bind(name).bind(phone).bind(row.code.as_deref())
            .execute(state.db.pool()).await?;
            unmatched += 1;
        }
    }
    sqlx::query("UPDATE attendance_import_batches SET matched=$2, unmatched=$3 WHERE id=$1")
        .bind(batch_id).bind(matched).bind(unmatched).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "batch_id": batch_id, "matched": matched, "unmatched": unmatched } })))
}

pub async fn list_import_batches(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; owned(&state, event_id, org_id).await?;
    let rows = sqlx::query(
        r#"SELECT b.*, u.full_name AS created_by_name
           FROM attendance_import_batches b LEFT JOIN users u ON u.id=b.created_by
           WHERE b.event_id=$1 ORDER BY b.created_at DESC LIMIT 100"#,
    ).bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "source": r.try_get::<String,_>("source").unwrap_or_default(),
        "total_rows": r.try_get::<i32,_>("total_rows").unwrap_or(0),
        "matched": r.try_get::<i32,_>("matched").unwrap_or(0),
        "unmatched": r.try_get::<i32,_>("unmatched").unwrap_or(0),
        "created_by_name": r.try_get::<Option<String>,_>("created_by_name").ok().flatten(),
        "undone_at": r.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("undone_at").ok().flatten(),
        "created_at": r.try_get::<chrono::DateTime<chrono::Utc>,_>("created_at").ok(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

pub async fn undo_import(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, batch_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; owned(&state, event_id, org_id).await?;
    if frozen(&state, event_id).await? {
        return Err(AppError::BadRequest("Attendance is frozen — the event has been closed".to_string()));
    }
    let result = sqlx::query("DELETE FROM entry_scans WHERE import_batch_id=$1 AND event_id=$2")
        .bind(batch_id).bind(event_id).execute(state.db.pool()).await?;
    sqlx::query("UPDATE attendance_import_batches SET undone_at=NOW() WHERE id=$1 AND event_id=$2")
        .bind(batch_id).bind(event_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "removed": result.rows_affected() } })))
}

pub async fn list_unmatched(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; owned(&state, event_id, org_id).await?;
    let rows = sqlx::query(
        r#"SELECT u.*, b.source FROM attendance_unmatched u
           JOIN attendance_import_batches b ON b.id=u.batch_id
           WHERE u.event_id=$1 AND u.resolved_at IS NULL ORDER BY u.created_at DESC LIMIT 200"#,
    ).bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "batch_id": r.try_get::<Uuid,_>("batch_id").unwrap_or_default(),
        "raw_name": r.try_get::<Option<String>,_>("raw_name").ok().flatten(),
        "raw_phone": r.try_get::<Option<String>,_>("raw_phone").ok().flatten(),
        "raw_code": r.try_get::<Option<String>,_>("raw_code").ok().flatten(),
        "reason": r.try_get::<Option<String>,_>("reason").ok().flatten(),
        "source": r.try_get::<String,_>("source").unwrap_or_default(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

#[derive(Debug, Deserialize)]
pub struct ResolveUnmatchedRequest { pub guest_id: Uuid }
pub async fn resolve_unmatched(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, unmatched_id)): Path<(Uuid, Uuid)>, Json(payload): Json<ResolveUnmatchedRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; owned(&state, event_id, org_id).await?;
    let row = sqlx::query("SELECT batch_id FROM attendance_unmatched WHERE id=$1 AND event_id=$2")
        .bind(unmatched_id).bind(event_id).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Unmatched row not found".to_string()))?;
    let batch_id: Uuid = row.try_get("batch_id")?;
    sqlx::query(
        r#"INSERT INTO entry_scans (id,event_id,guest_id,scanned_at,scan_source,notes,attendance_source,trust_level,import_batch_id)
           VALUES ($1,$2,$3,NOW(),'paper_list','Resolved from unmatched queue','paper_list','reconciled',$4)"#,
    ).bind(Uuid::new_v4()).bind(event_id).bind(payload.guest_id).bind(batch_id)
        .execute(state.db.pool()).await?;
    sqlx::query("UPDATE attendance_unmatched SET resolved_at=NOW() WHERE id=$1")
        .bind(unmatched_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}

#[derive(Debug, Deserialize)]
pub struct WalkInRequest {
    pub full_name: String, pub phone: Option<String>, pub reason: Option<String>, pub gate: Option<String>,
}
pub async fn create_walk_in(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<WalkInRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; let actor = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;
    owned(&state, event_id, org_id).await?;
    if frozen(&state, event_id).await? { return Err(AppError::BadRequest("Attendance is frozen".to_string())); }
    if payload.full_name.trim().is_empty() { return Err(AppError::ValidationError("Name is required".to_string())); }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO walk_ins (id,event_id,full_name,phone,reason,gate,recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7)")
        .bind(id).bind(event_id).bind(payload.full_name.trim())
        .bind(payload.phone.as_deref().map(crate::models::guest::normalize_phone))
        .bind(payload.reason).bind(payload.gate).bind(actor)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "id": id } })))
}

pub async fn list_walk_ins(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; owned(&state, event_id, org_id).await?;
    let rows = sqlx::query("SELECT * FROM walk_ins WHERE event_id=$1 ORDER BY created_at DESC LIMIT 200")
        .bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "full_name": r.try_get::<String,_>("full_name").unwrap_or_default(),
        "phone": r.try_get::<Option<String>,_>("phone").ok().flatten(),
        "reason": r.try_get::<Option<String>,_>("reason").ok().flatten(),
        "gate": r.try_get::<Option<String>,_>("gate").ok().flatten(),
        "created_at": r.try_get::<chrono::DateTime<chrono::Utc>,_>("created_at").ok(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

#[derive(Debug, Deserialize)]
pub struct HeadcountRequest { pub gate: String, pub count: i32 }
pub async fn create_headcount(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<HeadcountRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; let actor = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;
    owned(&state, event_id, org_id).await?;
    if payload.count < 0 { return Err(AppError::ValidationError("Count cannot be negative".to_string())); }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO gate_headcounts (id,event_id,gate,count,recorded_by) VALUES ($1,$2,$3,$4,$5)")
        .bind(id).bind(event_id).bind(payload.gate.trim()).bind(payload.count).bind(actor)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "id": id } })))
}

#[derive(Debug, Deserialize)]
pub struct CloseEventRequest { pub signoff_name: String, pub note: Option<String> }
pub async fn close_event_attendance(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<CloseEventRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; let actor = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;
    owned(&state, event_id, org_id).await?;
    if payload.signoff_name.trim().is_empty() { return Err(AppError::ValidationError("Sign-off name is required".to_string())); }
    let verified: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM entry_scans WHERE event_id=$1 AND trust_level='verified'")
        .bind(event_id).fetch_one(state.db.pool()).await?;
    let reconciled: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM entry_scans WHERE event_id=$1 AND trust_level='reconciled'")
        .bind(event_id).fetch_one(state.db.pool()).await?;
    sqlx::query(
        r#"INSERT INTO event_closures (id,event_id,closed_by,signoff_name,note,verified_count,reconciled_count)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (event_id) DO UPDATE SET signoff_name=EXCLUDED.signoff_name, note=EXCLUDED.note,
               closed_by=EXCLUDED.closed_by, closed_at=NOW(), verified_count=EXCLUDED.verified_count,
               reconciled_count=EXCLUDED.reconciled_count"#,
    ).bind(Uuid::new_v4()).bind(event_id).bind(actor).bind(payload.signoff_name.trim())
        .bind(payload.note).bind(verified as i32).bind(reconciled as i32)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "verified": verified, "reconciled": reconciled } })))
}

pub async fn get_closure(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; owned(&state, event_id, org_id).await?;
    let row = sqlx::query("SELECT * FROM event_closures WHERE event_id=$1")
        .bind(event_id).fetch_optional(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": row.map(|r| json!({
        "signoff_name": r.try_get::<String,_>("signoff_name").unwrap_or_default(),
        "note": r.try_get::<Option<String>,_>("note").ok().flatten(),
        "verified_count": r.try_get::<i32,_>("verified_count").unwrap_or(0),
        "reconciled_count": r.try_get::<i32,_>("reconciled_count").unwrap_or(0),
        "closed_at": r.try_get::<chrono::DateTime<chrono::Utc>,_>("closed_at").ok(),
    })) })))
}

/// GET /events/{eid}/attendance/report — verified vs reconciled, by source and
/// gate, with headcount gaps for fraud/scanner-failure detection.
pub async fn attendance_report(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = org_id_from(&claims)?; owned(&state, event_id, org_id).await?;
    let rows = sqlx::query(
        r#"SELECT attendance_source, trust_level, COUNT(*)::BIGINT AS n
           FROM entry_scans WHERE event_id=$1 GROUP BY attendance_source, trust_level ORDER BY n DESC"#,
    ).bind(event_id).fetch_all(state.db.pool()).await?;
    let by_source: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "source": r.try_get::<String,_>("attendance_source").unwrap_or_default(),
        "trust_level": r.try_get::<String,_>("trust_level").unwrap_or_default(),
        "count": r.try_get::<i64,_>("n").unwrap_or(0),
    })).collect();
    let verified: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM entry_scans WHERE event_id=$1 AND trust_level='verified'")
        .bind(event_id).fetch_one(state.db.pool()).await?;
    let reconciled: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM entry_scans WHERE event_id=$1 AND trust_level='reconciled'")
        .bind(event_id).fetch_one(state.db.pool()).await?;
    let walk_ins: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM walk_ins WHERE event_id=$1")
        .bind(event_id).fetch_one(state.db.pool()).await?;
    let headrows = sqlx::query(
        r#"SELECT h.gate, h.count AS headcount,
                  (SELECT COUNT(*) FROM entry_scans e WHERE e.event_id=h.event_id AND e.gate=h.gate)::BIGINT AS scans
           FROM gate_headcounts h WHERE h.event_id=$1 ORDER BY h.created_at DESC LIMIT 20"#,
    ).bind(event_id).fetch_all(state.db.pool()).await?;
    let headcounts: Vec<serde_json::Value> = headrows.into_iter().map(|r| {
        let hc: i64 = r.try_get("headcount").unwrap_or(0);
        let scans: i64 = r.try_get("scans").unwrap_or(0);
        json!({
            "gate": r.try_get::<String,_>("gate").unwrap_or_default(),
            "headcount": hc, "scans": scans, "gap": hc - scans,
            "flagged": (hc - scans).abs() > 2,
        })
    }).collect();
    Ok(Json(json!({ "success": true, "data": {
        "verified": verified, "reconciled": reconciled, "walk_ins": walk_ins,
        "by_source": by_source, "headcounts": headcounts,
        "frozen": frozen(&state, event_id).await?,
    }})))
}
