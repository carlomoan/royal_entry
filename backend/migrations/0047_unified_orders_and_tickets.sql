-- ==============================================================================
-- Migration: 0047_unified_orders_and_tickets.sql
-- One order/payment layer for pledges, invoices, bookings and ticket sales;
-- ticket inventory with short holds; box-office sales and reconciliation.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    order_number TEXT NOT NULL UNIQUE,
    order_type TEXT NOT NULL CHECK (order_type IN ('pledge','invoice','booking','ticket','walk_in')),
    reference_id UUID,
    customer_name TEXT NOT NULL,
    customer_phone TEXT,
    customer_email TEXT,
    amount_tsh BIGINT NOT NULL CHECK (amount_tsh >= 0),
    amount_paid BIGINT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','partial','paid','cancelled','refunded')),
    payment_method TEXT,
    payment_reference TEXT,
    notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_orders_event ON orders (event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_reference ON orders (reference_id);
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders (customer_phone);

CREATE TABLE IF NOT EXISTS order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL,
    item_id UUID,
    description TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price BIGINT NOT NULL,
    amount_tsh BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS order_id UUID REFERENCES orders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments (order_id);

CREATE TABLE IF NOT EXISTS payment_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    provider_reference TEXT NOT NULL,
    phone TEXT,
    amount_tsh BIGINT NOT NULL,
    status TEXT NOT NULL DEFAULT 'unmatched' CHECK (status IN ('unmatched','matched','ignored')),
    matched_order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, provider_reference)
);
CREATE INDEX IF NOT EXISTS idx_reconciliation_status ON payment_reconciliations (organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS ticket_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    price_tsh BIGINT NOT NULL CHECK (price_tsh >= 0),
    quantity_total INTEGER NOT NULL CHECK (quantity_total > 0),
    quantity_sold INTEGER NOT NULL DEFAULT 0,
    zone TEXT,
    sales_start TIMESTAMPTZ,
    sales_end TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ticket_types_event ON ticket_types (event_id, is_active);

CREATE TABLE IF NOT EXISTS ticket_holds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_type_id UUID NOT NULL REFERENCES ticket_types(id) ON DELETE CASCADE,
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    session_id TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
    released_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ticket_holds_expiry ON ticket_holds (expires_at);
CREATE INDEX IF NOT EXISTS idx_ticket_holds_session ON ticket_holds (session_id);

CREATE TABLE IF NOT EXISTS tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    ticket_type_id UUID NOT NULL REFERENCES ticket_types(id) ON DELETE CASCADE,
    guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
    ticket_number TEXT NOT NULL UNIQUE,
    holder_name TEXT,
    holder_phone TEXT,
    zone TEXT,
    seat_number TEXT,
    status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','void','used','refunded')),
    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tickets_event ON tickets (event_id, status);
CREATE INDEX IF NOT EXISTS idx_tickets_order ON tickets (order_id);
