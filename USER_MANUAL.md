# RoyalEntry — User Manual

RoyalEntry is a multi-tenant event guest-management platform. This manual covers
every user role, what each role can do, and step-by-step walkthroughs of the
main workflows.

- **Live site:** https://royalentry.foctek.co.tz
- **Sessions:** you are signed out automatically after a period of inactivity
  (default **2 minutes**). Platform admins can change this in **Settings → Global
  Variables** (`idle_timeout_minutes`); scanner attendants are exempt. After an
  idle logout you must sign in again to confirm your identity.

---

## 1. Roles at a glance

| Role | Scope | What they can do |
|---|---|---|
| **Super Admin** | Platform | Everything — manage all organizations, plans, users, templates, audit, impersonate any org |
| **Platform Admin** | Platform | Same as Super Admin (accounts, plans, users, templates, RBAC, audit, reports) |
| **System Admin** | Platform | Platform-level operations (settings, users, audit) |
| **Account Admin** | Own organization | Everything inside the org: events, guests, invitations, cards, michango, broadcast, payments, reports, team, settings |
| **Event Manager** | Own organization | Create/manage events, guests, invitations, cards, broadcast |
| **Event Accountant** | Own organization | View events; manage michango (pledges/payments) and payments |
| **Secretary** | Own organization | View events; manage guests and invitations; read broadcasts |
| **Scanner Attendant** | Own organization | Full-screen Gate Kiosk only — QR/SMS check-in at the door |
| **Viewer** | Own organization | Read-only: events and reports |

> Platform roles see the **Platform** menu (Accounts, Plans, Users, Card Templates,
> Message Templates, Audit, RBAC, Webhooks). Account roles see the **tenant** menus
> (Events, Guests, Cards, Michango, Broadcast, Scanner, Reports, Settings).
> The **Billing** menu item is only shown to users with the `payments:read`
> permission; unauthorized users see an access-denied card if they open the URL
> directly.

---

## 2. Signing in

1. Open https://royalentry.foctek.co.tz and click **Sign in**.
2. Enter your **username/email** and **password**.
3. You land on the **Dashboard**. Scanner Attendants land on their **My Events**
   page (no sidebar) — see §5.

If you see *"Your session expired due to inactivity"*, simply sign in again —
this is the automatic idle-logout protecting your account.

If you're asked to **change your password** right after signing in, that's the
forced password change for accounts created with a default password — set a new
one before you can continue.

---

## 3. Platform roles (Super Admin, Platform Admin, System Admin)

### 3.1 Accounts (organizations)
1. Open **Platform → Accounts**.
2. **New organization** — name, admin email, contact/billing email, and either
   create a new admin account, assign an existing user, or skip.
   - **Auto-approve** skips the pending-review step.
3. **Pending Review** list — **Approve**, **Reject**, or open **Review & Assign Plan**.
4. Each account row: **View/Edit** (full profile), **Quick view**, **Impersonate**
   (sign in as that org), **Suspend/Reactivate**, **Delete**.
5. The internal "RoyalEntry Platform" organization is hidden from the list.

### 3.2 Plans & subscriptions
1. **Platform → Packages** — create/edit/activate plans (price, billing interval,
   max users/events/guests) and assign or revoke features from the live
   **feature catalogue** (grouped by category).
2. **Platform → Features** — add, edit, deactivate or delete catalogue features
   (~57 across core, messaging, cards, events, corporate, ticketing, gate,
   viewer, transport, platform and offline). Changes appear immediately on the
   Packages page.
3. On an account profile, **assign a plan** and manage the subscription status.

### 3.3 Platform users & RBAC
1. **Platform → Users** — create platform users, assign roles.
2. **Platform → RBAC** — manage roles and their permissions, assign roles to users.

### 3.4 Settings hub (vertical tabs)
**Platform → Settings** opens a page with **vertical tabs** on the left. Each tab
is a section:

- **Tax & TRA** — VAT rate, tax-inclusive toggle, and TRA API credentials applied
  to invoice generation.
- **Global Variables** — system-wide configuration variables, including the idle
  auto-logout minutes (`idle_timeout_minutes`) and the viewer pass price/stream URL.
- **Card Templates** — create visual-preset templates, upload preview images,
  edit, delete.
- **Email Templates** — edit the system email templates (invitation, reminder,
  pledge reminder, payment, verification/OTP) with live preview.
- **Roles & Permissions** — manage roles and their permissions.
- **Webhooks** — register endpoints that receive event callbacks (HMAC-signed),
  view deliveries, retry failed ones.
- **Audit Logs** — searchable audit trail of platform/tenant actions.
- **WhatsApp / SMS / Telegram Config** — channel credentials (write-only), with a
  **Send test message** button that delivers a real message through the configured
  provider and shows the receipt.
- **AI Integration** — AI feature descriptions.

### 3.5 Card Studio
**Card Studio** (`/cards`) — upload a designed card and choose an explicit canvas
size (Card, A4/A4 landscape, A5, A3, A1 or custom width/height) with zoom, so the
editor never compresses and boxes stay exactly where you place them. Then:

- Position the **QR code** (square, drag + resize from corner handles) and use the
  **QR colour** picker.
- Position the stamped **field boxes** — guest name, ticket number, table number
  and category — with per-field colour/alignment and a global **Text colour**
  picker (with presets). A reset button restores the default layout.
- Use **Preview with real data** to stamp a chosen guest's name, ticket code,
  table and category onto the card exactly as it will be delivered.
- **Share with all organizations** so every tenant can assign the template to
  their events. Shared templates appear with a gold **Shared** badge.

### 3.6 Approving events
When a tenant submits an event for approval you get a **notification** (bell icon
top-right). Open the event → **Approve** or **Reject** (with a reason). The tenant
is notified of the outcome.

---

## 4. Account roles — shared walkthroughs

### 4.1 Events lifecycle
1. **Events → New Event** — title, date, venue, main characters, expected guests,
   **Invitation Card Design** (choose your own or a shared platform template).
2. Event statuses: `draft → pending_review → approved → active → completed/cancelled`.
3. On the event page:
   - **Generate links** — creates a unique invitation link + QR for every guest.
   - **Send Invitations** — delivers the invitation (SMS/WhatsApp/Email) to guests.
   - **Report (PDF)** — downloadable event report.
   - **Submit for approval** — sends the event to the platform for approval.
   - **Save the Date** — sends save-the-date messages (requires all pledges paid).
   - **Invitation Card Design** panel — change the card template for the event.
4. **Scanner** — open the door scanner for this event.
5. **Gate dashboard** — see who is expected/arrived and table occupancy (§4.12).

> Choose the event **Mode** (`family` or `corporate`) in the **Overview** tab's
> **Event Settings** editor (§4.9). Corporate events get an extra
> **Packages & Bookings** tab (§4.11).
> The **Overview** tab keeps long forms (event details, card designs, arrival
> messages, settings) in collapsible sections, and the workspace nav collapses to
> icons so the content area stays wide. Use the **Complete event details** form to
> fill in missing fields such as date, time, venue, address, **dress code** and
> card theme — missing fields are highlighted and a completion counter is shown.
> Live/completed events must be deactivated before editing, then reactivated.

### 4.2 Guests
1. **Guests** tab → **Add Guest** or **Import CSV/XLSX** (download the template first).
2. Guest fields: name, phone, email, WhatsApp phone, device type
   (smartphone/feature phone), table, category (VVIP/VIP/Gold/…), plus-one,
   contact method, pledge-exempt flag.
3. **Guests without a phone or email are accepted** — they are imported and
   flagged `missing_contact` instead of being rejected. The import report shows a
   warnings table; use the **Missing contact (N)** filter and the **Add contact**
   action to complete their details later. Phone numbers are normalised
   (`0785…`, `065…`, `+255…` all become `255…`).
4. Search by name/phone/table and filter by category, device type or missing
   contact. All lists use the shared DataTable with sorting, bulk actions and a
   rows-per-page selector (10/20/50/100/200).
5. Bulk actions: select guests → send invitations / reminders / mark arrived.

### 4.3 Invitations & guest cards
1. **Generate links** for the event, then **Send Invitations**.
2. Each guest gets a check-in link + QR. Open **View Card** from a guest or the
   Michango tab to see the rendered card with the QR stamped in the designed spot.
3. **Card layout** — on the guest card page, drag/resize the **gold** box (QR) and
   the **blue** box (guest name), then **Save layout** (applies to every guest
   card using that template).
4. **Email verification** — the guest card shows whether the guest's email is
   **Verified**; use **Send verification** to email them a confirm link.
5. **Telegram** — use **Link Telegram** to send a guest the opt-in link so they
   can receive messages on Telegram.

### 4.4 Michango (pledges & contributions)
1. **Michango** tab — set a default pledge amount, **Add Pledge** per guest
   (amount auto-suggested by guest category).
2. **Record Payment** — partial or full; statuses: pending → partial → paid
   (overdue when past the deadline).
3. Stat cards show **Total Pledged / Collected / Outstanding / Pledgers** and a
   collection progress bar.
4. **Reminders** — send payment reminders to pending/partial/overdue guests.
5. Fully-paid guests get a **Guest card** button (check-in card).
6. **Family events** — under the event's card-issuing policy you can **Issue card**,
   **Approve** a partly-paid guest's card, or **Withdraw approval** (§4.10).
7. **Automatic reminders** go out before the pledge deadline and when overdue —
   you do not need to send them manually (§4.10). To send a Swahili reminder like
   the example below, create an SMS template named `pledge_reminder` in **SMS
   Templates** and fill in the event's **Payment instructions** and **Pledge
   deadline** in Event Settings (§4.9). Both automatic and manual reminders then
   use that template:

   ```
   Mpendwa, {{guest_name}}, Tunakumbusha kuhusu mchango wa {{event_title}}.
   Mwisho wa mchango ni {{pledge_deadline}}. Tunapokea mchango kupitia:
   {{payment_instructions}}
   ```

   Other variables: `{{pledged_amount}}`, `{{amount_remaining}}`,
   `{{organization_name}}`. Custom reminder text you type in the Reminder modal
   is rendered with these variables too.
8. **Bulk payments** — use the **Bulk payment** modal to enter amounts for many
   guests at once (select-all, live total). Each payment is recorded with method,
   reference, notes and recorder; **Payment history** shows a searchable log with
   stats.
9. **Batch card sending** — select many guests, choose a channel and write an
   embedded message, then send their check-in cards as one batch. The **Messages**
   tab reports per-guest status and failure reason, with **Retry** and **Cancel**
   actions.

### 4.5 Broadcast
1. **Broadcast** tab → **New Broadcast** — pick channel (SMS/WhatsApp/Email/Telegram),
   message template, recipients, and schedule. The composer offers **variable
   chips** (`[fullname]`, `[checkintoken]`, `[checkinlink]`, `[qrurl]`, `[phone]`,
   `[table]`, `[category]`, `[event]`, `[date]`, `[venue]`) with a live sample
   preview; each is substituted per recipient.
2. Campaign history shows delivery status per guest. SMS uses NextSMS batch
   delivery with automatic single-send fallback if a batch is rejected.
3. **Cleanup** — delete a campaign (removes it and its deliveries) or clear failed
   delivery rows while keeping the history.

### 4.6 Scanner (check-in)
1. **Scanner** — scan the guest's QR (camera) or enter the SMS code.
2. The guest is marked **arrived**; duplicates and invalid codes are rejected.
3. **Offline scanning** — the scanner caches the event's guests + invitations, so
   you can keep checking guests in with no connection. Offline check-ins are
   recorded locally and **sync automatically when you're back online** (a banner
   shows the pending count). OTP verification needs a connection.
4. Scanner Attendants land on their assigned-events page, then open the kiosk (§5).
5. **OTP gate** — if the event requires OTP, a QR scan asks for the SMS code first (§4.13).
6. **Party size** — one card can be scanned up to the guest's `party_size` times (§4.13).
7. **Manual override** — use the amber panel with a required reason if a guest cannot check in (§4.13).
8. **Kiosk / POS mode** — `/events/{id}/kiosk` is a full-screen, mobile-friendly
   door station: camera + manual scan, OTP flow, guest search, live stats, a
   headcount clicker, walk-ins and the offline queue. Select the gate to see live
   occupancy and a warning if a ticket was already used; sync offline scans from
   the panel. Scanner Attendants are taken here automatically after sign-in.

### 4.7 Reports
**Reports** — choose an event from the **Event** selector (or leave it on **All
events**) at the top of the page. The summary cards, breakdown and every CSV
export then cover only that event. Exports are available for events, guests,
payments, michango and broadcasts; the downloaded filename includes the event
ID when a single event is selected.

### 4.8 Settings (account)
**Settings** — organization profile, account settings, and **team management**
(create users, assign account roles).

### 4.9 Event settings: mode, card policy, OTP and parking
Open an event → **Overview** tab → **Event Settings** editor.

1. **Mode** — choose `family` (default) or `corporate`. Corporate events get the
   extra **Packages & Bookings** tab (§4.11); family events use the pledge/card
   flow (§4.10).
2. **Card-issuing policy** — `family_approval` (organizer approves partly-paid
   guests), `full_payment` (card only after the pledge is fully paid), or
   `min_percent` plus a **Minimum %** and optional **Card issue at** date/time.
3. **Gate OTP** — `otp_mode` = `all`, `feature_phone_only`, or `off`, and an
   ordered `otp_channels` list (`sms`, `whatsapp`, `email`). This controls what
   the scanner requires at the door (§4.13).
4. **Family pledge settings** — minimum pledge per person / plus-one, a
   timestamped **Pledge deadline**, and **Payment instructions** shown on the
   guest invitation.
5. **Parking** — general **Parking instructions**, plus **per-class parking
   variants** (class name + instructions). Add or delete variants; guests see
   them as "Parking by class" on their invitation page.
6. **Arrival messages** — use the **Arrival Messages** editor in the Overview tab
   to set the message guests see on their own card after check-in. A venue QR
   page (`/w/{event}`) and SMS to feature phones deliver the same message.

Save with **Save settings**.

### 4.10 Family flow: approving cards and the guest invitation
1. Open the event → **Michango** tab. Each guest shows a pledge status and card
   actions.
2. **Issue card** (`POST /events/{eid}/guests/{id}/issue-card`) — issue a check-in
   card to a guest who meets the event's card policy.
3. For a **partly-paid** guest under `family_approval`, use **Approve**
   (`approve-card`) to allow their card; use **Withdraw approval**
   (`withdraw-approval`) to revoke it. The check-in link `/g/{token}` only works
   once the card is active.
4. Guests open their QR-free invitation page `/i/{token}`. It shows the pledge
   amount and status, payment instructions, general parking instructions and a
   **Parking by class** block with the variant matching their guest class.
5. **Automatic reminders** are sent 14, 7, 3 and 1 days before the pledge
   deadline, on the deadline morning, and when overdue — between 09:00 and
   18:00 EAT. They are idempotent (tracked per stage) and run hourly, so you do
   not need to send them manually.

### 4.11 Corporate events: packages, bookings, passes and invoices
Available on events whose mode is `corporate` — open the event →
**Packages & Bookings** tab.

1. **Packages** — create a package with a name, price (TZS), seats per table,
   card template and an active flag.
2. **Bookings** — add a booking with company name, contact, chosen packages and
   quantities, and notes.
3. **Confirm payment** — record the bank reference/proof and amount. Installments
   are allowed; the remaining balance is shown on the booking.
4. **Passes** — once confirmed, one guest pass is created per seat, named
   "Company — Package seat N". The contact is emailed a private `/b/{token}`
   registration link with the configured deadline. They verify their email and
   register each attendee's name/phone/email there; credentials go directly to
   the attendee. The link stops working after the deadline.
5. **Tables** — assign tables to a booking (`POST /events/{eid}/bookings/{id}/tables`)
   or open shared tables (`/events/{eid}/tables/open`) that several bookings can
   use.
6. **Seating suggestion** — click **Suggest** for a booking
   (`GET /events/{eid}/seating/suggest?booking_id=...`). Priority is the booking's
   own tables → open tables → the next free table. The usher confirms the
   suggestion; an extra seat can be invoiced.
7. **Invoice** — **Generate invoice** (`POST /events/{eid}/bookings/{id}/invoice`)
   creates an idempotent booking invoice using the organizer's TIN and VAT rate
   from account tax settings; view it with `GET .../invoice`.
8. **Corporate report** — `GET /events/{eid}/corporate-report` summarises revenue,
   paid, balance, passes and attendance by package, company and table.

### 4.12 Gate dashboard
Open an event → **Gate dashboard** (button next to **Scanner**), or visit
`/events/{id}/gate-dashboard`. It refreshes automatically and shows:

- expected vs arrived counts and table occupancy;
- a searchable guest list with company, package, party size and entries used.

Use it at the door to see who is still expected and how full each table is.

### 4.13 Scanner: OTP-required scans, party size and manual override
1. **OTP gate** — when the event's `otp_mode` requires it, scanning a QR returns
   HTTP 428 `OTP_REQUIRED` and the scanner switches to **SMS OTP** mode. Enter the
   code sent to the guest (channels are tried in the order set in event settings)
   to complete check-in. Feature phones can be restricted via
   `feature_phone_only`; `off` disables the gate.
2. **Party size** — a card can be scanned up to the guest's `party_size` times
   (e.g. a couple on one card enters separately). The invitation is marked
   scanned only after the last entry.
3. **Manual override** — if a guest cannot present a valid code, use the amber
   **Manual override** panel (`POST /events/{eid}/scan/override`). A **reason is
   required** and is logged together with your operator id.
4. **Offline scans** — queued offline check-ins are sent with
   `scan_source: qr_offline` and flagged for review when they sync. Arrival
   messages are still sent after check-in.

### 4.14 Ticketing, orders and box office
Available on events with a ticketing preset — open the event → **Tickets** tab.

1. **Ticket types** — create a type with name, price, quantity and sales window.
   Inventory is tracked per type.
2. **Public sales** — share `/tickets/{event}`. A buyer picks a type and quantity;
   the items are held for **5 minutes** while they pay, so nothing oversells. If
   the hold expires, inventory is released automatically.
3. **Checkout** — mobile-money payment through the unified order layer; each paid
   quantity issues tickets with unique numbers.
4. **Box office** — sell at the gate from the Tickets tab (cash or mobile money)
   with a receipt.
5. **Orders & reconciliation** — view/filter orders, pay or cancel them, and
   reconcile mobile-money payments in one place.

### 4.15 Gates, zones, capacity and the edge hub
Open the event → **Gates & Zones** tab.

1. **Gates & zones** — create gates, assign a zone and capacity, and watch live
   occupancy. Near-capacity warnings appear when a gate is close to full.
2. **Staff assignment** — assign attendants to a gate and zone
   (`POST /events/{eid}/staff/{uid}/zone`) so they only scan for their area.
3. **Edge hub** — on a venue local network, scanners agree on used tickets even if
   the internet drops. `POST /events/{eid}/edge/sync` replays offline scans
   idempotently by `client_scan_id`, and `GET /edge/used-tickets` lets a scanner
   reject a forwarded QR locally. The kiosk has a gate selector, occupancy display,
   used-ticket warning and sync panel.

### 4.16 Registration, badges and certificates
1. **Registration** — share the public `/register/{event}` form. Applicants submit
   their details; you approve or reject each one in the **Gates & Zones** tab.
   Approval auto-creates a numbered badge.
2. **Badges** — view the badge list (badge number and holder) and hand out at the door.
3. **Certificates** — issue a certificate with a unique code; the recipient
   verifies it at `/certificate/{code}`. Revoking makes the code invalid immediately.

### 4.17 Viewer passes
Open the event → **Viewer & Transport** tab.

1. Create a viewer pass with a stream URL, price and device limit.
2. Share `/watch/{event}` for public purchase; each pass gets a stream access code.
3. The viewer redeems at `/watch/{event}/access`. Activation enforces the device
   limit — a further device is rejected until you revoke an existing activation or
   raise the limit.

### 4.18 Transport (pilot)
1. A **trip** is an event with seat inventory. Create the trip, then generate seats.
2. Sell a seat through the unified order layer (or at the box office).
3. At boarding, scan the seat number or ticket code. The **manifest** shows each
   passenger, boarded time and gate.

### 4.19 Attendance reconciliation and closing an event
Open the event → **Attendance** tab.

1. Every scan records its **source** (online/offline QR, OTP, code, manual
   override, paper list, bulk import, walk-in) and **trust level**
   (verified / reconciled / unverified), plus arrival time and gate.
2. **Bulk import** — paste rows from a paper sign-in sheet; they are matched by
   phone or name. Unmatched rows go to a queue you can resolve, and a whole batch
   can be undone.
3. **Walk-ins** — record people who arrived without a pass (a substitute guest,
   box-office buyer or standby passenger).
4. **Headcount** — click per gate and compare with scans; a gap flags fraud or
   scanner failure.
5. **Close event** — a named person signs off; attendance freezes. Thank-you
   messages, feedback, settlements and reports then run from the frozen data.
6. The **Attendance report** separates verified from reconciled attendance and
   shows headcount gaps. Post-event segments (attended, no-show, ticket-holder not
   scanned, walk-in) are available for follow-up messages.

---

## 5. Role-specific walkthroughs

### Account Admin
Everything in §4, including event settings (§4.9), the family flow (§4.10),
corporate packages/bookings (§4.11), the gate dashboard (§4.12), scanner
overrides (§4.13) and the extended flows in §4.14–§4.19. Manage the team in
**Settings → Users**, view **Audit** for the org, and configure account settings.

### Event Manager
§4.1–§4.6, plus event settings (§4.9), corporate packages/bookings (§4.11), the
gate dashboard (§4.12) and the operational flows in §4.14–§4.19. Cannot manage
team, payments, or org settings.

### Event Accountant
1. **Events** — view events (read-only).
2. **Michango** — add pledges, record payments (including bulk), send reminders.
3. **Payments** — view payment records and reconcile mobile-money payments.
4. **Corporate events** — view booking invoices and the corporate report (§4.11).
5. **Ticketing** — view orders and payments (§4.14).

### Secretary
1. **Events** — view events.
2. **Guests** — full guest management (add/import/edit).
3. **Invitations** — generate and send invitation links; guests see pledge and
   parking details on their `/i/{token}` page (§4.10).
4. **Broadcast** — read campaign history (cannot send).

### Scanner Attendant
- After sign-in you land on **My Events** — a full-screen page (no sidebar, top
  bar or footer) listing only the events an event manager has assigned to you.
  Each card shows the date, venue, expected guests and your gate/zone.
- Tap **Open Gate Kiosk** on the event at your door. The kiosk is also full-screen;
  the back arrow returns to My Events, and a **Sign out** button sits in the
  header for shared devices.
- **Get the app** on the My Events header opens the mobile download page (§10).
- Scan QR codes or type SMS codes to check guests in.
- Handle OTP-required scans, party-size entries, manual overrides (§4.13),
  headcounts, walk-ins and offline sync (§4.15).
- No other menus are visible.

### Viewer
- **Events** — view events and their details.
- **Reports** — view reports (read-only).

---

## 6. Notifications

- The **bell icon** (top-right) shows unread notifications; a red badge shows the count.
- New notifications also appear as **pop-up alerts** bottom-right — click to open
  the linked page.
- You receive notifications for: event submitted (platform), event approved/
  rejected (org), pledge payment received (org), invitations sent (org).
- **Mark all read** clears the badge.

---

## 7. Troubleshooting

| Problem | Fix |
|---|---|
| "Session expired" on return | Normal — idle logout after the configured timeout (default 2 min). Sign in again. |
| Card won't render / download disabled | The template has no background or is inactive — open the Card Studio, add the design, save. |
| Can't see shared templates | They must be **Active** and **Shared** by a platform admin. |
| Save-the-date blocked | All guests must have fully paid pledges first. |
| Invitations "delivery failed" | Channel credentials missing on the server (NextSMS/UniTxt/Resend/WhatsApp/Telegram) — contact the platform admin. |
| Platform menus missing | Your role is an account role; platform access requires a platform role. |
| QR scan says "OTP required" | Normal when the event's `otp_mode` is `all` or `feature_phone_only` — switch to SMS OTP mode and enter the code sent to the guest. |
| "Already scanned" but the party hasn't all entered | A card can be used `party_size` times; if all entries are used, use **Manual override** with a reason. |
| Guest has no phone/email | Import accepts them; use the **Missing contact** filter and **Add contact** to complete details. |
| Viewer pass rejected on a second device | Device limit reached — revoke the existing activation or raise the limit in Settings. |
| Ticket checkout expired | Holds last 5 minutes — restart the purchase; inventory is released automatically. |
| Certificate shows invalid | It was revoked — issue a new certificate. |
| Batch card send shows failures | Open the Messages tab for the reason; use **Retry** or **Cancel**. Common causes: missing contact or invalid phone. |
| WhatsApp message shows only the static template | The NextSMS template must use named `personalisation` placeholders mapped in Settings; check `NEXTSMS_WHATSAPP_PLACEHOLDERS`. |

---

## 8. Security notes for administrators

- Backend secrets (`NEXTSMS_*`, `UNITXT_*`, `RESEND_*`, `SMTP_PASSWORD`,
  `WHATSAPP_*`, `TELEGRAM_*`, `JWT_*`, `DATABASE_URL`) live **only** in
  `backend/.env` (gitignored, `chmod 600`). Never put them in `NEXT_PUBLIC_*`
  variables.
- **Secrets are write-only** — stored channel/TRA keys are returned masked as
  `********` and never shown back to the browser.
- **Accounts lock after 5 failed logins** for 15 minutes; access tokens expire
  after 2 hours (auto-refreshed).
- Guest QR/invitation links are built from `FRONTEND_URL` — keep it set to
  `https://royalentry.foctek.co.tz`.
- Database backups are taken on the server (see `deploy/README.md`).

## 9. Offline mode

- The app works **offline** (browser or the Tauri desktop app): reads come from a
  local cache, and changes you make (check-ins, pledges, payments) are queued and
  **sync automatically when you're back online**.
- A banner shows when you're offline and how many changes are waiting to sync.
- At a venue with an **edge hub**, scanners on the local network agree on used
  tickets even if the internet drops; scans replay idempotently when connectivity
  returns (§4.15).

## 10. Mobile app downloads

Open **Mobile App** in the sidebar (or **Get the app** on the scanner's My Events
page) to reach `/mobile-app`. It offers the **Android APK** and **iOS** build with
the current version numbers and any release notes. If a build has not been
published yet, the page says so instead of showing a broken link.

1. Install the app on your phone.
2. Sign in with your RoyalEntry account.
3. Scanner staff see only the events assigned to them.
4. Open an event, then tap **Open Gate Kiosk** to start scanning.

Platform admins publish builds by setting `android_app_url`, `ios_app_url`,
`android_app_version`, `ios_app_version` and `app_download_notes` in **Settings →
Global Variables**. These are non-sensitive and are exposed to the browser via
`GET /settings/public`; never put secrets in them.

The apps are built with **Flutter** and keep a local **SQLite** copy of the data
they need at the gate. Saving is instant because the app writes to SQLite first;
syncing to PostgreSQL happens in the background in two steps:

1. A cursor-based pull (`GET /api/v1/sync/pull?since=<ISO>`) refreshes assigned
   events, guests, invitations, gates and ticket types.
2. Queued scans are pushed in **one batch** with `POST /api/v1/sync/push`. Every
   item carries a client-generated `client_id`; the server records it in a ledger
   in the same transaction as the check-in, so a retry is acknowledged as a
   duplicate and never double-counts attendance. The response reports each item
   as accepted, duplicate or rejected, letting the app clear only what succeeded.

Scans also carry that ID as `client_scan_id` on the older edge-sync path, which
is now atomic as well. If a scan is rejected (for example the invitation is not
found), fix the data and generate a **new** `client_id` before retrying.

The client app is a **gate scanner only**: sign in, see only the events assigned
to you, open the kiosk, then scan a QR with the camera or type the entry code.
It handles OTP-required scans and queues check-ins locally when offline. Adding
guests, confirming attendance details and reading reports are done in the main
RoyalEntry web UI, not in the app.