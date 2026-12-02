// ==============================================================================
// FILE: crates/cloud/src/handlers/certificates.rs
// ==============================================================================
// Digital certificates with a public verification endpoint.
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
pub struct CertificateRequest {
    pub recipient_name: String,
    pub program: Option<String>,
    pub guest_id: Option<Uuid>,
    pub registration_id: Option<Uuid>,
    pub metadata: Option<serde_json::Value>,
}
pub async fn create_certificate(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<CertificateRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; let a = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;
    owned(&state, event_id, o).await?;
    if payload.recipient_name.trim().is_empty() {
        return Err(AppError::ValidationError("Recipient name is required".to_string()));
    }
    let code = format!("CERT-{}-{}", chrono::Utc::now().format("%Y%m%d"), Uuid::new_v4().simple().to_string().chars().take(10).collect::<String>().to_uppercase());
    let id = Uuid::new_v4();
    sqlx::query(
        r#"INSERT INTO certificates
               (id,event_id,organization_id,guest_id,registration_id,certificate_code,recipient_name,program,issued_by,metadata)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)"#,
    ).bind(id).bind(event_id).bind(o).bind(payload.guest_id).bind(payload.registration_id)
        .bind(&code).bind(payload.recipient_name.trim()).bind(payload.program).bind(a)
        .bind(payload.metadata.unwrap_or_else(|| json!({})))
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "id": id, "certificate_code": code } })))
}

pub async fn list_certificates(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let rows = sqlx::query("SELECT * FROM certificates WHERE event_id=$1 ORDER BY issued_at DESC LIMIT 500")
        .bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "certificate_code": r.try_get::<String,_>("certificate_code").unwrap_or_default(),
        "recipient_name": r.try_get::<String,_>("recipient_name").unwrap_or_default(),
        "program": r.try_get::<Option<String>,_>("program").ok().flatten(),
        "issued_at": r.try_get::<chrono::DateTime<chrono::Utc>,_>("issued_at").ok(),
        "status": r.try_get::<String,_>("status").unwrap_or_default(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

pub async fn revoke_certificate(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, cert_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    sqlx::query("UPDATE certificates SET status='revoked' WHERE id=$1 AND event_id=$2")
        .bind(cert_id).bind(event_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}

/// GET /api/v1/public/certificates/{code} — anyone can verify authenticity.
pub async fn verify_certificate(
    State(state): State<Arc<AppState>>, Path(code): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let row = sqlx::query(
        r#"SELECT c.*, e.title AS event_title, e.event_date, o.display_name AS organization_name
           FROM certificates c
           JOIN events e ON e.id=c.event_id
           JOIN organizations o ON o.id=c.organization_id
           WHERE c.certificate_code = $1"#,
    ).bind(&code).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Certificate not found".to_string()))?;
    let status: String = row.try_get("status")?;
    Ok(Json(json!({ "success": true, "data": {
        "valid": status == "valid",
        "certificate_code": row.try_get::<String,_>("certificate_code").unwrap_or_default(),
        "recipient_name": row.try_get::<String,_>("recipient_name").unwrap_or_default(),
        "program": row.try_get::<Option<String>,_>("program").ok().flatten(),
        "event_title": row.try_get::<String,_>("event_title").unwrap_or_default(),
        "event_date": row.try_get::<chrono::NaiveDate,_>("event_date").ok().map(|d| d.to_string()),
        "organization_name": row.try_get::<String,_>("organization_name").unwrap_or_default(),
        "issued_at": row.try_get::<chrono::DateTime<chrono::Utc>,_>("issued_at").ok(),
        "status": status,
    }})))
}
