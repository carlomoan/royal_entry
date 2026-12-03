# RoyalEntry — Implementation Todo List

> Cross-referenced with `FEATURE_STATUS.md` and `AGENTS.md` (updated 2026-12-03).
> Priority: P0 = Blocker, P1 = High, P2 = Medium, P3 = Low.
> Legend: ✅ done · ⚠️ partial · ❌ not started.

The original build plan proposed seven new backend modules. **All of them are now
implemented** (some under different names), so the old phase-by-phase build order
is obsolete. Section 1 records where each proposed module landed; section 2 is the
actual remaining work, aligned with `FEATURE_STATUS.md` §19.

---

## 1. Proposed architecture — where it landed

| Proposed module | Actual implementation | Status |
|---|---|---|
| `src/files/` | `backend/crates/cloud/src/files/` — `POST /files/upload`, local + S3 storage, `files` table | ✅ (real S3 signatures still pending — §2.3) |
| `src/cards/` | `cards/` — Card Studio, renderer, templates, field positions, colour pickers, real-data preview | ✅ |
| `src/qr/` | QR generation + public `/public/invitations/{code}/qr`; short-link entry codes instead of AES-GCM/Ed25519 tokens | ✅ (functional equivalent) |
| `src/templates/` | `templates/` — Handlebars rendering, `message_templates` CRUD, email templates | ✅ |
| `src/channels/` | `services/channels.rs` — one `ChannelConfig` with env base layer + Settings UI overlay | ✅ |
| `src/broadcast/` | `broadcast/` — dispatcher, worker, NextSMS batch send + single-send fallback, per-recipient placeholders | ✅ (worker wiring still pending — §2.4) |
| `src/logs/` | `message_logs` table + delivery logs page + message history | ✅ |

Supporting items from the original plan are also complete: the `files`,
`card_templates`, `message_templates` and `message_logs` migrations; env keys and
`config.rs`; the message-template editor, delivery-logs page and channel settings
UI. Migrations now run to **`0051`**.

> Note: the original plan named Africa's Talking / Beem as SMS providers. These
> were replaced by **NextSMS and UniTxt only** (base URL
> `https://messaging-service.co.tz`); WhatsApp uses NextSMS named
> `personalisation` placeholders or Meta Cloud. See `AGENTS.md`.

---

## 2. Remaining work

| # | Task | Status | Priority | Notes |
|---|------|--------|----------|-------|
| 2.1 | **Live channel credentials** | ⚠️ | 🔴 P0 | Set NextSMS/UniTxt, WhatsApp (NextSMS or Meta), Telegram and Resend/SMTP credentials in `backend/.env` or Settings UI. Sandbox flags are forced off in production. |
| 2.2 | **TRA e-invoice payload** | ⚠️ | 🟡 P1 | `TraService` submits best-effort; align the body with TRA's current e-invoice API spec. |
| 2.3 | **S3Storage SDK** | ⚠️ | 🟡 P1 | Replace the placeholder with real S3 signatures for production file storage. |
| 2.4 | **Broadcast dispatcher wiring** | ⚠️ | 🟡 P1 | Connect the scheduled/queued broadcast worker to the unified `Channels`. |
| 2.5 | **Plan limits enforcement** | ⚠️ | 🟡 P1 | Call `PlanLimits` from event/guest/broadcast creation (currently defined but unused). |
| 2.6 | **Seat map UI** | ❌ | 🟡 P1 | Full visual seat map; only `seat_number` + table reservations/suggestions exist today. |
| 2.7 | **Corporate invoice PDF** | ❌ | 🟢 P2 | PDF export for booking invoices (invoices are generated/viewable in-app). |
| 2.8 | **Swahili/English UI locale switcher** | ❌ | 🟢 P2 | Swahili message content exists; add a UI language toggle (gap vs d-kadi.com). |
| 2.9 | **Attendance CSV export** | ❌ | 🟢 P2 | Export the attendance report (verified vs reconciled) to CSV. |
| 2.10 | **Transport regulator requirements** | ❌ | 🟢 P2 | Confirm Tanzanian land transport regulator (LATRA) requirements before expanding the pilot. |

---

## 3. Deferred / not planned

Tracked in `FEATURE_STATUS.md` §16 as ❌: recurring events, waitlist, Stripe,
SSO/SAML/OIDC, custom domains, white-labeling, public REST API keys, OpenAPI /
Swagger, SendGrid/Mailgun and encryption at rest.

---

## 4. Verification commands

```bash
cd backend && cargo check && cargo build
cd frontend-next && npx tsc --noEmit && npm run build
```

Deploy with `./deploy.sh` at the repo root (pull → build → restart). Do not deploy
automatically; the user handles production deployment.
