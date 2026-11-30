-- ==============================================================================
-- Migration: 0050_feature_catalog.sql
-- Central catalogue of every system feature. Platform admins add/deactivate
-- features here and assign or revoke them per service plan (package).
-- ==============================================================================

CREATE TABLE IF NOT EXISTS feature_catalog (
    key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_feature_catalog_category ON feature_catalog (category, is_active);

INSERT INTO feature_catalog (key, label, category, description) VALUES
 ('events','Events','core','Create and manage events'),
 ('guests','Guests','core','Guest list, bulk import and categories'),
 ('invitations','Invitations','core','Invitation links and QR-free invitation page'),
 ('scanner','Scanner','core','Gate check-in scanner'),
 ('michango','Michango','core','Pledge tracking and payments'),
 ('broadcast','Broadcast','messaging','Broadcast campaigns and history'),
 ('payments','Payments','core','Payment records and reconciliation'),
 ('reports','Reports','core','Reports and exports'),
 ('audit','Audit','platform','Audit log access'),
 ('team','Team','platform','User and role management'),
 ('settings','Settings','platform','Account settings'),
 ('cards','Cards','cards','Card template assignment'),
 ('webhooks','Webhooks','platform','Webhook configuration'),
 ('api','API','platform','API access'),
 ('card_studio','Visual Card Studio','cards','Drag/resize card designer'),
 ('card_templates','Card Templates','cards','Saved card designs'),
 ('card_batches','Batch card delivery','cards','Send check-in cards to selected guests'),
 ('sms','SMS','messaging','SMS sending via NextSMS/UniTxt'),
 ('whatsapp','WhatsApp','messaging','WhatsApp Cloud and NextSMS templates'),
 ('email','Email','messaging','Resend and SMTP email'),
 ('telegram','Telegram','messaging','Telegram bot and webhook'),
 ('message_templates','Message Templates','messaging','Editable channel templates'),
 ('sms_templates','SMS Templates','messaging','SMS template editor with segment counter'),
 ('document_templates','Document Templates','messaging','Invoice and receipt templates'),
 ('channels','Channel Settings','messaging','Provider configuration and test sends'),
 ('event_settings','Event Settings','events','Event configuration and pass security'),
 ('arrival_messages','Arrival Messages','events','Post-arrival guest messages'),
 ('parking_variants','Parking by Class','events','Per-class parking instructions'),
 ('pass_security','Pass Security','events','Controlled and maximum pass rules'),
 ('attendance','Attendance Reconciliation','events','Sources, bulk import, walk-ins and close-out'),
 ('gate_dashboard','Gate Dashboard','events','Live arrival and table occupancy'),
 ('packages','Packages','corporate','Corporate package setup'),
 ('bookings','Bookings','corporate','Company bookings and payment confirmation'),
 ('passes','Passes','corporate','Named passes, revoke and reassign'),
 ('tables','Tables & Seating','corporate','Table reservations and seating suggestions'),
 ('booking_invoices','Booking Invoices','corporate','Invoices with TIN and VAT'),
 ('corporate_report','Corporate Report','corporate','Revenue and attendance by package/company/table'),
 ('ticket_types','Ticket Types','ticketing','Ticket inventory and pricing'),
 ('ticket_sales','Ticket Sales','ticketing','Public sales page with inventory holds'),
 ('box_office','Box Office','ticketing','Cash and mobile-money gate sales'),
 ('tickets','Tickets','ticketing','Issued ticket list and status'),
 ('orders','Orders','ticketing','Unified orders across pledges, invoices and tickets'),
 ('payment_reconciliation','Payment Reconciliation','ticketing','Auto-match mobile-money callbacks'),
 ('gates','Gates & Zones','gate','Gate capacity and occupancy'),
 ('edge_hub','Edge Hub','gate','Offline scan sync with idempotency'),
 ('registrations','Registrations','gate','Public registration forms and review'),
 ('badges','Badges','gate','Badge creation and printing'),
 ('staff_zones','Staff Zone Assignment','gate','Assign scanner staff to gates and zones'),
 ('kiosk','Scanner Kiosk','gate','Mobile kiosk/POS scanning mode'),
 ('viewer_passes','Viewer Passes','viewer','Remote access with device limits'),
 ('trips','Trips','transport','Transport trip setup'),
 ('trip_seats','Seat Inventory','transport','Trip seat map and sales'),
 ('boarding','Boarding Scans','transport','Passenger boarding verification'),
 ('manifest','Passenger Manifest','transport','Manifest with boarded times'),
 ('offline','Offline Mode','platform','Offline queue, read cache and scanner')
ON CONFLICT (key) DO NOTHING;
