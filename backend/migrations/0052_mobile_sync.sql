-- ==============================================================================
-- Mobile sync idempotency ledger (Flutter + local SQLite clients).
--
-- Every queued mutation from a device carries a client-generated ID. The unique
-- (device_id, client_id) key makes replay safe: a retry is acknowledged as a
-- duplicate instead of being applied twice. This lets the app save locally first
-- and sync in a single fast batch request.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS mobile_sync_mutations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    mutation_type TEXT NOT NULL,
    event_id UUID,
    payload JSONB,
    status TEXT NOT NULL DEFAULT 'applied',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (device_id, client_id)
);

CREATE INDEX IF NOT EXISTS idx_mobile_sync_device
    ON mobile_sync_mutations (device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mobile_sync_event
    ON mobile_sync_mutations (event_id, created_at DESC);
