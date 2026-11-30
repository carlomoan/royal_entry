-- ==============================================================================
-- Migration: 0046_attendance_reconciliation.sql
-- Attendance provenance (source + trust level), bulk import batches with undo,
-- walk-ins, gate headcounts and close-event sign-off.
-- ==============================================================================

ALTER TABLE entry_scans
    ADD COLUMN IF NOT EXISTS attendance_source TEXT NOT NULL DEFAULT 'scanned_qr_online',
    ADD COLUMN IF NOT EXISTS trust_level TEXT NOT NULL DEFAULT 'verified',
    ADD COLUMN IF NOT EXISTS arrival_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS import_batch_id UUID,
    ADD COLUMN IF NOT EXISTS gate TEXT;

CREATE INDEX IF NOT EXISTS idx_entry_scans_source ON entry_scans (event_id, attendance_source);
CREATE INDEX IF NOT EXISTS idx_entry_scans_batch ON entry_scans (import_batch_id);

CREATE TABLE IF NOT EXISTS attendance_import_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    source TEXT NOT NULL DEFAULT 'paper_list',
    total_rows INTEGER NOT NULL DEFAULT 0,
    matched INTEGER NOT NULL DEFAULT 0,
    unmatched INTEGER NOT NULL DEFAULT 0,
    undone_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_attendance_import_event ON attendance_import_batches (event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS attendance_unmatched (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_id UUID NOT NULL REFERENCES attendance_import_batches(id) ON DELETE CASCADE,
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    raw_name TEXT,
    raw_phone TEXT,
    raw_code TEXT,
    reason TEXT,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_attendance_unmatched_batch ON attendance_unmatched (batch_id);

CREATE TABLE IF NOT EXISTS walk_ins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    phone TEXT,
    reason TEXT,
    gate TEXT,
    recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_walk_ins_event ON walk_ins (event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS gate_headcounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    gate TEXT NOT NULL,
    count INTEGER NOT NULL CHECK (count >= 0),
    recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_headcounts_event ON gate_headcounts (event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS event_closures (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
    closed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    signoff_name TEXT NOT NULL,
    note TEXT,
    verified_count INTEGER NOT NULL DEFAULT 0,
    reconciled_count INTEGER NOT NULL DEFAULT 0,
    closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
