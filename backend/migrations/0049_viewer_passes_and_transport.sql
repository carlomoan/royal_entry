-- ==============================================================================
-- Migration: 0049_viewer_passes_and_transport.sql
-- Remote viewer passes with device limits and stream codes; transport pilot
-- with trips, seat inventory, boarding scans and passenger manifests.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS viewer_passes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
    pass_code TEXT NOT NULL UNIQUE,
    holder_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    device_limit INTEGER NOT NULL DEFAULT 1 CHECK (device_limit > 0),
    devices JSONB NOT NULL DEFAULT '[]'::jsonb,
    stream_url TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked','expired')),
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_viewer_passes_event ON viewer_passes (event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_viewer_passes_code ON viewer_passes (pass_code);

-- Transport pilot: a trip is an event with seat inventory.
CREATE TABLE IF NOT EXISTS trips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    route_from TEXT NOT NULL,
    route_to TEXT NOT NULL,
    departure_at TIMESTAMPTZ NOT NULL,
    arrival_at TIMESTAMPTZ,
    vehicle_registration TEXT,
    driver_name TEXT,
    driver_phone TEXT,
    capacity INTEGER NOT NULL CHECK (capacity > 0),
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','boarding','departed','arrived','cancelled')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trips_org ON trips (organization_id, departure_at DESC);

CREATE TABLE IF NOT EXISTS trip_seats (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    seat_number TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','reserved','sold','boarded','cancelled')),
    passenger_name TEXT,
    passenger_phone TEXT,
    ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
    order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
    hold_expires_at TIMESTAMPTZ,
    boarded_at TIMESTAMPTZ,
    UNIQUE (trip_id, seat_number)
);
CREATE INDEX IF NOT EXISTS idx_trip_seats_trip ON trip_seats (trip_id, status);

CREATE TABLE IF NOT EXISTS boarding_scans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    seat_id UUID NOT NULL REFERENCES trip_seats(id) ON DELETE CASCADE,
    scanned_by UUID REFERENCES users(id) ON DELETE SET NULL,
    scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    source TEXT NOT NULL DEFAULT 'qr',
    gate TEXT,
    notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_boarding_trip ON boarding_scans (trip_id, scanned_at DESC);
