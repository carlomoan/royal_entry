// ==============================================================================
// FILE: crates/cloud/src/handlers/orders.rs
// ==============================================================================
// Unified orders/payments for pledges, invoices, bookings and ticket sales,
// ticket inventory with short holds, box office and payment reconciliation.
// ==============================================================================
use axum::{extract::{Path, Query, State}, Extension, Json};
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

#[derive(Debug, Deserialize)]
pub struct CreateOrderRequest {
    pub order_type: String,
    pub reference_id: Option<Uuid>,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub customer_email: Option<String>,
    pub amount_tsh: i64,
    pub items: Option<Vec<OrderItemInput>>,
    pub notes: Option<String>,
}
#[derive(Debug, Deserialize)]
pub struct OrderItemInput {
    pub item_type: String,
    pub item_id: Option<Uuid>,
    pub description: String,
    pub quantity: Option<i32>,
    pub unit_price: i64,
}

pub async fn create_order(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<CreateOrderRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; let a = actor(&claims)?; owned(&state, event_id, o).await?;
    if !matches!(payload.order_type.as_str(), "pledge"|"invoice"|"booking"|"ticket"|"walk_in") {
        return Err(AppError::ValidationError("Invalid order type".to_string()));
    }
    if payload.customer_name.trim().is_empty() || payload.amount_tsh < 0 {
        return Err(AppError::ValidationError("Customer name and a non-negative amount are required".to_string()));
    }
    let id = Uuid::new_v4();
    let number = format!("ORD-{}-{}", chrono::Utc::now().format("%Y%m%d"), Uuid::new_v4().simple().to_string().chars().take(8).collect::<String>().to_uppercase());
    sqlx::query(
        r#"INSERT INTO orders (id,organization_id,event_id,order_number,order_type,reference_id,
               customer_name,customer_phone,customer_email,amount_tsh,notes,created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)"#,
    ).bind(id).bind(o).bind(event_id).bind(&number).bind(&payload.order_type)
        .bind(payload.reference_id).bind(payload.customer_name.trim())
        .bind(payload.customer_phone.as_deref().map(crate::models::guest::normalize_phone))
        .bind(payload.customer_email).bind(payload.amount_tsh).bind(payload.notes).bind(a)
        .execute(state.db.pool()).await?;
    if let Some(items) = payload.items {
        for item in items {
            let qty = item.quantity.unwrap_or(1);
            sqlx::query("INSERT INTO order_items (id,order_id,item_type,item_id,description,quantity,unit_price,amount_tsh) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
                .bind(Uuid::new_v4()).bind(id).bind(&item.item_type).bind(item.item_id)
                .bind(item.description).bind(qty).bind(item.unit_price)
                .bind(item.unit_price.saturating_mul(i64::from(qty)))
                .execute(state.db.pool()).await?;
        }
    }
    Ok(Json(json!({ "success": true, "data": { "id": id, "order_number": number } })))
}

#[derive(Debug, Deserialize)]
pub struct OrderFilter {
    pub order_type: Option<String>,
    pub status: Option<String>,
    pub search: Option<String>,
    pub limit: Option<i64>,
}
pub async fn list_orders(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Query(q): Query<OrderFilter>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let rows = sqlx::query(
        r#"SELECT * FROM orders WHERE event_id=$1
               AND ($2::TEXT IS NULL OR order_type=$2)
               AND ($3::TEXT IS NULL OR status=$3)
               AND ($4::TEXT IS NULL OR LOWER(customer_name) LIKE '%'||LOWER($4)||'%' OR LOWER(order_number) LIKE '%'||LOWER($4)||'%')
           ORDER BY created_at DESC LIMIT $5"#,
    ).bind(event_id).bind(q.order_type.as_deref()).bind(q.status.as_deref())
        .bind(q.search.as_deref()).bind(q.limit.unwrap_or(200).clamp(1, 500))
        .fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "order_number": r.try_get::<String,_>("order_number").unwrap_or_default(),
        "order_type": r.try_get::<String,_>("order_type").unwrap_or_default(),
        "customer_name": r.try_get::<String,_>("customer_name").unwrap_or_default(),
        "customer_phone": r.try_get::<Option<String>,_>("customer_phone").ok().flatten(),
        "amount_tsh": r.try_get::<i64,_>("amount_tsh").unwrap_or(0),
        "amount_paid": r.try_get::<i64,_>("amount_paid").unwrap_or(0),
        "status": r.try_get::<String,_>("status").unwrap_or_default(),
        "payment_method": r.try_get::<Option<String>,_>("payment_method").ok().flatten(),
        "created_at": r.try_get::<chrono::DateTime<chrono::Utc>,_>("created_at").ok(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

#[derive(Debug, Deserialize)]
pub struct PayOrderRequest {
    pub amount_tsh: i64,
    pub payment_method: Option<String>,
    pub payment_reference: Option<String>,
}
pub async fn pay_order(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, order_id)): Path<(Uuid, Uuid)>, Json(payload): Json<PayOrderRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    if payload.amount_tsh <= 0 { return Err(AppError::ValidationError("Amount must be positive".to_string())); }
    let row = sqlx::query("SELECT amount_tsh, amount_paid, status FROM orders WHERE id=$1 AND event_id=$2")
        .bind(order_id).bind(event_id).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Order not found".to_string()))?;
    let amount: i64 = row.try_get("amount_tsh")?;
    let paid: i64 = row.try_get("amount_paid")?;
    let remaining = (amount - paid).max(0);
    if payload.amount_tsh > remaining {
        return Err(AppError::BadRequest(format!("Amount exceeds remaining TZS {}", remaining)));
    }
    let new_paid = paid + payload.amount_tsh;
    let status = if new_paid >= amount { "paid" } else { "partial" };
    let method = payload.payment_method.clone().unwrap_or_else(|| "manual".to_string());
    sqlx::query("UPDATE orders SET amount_paid=$2, status=$3, payment_method=$4, payment_reference=COALESCE($5,payment_reference), updated_at=NOW() WHERE id=$1")
        .bind(order_id).bind(new_paid).bind(status).bind(&method).bind(payload.payment_reference.as_deref())
        .execute(state.db.pool()).await?;
    sqlx::query("INSERT INTO payments (id,organization_id,event_id,payment_type,amount_tsh,payment_method,payment_reference,status,payment_gateway,order_id,completed_at,created_at,updated_at) VALUES ($1,$2,$3,'order',$4,$5,$6,'completed','manual',$7,NOW(),NOW(),NOW())")
        .bind(Uuid::new_v4()).bind(o).bind(event_id).bind(payload.amount_tsh).bind(&method)
        .bind(payload.payment_reference.as_deref()).bind(order_id)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "amount_paid": new_paid, "status": status } })))
}

pub async fn cancel_order(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path((event_id, order_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    sqlx::query("UPDATE orders SET status='cancelled', updated_at=NOW() WHERE id=$1 AND event_id=$2 AND status<>'paid'")
        .bind(order_id).bind(event_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true })))
}

// ── Ticket types ─────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct TicketTypeRequest {
    pub name: String,
    pub description: Option<String>,
    pub price_tsh: i64,
    pub quantity_total: i32,
    pub zone: Option<String>,
    pub sales_start: Option<String>,
    pub sales_end: Option<String>,
    pub is_active: Option<bool>,
}
pub async fn create_ticket_type(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<TicketTypeRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    if payload.name.trim().is_empty() || payload.quantity_total <= 0 || payload.price_tsh < 0 {
        return Err(AppError::ValidationError("Name, positive quantity and non-negative price are required".to_string()));
    }
    let id = Uuid::new_v4();
    sqlx::query(
        r#"INSERT INTO ticket_types (id,event_id,name,description,price_tsh,quantity_total,zone,sales_start,sales_end,is_active)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)"#,
    ).bind(id).bind(event_id).bind(payload.name.trim()).bind(payload.description)
        .bind(payload.price_tsh).bind(payload.quantity_total).bind(payload.zone)
        .bind(payload.sales_start.as_deref().and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok()).map(|d| d.with_timezone(&chrono::Utc)))
        .bind(payload.sales_end.as_deref().and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok()).map(|d| d.with_timezone(&chrono::Utc)))
        .bind(payload.is_active.unwrap_or(true))
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "id": id } })))
}

pub async fn list_ticket_types(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let rows = sqlx::query("SELECT * FROM ticket_types WHERE event_id=$1 ORDER BY name")
        .bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "name": r.try_get::<String,_>("name").unwrap_or_default(),
        "description": r.try_get::<Option<String>,_>("description").ok().flatten(),
        "price_tsh": r.try_get::<i64,_>("price_tsh").unwrap_or(0),
        "quantity_total": r.try_get::<i32,_>("quantity_total").unwrap_or(0),
        "quantity_sold": r.try_get::<i32,_>("quantity_sold").unwrap_or(0),
        "zone": r.try_get::<Option<String>,_>("zone").ok().flatten(),
        "is_active": r.try_get::<bool,_>("is_active").unwrap_or(false),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}

// ── Public ticket sales with short holds ─────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct HoldRequest { pub ticket_type_id: Uuid, pub quantity: i32, pub session_id: String }
pub async fn create_hold(
    State(state): State<Arc<AppState>>, Path(event_id): Path<Uuid>, Json(payload): Json<HoldRequest>,
) -> AppResult<Json<serde_json::Value>> {
    if payload.quantity <= 0 || payload.quantity > 20 {
        return Err(AppError::ValidationError("Quantity must be between 1 and 20".to_string()));
    }
    let tt = sqlx::query("SELECT quantity_total, quantity_sold, is_active, sales_start, sales_end FROM ticket_types WHERE id=$1 AND event_id=$2")
        .bind(payload.ticket_type_id).bind(event_id).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Ticket type not found".to_string()))?;
    if !tt.try_get::<bool,_>("is_active").unwrap_or(false) { return Err(AppError::BadRequest("Ticket sales are closed".to_string())); }
    let now = chrono::Utc::now();
    if let Some(start) = tt.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("sales_start").ok().flatten() {
        if now < start { return Err(AppError::BadRequest("Ticket sales have not started".to_string())); }
    }
    if let Some(end) = tt.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("sales_end").ok().flatten() {
        if now > end { return Err(AppError::BadRequest("Ticket sales have ended".to_string())); }
    }
    // Expire stale holds before checking availability.
    sqlx::query("UPDATE ticket_holds SET released_at=NOW() WHERE expires_at < NOW() AND released_at IS NULL")
        .execute(state.db.pool()).await?;
    let held: i64 = sqlx::query_scalar("SELECT COALESCE(SUM(quantity),0) FROM ticket_holds WHERE ticket_type_id=$1 AND released_at IS NULL AND expires_at > NOW()")
        .bind(payload.ticket_type_id).fetch_one(state.db.pool()).await?;
    let sold: i32 = tt.try_get("quantity_sold").unwrap_or(0);
    let total: i32 = tt.try_get("quantity_total").unwrap_or(0);
    if sold as i64 + held + i64::from(payload.quantity) > i64::from(total) {
        return Err(AppError::BadRequest("Not enough tickets available".to_string()));
    }
    let id = Uuid::new_v4();
    let expires = now + chrono::Duration::minutes(5);
    sqlx::query("INSERT INTO ticket_holds (id,ticket_type_id,event_id,quantity,session_id,expires_at) VALUES ($1,$2,$3,$4,$5,$6)")
        .bind(id).bind(payload.ticket_type_id).bind(event_id).bind(payload.quantity).bind(&payload.session_id).bind(expires)
        .execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "hold_id": id, "expires_at": expires } })))
}

#[derive(Debug, Deserialize)]
pub struct CheckoutRequest {
    pub hold_id: Uuid,
    pub customer_name: String,
    pub customer_phone: String,
    pub customer_email: Option<String>,
    pub payment_method: Option<String>,
    pub payment_reference: Option<String>,
}
pub async fn checkout_hold(
    State(state): State<Arc<AppState>>, Path(event_id): Path<Uuid>, Json(payload): Json<CheckoutRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let hold = sqlx::query("SELECT ticket_type_id, quantity, expires_at, released_at FROM ticket_holds WHERE id=$1 AND event_id=$2")
        .bind(payload.hold_id).bind(event_id).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Hold not found".to_string()))?;
    if hold.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("released_at").ok().flatten().is_some()
        || hold.try_get::<chrono::DateTime<chrono::Utc>,_>("expires_at")? < chrono::Utc::now() {
        return Err(AppError::BadRequest("Your ticket hold has expired. Please select again.".to_string()));
    }
    let type_id: Uuid = hold.try_get("ticket_type_id")?;
    let quantity: i32 = hold.try_get("quantity")?;
    let tt = sqlx::query("SELECT price_tsh, zone FROM ticket_types WHERE id=$1")
        .bind(type_id).fetch_one(state.db.pool()).await?;
    let price: i64 = tt.try_get("price_tsh")?;
    let zone: Option<String> = tt.try_get("zone").ok();
    let org_id: Uuid = sqlx::query_scalar("SELECT organization_id FROM events WHERE id=$1")
        .bind(event_id).fetch_one(state.db.pool()).await?;
    let total = price.saturating_mul(i64::from(quantity));
    let order_id = Uuid::new_v4();
    let number = format!("TKT-{}-{}", chrono::Utc::now().format("%Y%m%d"), Uuid::new_v4().simple().to_string().chars().take(8).collect::<String>().to_uppercase());
    sqlx::query(
        r#"INSERT INTO orders (id,organization_id,event_id,order_number,order_type,customer_name,customer_phone,customer_email,amount_tsh,amount_paid,status,payment_method,payment_reference)
           VALUES ($1,$2,$3,$4,'ticket',$5,$6,$7,$8,$9,'paid',$10,$11)"#,
    ).bind(order_id).bind(org_id).bind(event_id).bind(&number)
        .bind(payload.customer_name.trim())
        .bind(crate::models::guest::normalize_phone(&payload.customer_phone))
        .bind(payload.customer_email).bind(total).bind(total)
        .bind(payload.payment_method.as_deref().unwrap_or("mobile_money"))
        .bind(payload.payment_reference.as_deref())
        .execute(state.db.pool()).await?;
    sqlx::query("INSERT INTO order_items (id,order_id,item_type,item_id,description,quantity,unit_price,amount_tsh) VALUES ($1,$2,'ticket',$3,$4,$5,$6,$7)")
        .bind(Uuid::new_v4()).bind(order_id).bind(type_id).bind("Ticket").bind(quantity).bind(price).bind(total)
        .execute(state.db.pool()).await?;
    for i in 0..quantity {
        let ticket_no = format!("{}-{}", number, i + 1);
        sqlx::query("INSERT INTO tickets (id,event_id,order_id,ticket_type_id,ticket_number,holder_name,holder_phone,zone) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
            .bind(Uuid::new_v4()).bind(event_id).bind(order_id).bind(type_id).bind(ticket_no)
            .bind(payload.customer_name.trim()).bind(crate::models::guest::normalize_phone(&payload.customer_phone)).bind(&zone)
            .execute(state.db.pool()).await?;
    }
    sqlx::query("UPDATE ticket_types SET quantity_sold = quantity_sold + $2, updated_at=NOW() WHERE id=$1")
        .bind(type_id).bind(quantity).execute(state.db.pool()).await?;
    sqlx::query("UPDATE ticket_holds SET released_at=NOW(), order_id=$2 WHERE id=$1")
        .bind(payload.hold_id).bind(order_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "order_id": order_id, "order_number": number, "tickets": quantity } })))
}

// ── Box office & reconciliation ──────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct BoxOfficeRequest {
    pub ticket_type_id: Uuid,
    pub quantity: i32,
    pub customer_name: String,
    pub customer_phone: String,
    pub payment_method: String,
    pub payment_reference: Option<String>,
}
pub async fn box_office_sale(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>, Json(payload): Json<BoxOfficeRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    if payload.quantity <= 0 { return Err(AppError::ValidationError("Quantity must be positive".to_string())); }
    let tt = sqlx::query("SELECT price_tsh, quantity_total, quantity_sold, zone FROM ticket_types WHERE id=$1 AND event_id=$2")
        .bind(payload.ticket_type_id).bind(event_id).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Ticket type not found".to_string()))?;
    let sold: i32 = tt.try_get("quantity_sold")?;
    let total: i32 = tt.try_get("quantity_total")?;
    if sold + payload.quantity > total { return Err(AppError::BadRequest("Not enough tickets available".to_string())); }
    let price: i64 = tt.try_get("price_tsh")?;
    let zone: Option<String> = tt.try_get("zone").ok();
    let amount = price.saturating_mul(i64::from(payload.quantity));
    let order_id = Uuid::new_v4();
    let number = format!("BOX-{}-{}", chrono::Utc::now().format("%Y%m%d"), Uuid::new_v4().simple().to_string().chars().take(8).collect::<String>().to_uppercase());
    sqlx::query("INSERT INTO orders (id,organization_id,event_id,order_number,order_type,customer_name,customer_phone,amount_tsh,amount_paid,status,payment_method,payment_reference,created_by) VALUES ($1,$2,$3,$4,'ticket',$5,$6,$7,$7,'paid',$8,$9,$10)")
        .bind(order_id).bind(o).bind(event_id).bind(&number).bind(payload.customer_name.trim())
        .bind(crate::models::guest::normalize_phone(&payload.customer_phone)).bind(amount)
        .bind(&payload.payment_method).bind(payload.payment_reference.as_deref()).bind(actor(&claims)?)
        .execute(state.db.pool()).await?;
    for i in 0..payload.quantity {
        sqlx::query("INSERT INTO tickets (id,event_id,order_id,ticket_type_id,ticket_number,holder_name,holder_phone,zone) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
            .bind(Uuid::new_v4()).bind(event_id).bind(order_id).bind(payload.ticket_type_id)
            .bind(format!("{}-{}", number, i + 1)).bind(payload.customer_name.trim())
            .bind(crate::models::guest::normalize_phone(&payload.customer_phone)).bind(&zone)
            .execute(state.db.pool()).await?;
    }
    sqlx::query("UPDATE ticket_types SET quantity_sold=quantity_sold+$2, updated_at=NOW() WHERE id=$1")
        .bind(payload.ticket_type_id).bind(payload.quantity).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "order_id": order_id, "order_number": number } })))
}

#[derive(Debug, Deserialize)]
pub struct ReconcileRequest {
    pub provider: String,
    pub provider_reference: String,
    pub phone: Option<String>,
    pub amount_tsh: i64,
    pub raw_payload: Option<serde_json::Value>,
}
pub async fn reconcile_payment(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Json(payload): Json<ReconcileRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?;
    let phone = payload.phone.as_deref().map(crate::models::guest::normalize_phone);
    let order = sqlx::query(
        r#"SELECT id FROM orders WHERE organization_id=$1 AND status IN ('pending','partial')
           AND amount_tsh - amount_paid = $2
           AND ($3::TEXT IS NULL OR customer_phone = $3)
           ORDER BY created_at ASC LIMIT 1"#,
    ).bind(o).bind(payload.amount_tsh).bind(phone.as_deref())
        .fetch_optional(state.db.pool()).await?;
    let matched = order.as_ref().map(|r| r.try_get::<Uuid,_>("id").unwrap_or_default());
    sqlx::query(
        r#"INSERT INTO payment_reconciliations (id,organization_id,provider,provider_reference,phone,amount_tsh,status,matched_order_id,raw_payload)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (provider, provider_reference) DO NOTHING"#,
    ).bind(Uuid::new_v4()).bind(o).bind(&payload.provider).bind(&payload.provider_reference)
        .bind(phone).bind(payload.amount_tsh)
        .bind(if matched.is_some() { "matched" } else { "unmatched" })
        .bind(matched).bind(payload.raw_payload.unwrap_or_else(|| json!({})))
        .execute(state.db.pool()).await?;
    if let Some(order_id) = matched {
        sqlx::query("UPDATE orders SET amount_paid=amount_tsh, status='paid', payment_reference=COALESCE(payment_reference,$2), updated_at=NOW() WHERE id=$1")
            .bind(order_id).bind(&payload.provider_reference).execute(state.db.pool()).await?;
    }
    Ok(Json(json!({ "success": true, "data": { "matched_order_id": matched } })))
}

pub async fn list_tickets(
    State(state): State<Arc<AppState>>, Extension(claims): Extension<Claims>, Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let o = org(&claims)?; owned(&state, event_id, o).await?;
    let rows = sqlx::query("SELECT * FROM tickets WHERE event_id=$1 ORDER BY created_at DESC LIMIT 500")
        .bind(event_id).fetch_all(state.db.pool()).await?;
    let out: Vec<serde_json::Value> = rows.into_iter().map(|r| json!({
        "id": r.try_get::<Uuid,_>("id").unwrap_or_default(),
        "ticket_number": r.try_get::<String,_>("ticket_number").unwrap_or_default(),
        "holder_name": r.try_get::<Option<String>,_>("holder_name").ok().flatten(),
        "holder_phone": r.try_get::<Option<String>,_>("holder_phone").ok().flatten(),
        "zone": r.try_get::<Option<String>,_>("zone").ok().flatten(),
        "seat_number": r.try_get::<Option<String>,_>("seat_number").ok().flatten(),
        "status": r.try_get::<String,_>("status").unwrap_or_default(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": out })))
}
