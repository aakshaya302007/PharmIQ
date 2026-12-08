# PharmIQ System Architecture

## 1. Architectural Overview

PharmIQ uses a clean 3-tier modular architecture separating presentation, business intelligence engines, data persistence, and AI explanation services:

```mermaid
flowchart LR
    UI["React + Vite + Tailwind Frontend"] -->|REST + X-Session-Token| API["FastAPI Backend"]
    API --> SESS["Session & Security Middleware"]
    API --> FCST["Forecasting Engine (scikit-learn + Pandas)"]
    API --> EXP["Expiry Intelligence (FEFO)"]
    API --> REDIST["Redistribution & Constraint Engine"]
    API --> PROC["Procurement Planning Engine"]
    API --> AI["AI Decision Service (Gemini + Fallback)"]
    FCST --> DB[("SQLite WAL / Supabase PostgreSQL")]
    EXP --> DB
    REDIST --> DB
    PROC --> DB
    SESS --> DB
```

## 2. Backend Layers (`backend/app/`)

- **`config.py`**: Environment-driven settings via `pydantic-settings` with strict production safety checks and zero secret exposure.
- **`database/connection.py`**: Unified `DatabaseManager` supporting PostgreSQL (`psycopg`) when `DATABASE_URL` is configured and local SQLite with `WAL` mode, `busy_timeout=10000`, `RLock` write serialization, and short-lived read connections.
- **`database/seed_loader.py` & `database/seed.py`**: Reproducible deterministic dataset seeding for both the 5-facility / 34-medicine simulated network and the 3-facility / 3-medicine official problem-statement validation scenario.
- **`forecasting/engine.py`**: Time-ordered 80/20 split validating `scikit-learn` `Ridge` regression against a 14-day moving average baseline, with module-level baseline model caching and session-level scenario scaling.
- **`services/expiry_service.py`**: Batch-level FEFO remaining-shelf-life analysis, potential wastage valuation, and redistribution eligibility validation.
- **`services/redistribution_service.py`**: 7-rule constraint validator (donor safety stock, batch availability, non-expired FEFO, transport lane/disruption, cold-chain compatibility, recipient consumption before expiry, arrival before stockout) and atomic state machine (`proposed` → `approved_reserved` → `in_transit` → `completed`, plus `rejected`/`cancelled`).
- **`services/procurement_service.py`**: Net 30-day order calculator prioritizing feasible inter-facility redistribution before external purchasing, with duplicate PO prevention.
- **`services/ai_service.py`**: Grounded Google Gemini (`google-genai`) integration with prompt-injection filtering, clinical-scope boundary, per-session & global RPM rate limiting, response validation, and transparent deterministic fallback.
- **`services/scenario_service.py` & `services/analytics_service.py`**: Isolated per-session scenario stress-testing (before/after comparison) and live analytics + CSV export.

## 3. Session Isolation & Security

1. Anonymous sessions are created via `POST /api/sessions` and signed with HMAC-SHA256 (`X-Session-Token`).
2. Every mutable table (`inventory`, `medicine_batches`, `purchase_orders`, `redistribution_proposals`, `transfer_reservations`, `simulated_transfers`, `scenario_events`, `audit_events`) is strictly scoped by `session_id`.
3. Every `/api` route enforces session verification (`require_session`), input validation via Pydantic, request body size limits, per-IP rate limiting, security response headers, and sanitized Cloud-Logging-compatible JSON logs.
