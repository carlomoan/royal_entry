-- ==============================================================================
-- Migration: 0048_gates_zones_registration_edge.sql
-- Gates/zones with capacity, edge-hub sync, registration + badges, and
-- staff assignment to gates/zones.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS event_gates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    zone TEXT,
    capacity INTEGER,
    is_open BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (event_id, name)
);
CREATE INDEX IF NOT EXISTS idx_event_gates_event ON event_gates (event_id, is_open);

ALTER TABLE entry_scans ADD COLUMN IF NOT EXISTS gate_id UUID REFERENCES event_gates(id) ON DELETE SET NULL;

-- Edge hub: idempotent scan replay keyed by the device-generated client id.
CREATE TABLE IF NOT EXISTS edge_sync_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    accepted INTEGER NOT NULL DEFAULT 0,
    duplicates INTEGER NOT NULL DEFAULT 0,
    rejected INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_edge_sync_event ON edge_sync_batches (event_id, received_at DESC);

ALTER TABLE entry_scans ADD COLUMN IF NOT EXISTS client_scan_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_entry_scans_client ON entry_scans (client_scan_id) WHERE client_scan_id IS NOT NULL;

-- Registration & badges (conferences, launches, ticketed events).
CREATE TABLE IF NOT EXISTS event_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
    ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
    reference TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    organization TEXT,
    role TEXT,
    form_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_registrations_event ON event_registrations (event_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS badges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    registration_id UUID REFERENCES event_registrations(id) ON DELETE SET NULL,
    guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
    badge_number TEXT NOT NULL UNIQUE,
    holder_name TEXT NOT NULL,
    category TEXT,
    zone TEXT,
    printed_at TIMESTAMPTZ,
    issued_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_badges_event ON badges (event_id, created_at DESC);

-- Staff assignment to gates/zones.
ALTER TABLE event_assignments
    ADD COLUMN IF NOT EXISTS gate_id UUID REFERENCES event_gates(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS zone TEXT;
CREATE INDEX IF NOT EXISTS idx_event_assignments_gate ON event_assignments (gate_id);
