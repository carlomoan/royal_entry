# RoyalEntry

Multi-tenant SaaS event guest management platform (Rust/Axum backend + Next.js/React/TS frontend).

## Architecture (SaaS structure)

- **Platform scope** (`superadmin`, `platform_admin`, `system_admin`): cross-tenant
  SaaS operations — customers, subscriptions, invoices, tax/TRA, system settings,
  all-tenant reports/audit, feature catalogue. Endpoints under `/api/v1/platform/*`,
  `/api/v1/settings/system`, and reports/audit.
- **Account scope** (`account_admin`, `event_manager`, `event_accountant`,
  `secretary`, `scanner_attendant`, `viewer`): tenant-scoped. The backend
  auto-scopes to the caller's `organization_id` from the JWT; account users cannot
  pass `organization_id` (it is overridden).

RBAC source of truth: `backend/crates/cloud/src/utils/rbac.rs`. The frontend
mirrors it in `frontend-next/src/lib/roles.ts` — keep these in sync when changing
roles.

## Event modes

Events have an `event_mode` of `family` or `corporate`. Both share cards, check-in,
scanner and messaging. Corporate adds packages, bookings, passes, tables and
invoices. Additional presets are built on the same chain (Event → Admission →
Order → Pass → Validation → Attendance): `ticketing` (public sales, box office),
`registration` (forms + badges), `viewer` (remote access with device limits) and
`transport` (trips + seat inventory). The event detail page
(`frontend-next/src/pages/events/[id].tsx`) uses a Zenith-inspired grouped,
collapsible vertical workspace nav instead of an overflowing tab row, with a
conditional **Packages & Bookings** tab for corporate events and a Gate dashboard
link.

## Build & verify

Backend (Rust):
```bash
cd backend
cargo check          # type/compile check
cargo run            # apply migrations + serve on :3000 (loads ../.env)
```

Frontend (Next.js + Tailwind):
```bash
cd frontend-next
npm run build        # next build  (use this to verify)
npm run dev          # dev server on :3001 (proxies /api/* to backend :3000)
```

Deploy: `./deploy.sh` at the repo root (pull from GitHub → build → restart).

## Database

PostgreSQL. Migrations live in `backend/migrations/` and run automatically on
startup via sqlx (currently up to `0051`). Notable: `0006` (settings/audit),
`0025` (card template visibility), `0026` (invoice voided_at), `0027` (invoice
tax), `0028` (telegram_chat_id + email templates), `0029` (org_subscriptions
notes fix), `0030` (account security), `0031` (guest email verification),
`0032` (tax rate float), `0033` (checkin card template), `0034` (invitation/
pledge template), `0035` (event modes & card issuing), `0036` (arrival messages
& reminders), `0037` (corporate packages/bookings), `0038` (event open tables),
`0039` (booking invoices & parking variants), `0040` (sandbox message previews),
`0041` (pass security: controlled level, named passes, audit, gate labels),
`0042` (sandbox messages), `0043` (document templates), `0044` (pledge payments),
`0045` (event colours & card batches), `0046` (attendance reconciliation),
`0047` (unified orders/tickets), `0048` (gates/zones/registration/edge),
`0049` (viewer passes & transport), `0050` (feature catalogue),
`0051` (certificates). **sqlx migration versions must be unique** — a duplicate
version fails startup with `VersionMismatch(N)`.

`VersionMismatch(N)` also means the applied checksum in `_sqlx_migrations` no
longer matches the file. Commit `23fd632` swapped the 0032/0033 filenames to
match production; an older local DB can still have the reverse order. Repair
the **local ledger only** (both schema changes are already present, so swapping
the metadata is safe) — never rename the files back, or production will break.

## Key conventions

- Tailwind brand colors are `navy.*` and `gold.*` (see
  `frontend-next/tailwind.config.js`). `navy.950` MUST be defined — the sidebar
  gradient depends on it. The ONLY official logo is
  `frontend-next/assets/RoyalEntrylogoVector.svg` (served at
  `/RoyalEntrylogoVector.svg`); use the shared `BrandLogo` component everywhere
  a brand mark appears.
- API responses use `{ success, data, ... }` envelope; paginated endpoints add
  `{ pagination: { page, per_page, total, total_pages } }`.
- Frontend API client: `frontend-next/src/lib/api.ts` (axios, baseURL `/api/v1`).
  Pages in `frontend-next/src/pages/`; shared components in `frontend-next/src/components/`.
  The shared `DataTable` provides search, filters, sorting, bulk actions and
  pagination with a rows-per-page selector — do not add duplicate controls.
- Settings hub: `frontend-next/src/pages/platform/settings/index.tsx` — vertical
  tabs, each section a component in `frontend-next/src/components/settings/sections/`.
- Offline-first: `frontend-next/src/lib/offline.ts` (mutation queue) +
  `frontend-next/src/lib/cache.ts` (GET read cache) + `scannerOffline.ts`
  (offline scanning). Works in browser and the Tauri desktop app. Edge hub sync
  (`POST /events/{eid}/edge/sync`) is idempotent by `client_scan_id`.
- Outbound channels are configured in one place: `services/channels.rs`.
  Env values are the base layer; the Settings UI overrides them via
  `system_settings` (same keys, lowercase). SMS providers are **NextSMS and
  Unitxt only** (Beem removed; base URL `https://messaging-service.co.tz`);
  WhatsApp uses NextSMS named `personalisation` placeholders or Meta Cloud;
  email is Resend or SMTP; Telegram Bot API. See `backend/.env.example` and
  `backend/scripts/README-nextsms-whatsapp.md`. Sandbox flags are forced off in
  production.
- Secrets are write-only: `GET /settings/system` masks `sms_api_key`,
  `nextsms_api_token`, `unitxt_api_token`, `resend_api_key`, `smtp_password`,
  `whatsapp_access_token`, `tax_tra_api_key`, `tax_tra_secret_key`,
  `telegram_bot_token` as `********`. Never expose them via `NEXT_PUBLIC_*`.
- Security: rate-limited auth/OTP, account lockout after 5 failed logins, forced
  password change for the default admin, 2h access tokens, configurable idle
  timeout, M-Pesa callback idempotency, DB-backed `/health`, CORS allowlist.
- Feature entitlements: `feature_catalog` (`/platform/features`) is the source of
  truth for the ~57 features; platform admins assign/revoke them per service plan
  via the Packages page.
