-- ==============================================================================
-- Migration: 0051_certificates.sql
-- Digital certificates issued to attendees, verifiable by a public code.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS certificates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
    registration_id UUID REFERENCES event_registrations(id) ON DELETE SET NULL,
    certificate_code TEXT NOT NULL UNIQUE,
    recipient_name TEXT NOT NULL,
    program TEXT,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    issued_by UUID REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','revoked')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_certificates_event ON certificates (event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_certificates_code ON certificates (certificate_code);
