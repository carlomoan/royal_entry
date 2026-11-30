// ==============================================================================
// FILE: crates/cloud/src/handlers/viewer.rs
// ==============================================================================
// Remote viewer passes: paid access, device limits and stream access codes.
// ==============================================================================
use axum::{extract::{Path, State}, Extension, Json};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;
use crate::{error::{AppError, AppResult}, models::user::Claims, AppState};

fn org(c: &Claims) -> AppResult<Uuid> { Uuid::parse_str(&c.org_id).map_err(|_| AppError::InvalidToken) }
async fn owned(s: &Arc<AppState>, e: Uuid, o: Uuid) -> AppResult<()> {
    let ok: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM events WHERE id=$1 AND organization_id=$2)")
        .bind(e).bind(o).fetch_one(s.db.pool()).await?;
    if !ok { return Err(AppError::Forbidden); }
    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct ViewerPassRequest {
    pub holder_name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub device_limit: Option<i32>,
}
pub async fn create_viewer_pass(
    State(state): State<Arc<AppState>>, Path(event_id): Path<Uuid>, Json(payload): Json<ViewerPassRequest>,
) -> AppResult<Json<serde_json::Value>> {
    if payload.holder_name.trim().is_empty() { return Err(AppError::ValidationError("Name is required".to_string())); }
    let org_id: Uuid = sqlx::query_scalar("SELECT organization_id FROM events WHERE id=$1")
        .bind(event_id).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::EventNotFound)?;
    let price: i64 = sqlx::query_scalar(
        "SELECT COALESCE((setting_value #>> '{}')::BIGINT, 0) FROM system_settings WHERE setting_key='viewer_pass_price_tsh'",
    ).fetch_optional(state.db.pool()).await?.flatten().unwrap_or(0);
    let limit = payload.device_limit.unwrap_or(1).clamp(1, 10);
    let code = format!("VIEW-{}-{}", chrono::Utc::now().format("%Y%m%d"), Uuid::new_v4().simple().to_string().chars().take(8).collect::<String>().to_uppercase());
    let order_id = Uuid::new_v4();
    let number = format!("VWR-{}-{}", chrono::Utc::now().format("%Y%m%d"), Uuid::new_v4().simple().to_string().chars().take(8).collect::<String>().to_uppercase());
    sqlx::query(
        r#"INSERT INTO orders (id,organization_id,event_id,order_number,order_type,customer_name,customer_phone,customer_email,amount_tsh,amount_paid,status)
           VALUES ($1,$2,$3,$4,'ticket',$5,$6,$7,$8,$9,$10)"#,
    ).bind(order_id).bind(org_id).bind(event_id).bind(&number)
        .bind(payload.holder_name.trim())
        .bind(payload.phone.as_deref().map(crate::models::guest::normalize_phone))
        .bind(payload.email.clone()).bind(price)
        .bind(if price == 0 { price } else { 0 })
        .bind(if price == 0 { "paid" } else { "pending" })
        .execute(state.db.pool()).await?;
    let id = Uuid::new_v4();
    let stream: Option<String> = sqlx::query_scalar(
        "SELECT setting_value #>> '{}' FROM system_settings WHERE setting_key='viewer_stream_url'",
    ).fetch_optional(state.db.pool()).await?.flatten();
    sqlx::query(
        r#"INSERT INTO viewer_passes (id,event_id,organization_id,order_id,pass_code,holder_name,email,phone,device_limit,stream_url)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)"#,
    ).bind(id).bind(event_id).bind(org_id).bind(order_id).bind(&code)
        .bind(payload.holder_name.trim()).bind(payload.email.clone())
        .bind(payload.phone.as_deref().map(crate::models::guest::normalize_phone))
        .bind(limit).bind(stream)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "id": id, "pass_code": code, "order_id": order_id, "amount_tsh": price } })))
}

pub async fn get_viewer_pass(
    State(state): State<Arc<AppState>>, Path(code): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let row = sqlx::query("SELECT * FROM viewer_passes WHERE pass_code=$1")
        .bind(&code).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Viewer pass not found".to_string()))?;
    Ok(Json(json!({ "success": true, "data": {
        "pass_code": row.try_get::<String,_>("pass_code").unwrap_or_default(),
        "holder_name": row.try_get::<String,_>("holder_name").unwrap_or_default(),
        "status": row.try_get::<String,_>("status").unwrap_or_default(),
        "device_limit": row.try_get::<i32,_>("device_limit").unwrap_or(1),
        "devices": row.try_get::<serde_json::Value,_>("devices").unwrap_or_else(|_| json!([])),
        "has_stream": row.try_get::<Option<String>,_>("stream_url").ok().flatten().is_some(),
    }})))
}

#[derive(Debug, Deserialize)]
pub struct ActivateRequest { pub device_id: String }
pub async fn activate_viewer_pass(
    State(state): State<Arc<AppState>>, Path(code): Path<String>, Json(payload): Json<ActivateRequest>,
) -> AppResult<Json<serde_json::Value>> {
    if payload.device_id.trim().is_empty() { return Err(AppError::ValidationError("Device id is required".to_string())); }
    let row = sqlx::query("SELECT id,status,device_limit,devices,stream_url,expires_at FROM viewer_passes WHERE pass_code=$1")
        .bind(&code).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Viewer pass not found".to_string()))?;
    if row.try_get::<String,_>("status")? != "active" { return Err(AppError::BadRequest("This viewer pass is not active".to_string())); }
    if let Some(exp) = row.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("expires_at").ok().flatten() {
        if exp < chrono::Utc::now() { return Err(AppError::BadRequest("This viewer pass has expired".to_string())); }
    }
    let limit: i32 = row.try_get("device_limit")?;
    let devices: Vec<String> = serde_json::from_value(row.try_get::<serde_json::Value,_>("devices").unwrap_or_else(|_| json!([]))).unwrap_or_default();
    if !devices.iter().any(|d| d == &payload.device_id) && devices.len() >= limit as usize {
        return Err(AppError::BadRequest(format!("Device limit reached ({}). Remove a device or contact the organizer.", limit)));
    }
    let mut devices = devices;
    if !devices.iter().any(|d| d == &payload.device_id) { devices.push(payload.device_id.clone()); }
    let id: Uuid = row.try_get("id")?;
    sqlx::query("UPDATE viewer_passes SET devices=$2, updated_at=NOW() WHERE id=$1")
        .bind(id).bind(json!(devices)).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": {
        "devices_registered": devices.len(), "device_limit": limit,
        "stream_url": row.try_get::<Option<String>,_>("stream_url").ok().flatten(),
    }})))
}

pub async fn list_viewer_passes(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let rows = sqlx::query("SELECT * FROM viewer_passes WHERE event_id=$1 ORDER BY created_at DESC LIMIT 500")
        .bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "pass_code": r.try_get::<String,_>("pass_code").unwrap_or_default(),
        "holder_name": r.try_get::<String,_>("holder_name").unwrap_or_default(),
        "email": r.try_get::<Option<String>,_>("email").ok().flatten(),
        "device_limit": r.try_get::<i32,_>("device_limit").unwrap_or(1),
        "devices": r.try_get::<serde_json::Value,_>("devices").unwrap_or_else(|_| json!([])),
        "status": r.try_get::<String,_>("status").unwrap_or_default(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

pub async fn revoke_viewer_pass(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, pass_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    sqlx::query("UPDATE viewer_passes SET status='revoked', updated_at=NOW() WHERE id=$1 AND event_id=$2")
        .bind(pass_id).bind(event_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}
