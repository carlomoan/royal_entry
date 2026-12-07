// ==============================================================================
// FILE: src/handlers/michango.rs
// ==============================================================================
use std::sync::Arc;
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Extension, Json,
};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;
use sqlx::Row;
use crate::{
    error::{AppError, AppResult},
    models::{event::Event, user::Claims},
    repository::event_repository::EventRepository,
    services::MessagingService,
    AppState,
};

#[derive(Debug, Deserialize)]
pub struct MichangoFilterQuery {
    pub status: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreatePledgeRequest {
    pub guest_id: Uuid,
    pub pledged_amount: i64,
    pub payment_deadline: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct RecordPaymentRequest {
    pub amount_paid: i64,
    pub payment_method: Option<String>,
    pub payment_reference: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SendRemindersRequest {
    pub statuses: Option<Vec<String>>,
    pub custom_message: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct PledgeResponse {
    pub id: Uuid,
    pub guest_id: Uuid,
    pub guest_name: String,
    pub guest_phone: String,
    pub pledged_amount: i64,
    pub amount_paid: i64,
    pub remaining_amount: i64,
    pub payment_status: String,
    pub payment_deadline: Option<NaiveDate>,
    pub reminder_count: i32,
    pub last_reminder_sent_at: Option<DateTime<Utc>>,
    pub notes: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct MichangoSummaryResponse {
    pub total_pledgers: i64,
    pub total_pledged_tsh: i64,
    pub total_collected_tsh: i64,
    pub total_outstanding_tsh: i64,
    pub collection_rate_percent: i64,
    pub pending_count: i64,
    pub partial_count: i64,
    pub paid_count: i64,
    pub overdue_count: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ReminderDeliveryResponse {
    pub id: Uuid,
    pub pledge_id: Uuid,
    pub guest_id: Uuid,
    pub guest_name: String,
    pub guest_phone: String,
    pub channel: String,
    pub status: String,
    pub provider_message_id: Option<String>,
    pub error_message: Option<String>,
    pub message: String,
    pub delivered_at: DateTime<Utc>,
}

#[derive(Debug, sqlx::FromRow)]
struct ReminderRecipient {
    pledge_id: Uuid,
    guest_id: Uuid,
    phone: String,
    email: Option<String>,
    contact_method: String,
    full_name: String,
    pledged_amount: i64,
    amount_paid: i64,
    payment_deadline: Option<NaiveDate>,
}

async fn assert_event_ownership(
    state: &Arc<AppState>,
    event_id: Uuid,
    org_id: Uuid,
) -> AppResult<Event> {
    let event = EventRepository::get_by_id(state.db.pool(), event_id)
        .await?
        .ok_or(AppError::EventNotFound)?;
    if event.organization_id != org_id {
        return Err(AppError::Forbidden);
    }
    Ok(event)
}

fn resolve_status(pledged_amount: i64, amount_paid: i64, payment_deadline: Option<NaiveDate>) -> String {
    let today = Utc::now().date_naive();
    if amount_paid >= pledged_amount {
        return "paid".to_string();
    }
    if let Some(deadline) = payment_deadline {
        if deadline < today {
            return "overdue".to_string();
        }
    }
    if amount_paid > 0 {
        "partial".to_string()
    } else {
        "pending".to_string()
    }
}

async fn guest_belongs_to_event(state: &Arc<AppState>, event_id: Uuid, guest_id: Uuid) -> AppResult<bool> {
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM guests WHERE id = $1 AND event_id = $2",
    )
    .bind(guest_id)
    .bind(event_id)
    .fetch_one(state.db.pool())
    .await?;
    Ok(count > 0)
}

async fn fetch_pledges(state: &Arc<AppState>, event_id: Uuid, status: Option<&str>) -> AppResult<Vec<PledgeResponse>> {
    let pledges = if let Some(status) = status {
        sqlx::query_as::<_, PledgeResponse>(
            r#"SELECT pt.id, pt.guest_id, g.full_name AS guest_name, g.phone AS guest_phone, pt.pledged_amount, pt.amount_paid, GREATEST(pt.pledged_amount - pt.amount_paid, 0) AS remaining_amount, CASE WHEN pt.amount_paid >= pt.pledged_amount THEN 'paid' WHEN pt.payment_deadline IS NOT NULL AND pt.payment_deadline < CURRENT_DATE THEN 'overdue' WHEN pt.amount_paid > 0 THEN 'partial' ELSE 'pending' END AS payment_status, pt.payment_deadline, pt.reminder_count, pt.last_reminder_sent_at, pt.notes, pt.created_at FROM pledge_tracker pt JOIN guests g ON g.id = pt.guest_id WHERE pt.event_id = $1 AND (CASE WHEN pt.amount_paid >= pt.pledged_amount THEN 'paid' WHEN pt.payment_deadline IS NOT NULL AND pt.payment_deadline < CURRENT_DATE THEN 'overdue' WHEN pt.amount_paid > 0 THEN 'partial' ELSE 'pending' END) = $2 ORDER BY pt.created_at DESC"#,
        )
        .bind(event_id)
        .bind(status)
        .fetch_all(state.db.pool())
        .await?
    } else {
        sqlx::query_as::<_, PledgeResponse>(
            r#"SELECT pt.id, pt.guest_id, g.full_name AS guest_name, g.phone AS guest_phone, pt.pledged_amount, pt.amount_paid, GREATEST(pt.pledged_amount - pt.amount_paid, 0) AS remaining_amount, CASE WHEN pt.amount_paid >= pt.pledged_amount THEN 'paid' WHEN pt.payment_deadline IS NOT NULL AND pt.payment_deadline < CURRENT_DATE THEN 'overdue' WHEN pt.amount_paid > 0 THEN 'partial' ELSE 'pending' END AS payment_status, pt.payment_deadline, pt.reminder_count, pt.last_reminder_sent_at, pt.notes, pt.created_at FROM pledge_tracker pt JOIN guests g ON g.id = pt.guest_id WHERE pt.event_id = $1 ORDER BY pt.created_at DESC"#,
        )
        .bind(event_id)
        .fetch_all(state.db.pool())
        .await?
    };
    Ok(pledges)
}

pub async fn list_pledges(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
    Query(filter): Query<MichangoFilterQuery>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    assert_event_ownership(&state, event_id, org_id).await?;

    let pledges: Vec<PledgeResponse> = fetch_pledges(&state, event_id, filter.status.as_deref()).await?;
    Ok(Json(json!({ "success": true, "data": pledges })))
}

pub async fn get_summary(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    assert_event_ownership(&state, event_id, org_id).await?;

    let row = sqlx::query(
        r#"SELECT COUNT(*) AS total_pledgers, COALESCE(SUM(pledged_amount), 0)::BIGINT AS total_pledged_tsh, COALESCE(SUM(amount_paid), 0)::BIGINT AS total_collected_tsh, COALESCE(SUM(GREATEST(pledged_amount - amount_paid, 0)), 0)::BIGINT AS total_outstanding_tsh, COUNT(*) FILTER (WHERE payment_status = 'pending') AS pending_count, COUNT(*) FILTER (WHERE payment_status = 'partial') AS partial_count, COUNT(*) FILTER (WHERE payment_status = 'paid') AS paid_count, COUNT(*) FILTER (WHERE payment_status = 'overdue') AS overdue_count FROM pledge_tracker WHERE event_id = $1"#,
    )
    .bind(event_id)
    .fetch_one(state.db.pool())
    .await?;

    let total_pledged_tsh: i64 = row.try_get("total_pledged_tsh").unwrap_or(0);
    let total_collected_tsh: i64 = row.try_get("total_collected_tsh").unwrap_or(0);

    let response = MichangoSummaryResponse {
        total_pledgers: row.try_get("total_pledgers").unwrap_or(0),
        total_pledged_tsh,
        total_collected_tsh,
        total_outstanding_tsh: row.try_get("total_outstanding_tsh").unwrap_or(0),
        collection_rate_percent: if total_pledged_tsh > 0 { (total_collected_tsh * 100) / total_pledged_tsh } else { 0 },
        pending_count: row.try_get("pending_count").unwrap_or(0),
        partial_count: row.try_get("partial_count").unwrap_or(0),
        paid_count: row.try_get("paid_count").unwrap_or(0),
        overdue_count: row.try_get("overdue_count").unwrap_or(0),
    };

    Ok(Json(json!({ "success": true, "data": response })))
}

pub async fn create_pledge(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
    Json(payload): Json<CreatePledgeRequest>,
) -> AppResult<(StatusCode, Json<serde_json::Value>)> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    assert_event_ownership(&state, event_id, org_id).await?;

    if payload.pledged_amount <= 0 {
        return Err(AppError::ValidationError("Pledged amount must be greater than 0".to_string()));
    }
    if !guest_belongs_to_event(&state, event_id, payload.guest_id).await? {
        return Err(AppError::GuestNotFound);
    }

    let existing: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM pledge_tracker WHERE event_id = $1 AND guest_id = $2",
    )
    .bind(event_id)
    .bind(payload.guest_id)
    .fetch_one(state.db.pool())
    .await?;

    if existing > 0 {
        return Err(AppError::Conflict("Pledge already exists for this guest".to_string()));
    }

    let deadline = payload.payment_deadline.as_deref()
        .map(|value| NaiveDate::parse_from_str(value, "%Y-%m-%d"))
        .transpose()
        .map_err(|_| AppError::ValidationError("Invalid payment_deadline format".to_string()))?;

    let status = resolve_status(payload.pledged_amount, 0, deadline);
    let now = Utc::now();
    let pledge_id = Uuid::new_v4();

    sqlx::query(
        r#"INSERT INTO pledge_tracker (id, event_id, guest_id, pledged_amount, amount_paid, payment_status, payment_deadline, reminder_count, notes, created_at, updated_at) VALUES ($1, $2, $3, $4, 0, $5, $6, 0, $7, $8, $8)"#,
    )
    .bind(pledge_id)
    .bind(event_id)
    .bind(payload.guest_id)
    .bind(payload.pledged_amount)
    .bind(&status)
    .bind(deadline)
    .bind(payload.notes)
    .bind(now)
    .execute(state.db.pool())
    .await?;

    let pledge = fetch_pledges(&state, event_id, None)
        .await?
        .into_iter()
        .find(|item| item.id == pledge_id)
        .ok_or(AppError::InternalServerError)?;

    // Pledge confirmation email: confirms the pledge and attaches the guest's card.
    let guest_email: Option<String> = sqlx::query_scalar("SELECT email FROM guests WHERE id = $1")
        .bind(payload.guest_id)
        .fetch_optional(state.db.pool())
        .await?
        .flatten();
    if let Some(email) = guest_email.filter(|e| !e.trim().is_empty()) {
        let event_title: String = sqlx::query_scalar("SELECT title FROM events WHERE id = $1")
            .bind(event_id)
            .fetch_one(state.db.pool())
            .await?;
        let guest_name: String = sqlx::query_scalar("SELECT full_name FROM guests WHERE id = $1")
            .bind(payload.guest_id)
            .fetch_one(state.db.pool())
            .await?;
        let card_png = crate::cards::handlers::render_guest_card(
            &state,
            org_id,
            event_id,
            payload.guest_id,
            None,
        )
        .await
        .ok();
        let subject = format!("Pledge Confirmed — {}", event_title);
        let html = crate::services::TemplateService::new(state.clone())
            .render_template(
                "payment_receipt",
                json!({
                    "guest_name": guest_name,
                    "event_title": event_title,
                    "amount": format!("TZS {}", payload.pledged_amount),
                    "payment_method": "Pledge",
                }),
            )
            .await
            .unwrap_or_else(|_| {
                format!(
                    "<p>Dear {guest_name}, your pledge of TZS {} for {} is confirmed. Thank you for your support!</p>",
                    payload.pledged_amount, event_title
                )
            });
        if let Err(e) = state.channels.email_card(&email, &subject, &html, card_png.as_deref()).await {
            tracing::warn!(guest_id = %payload.guest_id, error = %e, "Failed to send pledge confirmation email");
        }
    }

    Ok((StatusCode::CREATED, Json(json!({ "success": true, "data": pledge }))))
}

pub async fn record_payment(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path((event_id, pledge_id)): Path<(Uuid, Uuid)>,
    Json(payload): Json<RecordPaymentRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let event = assert_event_ownership(&state, event_id, org_id).await?;

    if payload.amount_paid <= 0 {
        return Err(AppError::ValidationError("Payment amount must be greater than 0".to_string()));
    }

    let row = sqlx::query(
        r#"SELECT pt.pledged_amount, pt.amount_paid, pt.payment_deadline, g.id AS guest_id, g.full_name AS guest_name FROM pledge_tracker pt JOIN guests g ON g.id = pt.guest_id WHERE pt.id = $1 AND pt.event_id = $2"#,
    )
    .bind(pledge_id)
    .bind(event_id)
    .fetch_optional(state.db.pool())
    .await?
    .ok_or(AppError::NotFound("Pledge not found".to_string()))?;

    let pledged_amount: i64 = row.try_get("pledged_amount").unwrap_or(0);
    let current_paid: i64 = row.try_get("amount_paid").unwrap_or(0);
    let payment_deadline: Option<NaiveDate> = row.try_get("payment_deadline").ok();
    let guest_name: String = row.try_get("guest_name").unwrap_or_else(|_| "Guest".to_string());
    let guest_id: Uuid = row.try_get("guest_id").unwrap_or_default();

    let remaining_amount = (pledged_amount - current_paid).max(0);
    if payload.amount_paid > remaining_amount {
        return Err(AppError::ValidationError(format!("Payment exceeds the remaining pledge amount of TZS {}", remaining_amount)));
    }
    let new_amount_paid = current_paid + payload.amount_paid;
    let status = resolve_status(pledged_amount, new_amount_paid, payment_deadline);

    let method = payload.payment_method.clone().unwrap_or_else(|| "manual".to_string());
    let reference = payload.payment_reference.clone();
    let notes = payload.notes.clone().unwrap_or_else(|| {
        match reference.as_deref() {
            Some(reference) if !reference.is_empty() => format!("Payment via {} ({})", method, reference),
            _ => format!("Payment via {}", method),
        }
    });

    sqlx::query(
        r#"UPDATE pledge_tracker SET amount_paid = $3, payment_status = $4, notes = CASE WHEN notes IS NULL OR notes = '' THEN $5 ELSE notes || E'\n' || $5 END, updated_at = NOW() WHERE id = $1 AND event_id = $2"#,
    )
    .bind(pledge_id)
    .bind(event_id)
    .bind(new_amount_paid)
    .bind(&status)
    .bind(&notes)
    .execute(state.db.pool())
    .await?;

    let batch_id = Uuid::new_v4();
    let _ = sqlx::query(
        r#"INSERT INTO pledge_payments
               (id, event_id, pledge_id, guest_id, amount_tsh, payment_method, payment_reference, notes, recorded_by, batch_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)"#,
    )
    .bind(Uuid::new_v4()).bind(event_id).bind(pledge_id).bind(guest_id)
    .bind(payload.amount_paid)
    .bind(&method)
    .bind(reference.as_deref())
    .bind(Some(notes.as_str()))
    .bind(Some(Uuid::parse_str(&claims.sub).unwrap_or_default()))
    .bind(batch_id)
    .execute(state.db.pool()).await;

    // Notify the event's organization about the received pledge payment.
    let notif_body = format!("TZS {} received from {} ({})", payload.amount_paid, guest_name, status);
    let _ = crate::services::NotificationService::create_org(
        state.db.pool(),
        event.organization_id,
        "payment.received",
        "Pledge payment received",
        Some(&notif_body),
        Some(&format!("/events/{event_id}")),
        Some(serde_json::json!({"event_id": event_id, "amount_tsh": payload.amount_paid, "status": status})),
    )
    .await;

    Ok(Json(json!({ "success": true, "message": "Payment recorded successfully" })))
}

pub async fn list_reminder_deliveries(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    assert_event_ownership(&state, event_id, org_id).await?;

    let deliveries = sqlx::query_as::<_, ReminderDeliveryResponse>(
        r#"SELECT rd.id, rd.pledge_id, rd.guest_id, g.full_name AS guest_name, g.phone AS guest_phone, rd.channel, rd.status, rd.provider_message_id, rd.error_message, rd.message, rd.delivered_at FROM reminder_deliveries rd JOIN guests g ON g.id = rd.guest_id WHERE rd.event_id = $1 ORDER BY rd.delivered_at DESC, g.full_name ASC LIMIT 100"#,
    )
    .bind(event_id)
    .fetch_all(state.db.pool())
    .await?;

    Ok(Json(json!({ "success": true, "data": deliveries })))
}

pub async fn send_reminders(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
    Json(payload): Json<SendRemindersRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let event = assert_event_ownership(&state, event_id, org_id).await?;

    let custom_message = payload.custom_message.clone();
    let statuses = payload.statuses.unwrap_or_else(|| vec!["pending".to_string(), "partial".to_string(), "overdue".to_string()]);

    let recipients = sqlx::query_as::<_, ReminderRecipient>(
        r#"SELECT pt.id AS pledge_id, g.id AS guest_id, g.phone, g.email, g.contact_method, g.full_name, pt.pledged_amount, pt.amount_paid, pt.payment_deadline FROM pledge_tracker pt JOIN guests g ON g.id = pt.guest_id WHERE pt.event_id = $1 AND pt.payment_status = ANY($2) ORDER BY g.full_name ASC"#,
    )
    .bind(event_id)
    .bind(&statuses)
    .fetch_all(state.db.pool())
    .await?;

    let messaging = MessagingService::with_channels(state.channels.clone());
    let payment_instructions: Option<String> = sqlx::query_scalar(
        "SELECT payment_instructions FROM events WHERE id = $1",
    )
    .bind(event_id)
    .fetch_optional(state.db.pool())
    .await?
    .flatten();
    let mut sent = 0_i64;
    let mut failed = 0_i64;

    for recipient in recipients {
        let outstanding = (recipient.pledged_amount - recipient.amount_paid).max(0);
        let deadline_text = recipient
            .payment_deadline
            .map(|d| d.format("%d/%m/%Y").to_string())
            .unwrap_or_default();
        let vars = json!({
            "guest_name": recipient.full_name,
            "event_title": event.title,
            "pledge_deadline": deadline_text,
            "payment_instructions": payment_instructions.clone().unwrap_or_default(),
            "pledged_amount": format!("TZS {}", recipient.pledged_amount),
            "amount_remaining": format!("TZS {}", outstanding),
            "organization_name": "RoyalEntry",
        });
        let default_message = match recipient.payment_deadline {
            Some(deadline) => format!("Hello {}, this is a RoyalEntry michango reminder. Outstanding amount: TZS {}. Payment deadline: {}.", recipient.full_name, outstanding, deadline),
            None => format!("Hello {}, this is a RoyalEntry michango reminder. Outstanding amount: TZS {}.", recipient.full_name, outstanding),
        };
        // Priority: operator-entered text → saved `pledge_reminder` SMS template
        // → built-in text. All Swahili templates can use the variables above.
        let mut message = custom_message
            .as_deref()
            .and_then(|body| crate::services::templates::render_sms_body(body, &vars));
        if message.is_none() {
            message = crate::services::templates::render_sms_template(
                state.db.pool(), org_id, "pledge_reminder", &vars,
            )
            .await;
        }
        let message = message.unwrap_or(default_message);
        let channel = match recipient.contact_method.as_str() {
            "sms" => "sms",
            "email" => "email",
            _ => "whatsapp",
        };

        // Email reminders attach the pledge card; SMS/WhatsApp are text only.
        let attempts = if channel == "email" {
            let Some(email) = recipient.email.as_deref().filter(|e| !e.trim().is_empty()) else {
                failed += 1;
                continue;
            };
            let subject = format!("Pledge Payment Reminder — TZS {} outstanding", outstanding);
            let html = crate::services::TemplateService::new(state.clone())
                .render_template(
                    "pledge_reminder",
                    json!({
                        "guest_name": recipient.full_name,
                        "event_title": event.title,
                        "pledged_amount": format!("TZS {}", recipient.pledged_amount),
                        "amount_paid": format!("TZS {}", recipient.amount_paid),
                        "amount_remaining": format!("TZS {}", outstanding),
                        "payment_deadline": recipient.payment_deadline.map(|d| d.to_string()).unwrap_or_default(),
                        "pay_link": format!(
                            "{}/i/{}",
                            state.config.app.frontend_url.trim_end_matches('/'),
                            sqlx::query_scalar::<_, String>(
                                "SELECT short_link FROM invitations WHERE guest_id = $1"
                            )
                            .bind(recipient.guest_id)
                            .fetch_optional(state.db.pool())
                            .await
                            .ok()
                            .flatten()
                            .unwrap_or_default()
                        ),
                    }),
                )
                .await
                .unwrap_or_else(|_| {
                    format!(
                        "<p>Dear {}, your outstanding pledge is TZS {}. Please settle it soon.</p>",
                        recipient.full_name, outstanding
                    )
                });
            let card_png = crate::cards::handlers::render_guest_card(
                &state,
                org_id,
                event_id,
                recipient.guest_id,
                None,
            )
            .await
            .ok();
            let receipt = state
                .channels
                .email_card(email, &subject, &html, card_png.as_deref())
                .await;
            vec![match receipt {
                Ok(r) => crate::services::messaging::DeliveryAttempt {
                    channel: "email".to_string(),
                    success: r.success,
                    provider_message_id: r.provider_id,
                    error_message: r.error,
                },
                Err(e) => crate::services::messaging::DeliveryAttempt {
                    channel: "email".to_string(),
                    success: false,
                    provider_message_id: None,
                    error_message: Some(e.to_string()),
                },
            }]
        } else {
            messaging.send(channel, &recipient.phone, &message).await?
        };
        let success = attempts.iter().any(|attempt| attempt.success);

        for attempt in attempts {
            sqlx::query(
                r#"INSERT INTO reminder_deliveries (id, event_id, pledge_id, guest_id, channel, status, provider_message_id, error_message, message, delivered_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())"#,
            )
            .bind(Uuid::new_v4())
            .bind(event_id)
            .bind(recipient.pledge_id)
            .bind(recipient.guest_id)
            .bind(&attempt.channel)
            .bind(if attempt.success { "sent" } else { "failed" })
            .bind(attempt.provider_message_id)
            .bind(attempt.error_message)
            .bind(&message)
            .execute(state.db.pool())
            .await?;
        }

        if success {
            sent += 1;
            sqlx::query(
                r#"UPDATE pledge_tracker SET reminder_count = reminder_count + 1, last_reminder_sent_at = NOW(), updated_at = NOW() WHERE id = $1"#,
            )
            .bind(recipient.pledge_id)
            .execute(state.db.pool())
            .await?;
        } else {
            failed += 1;
        }
    }

    let message = custom_message.unwrap_or_else(|| "Michango reminders processed".to_string());
    Ok(Json(json!({ "success": true, "data": { "sent": sent, "failed": failed, "message": message } })))
}

#[derive(Debug, serde::Deserialize)]
pub struct BulkPledgeItem {
    pub guest_id: Uuid,
    pub pledged_amount: i64,
    pub payment_deadline: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, serde::Deserialize)]
pub struct BulkPledgeRequest {
    pub pledges: Vec<BulkPledgeItem>,
}

/// POST /events/{eid}/michango/bulk — add pledges for several selected guests
/// in one request. Existing pledges are skipped rather than overwritten.
pub async fn create_pledges_bulk(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
    Json(payload): Json<BulkPledgeRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    assert_event_ownership(&state, event_id, org_id).await?;
    if payload.pledges.is_empty() {
        return Err(AppError::ValidationError("No pledges supplied".to_string()));
    }

    let mut created = 0;
    let mut skipped = 0;
    let mut errors = Vec::new();
    for item in &payload.pledges {
        if item.pledged_amount <= 0 {
            errors.push(format!("{}: invalid amount", item.guest_id));
            continue;
        }
        if !guest_belongs_to_event(&state, event_id, item.guest_id).await? {
            errors.push(format!("{}: guest not in event", item.guest_id));
            continue;
        }
        let existing: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM pledge_tracker WHERE event_id = $1 AND guest_id = $2",
        )
        .bind(event_id)
        .bind(item.guest_id)
        .fetch_one(state.db.pool())
        .await?;
        if existing > 0 {
            skipped += 1;
            continue;
        }
        let deadline = item.payment_deadline.as_deref()
            .map(|v| NaiveDate::parse_from_str(v, "%Y-%m-%d"))
            .transpose()
            .map_err(|_| AppError::ValidationError("Invalid payment_deadline format".to_string()))?;
        let status = resolve_status(item.pledged_amount, 0, deadline);
        sqlx::query(
            r#"
            INSERT INTO pledge_tracker
                (id, event_id, guest_id, pledged_amount, amount_paid, payment_status,
                 payment_deadline, notes, created_at, updated_at)
            VALUES ($1, $2, $3, $4, 0, $5, $6, $7, NOW(), NOW())
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(event_id)
        .bind(item.guest_id)
        .bind(item.pledged_amount)
        .bind(&status)
        .bind(deadline)
        .bind(item.notes.as_deref())
        .execute(state.db.pool())
        .await?;
        created += 1;
    }

    Ok(Json(json!({
        "success": true,
        "data": { "created": created, "skipped": skipped, "errors": errors }
    })))
}

#[derive(Debug, serde::Deserialize)]
pub struct BulkPaymentItem {
    pub pledge_id: Uuid,
    pub amount_paid: i64,
    pub payment_method: Option<String>,
    pub payment_reference: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, serde::Deserialize)]
pub struct BulkPaymentRequest {
    pub payments: Vec<BulkPaymentItem>,
}

/// POST /events/{eid}/michango/payments/bulk — record several guests' pledges
/// in one request. Each row is validated independently so one bad amount does
/// not block the rest; the response reports per-row results.
pub async fn record_payments_bulk(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
    Json(payload): Json<BulkPaymentRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let event = assert_event_ownership(&state, event_id, org_id).await?;
    if payload.payments.is_empty() {
        return Err(AppError::ValidationError("No payments supplied".to_string()));
    }

    let batch_id = Uuid::new_v4();
    let mut recorded = 0usize;
    let mut failed = 0usize;
    let mut results = Vec::new();

    for (index, item) in payload.payments.iter().enumerate() {
        let mut fail = |message: String| {
            results.push(json!({"index": index, "pledge_id": item.pledge_id, "success": false, "message": message}));
            failed += 1;
        };
        if item.amount_paid <= 0 {
            fail("Amount must be greater than zero".to_string());
            continue;
        }
        let row = match sqlx::query(
            r#"SELECT pt.pledged_amount, pt.amount_paid, pt.payment_deadline, g.id AS guest_id, g.full_name AS guest_name
               FROM pledge_tracker pt JOIN guests g ON g.id = pt.guest_id
               WHERE pt.id = $1 AND pt.event_id = $2"#,
        )
        .bind(item.pledge_id)
        .bind(event_id)
        .fetch_optional(state.db.pool())
        .await
        {
            Ok(Some(r)) => r,
            Ok(None) => { fail("Pledge not found".to_string()); continue; }
            Err(e) => { fail(format!("Database error: {}", e)); continue; }
        };
        let pledged: i64 = row.try_get("pledged_amount").unwrap_or(0);
        let paid: i64 = row.try_get("amount_paid").unwrap_or(0);
        let deadline: Option<NaiveDate> = row.try_get("payment_deadline").ok();
        let guest_name: String = row.try_get("guest_name").unwrap_or_else(|_| "Guest".to_string());
        let guest_id: Uuid = row.try_get("guest_id").unwrap_or_default();
        let remaining = (pledged - paid).max(0);
        if item.amount_paid > remaining {
            fail(format!("Exceeds remaining TZS {}", remaining));
            continue;
        }
        let new_paid = paid + item.amount_paid;
        let status = resolve_status(pledged, new_paid, deadline);
        let method = item.payment_method.clone().unwrap_or_else(|| "manual".to_string());
        let notes = item.notes.clone().unwrap_or_else(|| {
            match item.payment_reference.as_deref() {
                Some(reference) if !reference.is_empty() => format!("Payment via {} ({})", method, reference),
                _ => format!("Payment via {}", method),
            }
        });
        match sqlx::query(
            r#"UPDATE pledge_tracker SET amount_paid=$3, payment_status=$4,
                   notes = CASE WHEN notes IS NULL OR notes='' THEN $5 ELSE notes || E'\n' || $5 END,
                   updated_at=NOW() WHERE id=$1 AND event_id=$2"#,
        )
        .bind(item.pledge_id).bind(event_id).bind(new_paid).bind(&status).bind(&notes)
        .execute(state.db.pool()).await
        {
            Ok(_) => {
                recorded += 1;
                let _ = sqlx::query(
                    r#"INSERT INTO pledge_payments
                           (id, event_id, pledge_id, guest_id, amount_tsh, payment_method, payment_reference, notes, recorded_by, batch_id)
                       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)"#,
                )
                .bind(Uuid::new_v4()).bind(event_id).bind(item.pledge_id).bind(guest_id)
                .bind(item.amount_paid).bind(&method).bind(item.payment_reference.as_deref())
                .bind(item.notes.as_deref())
                .bind(Some(Uuid::parse_str(&claims.sub).unwrap_or_default()))
                .bind(batch_id)
                .execute(state.db.pool()).await;
                results.push(json!({
                    "index": index, "pledge_id": item.pledge_id, "success": true,
                    "guest_name": guest_name, "amount_paid": item.amount_paid,
                    "new_amount_paid": new_paid, "remaining": (pledged - new_paid).max(0),
                    "status": status,
                }));
                let _ = crate::services::NotificationService::create_org(
                    state.db.pool(), org_id, "payment.received", "Pledge payment received",
                    Some(&format!("TZS {} received from {}", item.amount_paid, guest_name)),
                    Some(&format!("/events/{event_id}")),
                    Some(json!({"event_id": event_id, "amount_tsh": item.amount_paid, "status": status})),
                ).await;
            }
            Err(e) => fail(format!("Database error: {}", e)),
        }
    }

    Ok(Json(json!({
        "success": true,
        "data": { "total": payload.payments.len(), "recorded": recorded, "failed": failed, "results": results }
    })))
}

/// GET /events/{eid}/michango/payments — individual payment history, including
/// bulk batches, newest first.
pub async fn list_pledge_payments(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    assert_event_ownership(&state, event_id, org_id).await?;
    let rows = sqlx::query(
        r#"SELECT pp.id, pp.pledge_id, pp.guest_id, g.full_name AS guest_name,
                  pp.amount_tsh, pp.payment_method, pp.payment_reference, pp.notes,
                  pp.batch_id, pp.created_at, u.full_name AS recorded_by_name
           FROM pledge_payments pp
           JOIN guests g ON g.id = pp.guest_id
           LEFT JOIN users u ON u.id = pp.recorded_by
           WHERE pp.event_id = $1
           ORDER BY pp.created_at DESC
           LIMIT 300"#,
    )
    .bind(event_id)
    .fetch_all(state.db.pool())
    .await?;
    let items: Vec<serde_json::Value> = rows.into_iter().map(|r| serde_json::json!({
        "id": r.try_get::<Uuid, _>("id").unwrap_or_default(),
        "pledge_id": r.try_get::<Uuid, _>("pledge_id").unwrap_or_default(),
        "guest_id": r.try_get::<Uuid, _>("guest_id").unwrap_or_default(),
        "guest_name": r.try_get::<String, _>("guest_name").unwrap_or_default(),
        "amount_tsh": r.try_get::<i64, _>("amount_tsh").unwrap_or(0),
        "payment_method": r.try_get::<String, _>("payment_method").unwrap_or_default(),
        "payment_reference": r.try_get::<Option<String>, _>("payment_reference").ok().flatten(),
        "notes": r.try_get::<Option<String>, _>("notes").ok().flatten(),
        "batch_id": r.try_get::<Option<Uuid>, _>("batch_id").ok().flatten(),
        "recorded_by_name": r.try_get::<Option<String>, _>("recorded_by_name").ok().flatten(),
        "created_at": r.try_get::<chrono::DateTime<chrono::Utc>, _>("created_at").ok(),
    })).collect();
    Ok(Json(json!({ "success": true, "data": items })))
}
