// ==============================================================================
// FILE: crates/cloud/src/handlers/card_issuing.rs
// ==============================================================================
// Per-guest card issuing (removes the all-or-nothing block), family approvals
// for partly-paid guests, and the public invitation page (/i/<token>) which
// shows a QR-free invitation card that is safe to forward.
// ==============================================================================
use axum::{
    extract::{Path, State},
    response::IntoResponse,
    Extension, Json,
};
use base64::Engine as _;
use chrono::{DateTime, Utc};
use serde_json::json;
use sqlx::Row;
use std::sync::Arc;
use uuid::Uuid;
use crate::{
    error::{AppError, AppResult},
    models::user::Claims,
    AppState,
};

/// Shared eligibility check used by card issuing and by the gate scanner so
/// the two paths can never disagree about whether a card is active.
pub async fn is_eligible_for_card(
    pool: &sqlx::PgPool,
    event: &crate::models::event::Event,
    guest_id: Uuid,
) -> AppResult<bool> {
    let (pledged, paid): (i64, i64) = sqlx::query(
        "SELECT COALESCE(pledged_amount, 0), COALESCE(amount_paid, 0) FROM pledge_tracker WHERE event_id = $1 AND guest_id = $2",
    )
    .bind(event.id)
    .bind(guest_id)
    .fetch_optional(pool)
    .await?
    .map(|r| (r.get(0), r.get(1)))
    .unwrap_or((0, 0));

    let approved: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM card_approvals WHERE event_id = $1 AND guest_id = $2 AND withdrawn_at IS NULL)",
    )
    .bind(event.id)
    .bind(guest_id)
    .fetch_one(pool)
    .await?;

    let paid_in_full = pledged == 0 || paid >= pledged;
    let meets_min_percent = pledged > 0 && paid * 100 >= pledged * i64::from(event.min_percent.max(0));
    Ok(match event.checkin_policy.as_str() {
        "full_payment" => paid_in_full,
        "min_percent" => meets_min_percent,
        _ => paid_in_full || approved, // family_approval (default)
    })
}

/// POST /api/v1/events/{eid}/guests/{gid}/issue-card
/// Issue the check-in card for one guest according to the event's policy.
pub async fn issue_card(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path((event_id, guest_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let user_id = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;
    let event = crate::repository::event_repository::EventRepository::get_by_id(state.db.pool(), event_id)
        .await?
        .ok_or(AppError::EventNotFound)?;
    if event.organization_id != org_id {
        return Err(AppError::Forbidden);
    }

    let guest_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM guests WHERE id = $1 AND event_id = $2)",
    )
    .bind(guest_id)
    .bind(event_id)
    .fetch_one(state.db.pool())
    .await?;
    if !guest_exists {
        return Err(AppError::GuestNotFound);
    }

    if !is_eligible_for_card(state.db.pool(), &event, guest_id).await? {
        return Err(AppError::BadRequest(
            "Card not available yet — the pledge is not complete and no family approval exists".to_string(),
        ));
    }

    sqlx::query(
        "UPDATE guests SET card_issued_at = COALESCE(card_issued_at, NOW()), updated_at = NOW() WHERE id = $1",
    )
    .bind(guest_id)
    .execute(state.db.pool())
    .await?;

    let invitation = crate::handlers::invitations::ensure_invitation(state.db.pool(), guest_id).await?;
    let link = format!(
        "{}/g/{}",
        state.config.app.frontend_url.trim_end_matches('/'),
        invitation.short_link
    );
    let token = crate::models::invitation::generate_human_friendly_code(&invitation.id);
    let qr_url = format!(
        "{}/api/v1/public/invitations/{}/qr",
        state.config.app.frontend_url.trim_end_matches('/'),
        invitation.short_link
    );
    tracing::info!(event_id = %event_id, guest_id = %guest_id, user_id = %user_id, "Check-in card issued");
    Ok(Json(json!({
        "success": true,
        "message": "Check-in card issued",
        "data": {
            "guest_id": guest_id,
            "check_in_link": link,
            "entry_code": token,
            "qr_url": qr_url,
            "short_link": invitation.short_link,
        }
    })))
}

/// POST /api/v1/events/{eid}/guests/{gid}/approve-card
/// Family approval for a partly-paid guest; issues the card immediately.
pub async fn approve_card(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path((event_id, guest_id)): Path<(Uuid, Uuid)>,
    Json(payload): Json<ApproveCardRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let user_id = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;
    let event = crate::repository::event_repository::EventRepository::get_by_id(state.db.pool(), event_id)
        .await?
        .ok_or(AppError::EventNotFound)?;
    if event.organization_id != org_id {
        return Err(AppError::Forbidden);
    }

    let (pledged, paid): (i64, i64) = sqlx::query(
        "SELECT COALESCE(pledged_amount, 0), COALESCE(amount_paid, 0) FROM pledge_tracker WHERE event_id = $1 AND guest_id = $2",
    )
    .bind(event_id)
    .bind(guest_id)
    .fetch_optional(state.db.pool())
    .await?
    .map(|r| (r.get(0), r.get(1)))
    .unwrap_or((0, 0));
    let balance = (pledged - paid).max(0);

    sqlx::query(
        r#"
        INSERT INTO card_approvals (id, event_id, guest_id, approved_by, approved_at, balance_at_approval, note)
        VALUES ($1, $2, $3, $4, NOW(), $5, $6)
        ON CONFLICT (event_id, guest_id) DO UPDATE SET
            approved_by = EXCLUDED.approved_by,
            approved_at = NOW(),
            balance_at_approval = EXCLUDED.balance_at_approval,
            note = EXCLUDED.note,
            withdrawn_at = NULL
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(event_id)
    .bind(guest_id)
    .bind(user_id)
    .bind(balance)
    .bind(&payload.note)
    .execute(state.db.pool())
    .await?;

    sqlx::query(
        "UPDATE guests SET card_issued_at = COALESCE(card_issued_at, NOW()), updated_at = NOW() WHERE id = $1",
    )
    .bind(guest_id)
    .execute(state.db.pool())
    .await?;

    let _ = crate::services::NotificationService::create_org(
        state.db.pool(),
        org_id,
        "card.approved",
        "Card approved",
        Some(&format!("Guest card approved with balance TZS {}", balance)),
        Some(&format!("/events/{event_id}")),
        Some(json!({"event_id": event_id, "guest_id": guest_id, "balance": balance})),
    )
    .await;

    Ok(Json(json!({ "success": true, "balance": balance })))
}

#[derive(Debug, serde::Deserialize)]
pub struct ApproveCardRequest {
    pub note: Option<String>,
}

/// POST /api/v1/events/{eid}/guests/{gid}/withdraw-approval
pub async fn withdraw_approval(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path((event_id, guest_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let event = crate::repository::event_repository::EventRepository::get_by_id(state.db.pool(), event_id)
        .await?
        .ok_or(AppError::EventNotFound)?;
    if event.organization_id != org_id {
        return Err(AppError::Forbidden);
    }
    sqlx::query(
        "UPDATE card_approvals SET withdrawn_at = NOW() WHERE event_id = $1 AND guest_id = $2 AND withdrawn_at IS NULL",
    )
    .bind(event_id)
    .bind(guest_id)
    .execute(state.db.pool())
    .await?;
    sqlx::query(
        "UPDATE guests SET card_issued_at = NULL, updated_at = NOW() WHERE id = $1",
    )
    .bind(guest_id)
    .execute(state.db.pool())
    .await?;
    Ok(Json(json!({ "success": true, "message": "Approval withdrawn" })))
}

/// GET /api/v1/public/invitations/{token}/card — QR-free invitation card data.
pub async fn public_invitation_card(
    State(state): State<Arc<AppState>>,
    Path(token): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let row = sqlx::query(
        r#"
        SELECT e.id AS event_id, e.title, e.event_date, e.event_time, e.venue_name,
               e.venue_address, e.parking_instructions, e.payment_instructions,
               e.min_pledge_per_person, e.min_pledge_plus_one, e.card_template_id,
               g.id AS guest_id, g.full_name, g.guest_category, g.party_size,
               i.id AS invitation_id, i.short_link
        FROM invitations i
        JOIN guests g ON g.id = i.guest_id
        JOIN events e ON e.id = g.event_id
        WHERE i.short_link = $1
        "#,
    )
    .bind(&token)
    .fetch_optional(state.db.pool())
    .await?
    .ok_or(AppError::InvitationNotFound)?;

    let event_id: Uuid = row.try_get("event_id")?;
    let parking_variants: Vec<serde_json::Value> = sqlx::query(
        "SELECT class_name, instructions FROM event_parking_variants WHERE event_id = $1 ORDER BY class_name",
    )
    .bind(event_id)
    .fetch_all(state.db.pool())
    .await?
    .into_iter()
    .map(|v| json!({
        "class_name": v.try_get::<String, _>("class_name").unwrap_or_default(),
        "instructions": v.try_get::<String, _>("instructions").unwrap_or_default(),
    }))
    .collect();
    let template_id: Option<Uuid> = row.try_get("card_template_id").ok();
    let mut template: Option<serde_json::Value> = None;
    if let Some(id) = template_id {
        template = sqlx::query_as::<_, crate::cards::model::CardTemplate>(
            "SELECT id, org_id, name, description, theme_config, background_file_id, preview_image_url, is_active, is_global, created_at, updated_at FROM card_templates WHERE id = $1 AND is_active = TRUE",
        )
        .bind(id)
        .fetch_optional(state.db.pool())
        .await?
        .map(|t| serde_json::to_value(t).unwrap_or(json!({})));
    }

    Ok(Json(json!({
        "success": true,
        "data": {
            "event_id": event_id,
            "title": row.try_get::<String, _>("title")?,
            "event_date": row.try_get::<chrono::NaiveDate, _>("event_date")?.to_string(),
            "event_time": row.try_get::<Option<String>, _>("event_time").ok().flatten(),
            "venue": row.try_get::<Option<String>, _>("venue_name").ok().flatten(),
            "venue_address": row.try_get::<Option<String>, _>("venue_address").ok().flatten(),
            "parking_instructions": row.try_get::<Option<String>, _>("parking_instructions").ok().flatten(),
            "payment_instructions": row.try_get::<Option<String>, _>("payment_instructions").ok().flatten(),
            "min_pledge_per_person": row.try_get::<Option<i64>, _>("min_pledge_per_person").ok().flatten(),
            "min_pledge_plus_one": row.try_get::<Option<i64>, _>("min_pledge_plus_one").ok().flatten(),
            "guest_name": row.try_get::<String, _>("full_name")?,
            "guest_category": row.try_get::<Option<String>, _>("guest_category").ok().flatten(),
            "party_size": row.try_get::<i32, _>("party_size").unwrap_or(1),
            "parking_variants": parking_variants,
            "template": template,
        }
    })))
}

/// Send the actual entry credential (check-in link + token) to a guest whose
/// pass has been issued. This is deliberately separate from invitations: an
/// invitation carries no entry rights.
pub async fn send_checkin_credentials(
    state: &Arc<AppState>,
    event: &crate::models::event::Event,
    guest_id: Uuid,
    channel_override: Option<&str>,
    message_override: Option<&str>,
) -> AppResult<bool> {
    let guest = sqlx::query_as::<_, crate::models::guest::Guest>(
        "SELECT * FROM guests WHERE id = $1",
    )
    .bind(guest_id)
    .fetch_optional(state.db.pool())
    .await?
    .ok_or(AppError::GuestNotFound)?;

    let invitation = crate::handlers::invitations::ensure_invitation(state.db.pool(), guest_id).await?;
    let link = format!(
        "{}/g/{}",
        state.config.app.frontend_url.trim_end_matches('/'),
        invitation.short_link
    );
    let token = crate::models::invitation::generate_human_friendly_code(&invitation.id);
    let body = format!(
        "Dear {name},\n\nYour check-in card for {title} is ready.\n\nCheck-in card: {link}\nEntry code: {code}\n\nShow the QR code or quote the entry code at the gate. Do not forward this message.\n\nRoyalEntry",
        name = guest.full_name,
        title = event.title,
        link = link,
        code = token,
    );
    let qr_url = format!(
        "{}/api/v1/public/invitations/{}/qr",
        state.config.app.frontend_url.trim_end_matches('/'),
        invitation.short_link
    );

    // Feature phones cannot open WhatsApp or email: SMS only. Smartphones get
    // WhatsApp first, then email, then SMS as the last resort.
    let pdf_url = format!(
        "{}/api/v1/public/invitations/{}/card/pdf",
        state.config.app.frontend_url.trim_end_matches('/'),
        invitation.short_link
    );
    let vars = json!({
        "guest_name": guest.full_name,
        "event_title": event.title,
        "check_in_link": link,
        "entry_code": token,
        "qr_url": qr_url,
        "pdf_url": pdf_url,
    });
    let sms_body = crate::services::templates::render_sms_template(
        state.db.pool(), event.organization_id, "checkin_card", &vars,
    )
    .await
    .unwrap_or_else(|| format!(
        "{} — your check-in card for {} is ready. Open {} or quote code {}. Do not forward.",
        guest.full_name, event.title, link, token
    ));

    // Render the fully personalised card (template + guest data + QR) once,
    // then attach the SAME image to email and WhatsApp.
    let card_png = crate::cards::handlers::render_guest_card(
        &state,
        event.organization_id,
        event.id,
        guest_id,
        event.checkin_card_template_id.or(event.card_template_id),
    )
    .await
    .unwrap_or_else(|_| crate::qr::render::render_qr_png(&link).unwrap_or_default());

    let sms_body = message_override.unwrap_or(&sms_body).to_string();
    let subject = format!("Your check-in card — {}", event.title);
    let email = guest.email.as_deref().filter(|e| !e.trim().is_empty());
    let phone = guest.phone.trim();
    let feature_phone = guest.device_type == "feature_phone";
    let mut used_channel: Option<&str> = None;
    let mut recipient = String::new();
    let mut delivered = false;
    let mut used_body = sms_body.clone();

    let want_whatsapp = channel_override.map(|c| c == "whatsapp").unwrap_or(!feature_phone)
        && state.channels.is_whatsapp_ready();
    let want_email = channel_override.map(|c| c == "email").unwrap_or(true);
    let want_sms = channel_override.map(|c| c == "sms").unwrap_or(true);

    if want_whatsapp && !phone.is_empty() {
        let saved_whatsapp_body: Option<String> = sqlx::query_scalar(
            "SELECT setting_value #>> '{}' FROM system_settings WHERE setting_key = 'whatsapp_checkin_card_body'",
        )
        .fetch_optional(state.db.pool())
        .await
        .ok()
        .flatten();
        let whatsapp_body = saved_whatsapp_body
            .and_then(|t| {
                let mut hbs = handlebars::Handlebars::new();
                hbs.set_strict_mode(false);
                hbs.render_template(&t, &vars).ok()
            })
            .or_else(|| None)
            .unwrap_or_else(|| format!(
                "{}\n\nCheck-in card PDF: {}",
                sms_body,
                vars.get("pdf_url").and_then(|v| v.as_str()).unwrap_or("")
            ));
        let receipt = state.channels.whatsapp_card(phone, &card_png, &whatsapp_body).await;
        if receipt.as_ref().map(|r| r.success).unwrap_or(false) {
            used_body = whatsapp_body;
            delivered = true;
            used_channel = Some("whatsapp");
            recipient = phone.to_string();
        } else if let Err(e) = receipt {
            tracing::warn!(guest_id = %guest_id, error = %e, "WhatsApp check-in delivery failed, trying email");
        }
    }

    if !delivered && want_email {
        if let Some(to) = email {
            if state.channels.is_email_ready() {
                let html = crate::services::channels::html_wrap(&body.replace('\n', "<br>"));
                if state.channels.email_card(to, &subject, &html, Some(&card_png)).await
                    .map(|r| r.success).unwrap_or(false)
                {
                    let b64 = base64::Engine::encode(
                        &base64::engine::general_purpose::STANDARD,
                        &card_png,
                    );
                    used_body = format!("{html}<p><img src=\"data:image/png;base64,{b64}\" alt=\"Check-in QR\" style=\"width:180px;height:180px\" /></p>");
                    delivered = true;
                    used_channel = Some("email");
                    recipient = to.to_string();
                }
            }
        }
    }

    if !delivered && want_sms && !phone.is_empty() && state.channels.is_sms_ready() {
        let receipts = state.channels.sms(&[phone.to_string()], &sms_body).await;
        if receipts.as_ref().map(|rs| rs.iter().any(|r| r.success)).unwrap_or(false) {
            delivered = true;
            used_channel = Some("sms");
            recipient = phone.to_string();
        }
    }

    if let Some(channel) = used_channel {
        state.channels.record_preview(
            event.id, guest_id, channel, &recipient, Some(&subject),
            &used_body, Some(&qr_url), Some(&token), None,
        ).await;
    }

    Ok(delivered)
}

/// POST /events/{eid}/guests/{gid}/send-checkin — issue (if eligible) and send
/// the check-in card/token to one guest via WhatsApp → Email → SMS.
pub async fn send_checkin_to_guest(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path((event_id, guest_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let event = crate::repository::event_repository::EventRepository::get_by_id(state.db.pool(), event_id)
        .await?
        .ok_or(AppError::EventNotFound)?;
    if event.organization_id != org_id {
        return Err(AppError::Forbidden);
    }
    let exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM guests WHERE id = $1 AND event_id = $2)",
    )
    .bind(guest_id)
    .bind(event_id)
    .fetch_one(state.db.pool())
    .await?;
    if !exists {
        return Err(AppError::GuestNotFound);
    }

    let issued: Option<DateTime<Utc>> = sqlx::query_scalar(
        "SELECT card_issued_at FROM guests WHERE id = $1",
    )
    .bind(guest_id)
    .fetch_one(state.db.pool())
    .await?;
    if issued.is_none() {
        if !is_eligible_for_card(state.db.pool(), &event, guest_id).await? {
            return Err(AppError::BadRequest(
                "Check-in card is not available yet — complete the pledge or ask the family to approve it."
                    .to_string(),
            ));
        }
        sqlx::query("UPDATE guests SET card_issued_at = NOW(), updated_at = NOW() WHERE id = $1")
            .bind(guest_id)
            .execute(state.db.pool())
            .await?;
    }

    let delivered = send_checkin_credentials(&state, &event, guest_id, None, None).await?;
    Ok(Json(json!({
        "success": true,
        "data": {
            "guest_id": guest_id,
            "delivered": delivered,
            "message": if delivered { "Check-in details sent" } else { "Card issued, but no channel could deliver it" }
        }
    })))
}

#[derive(Debug, serde::Deserialize)]
pub struct BulkSendCheckinRequest {
    pub guest_ids: Vec<Uuid>,
}

/// POST /events/{eid}/guests/send-checkin — bulk delivery for selected guests.
pub async fn send_checkin_bulk(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
    Json(payload): Json<BulkSendCheckinRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let event = crate::repository::event_repository::EventRepository::get_by_id(state.db.pool(), event_id)
        .await?
        .ok_or(AppError::EventNotFound)?;
    if event.organization_id != org_id {
        return Err(AppError::Forbidden);
    }
    if payload.guest_ids.is_empty() {
        return Err(AppError::ValidationError("No guests selected".to_string()));
    }

    let mut sent = 0;
    let mut failed = 0;
    let mut errors = Vec::new();
    for guest_id in &payload.guest_ids {
        let eligible: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM guests WHERE id = $1 AND event_id = $2)",
        )
        .bind(guest_id)
        .bind(event_id)
        .fetch_one(state.db.pool())
        .await?;
        if !eligible {
            failed += 1;
            continue;
        }
        let issued: Option<DateTime<Utc>> = sqlx::query_scalar(
            "SELECT card_issued_at FROM guests WHERE id = $1",
        )
        .bind(guest_id)
        .fetch_one(state.db.pool())
        .await?;
        if issued.is_none() {
            if !is_eligible_for_card(state.db.pool(), &event, *guest_id).await? {
                failed += 1;
                errors.push(format!("{}: card not available yet", guest_id));
                continue;
            }
            sqlx::query("UPDATE guests SET card_issued_at = NOW(), updated_at = NOW() WHERE id = $1")
                .bind(guest_id)
                .execute(state.db.pool())
                .await?;
        }
        match send_checkin_credentials(&state, &event, *guest_id, None, None).await {
            Ok(true) => sent += 1,
            Ok(false) => {
                failed += 1;
                errors.push(format!("{}: no channel delivered", guest_id));
            }
            Err(e) => {
                failed += 1;
                errors.push(format!("{}: {}", guest_id, e));
            }
        }
    }
    Ok(Json(json!({
        "success": true,
        "data": { "sent": sent, "failed": failed, "errors": errors }
    })))
}

/// GET /events/{eid}/guests/{gid}/card/pdf — printable check-in card PDF.
pub async fn guest_card_pdf(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path((event_id, guest_id)): Path<(Uuid, Uuid)>,
) -> AppResult<axum::response::Response> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let event = crate::repository::event_repository::EventRepository::get_by_id(state.db.pool(), event_id)
        .await?
        .ok_or(AppError::EventNotFound)?;
    if event.organization_id != org_id {
        return Err(AppError::Forbidden);
    }
    let invitation = crate::handlers::invitations::ensure_invitation(state.db.pool(), guest_id).await?;
    let png = match crate::cards::handlers::render_guest_card(
        &state, org_id, event_id, guest_id, event.checkin_card_template_id,
    ).await {
        Ok(bytes) => bytes,
        Err(_) => crate::qr::render::render_qr_png(&format!(
            "{}/g/{}",
            state.config.app.frontend_url.trim_end_matches('/'),
            invitation.short_link
        )).unwrap_or_default(),
    };
    let code = crate::models::invitation::generate_human_friendly_code(&invitation.id);
    let pdf = crate::services::pdf::PdfService::new(state.clone())
        .generate_checkin_card_pdf(event_id, guest_id, png, &code)
        .await?;
    Ok((
        [(
            axum::http::header::CONTENT_TYPE,
            "application/pdf".to_string(),
        )],
        pdf,
    ).into_response())
}

/// GET /public/invitations/{code}/card/pdf — public PDF for the guest's own
/// check-in card. Needed because WhatsApp/email recipients are not logged in.
pub async fn public_card_pdf(
    State(state): State<Arc<AppState>>,
    Path(code): Path<String>,
) -> AppResult<axum::response::Response> {
    let invitation = sqlx::query_as::<_, crate::models::invitation::Invitation>(
        "SELECT * FROM invitations WHERE short_link = $1",
    )
    .bind(&code)
    .fetch_optional(state.db.pool())
    .await?
    .ok_or(AppError::InvitationNotFound)?;
    let event_id: Uuid = sqlx::query_scalar(
        "SELECT event_id FROM guests WHERE id = $1",
    )
    .bind(invitation.guest_id)
    .fetch_one(state.db.pool())
    .await?;
    let org_id: Uuid = sqlx::query_scalar("SELECT organization_id FROM events WHERE id = $1")
        .bind(event_id)
        .fetch_one(state.db.pool())
        .await?;
    let png = match crate::cards::handlers::render_guest_card(
        &state, org_id, event_id, invitation.guest_id, None,
    ).await {
        Ok(bytes) => bytes,
        Err(_) => crate::qr::render::render_qr_png(&format!(
            "{}/g/{}",
            state.config.app.frontend_url.trim_end_matches('/'),
            invitation.short_link
        )).unwrap_or_default(),
    };
    let token = crate::models::invitation::generate_human_friendly_code(&invitation.id);
    let pdf = crate::services::pdf::PdfService::new(state.clone())
        .generate_checkin_card_pdf(event_id, invitation.guest_id, png, &token)
        .await?;
    Ok((
        [(
            axum::http::header::CONTENT_TYPE,
            "application/pdf".to_string(),
        )],
        pdf,
    ).into_response())
}

#[derive(Debug, serde::Deserialize)]
pub struct CreateCardBatchRequest {
    pub guest_ids: Vec<Uuid>,
    pub channel: Option<String>,
    pub message: Option<String>,
}

/// POST /events/{eid}/card-batches — send check-in cards to a chosen set of
/// guests and keep a per-recipient delivery report for the Messages tab.
pub async fn create_card_batch(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
    Json(payload): Json<CreateCardBatchRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let actor_id = Uuid::parse_str(&claims.sub).map_err(|_| AppError::InvalidToken)?;
    let event = crate::repository::event_repository::EventRepository::get_by_id(state.db.pool(), event_id)
        .await?.ok_or(AppError::EventNotFound)?;
    if event.organization_id != org_id { return Err(AppError::Forbidden); }
    if payload.guest_ids.is_empty() {
        return Err(AppError::ValidationError("Select at least one guest".to_string()));
    }
    let channel = payload.channel.clone().unwrap_or_else(|| "auto".to_string());
    let batch_id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO card_send_batches (id, event_id, created_by, channel, message, status) VALUES ($1,$2,$3,$4,$5,'sending')",
    )
    .bind(batch_id).bind(event_id).bind(actor_id).bind(&channel).bind(payload.message.as_deref())
    .execute(state.db.pool()).await?;

    let mut sent = 0; let mut failed = 0;
    for guest_id in &payload.guest_ids {
        let belongs: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM guests WHERE id=$1 AND event_id=$2)")
            .bind(guest_id).bind(event_id).fetch_one(state.db.pool()).await?;
        if !belongs {
            sqlx::query("INSERT INTO card_send_items (id,batch_id,guest_id,status,error) VALUES ($1,$2,$3,'failed','Guest not in event')")
                .bind(Uuid::new_v4()).bind(batch_id).bind(guest_id).execute(state.db.pool()).await?;
            failed += 1; continue;
        }
        let issued: Option<DateTime<Utc>> = sqlx::query_scalar("SELECT card_issued_at FROM guests WHERE id=$1")
            .bind(guest_id).fetch_one(state.db.pool()).await?;
        if issued.is_none() {
            if !is_eligible_for_card(state.db.pool(), &event, *guest_id).await? {
                sqlx::query("INSERT INTO card_send_items (id,batch_id,guest_id,status,error) VALUES ($1,$2,$3,'failed','Card not available yet')")
                    .bind(Uuid::new_v4()).bind(batch_id).bind(guest_id).execute(state.db.pool()).await?;
                failed += 1; continue;
            }
            sqlx::query("UPDATE guests SET card_issued_at=NOW(), updated_at=NOW() WHERE id=$1")
                .bind(guest_id).execute(state.db.pool()).await?;
        }
        let override_channel = if channel == "auto" { None } else { Some(channel.as_str()) };
        match send_checkin_credentials(&state, &event, *guest_id, override_channel, payload.message.as_deref()).await {
            Ok(true) => {
                sqlx::query("INSERT INTO card_send_items (id,batch_id,guest_id,status,channel,sent_at) VALUES ($1,$2,$3,'sent',$4,NOW())")
                    .bind(Uuid::new_v4()).bind(batch_id).bind(guest_id).bind(&channel)
                    .execute(state.db.pool()).await?;
                sent += 1;
            }
            Ok(false) | Err(_) => {
                sqlx::query("INSERT INTO card_send_items (id,batch_id,guest_id,status,channel,error) VALUES ($1,$2,$3,'failed',$4,'No channel could deliver the card')")
                    .bind(Uuid::new_v4()).bind(batch_id).bind(guest_id).bind(&channel)
                    .execute(state.db.pool()).await?;
                failed += 1;
            }
        }
    }
    sqlx::query("UPDATE card_send_batches SET status='completed', updated_at=NOW() WHERE id=$1")
        .bind(batch_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "batch_id": batch_id, "sent": sent, "failed": failed } })))
}

/// GET /events/{eid}/card-batches — batches with per-guest delivery results.
pub async fn list_card_batches(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(event_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let owned: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM events WHERE id=$1 AND organization_id=$2)")
        .bind(event_id).bind(org_id).fetch_one(state.db.pool()).await?;
    if !owned { return Err(AppError::Forbidden); }
    let rows = sqlx::query(
        r#"SELECT b.id, b.channel, b.message, b.status, b.created_at,
                  g.full_name AS guest_name, i.guest_id, i.status AS item_status, i.error, i.sent_at
           FROM card_send_batches b
           LEFT JOIN card_send_items i ON i.batch_id = b.id
           LEFT JOIN guests g ON g.id = i.guest_id
           WHERE b.event_id = $1
           ORDER BY b.created_at DESC, i.created_at ASC
           LIMIT 500"#,
    )
    .bind(event_id).fetch_all(state.db.pool()).await?;
    let mut batches: Vec<serde_json::Value> = Vec::new();
    for row in rows {
        let batch_id: Uuid = row.try_get("id")?;
        let mut batch = batches.iter_mut().find(|b| b.get("id") == Some(&json!(batch_id)));
        if batch.is_none() {
            batches.push(json!({
                "id": batch_id,
                "channel": row.try_get::<String,_>("channel").unwrap_or_default(),
                "message": row.try_get::<Option<String>,_>("message").ok().flatten(),
                "status": row.try_get::<String,_>("status").unwrap_or_default(),
                "created_at": row.try_get::<Option<DateTime<Utc>>,_>("created_at").ok().flatten(),
                "items": [],
            }));
            batch = batches.last_mut();
        }
        if let Some(items) = batch.and_then(|b| b.get_mut("items")).and_then(|v| v.as_array_mut()) {
            if row.try_get::<Option<Uuid>,_>("guest_id").ok().flatten().is_some() {
                items.push(json!({
                    "guest_id": row.try_get::<Option<Uuid>,_>("guest_id").ok().flatten(),
                    "guest_name": row.try_get::<Option<String>,_>("guest_name").ok().flatten(),
                    "status": row.try_get::<Option<String>,_>("item_status").ok().flatten(),
                    "error": row.try_get::<Option<String>,_>("error").ok().flatten(),
                    "sent_at": row.try_get::<Option<DateTime<Utc>>,_>("sent_at").ok().flatten(),
                }));
            }
        }
    }
    Ok(Json(json!({ "success": true, "data": batches })))
}

/// POST /events/{eid}/card-batches/{id}/retry — retry failed items in a batch.
pub async fn retry_card_batch(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path((event_id, batch_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let event = crate::repository::event_repository::EventRepository::get_by_id(state.db.pool(), event_id)
        .await?.ok_or(AppError::EventNotFound)?;
    if event.organization_id != org_id { return Err(AppError::Forbidden); }
    let batch = sqlx::query("SELECT channel, message, status FROM card_send_batches WHERE id=$1 AND event_id=$2")
        .bind(batch_id).bind(event_id).fetch_optional(state.db.pool()).await?
        .ok_or(AppError::NotFound("Batch not found".to_string()))?;
    let channel: String = batch.try_get("channel").unwrap_or_default();
    let message: Option<String> = batch.try_get("message").ok();
    let guest_ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT guest_id FROM card_send_items WHERE batch_id=$1 AND status='failed'",
    ).bind(batch_id).fetch_all(state.db.pool()).await?;
    let mut retried = 0;
    let override_channel = if channel == "auto" { None } else { Some(channel.as_str()) };
    for guest_id in guest_ids {
        match send_checkin_credentials(&state, &event, guest_id, override_channel, message.as_deref()).await {
            Ok(true) => {
                sqlx::query("UPDATE card_send_items SET status='sent', error=NULL, sent_at=NOW() WHERE batch_id=$1 AND guest_id=$2 AND status='failed'")
                    .bind(batch_id).bind(guest_id).execute(state.db.pool()).await?;
                retried += 1;
            }
            _ => {}
        }
    }
    Ok(Json(json!({ "success": true, "data": { "retried": retried } })))
}

/// POST /events/{eid}/card-batches/{id}/cancel — cancel pending items.
pub async fn cancel_card_batch(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path((event_id, batch_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = Uuid::parse_str(&claims.org_id).map_err(|_| AppError::InvalidToken)?;
    let owned: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM events WHERE id=$1 AND organization_id=$2)")
        .bind(event_id).bind(org_id).fetch_one(state.db.pool()).await?;
    if !owned { return Err(AppError::Forbidden); }
    let result = sqlx::query(
        "UPDATE card_send_items SET status='cancelled' WHERE batch_id=$1 AND status='pending' AND batch_id IN (SELECT id FROM card_send_batches WHERE event_id=$2)",
    ).bind(batch_id).bind(event_id).execute(state.db.pool()).await?;
    sqlx::query("UPDATE card_send_batches SET status='cancelled', updated_at=NOW() WHERE id=$1 AND event_id=$2")
        .bind(batch_id).bind(event_id).execute(state.db.pool()).await?;
    Ok(Json(json!({ "success": true, "data": { "cancelled": result.rows_affected() } })))
}
