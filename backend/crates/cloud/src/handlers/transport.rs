// ==============================================================================
// FILE: crates/cloud/src/handlers/transport.rs
// ==============================================================================
// Transport pilot: a trip is an event with seat inventory, boarding scans and
// a passenger manifest.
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
async fn trip_for_event(s: &Arc<AppState>, e: Uuid) -> AppResult<Uuid> {
    sqlx::query_scalar("SELECT id FROM trips WHERE event_id=$1")
        .bind(e).fetch_optional(s.db.pool()).await?
        .ok_or(AppError::NotFound("No trip configured for this event".to_string()))
}

#[derive(Debug, Deserialize)]
pub struct TripRequest {
    pub route_from: String,
    pub route_to: String,
    pub departure_at: String,
    pub arrival_at: Option<String>,
    pub vehicle_registration: Option<String>,
    pub driver_name: Option<String>,
    pub driver_phone: Option<String>,
    pub capacity: i32,
    pub notes: Option<String>,
}
fn parse_dt(s: Option<&str>) -> Option<chrono::DateTime<chrono::Utc>> {
    s.and_then(|v| chrono::DateTime::parse_from_rfc3339(v).ok()).map(|d| d.with_timezone(&chrono::Utc))
}

pub async fn create_trip(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<TripRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    if payload.route_from.trim().is_empty() || payload.route_to.trim().is_empty() || payload.capacity <= 0 {
        return Err(AppError::ValidationError("Route and positive capacity are required".to_string()));
    }
    let departure = parse_dt(Some(&payload.departure_at)).ok_or_else(|| AppError::ValidationError("Invalid departure_at".to_string()))?;
    let id = Uuid::new_v4();
    sqlx::query(
        r#"INSERT INTO trips (id,event_id,organization_id,route_from,route_to,departure_at,arrival_at,
               vehicle_registration,driver_name,driver_phone,capacity,notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)"#,
    ).bind(id).bind(event_id).bind(o).bind(payload.route_from.trim()).bind(payload.route_to.trim())
        .bind(departure).bind(parse_dt(payload.arrival_at.as_deref()))
        .bind(payload.vehicle_registration).bind(payload.driver_name).bind(payload.driver_phone)
        .bind(payload.capacity).bind(payload.notes)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "id": id } })))
}

pub async fn get_trip(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let row = sqlx::query("SELECT * FROM trips WHERE event_id=$1")
        .bind(event_id).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("No trip configured for this event".to_string()))?;
    Ok(Json(json!({ "success": true, "data": {
        "id": row.try_get::<Uuid,_>("id").unwrap_or_default(),
        "route_from": row.try_get::<String,_>("route_from").unwrap_or_default(),
        "route_to": row.try_get::<String,_>("route_to").unwrap_or_default(),
        "departure_at": row.try_get::<chrono::DateTime<chrono::Utc>,_>("departure_at").ok(),
        "arrival_at": row.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("arrival_at").ok().flatten(),
        "vehicle_registration": row.try_get::<Option<String>,_>("vehicle_registration").ok().flatten(),
        "driver_name": row.try_get::<Option<String>,_>("driver_name").ok().flatten(),
        "capacity": row.try_get::<i32,_>("capacity").unwrap_or(0),
        "status": row.try_get::<String,_>("status").unwrap_or_default(),
    }})))
}

pub async fn generate_seats(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let trip_id = trip_for_event(&state, event_id).await?;
    let capacity: i32 = sqlx::query_scalar("SELECT capacity FROM trips WHERE id=$1")
        .bind(trip_id).fetch_one(state.db.pool()).await?;
    let mut created = 0;
    for n in 1..=capacity {
        let result = sqlx::query("INSERT INTO trip_seats (id,trip_id,seat_number) VALUES ($1,$2,$3)")
            .bind(Uuid::new_v4()).bind(trip_id).bind(n.to_string())
            .execute(state.db.pool()).await;
        if result.is_ok() { created += 1; }
    }
    Ok(Json(json!({ "success": true, "data": { "created": created } })))
}

pub async fn list_seats(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let trip_id = trip_for_event(&state, event_id).await?;
    let rows = sqlx::query("SELECT * FROM trip_seats WHERE trip_id=$1 ORDER BY seat_number::INT")
        .bind(trip_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "seat_number": r.try_get::<String,_>("seat_number").unwrap_or_default(),
        "status": r.try_get::<String,_>("status").unwrap_or_default(),
        "passenger_name": r.try_get::<Option<String>,_>("passenger_name").ok().flatten(),
        "passenger_phone": r.try_get::<Option<String>,_>("passenger_phone").ok().flatten(),
        "boarded_at": r.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("boarded_at").ok().flatten(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

#[derive(Debug, Deserialize)]
pub struct SellSeatRequest {
    pub passenger_name: String,
    pub passenger_phone: String,
    pub price_tsh: Option<i64>,
    pub payment_method: Option<String>,
}
pub async fn sell_seat(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, seat_id)): Path<(Uuid, Uuid)>, Json(payload): Json<SellSeatRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; let a = actor(&claims)?; owned(&state, event_id, o).await?;
    if payload.passenger_name.trim().is_empty() { return Err(AppError::ValidationError("Passenger name is required".to_string())); }
    let trip_id = trip_for_event(&state, event_id).await?;
    let seat = sqlx::query("SELECT status FROM trip_seats WHERE id=$1 AND trip_id=$2")
        .bind(seat_id).bind(trip_id).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Seat not found".to_string()))?;
    let status: String = seat.try_get("status")?;
    if status != "available" && status != "reserved" {
        return Err(AppError::BadRequest(format!("Seat is {}", status)));
    }
    let price = payload.price_tsh.unwrap_or(0);
    let order_id = Uuid::new_v4();
    let number = format!("TRIP-{}-{}", chrono::Utc::now().format("%Y%m%d"), Uuid::new_v4().simple().to_string().chars().take(8).collect::<String>().to_uppercase());
    sqlx::query("INSERT INTO orders (id,organization_id,event_id,order_number,order_type,customer_name,customer_phone,amount_tsh,amount_paid,status,payment_method,created_by) VALUES ($1,$2,$3,$4,'walk_in',$5,$6,$7,$7,'paid',$8,$9)")
        .bind(order_id).bind(o).bind(event_id).bind(&number).bind(payload.passenger_name.trim())
        .bind(crate::models::guest::normalize_phone(&payload.passenger_phone)).bind(price)
        .bind(payload.payment_method.as_deref().unwrap_or("cash")).bind(a)
        .execute(state.db.pool()).await?;
    sqlx::query("UPDATE trip_seats SET status='sold', passenger_name=$2, passenger_phone=$3, order_id=$4, hold_expires_at=NULL WHERE id=$1")
        .bind(seat_id).bind(payload.passenger_name.trim())
        .bind(crate::models::guest::normalize_phone(&payload.passenger_phone)).bind(order_id)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "order_id": order_id, "order_number": number } })))
}

#[derive(Debug, Deserialize)]
pub struct BoardRequest { pub seat_number: Option<String>, pub ticket_code: Option<String>, pub gate: Option<String> }
pub async fn board_passenger(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<BoardRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; let a = actor(&claims)?; owned(&state, event_id, o).await?;
    let trip_id = trip_for_event(&state, event_id).await?;
    let seat = if let Some(ref sn) = payload.seat_number {
        sqlx::query("SELECT id,status,passenger_name FROM trip_seats WHERE trip_id=$1 AND seat_number=$2")
            .bind(trip_id).bind(sn).fetch_optional(state.db.pool()).await?
    } else if let Some(ref code) = payload.ticket_code {
        sqlx::query("SELECT s.id,s.status,s.passenger_name FROM trip_seats s JOIN orders o ON o.id=s.order_id WHERE s.trip_id=$1 AND o.order_number=$2")
            .bind(trip_id).bind(code).fetch_optional(state.db.pool()).await?
    } else { None }.ok_or(AppError::BadRequest("Provide a seat number or ticket code".to_string()))?;
    let status: String = seat.try_get("status")?;
    if status != "sold" && status != "reserved" { return Err(AppError::BadRequest(format!("Seat is {}", status))); }
    let seat_id: Uuid = seat.try_get("id")?;
    let already: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM boarding_scans WHERE seat_id=$1)")
        .bind(seat_id).fetch_one(state.db.pool()).await?;
    if already { return Err(AppError::Conflict("Passenger already boarded".to_string())); }
    sqlx::query("INSERT INTO boarding_scans (id,trip_id,seat_id,scanned_by,source,gate) VALUES ($1,$2,$3,$4,'qr',$5)")
        .bind(Uuid::new_v4()).bind(trip_id).bind(seat_id).bind(a).bind(payload.gate)
        .execute(state.db.pool()).await?;
    sqlx::query("UPDATE trip_seats SET status='boarded', boarded_at=NOW() WHERE id=$1")
        .bind(seat_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "passenger_name": seat.try_get::<Option<String>,_>("passenger_name").ok().flatten() } })))
}

pub async fn manifest(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let trip_id = trip_for_event(&state, event_id).await?;
    let rows = sqlx::query(
        r#"SELECT s.seat_number, s.status, s.passenger_name, s.passenger_phone,
                  b.scanned_at, b.gate
           FROM trip_seats s LEFT JOIN boarding_scans b ON b.seat_id=s.id
           WHERE s.trip_id=$1 ORDER BY s.seat_number::INT"#,
    ).bind(trip_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "seat_number": r.try_get::<String,_>("seat_number").unwrap_or_default(),
        "status": r.try_get::<String,_>("status").unwrap_or_default(),
        "passenger_name": r.try_get::<Option<String>,_>("passenger_name").ok().flatten(),
        "passenger_phone": r.try_get::<Option<String>,_>("passenger_phone").ok().flatten(),
        "boarded_at": r.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("scanned_at").ok().flatten(),
        "gate": r.try_get::<Option<String>,_>("gate").ok().flatten(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}
