-- PharmIQ Normalized Database Schema
-- Compatible with PostgreSQL (Supabase) and SQLite (Local Development & Offline Fallback)
-- All monetary values are denominated in Indian Rupees (INR).

CREATE TABLE IF NOT EXISTS demo_sessions (
    id TEXT PRIMARY KEY,
    dataset_mode TEXT NOT NULL DEFAULT 'standard',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_active_at TEXT NOT NULL,
    ai_request_count INTEGER NOT NULL DEFAULT 0 CHECK (ai_request_count >= 0),
    active_scenario_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS facilities (
    id TEXT PRIMARY KEY,
    dataset_mode TEXT NOT NULL DEFAULT 'standard',
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    facility_type TEXT NOT NULL,
    region TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    cold_chain_capable INTEGER NOT NULL DEFAULT 1 CHECK (cold_chain_capable IN (0, 1)),
    storage_capacity_units INTEGER NOT NULL CHECK (storage_capacity_units > 0)
);

CREATE TABLE IF NOT EXISTS medicines (
    id TEXT PRIMARY KEY,
    dataset_mode TEXT NOT NULL DEFAULT 'standard',
    session_id TEXT REFERENCES demo_sessions(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    generic_name TEXT NOT NULL,
    category TEXT NOT NULL,
    formulation TEXT NOT NULL,
    strength TEXT NOT NULL,
    unit TEXT NOT NULL,
    storage_requirement TEXT NOT NULL CHECK (storage_requirement IN ('ambient', 'cold_chain', 'controlled')),
    unit_cost REAL NOT NULL CHECK (unit_cost >= 0),
    is_essential INTEGER NOT NULL DEFAULT 1 CHECK (is_essential IN (0, 1)),
    criticality_tier TEXT NOT NULL DEFAULT 'standard' CHECK (criticality_tier IN ('vital', 'essential', 'standard')),
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    initial_daily_demand REAL CHECK (initial_daily_demand IS NULL OR initial_daily_demand >= 0)
);

CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    region TEXT NOT NULL,
    base_lead_time_days INTEGER NOT NULL CHECK (base_lead_time_days > 0),
    reliability_score REAL NOT NULL CHECK (reliability_score >= 0 AND reliability_score <= 1),
    cold_chain_certified INTEGER NOT NULL DEFAULT 1 CHECK (cold_chain_certified IN (0, 1))
);

CREATE TABLE IF NOT EXISTS transportation_constraints (
    id TEXT PRIMARY KEY,
    dataset_mode TEXT NOT NULL DEFAULT 'standard',
    from_facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    to_facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    distance_km REAL NOT NULL CHECK (distance_km >= 0),
    transit_hours REAL NOT NULL CHECK (transit_hours > 0),
    cost_per_shipment REAL NOT NULL CHECK (cost_per_shipment >= 0),
    cold_chain_supported INTEGER NOT NULL DEFAULT 1 CHECK (cold_chain_supported IN (0, 1)),
    max_units_per_transfer INTEGER NOT NULL DEFAULT 5000 CHECK (max_units_per_transfer > 0),
    UNIQUE (dataset_mode, from_facility_id, to_facility_id)
);

CREATE TABLE IF NOT EXISTS historical_consumption (
    id TEXT PRIMARY KEY,
    dataset_mode TEXT NOT NULL DEFAULT 'standard',
    session_id TEXT NOT NULL DEFAULT '',
    facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    consumption_date TEXT NOT NULL,
    quantity_consumed REAL NOT NULL CHECK (quantity_consumed >= 0),
    UNIQUE (dataset_mode, session_id, facility_id, medicine_id, consumption_date)
);

CREATE TABLE IF NOT EXISTS medicine_batches (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    batch_number TEXT NOT NULL,
    quantity_on_hand REAL NOT NULL CHECK (quantity_on_hand >= 0),
    quantity_reserved REAL NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
    expiry_date TEXT NOT NULL,
    received_date TEXT NOT NULL,
    storage_condition TEXT NOT NULL CHECK (storage_condition IN ('ambient', 'cold_chain', 'controlled')),
    unit_cost REAL NOT NULL CHECK (unit_cost >= 0),
    CHECK (quantity_reserved <= quantity_on_hand)
);

CREATE TABLE IF NOT EXISTS inventory (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    safety_stock REAL NOT NULL DEFAULT 0 CHECK (safety_stock >= 0),
    reorder_point REAL NOT NULL DEFAULT 0 CHECK (reorder_point >= 0),
    max_stock_level REAL NOT NULL DEFAULT 1000 CHECK (max_stock_level >= 0),
    primary_supplier_id TEXT REFERENCES suppliers(id),
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    initial_daily_demand REAL CHECK (initial_daily_demand IS NULL OR initial_daily_demand >= 0),
    updated_at TEXT NOT NULL,
    UNIQUE (session_id, facility_id, medicine_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    batch_id TEXT,
    movement_type TEXT NOT NULL CHECK (
        movement_type IN (
            'initial_stock',
            'batch_added',
            'adjustment',
            'consumption',
            'transfer_out',
            'transfer_in',
            'archive',
            'restore'
        )
    ),
    quantity_delta REAL NOT NULL,
    balance_after REAL NOT NULL CHECK (balance_after >= 0),
    reason TEXT NOT NULL DEFAULT '',
    reference_id TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS purchase_orders (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    supplier_id TEXT NOT NULL REFERENCES suppliers(id),
    quantity REAL NOT NULL CHECK (quantity > 0),
    unit_cost REAL NOT NULL CHECK (unit_cost >= 0),
    total_cost REAL NOT NULL CHECK (total_cost >= 0),
    order_date TEXT NOT NULL,
    expected_delivery_date TEXT NOT NULL,
    delay_days INTEGER NOT NULL DEFAULT 0 CHECK (delay_days >= 0),
    status TEXT NOT NULL CHECK (status IN ('recommended', 'confirmed', 'delayed', 'delivered', 'cancelled')),
    is_simulated INTEGER NOT NULL DEFAULT 1 CHECK (is_simulated IN (0, 1)),
    rationale TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS redistribution_proposals (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    donor_facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    recipient_facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    batch_id TEXT NOT NULL REFERENCES medicine_batches(id) ON DELETE CASCADE,
    quantity REAL NOT NULL CHECK (quantity > 0),
    estimated_arrival_hours REAL NOT NULL CHECK (estimated_arrival_hours > 0),
    estimated_transport_cost REAL NOT NULL CHECK (estimated_transport_cost >= 0),
    expected_shortage_reduction REAL NOT NULL DEFAULT 0 CHECK (expected_shortage_reduction >= 0),
    donor_stock_remaining REAL NOT NULL CHECK (donor_stock_remaining >= 0),
    recipient_stock_after REAL NOT NULL CHECK (recipient_stock_after >= 0),
    priority_score REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('proposed', 'approved_reserved', 'in_transit', 'completed', 'rejected', 'cancelled')),
    validation_passed INTEGER NOT NULL DEFAULT 1 CHECK (validation_passed IN (0, 1)),
    validation_notes_json TEXT NOT NULL DEFAULT '[]',
    rationale TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (donor_facility_id <> recipient_facility_id)
);

CREATE TABLE IF NOT EXISTS transfer_reservations (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    proposal_id TEXT NOT NULL UNIQUE REFERENCES redistribution_proposals(id) ON DELETE CASCADE,
    batch_id TEXT NOT NULL REFERENCES medicine_batches(id) ON DELETE CASCADE,
    reserved_quantity REAL NOT NULL CHECK (reserved_quantity > 0),
    status TEXT NOT NULL CHECK (status IN ('active', 'released', 'consumed')),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS simulated_transfers (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    proposal_id TEXT NOT NULL UNIQUE REFERENCES redistribution_proposals(id) ON DELETE CASCADE,
    medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    donor_facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    recipient_facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
    source_batch_id TEXT NOT NULL REFERENCES medicine_batches(id),
    destination_batch_id TEXT,
    quantity REAL NOT NULL CHECK (quantity > 0),
    transport_cost REAL NOT NULL CHECK (transport_cost >= 0),
    shortage_prevented_units REAL NOT NULL DEFAULT 0,
    wastage_prevented_units REAL NOT NULL DEFAULT 0,
    wastage_prevented_value REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('in_transit', 'completed', 'cancelled')),
    dispatched_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS scenario_events (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    scenario_type TEXT NOT NULL,
    target_facility_id TEXT,
    target_medicine_id TEXT,
    parameters_json TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES demo_sessions(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content_text TEXT NOT NULL,
    response_json TEXT NOT NULL DEFAULT '{}',
    context_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

-- Indexes for fast analytical and session-isolated queries
CREATE INDEX IF NOT EXISTS idx_demo_sessions_expires ON demo_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_facilities_mode ON facilities(dataset_mode);
CREATE INDEX IF NOT EXISTS idx_medicines_mode ON medicines(dataset_mode, session_id);
CREATE INDEX IF NOT EXISTS idx_hist_lookup ON historical_consumption(dataset_mode, session_id, facility_id, medicine_id, consumption_date);
CREATE INDEX IF NOT EXISTS idx_batches_session ON medicine_batches(session_id, facility_id, medicine_id);
CREATE INDEX IF NOT EXISTS idx_batches_expiry ON medicine_batches(session_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_inventory_session ON inventory(session_id, facility_id, medicine_id);
CREATE INDEX IF NOT EXISTS idx_movements_session ON stock_movements(session_id, facility_id, medicine_id, created_at);
CREATE INDEX IF NOT EXISTS idx_po_session ON purchase_orders(session_id, facility_id, medicine_id, status);
CREATE INDEX IF NOT EXISTS idx_proposals_session ON redistribution_proposals(session_id, status);
CREATE INDEX IF NOT EXISTS idx_transfers_session ON simulated_transfers(session_id, status);
CREATE INDEX IF NOT EXISTS idx_scenarios_session ON scenario_events(session_id, is_active);
CREATE INDEX IF NOT EXISTS idx_audit_session ON audit_events(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_messages_session ON ai_messages(session_id, conversation_id, created_at);
