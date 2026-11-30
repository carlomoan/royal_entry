// ==============================================================================
// FILE: crates/cloud/src/handlers/features.rs
// ==============================================================================
// Platform-managed feature catalogue used to assign/revoke features per plan.
// ==============================================================================
use axum::{extract::{Path, State}, Extension, Json};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use crate::{error::{AppError, AppResult}, models::user::Claims, AppState};

#[derive(Debug, Deserialize)]
pub struct FeatureRequest {
    pub key: String,
    pub label: String,
    pub category: Option<String>,
    pub description: Option<String>,
    pub is_active: Option<bool>,
}

pub async fn list_features(
    State(state): State<Arc<AppState>>,
    Extension(_claims): Extension<Claims>,
) -> AppResult<Json<serde_json::Value>> {
    let rows = sqlx::query("SELECT * FROM feature_catalog ORDER BY category, label")
        .fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "key": r.try_get::<String,_>("key").unwrap_or_default(),
        "label": r.try_get::<String,_>("label").unwrap_or_default(),
        "category": r.try_get::<String,_>("category").unwrap_or_default(),
        "description": r.try_get::<Option<String>,_>("description").ok().flatten(),
        "is_active": r.try_get::<bool,_>("is_active").unwrap_or(false),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

pub async fn create_feature(
    State(state): State<Arc<AppState>>,
    Extension(_claims): Extension<Claims>,
    Json(payload): Json<FeatureRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let key = payload.key.trim().to_ascii_lowercase().replace([' ', '_'], "-");
    if key.is_empty() || payload.label.trim().is_empty() {
        return Err(AppError::ValidationError("Key and label are required".to_string()));
    }
    sqlx::query(
        r#"INSERT INTO feature_catalog (key,label,category,description,is_active)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (key) DO UPDATE SET label=EXCLUDED.label, category=EXCLUDED.category,
               description=EXCLUDED.description, is_active=EXCLUDED.is_active, updated_at=NOW()"#,
    ).bind(key).bind(payload.label.trim())
        .bind(payload.category.unwrap_or_else(|| "general".to_string()))
        .bind(payload.description).bind(payload.is_active.unwrap_or(true))
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}

pub async fn update_feature(
    State(state): State<Arc<AppState>>,
    Extension(_claims): Extension<Claims>,
    Path(key): Path<String>,
    Json(payload): Json<FeatureRequest>,
) -> AppResult<Json<serde_json::Value>> {
    sqlx::query("UPDATE feature_catalog SET label=$2, category=$3, description=$4, is_active=$5, updated_at=NOW() WHERE key=$1")
        .bind(key).bind(payload.label.trim())
        .bind(payload.category.unwrap_or_else(|| "general".to_string()))
        .bind(payload.description).bind(payload.is_active.unwrap_or(true))
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}

pub async fn delete_feature(
    State(state): State<Arc<AppState>>,
    Extension(_claims): Extension<Claims>,
    Path(key): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    sqlx::query("DELETE FROM feature_catalog WHERE key=$1")
        .bind(key).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}
