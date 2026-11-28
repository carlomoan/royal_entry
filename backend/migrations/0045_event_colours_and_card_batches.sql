-- ==============================================================================
-- Migration: 0045_event_colours_and_card_batches.sql
-- Event brand colours and trackable batches of check-in card deliveries.
-- ==============================================================================

ALTER TABLE events
    ADD COLUMN IF NOT EXISTS theme_color_primary TEXT NOT NULL DEFAULT '#0f172a',
    ADD COLUMN IF NOT EXISTS theme_color_secondary TEXT NOT NULL DEFAULT '#c9a84c';

CREATE TABLE IF NOT EXISTS card_send_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    channel TEXT NOT NULL DEFAULT 'auto',
    message TEXT,
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending','sending','completed','cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_card_batches_event ON card_send_batches (event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS card_send_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_id UUID NOT NULL REFERENCES card_send_batches(id) ON DELETE CASCADE,
    guest_id UUID NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','cancelled')),
    channel TEXT,
    error TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_card_batch_items_batch ON card_send_items (batch_id);
CREATE INDEX IF NOT EXISTS idx_card_batch_items_guest ON card_send_items (guest_id);
