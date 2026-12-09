# PharmIQ — Healthcare Supply Chain Intelligence

**Tagline:** *Stay stocked. Save lives.*

[![Public Demo](https://img.shields.io/badge/Live%20Demo-Render%20Deployment-0d9488)](https://pharmiq-2dzp.onrender.com)
![Python 3.12+](https://img.shields.io/badge/Backend-FastAPI%20%2B%20scikit--learn-1e3a8a)
![React 18 + Vite](https://img.shields.io/badge/Frontend-React%2018%20%2B%20Tailwind-0f766e)
![Database](https://img.shields.io/badge/Database-Supabase%20PostgreSQL%20%2F%20SQLite%20WAL-334155)
![AI](https://img.shields.io/badge/Decision%20AI-Google%20Gemini%20%2B%20Deterministic%20Fallback-2563eb)

---

## A. Project Introduction

- **Project Name:** PharmIQ
- **Tagline:** *Stay stocked. Save lives.*
- **Chosen Vertical:** Healthcare — Pharmaceutical Supply Chain & Hospital Pharmacy Inventory Intelligence
- **Core Problem Statement:** Regional hospital and clinic networks routinely suffer simultaneous medicine stockouts in high-demand wards while identical or substitutable stock sits idle or expires unused at neighboring facilities. Disconnected spreadsheets, static reorder points, and unit-blind dashboards hide impending shortages until emergency procurement is too late or too expensive, and blind transfers risk violating cold-chain, safety-stock, or controlled-substance rules.
- **Real-World Relevance:** In Indian healthcare networks, critical treatments such as emergency uterotonics (Oxytocin), insulin formulations, anticoagulants, antibiotics, and controlled sedatives require both zero-stockout continuity and strict expiry/storage discipline. Preventing even a fraction of expiry wastage while covering imminent stockouts reduces avoidable emergency procurement spend (tracked in INR, `₹`) and safeguards patient care continuity.
- **Intended Users and Beneficiaries:**
  - **Hospital Pharmacists & Inventory Managers:** Track batch-level expiry dates, usable vs. reserved stock, cold-chain constraints, and FEFO (First-Expired, First-Out) dispensing.
  - **Regional Supply-Chain Coordinators:** Detect multi-facility stockout risk across 7/14/30-day horizons, validate inter-facility transfers, approve reservations, and offset external purchasing with safe internal surplus.
  - **Clinical Operations Leads & Judges:** Stress-test demand surges, supplier delays, and lane disruptions in isolated simulations before taking action.
  - **Patients & Public Health Facilities (Indirect Beneficiaries):** Experience fewer treatment interruptions and reduced medicine wastage without exposing any real patient data.

> [!NOTE]
> **Live Public Demo (`Render`):** [https://pharmiq-2dzp.onrender.com](https://pharmiq-2dzp.onrender.com)
> The live URL currently serves the protected submission baseline commit (`d8285c2`), while this repository contains the upgraded post-baseline codebase (`Phases A–E`: modularized backend/frontend architecture, expanded 95%+ backend test coverage, CSV injection hardening, and updated documentation) staged for final redeployment.

---

## B. Solution Overview

PharmIQ unifies predictive forecasting, FEFO expiry control, 7-rule redistribution validation, offset-aware procurement planning, explainable analytics, scenario stress-testing, and grounded conversational AI inside one session-isolated application:

1. **Overview Decision Hub (`/`):** Displays facility-filtered KPI cards, urgent stockout and expiry priority actions with direct deep links, unit-aware demand outlook (either medicine-specific units/day or an explicitly labelled heterogeneous index), facility composite inventory health bars, and the **7-Step Guided Demo** launcher.
2. **Medicine Inventory (`/inventory`):** Full batch and master-record workspace separating master medicine definitions from session facility inventory and lot batches (`usable`, `reserved`, `expired`, `quarantined`). Supports creating new medicines/formulations, adding batches, validated stock adjustments, consumption recording, metadata editing, archiving/restoring, and a full movement audit ledger.
3. **Stockout Predictions (`/stockouts`):** Evaluates 7-, 14-, and 30-day horizons across all `(facility, medicine)` pairs using `scikit-learn` `Ridge` regression validated against a 14-day moving average, displaying confidence bands (`daily_demand_lower`/`upper`), `days_until_stockout`, actionable whole-unit shortages, and collapsible forecast charts.
4. **Expiry Intelligence (`/expiry`):** Surfaces batches within 30/45/60/90-day expiry windows plus already-expired quarantined stock, separating *near-expiry stock*, *predicted unused stock before expiry*, *transferable surplus*, and *diagnostic ineligibility reasons* for non-transferable batches.
5. **Smart Redistribution (`/redistribution`):** Matches expiring/surplus donor batches against urgent recipient shortages under 7 automated safety checks, enforcing whole-package integer quantities for indivisible dosage units and a human-approved lifecycle (`proposed` → `approved_reserved` → `in_transit` → `completed`, plus `rejected`).
6. **Procurement Planning (`/procurement`):** Separates **Procurement Recommendations** and **Purchase Order Tracking** into top-level tabs with clickable delayed-order KPI filtering, netting 30-day demand + safety stock against usable stock, active POs, and active/proposed redistribution so hospitals never double-order.
7. **AI Decision Intelligence Assistant (`/assistant`):** Conversational interface backed by Google Gemini function calling (`11` allowlisted read-only backend tools) plus a comprehensive deterministic fallback engine, persisted per session and conversation in `ai_messages` with contextual navigation buttons directly to specific records.
8. **Reports & Analytics (`/analytics`):** Tabbed executive reporting (*Network Overview*, *Facility Health & Risk Drivers*, *Demand & Consumption Trends*) with expandable *"How is this calculated?"* methodology disclosures on every chart/KPI, deduplicated INR relief metrics, and formula-injection-sanitized CSV exports.
9. **Scenario Simulator (`/simulator`):** Stress-tests demand surges (`0.5x–3.0x`), supplier delays (`0–21d`), inventory drops (`0–70%`), shortened expiry windows, or disrupted transport lanes in the active session with Before-vs-After impact focus management and full one-click scenario reset.

---

## C. Approach and Implemented Logic

Every prediction, badge, recommendation, and AI citation is computed deterministically by backend services from active session database rows (`facilities`, `medicines`, `inventory`, `medicine_batches`, `consumption_history`, `purchase_orders`, `transportation_constraints`, `redistribution_proposals`, `simulated_transfers`, `ai_messages`). Zero dashboard statistics or demand histories are fabricated.

### 1. Demand Forecasting & Data-Quality Handling (`backend/app/forecasting/engine.py`)
- **Feature Engineering:** For each `(facility, medicine)` pair with sufficient history (`>= 28` days and `>= 8` non-zero consumption days), four features are extracted per day: normalized time trend index `t_idx`, weekend indicator (`weekday >= 5`), 7-day rolling mean `roll7`, and 7-day seasonal lag `lag7`.
- **Time-Ordered Model Selection:** An 80/20 chronological split trains `sklearn.linear_model.Ridge(alpha=2.0)` on the first 80% and compares validation MAE (`ridge_mae`) against a 14-day trailing moving-average baseline (`baseline_mae`). If `ridge_mae <= baseline_mae * 1.05`, the Ridge model is refit on 100% of history to project the next 7 days; otherwise, the 14-day moving average is selected (`moving_average_14d`). Output is bounded within `[0.25, 1.80] × recent_14d_mean` to guard against extrapolation spikes.
- **Cold-Start & Sparse Policies:**
  - *0 days or `< 7` days of consumption history:* Marked `insufficient_data` unless the user supplied a positive `initial_daily_demand` estimate (explicitly labelled `initial_demand_estimate` / `estimated`). Historical series are never synthesized.
  - *`7–27` days or `< 8` non-zero days:* Marked `sparse`, using trailing `min(14, n)` mean (`sparse_moving_average`).
  - *All zeros:* Marked `zero_consumption` (`zero_demand_baseline`).
- **Uncertainty Interval & Horizon Shortfall:** Confidence bounds use `max(0, pred_daily ± 1.28 × residual_std)`. Over horizon $H \in \{7, 14, 30\}$, $\text{projected\_shortage\_qty} = \max(0, \text{pred\_daily} \times H - \text{usable\_stock} - \text{incoming\_within\_horizon})$, incorporating delayed PO offsets from active scenarios.

### 2. Stockout Risk Classification (`_classify_risk`)
Evaluated top-down per SKU and facility:
1. **`Low`**: `predicted_daily_demand <= 0` (or none of the conditions below apply).
2. **`Critical`**: `usable_stock <= 0` OR `days_until_stockout <= 4.0` OR (`projected_shortage_qty > 0` AND `days_until_stockout <= 7.0`).
3. **`High`**: `days_until_stockout <= 7.0` OR (`days_until_stockout <= horizon_days` AND `usable_stock < safety_stock`).
4. **`Moderate`**: `days_until_stockout <= 14.0` OR `usable_stock < reorder_point`.
5. **`Low`**: Otherwise.

### 3. Expiry Intelligence & FEFO (`expiry_service.py`, `inventory_service.py`)
- **Usable vs. Reserved vs. Expired Separation:** Batches with `expiry_date < today` are quarantined into `expired_stock` and automatically excluded from `usable_stock`, FEFO deductions, and transfers. Active usable supply is $\sum \max(0, \text{quantity\_on\_hand} - \text{quantity\_reserved})$.
- **FEFO Consumption Deduction:** Recording consumption orders eligible batches by `expiry_date ASC` first, deducting from unreserved batch stock (`quantity_on_hand - quantity_reserved`).
- **Predicted Unused Stock:** For each non-expired batch expiring within `window_days`, cumulative local demand across the batch's `days_until_expiry` (`predicted_daily_demand × days_until_expiry`) is deducted in FEFO order; remaining batch stock exceeding local demand before expiry is flagged as `estimated_unused_quantity` and valued at `unit_cost` in INR (`₹`).
- **Explicit Eligibility Diagnosis:** Non-transferable batches receive explicit reasons (already expired, consumed locally before expiry, insufficient remaining shelf life `< 3d`, reserved/in-transit stock, donor safety-buffer lock, controlled-handling policy, or no eligible recipient with demand/lane compatibility).

### 4. Smart Redistribution, 7 Safety Rules & Package Integrity (`redistribution_validation.py`, `redistribution_transitions.py`)
- **Whole-Unit Package Validation (`utils/formatters.py`):** Indivisible units (`tablets`, `capsules`, `vials`, `ampoules`, `syringes`, `inhalers`, `kits`, `units`, etc.) enforce integer quantities via `floor_package_quantity()` (never rounding up above available stock) and reject fractional transfer or order inputs (`HTTP 422`). Continuous weight/volume units (`mL`, `L`, `g`, `kg`, `mg`) allow 2-decimal precision.
- **Donor Safety Buffer:** `donor_min_buffer = max(safety_stock, predicted_daily_demand × 7.0)`. Proposed transfers never breach `donor_min_buffer`.
- **7 Mandatory Validation Constraints (`validate_transfer_constraints`):** Every generated proposal and approval action verifies:
  1. `batch_availability`: Unreserved non-expired batch stock covers whole-package `transfer_qty`.
  2. `non_expired_batch`: Batch has `>= 3` days remaining shelf life.
  3. `donor_safety_stock`: Donor retains `>= donor_min_buffer` post-transfer.
  4. `transport_lane`: Active logistics corridor exists (`transportation_constraints`), is not blocked by an active scenario disruption, and `transfer_qty <= max_units_per_transfer`.
  5. `storage_compatibility`: Cold-chain medicines (`2–8°C`) require certified batch, lane (`cold_chain_supported = 1`), and recipient storage (`cold_chain_capable = 1`); `controlled` medicines require locked batch storage and dual-pharmacist compliance confirmation.
  6. `expiry_before_consumption`: Recipient predicted consumption across `(days_until_expiry - ceil(transit_hours / 24))` covers at least `90%` of `transfer_qty`.
  7. `arrival_before_stockout`: `transit_hours / 24 <= max(0.5, recipient_days_until_stockout)`.
- **Human-in-the-Loop Lifecycle:**
  - `POST /api/redistribution/{id}/approve` requires `confirm: true` (and `controlled_compliance_ack: true` for controlled medicines), re-validates constraints, creates a `transfer_reservations` hold, and increments `medicine_batches.quantity_reserved`.
  - `POST /api/redistribution/{id}/dispatch` transitions `approved_reserved` → `in_transit` and creates a `simulated_transfers` record.
  - `POST /api/redistribution/{id}/complete` executes an atomic ledger transfer: releases reservation, decrements donor batch `quantity_on_hand`, inserts/credits the recipient batch preserving `expiry_date`, logs audit movements (`transfer_out`/`transfer_in`), and invalidates session forecast/analytics caches.
  - `POST /api/redistribution/{id}/reject` cancels `proposed` or `approved_reserved` proposals and releases any held reservation.

### 5. Intelligent Procurement & Composite Health (`procurement_service.py`, `analytics_service.py`)
- **Net Order Calculation:** For each active `(facility, medicine)` pair over a 30-day planning horizon:
  $$\text{target\_stock} = 30 \times \text{pred\_daily} + \text{safety\_stock}$$
  $$\text{gross\_gap} = \max(0, \text{target\_stock} - \text{usable\_stock} - \text{active\_PO\_qty})$$
  $$\text{redist\_offset} = \min(\text{gross\_gap}, \text{inbound\_feasible\_redistribution\_qty})$$
  $$\text{net\_gap} = \text{gross\_gap} - \text{redist\_offset}$$
  Orders are rounded up to 5-unit lots (`ceil(net_gap / 5) × 5`) only when `net_gap > max(5.0, 3 × pred_daily)`. Urgency tiers (*Immediate*, *Urgent*, *Planned*) reflect `days_until_stockout` vs. supplier lead time plus any scenario `supplier_delay_days`. Duplicate simulated POs for the same `(facility, medicine)` are blocked (`HTTP 409`).
- **Facility Health Metrics:** Separately reports `stockout_health_pct` (% of monitored SKUs not Critical/High), `expiry_health_pct` (% of stock value not near-expiry/expired), and `composite_health_score` alongside exact numerators/denominators.
- **Deduplicated Relief Totals:** Projected shortage relief per `(recipient, medicine)` caps overlapping proposals at total unmet 30-day shortage (`compute_projected_relief_summary`) so network relief is never double-counted.

### 6. Grounded Gemini AI + Deterministic Fallback (`ai_service.py`, `ai_gemini_tools.py`, `ai_history.py`)
- **Allowlisted Function Calling:** Gemini (`google-genai` SDK using valid `user` / `model` roles and structured `FunctionCall` / `FunctionResponse` parts) is bound to 11 read-only database tools (`query_inventory`, `get_stockout_risks`, `explain_forecast`, `get_expiry_risks`, `find_redistribution_opportunities`, `cross_match_expiry_and_shortage`, `compare_facilities`, `get_procurement_recommendations`, `get_movements_and_batches`, `analyze_scenario_or_whatif`, `get_analytics_summary`). Up to 3 tool-call rounds ground numerical answers directly in session state.
- **Guardrails & Resiliency:** Filters clinical/dosage queries and auto-mutation requests; enforces per-session (`30`) and global RPM (`60`) rate limits; classifies API exceptions so non-retryable `4xx` errors fall back immediately while transient `503`/`504`/network errors retry with bounded exponential backoff before seamlessly falling back to the intent-routed deterministic engine (`ai_deterministic.py`).
- **Transparency & Persistence:** Every reply is labeled (`Gemini-powered intelligence`, `Rule-based intelligence`, or temporary-fallback notice) and saved to `ai_messages` keyed by `(session_id, conversation_id)` with context preservation (`active_medicine_id`, `active_facility_id`, etc.) across multi-turn follow-ups and page refreshes.

---

## D. System Architecture

### Architecture Diagram

```mermaid
flowchart TB
    Browser["Browser SPA (React 18 + Vite + Tailwind + Recharts)"] -->|HTTPS / REST + X-Session-Token| Middleware["FastAPI Security Middleware\n(CORS, Body Limit 512KB, IP Rate Limit 240/min, Headers)"]
    Middleware --> Routes["REST API Router (/api/*) & Static SPA Fallback"]

    subgraph Engines["Backend Intelligence & Domain Services (backend/app/)"]
        Sess["Session & HMAC Auth\n(Bounded 30-Session Cache)"]
        Fcst["Forecasting Engine\n(Ridge alpha=2.0 vs 14d MA + 1024-Entry Base Cache)"]
        Exp["Expiry Intelligence\n(FEFO + Eligibility Diagnosis)"]
        Redist["Smart Redistribution\n(7 Safety Rules + Atomic Reservations)"]
        Proc["Procurement Planner\n(Redistribution-First Netting + PO Tracking)"]
        Scen["Scenario Simulator & Analytics\n(Before/After Stress Tests + CSV Export)"]
        AI["AI Orchestrator\n(Gemini Function Calling + Deterministic Fallback)"]
    end

    Routes --> Sess
    Routes --> Fcst & Exp & Redist & Proc & Scen & AI
    AI -->|11 Read-Only Tools| Fcst & Exp & Redist & Proc & Scen
    AI <-->|google-genai SDK| Gemini["Google Gemini API\n(gemini-3.5-flash-lite)"]
    Sess & Fcst & Exp & Redist & Proc & Scen & AI --> DB["Unified DatabaseManager\n(SQLite WAL / PostgreSQL psycopg Pool)"]
    DB <--> Storage[("Supabase PostgreSQL\nor Local SQLite (.db)")]
```

### Data Flow
1. On initial load, `SessionProvider.jsx` requests `POST /api/sessions`, storing a signed HMAC-SHA256 token (`session_id.signature`) for `X-Session-Token` headers and seeding isolated session rows alongside shared read-only reference catalog tables (`facilities`, `medicines`, `suppliers`, `consumption_history`).
2. User workflows mutate only session-scoped tables (`inventory`, `medicine_batches`, `stock_movements`, `purchase_orders`, `redistribution_proposals`, `transfer_reservations`, `simulated_transfers`, `scenario_events`, `ai_messages`), invalidating affected per-session derived caches immediately while leaving the shared reference dataset and other sessions untouched.
3. In production (`Dockerfile`), multi-stage build compiles `frontend/dist` (`node:22-alpine`) into a slim `python:3.12-slim` FastAPI container listening on `0.0.0.0:$PORT` (`8080`), serving API routes and SPA assets from a single origin with `OPENBLAS_NUM_THREADS=1` tuned for 512 MB containers.

### Repository Structure

```text
PharmIQ/
├── .dockerignore
├── .env.example                      # Safe template (zero real secrets)
├── .github/workflows/ci.yml          # GitHub Actions backend & frontend CI checks
├── Dockerfile                        # Multi-stage single-origin production image
├── EVALUATION.md                     # Verified quality, security, efficiency, test, & a11y evidence
├── README.md                         # Project documentation (this file)
├── database/
│   ├── schema.sql                    # Shared reference & session-scoped PostgreSQL/SQLite DDL
│   └── seed.py                       # Deterministic standard (5x34) & official_example (3x3) generators
├── docs/
│   ├── architecture.md
│   └── requirement-traceability.md
├── e2e/
│   └── pharmiq.spec.js               # Playwright E2E workflows + 9-page axe-core WCAG checks
├── postman/
│   └── PharmIQ.postman_collection.json
├── backend/
│   ├── pyproject.toml                # Ruff & Pytest configuration
│   ├── requirements.txt              # Slim production dependencies
│   ├── requirements-dev.txt          # Dev/CI dependencies (pytest, pytest-cov, ruff, pip-audit)
│   ├── app/
│   │   ├── config.py                 # Pydantic settings & production safety validation
│   │   ├── main.py                   # FastAPI entrypoint, security headers, rate limits, SPA mount
│   │   ├── database/
│   │   │   ├── connection.py         # Dual PostgreSQL (psycopg pool) / SQLite WAL manager
│   │   │   └── seed_loader.py        # Idempotent reference & session data loader
│   │   ├── forecasting/
│   │   │   └── engine.py             # Ridge / 14d MA forecasting, cold-start handling, risk tiers
│   │   ├── models/
│   │   │   └── schemas.py            # Strict Pydantic request/response models
│   │   ├── routes/
│   │   │   └── api.py                # REST API endpoints (/api/*)
│   │   ├── services/
│   │   │   ├── ai_service.py                 # Gemini orchestration, retry policy, guardrails
│   │   │   ├── ai_gemini_tools.py            # 11 Gemini SDK tool schemas & dispatcher
│   │   │   ├── ai_deterministic.py           # Open-ended deterministic fallback router
│   │   │   ├── ai_entity_resolution.py       # Medicine/facility/intent entity matching
│   │   │   ├── ai_inventory_handlers.py      # Inventory/stockout/expiry/procurement handlers
│   │   │   ├── ai_redistribution_handlers.py # Transfer/simulation/analytics/comparison handlers
│   │   │   ├── ai_explain_handlers.py        # Formula & methodology explanation handlers
│   │   │   ├── ai_response_builders.py       # Structured response & action link builders
│   │   │   ├── ai_history.py                 # Chronological ai_messages & context persistence
│   │   │   ├── ai_tools.py                   # Authoritative analytics & comparison queries
│   │   │   ├── ai_tool_inventory.py          # Multi-filter inventory/batch query helpers
│   │   │   ├── analytics_service.py          # Overview, analytics, health scores, sanitized CSV export
│   │   │   ├── expiry_service.py             # FEFO expiry intelligence & eligibility mapping
│   │   │   ├── inventory_service.py          # Medicine/batch CRUD, FEFO consume, movement audit log
│   │   │   ├── inventory_queries.py          # Filtered/sorted/paginated inventory query builders
│   │   │   ├── procurement_service.py        # Redistribution-offset procurement & PO tracking
│   │   │   ├── redistribution_service.py     # Proposal generation & relief deduplication
│   │   │   ├── redistribution_eligibility.py # Batch-level eligibility diagnostics
│   │   │   ├── redistribution_transitions.py # Approve/dispatch/complete/reject state machine
│   │   │   ├── redistribution_validation.py  # 7-rule transfer safety validator
│   │   │   ├── scenario_service.py           # Session what-if application & reset
│   │   │   └── session_service.py            # HMAC tokens, TTL verification, bounded 30-session cache
│   │   └── utils/
│   │       ├── formatters.py         # Whole-package enforcement & Indian numbering INR formatting
│   │       └── logging.py            # JSON structured logger with secret redaction
│   └── tests/                        # 9 Pytest modules covering unit, integration, DB, security, & E2E
└── frontend/
    ├── package.json
    ├── vite.config.js / tailwind.config.js / eslint.config.js / playwright.config.js
    ├── src/
    │   ├── App.jsx / main.jsx / index.css
    │   ├── contexts/                 # SessionProvider & sessionContext
    │   ├── hooks/                    # useSession
    │   ├── layouts/                  # Fixed-sidebar accessible AppLayout shell
    │   ├── services/api.js           # Retry-resilient API client with X-Session-Token header
    │   ├── utils/                    # cn, format utilities
    │   ├── pages/                    # 9 domain pages (189–451 lines each)
    │   └── components/               # Domain subfolders (analytics/, assistant/, expiry/,
    │                                 # guidedDemo/, inventory/, overview/, procurement/,
    │                                 # redistribution/, stockouts/, ui/)
    └── tests/                        # Vitest component & workflow tests
```

---

## E. Assumptions and Limitations

1. **Synthetic Demonstration Data Only:** The 5-facility / 34-medicine network (`standard`, 21,480 historical rows across 120 days) and 3-facility / 3-medicine `official_example` matrix are deterministically generated synthetic datasets (`SEED = 20261207`).
2. **Zero Real Patient Data (No PHI):** PharmIQ tracks aggregate facility medicine consumption only; no patient names, EHR records, prescriptions, or personal identifiers exist anywhere in the schema or application.
3. **Simulated Redistribution & Purchasing:** Approving transfers, dispatching shipments, confirming delivery, and creating purchase orders execute state transitions within the isolated session database (`simulated_transfers`, `purchase_orders`); no external ERP, courier API, or physical warehouse movement is triggered.
4. **Mandatory Human Approval:** All transfers and simulated POs require explicit human confirmation (`confirm: true`), plus controlled-substance acknowledgment where applicable. AI endpoints and tools are strictly read-only.
5. **Forecasting Scope & Assumptions:** Demand forecasts rely on recent 120-day daily consumption patterns (time index, day-of-week weekend effect, 7-day average, 7-day lag) without external disease-surveillance feeds or seasonal epidemic priors. Newly added medicines without history report `insufficient_data` unless given an optional manual estimate.
6. **External Gemini API Dependency:** If `GEMINI_API_KEY` is omitted, rate-limited, or temporarily unavailable (`503`/`504`), PharmIQ automatically falls back to rule-based deterministic intelligence backed by the same database tools and clearly displays the active intelligence source.
7. **Render Free Tier Cold Starts & Cache Sizing:** On Render's free tier (`512 MB` RAM, `0.1 CPU`), idle instances sleep after inactivity (~30–60s wake latency). To fit within `512 MB`, per-session in-memory caches are bounded (`_MAX_CACHED_SESSIONS = 30`, `_MAX_BASE_FORECAST_ENTRIES = 1024`); eviction only clears derived RAM caches while preserving all persistent PostgreSQL/SQLite records.
8. **PostgreSQL Primary + SQLite Fallback:** Production connects to Supabase PostgreSQL via `DATABASE_URL` (`psycopg` pool). When `DATABASE_URL` is blank locally, PharmIQ initializes local SQLite (`WAL` mode + `busy_timeout=10000`) automatically.

---

## F. Setup and Demonstration

### Prerequisites
- Python `3.12+`
- Node.js `22+` and `npm`
- Optional: Supabase PostgreSQL URI (`DATABASE_URL`) and Google Gemini API key (`GEMINI_API_KEY`)

### Environment Variables (`.env` / `backend/.env` or Render Env)
Copy `.env.example` to `.env` (never commit `.env`):
- `APP_ENV`: `development` locally; `production` in deployed containers (`production` requires non-empty `SESSION_SECRET`).
- `SESSION_SECRET`: Strong random HMAC signing secret (`32+` chars recommended in production).
- `DATABASE_URL`: PostgreSQL URI (e.g., Supabase session/transaction pooler). Sufficient standalone — `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are **not** required. Leave blank locally to use SQLite WAL (`backend/pharmiq_local.db`).
- `GEMINI_API_KEY`: Google AI Studio key for live Gemini function calling; leave blank to run deterministic fallback mode.
- `GEMINI_MODEL`: Defaults to `gemini-3.5-flash-lite` in `backend/app/config.py`.
- `PORT`: `8080` (binds `0.0.0.0`).
- `CORS_ORIGINS`: Comma-separated allowed origins (production automatically appends `RENDER_EXTERNAL_URL` when set).

### Local Development Startup

**1. Backend (FastAPI + uvicorn):**
```bash
cd backend
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --host 0.0.0.0 --port 8080 --reload
```
Health endpoints:
- Fast container probe: `GET http://localhost:8080/healthz` -> `{"status": "ok"}`
- Detailed API & DB probe: `GET http://localhost:8080/api/health`

**2. Frontend (Vite dev server):**
```bash
cd frontend
npm ci
npm run dev
```
Open `http://localhost:5173` (proxies or targets backend `VITE_API_BASE` / `http://localhost:8080`).

### Single-Origin Production Container (Docker / Render)
Build and run both compiled frontend assets and FastAPI on port `8080` (`Dockerfile`):
```bash
docker build -t pharmiq:latest .
docker run -p 8080:8080 --env-file .env pharmiq:latest
```
*(Render configuration: Runtime `Docker`, Branch `main`, Region `Singapore`, Free `512 MB / 0.1 CPU`, Port `8080`, Health Check Path `/healthz`.)*

### Guided Judge Demo (7-Step Walkthrough)
Open the **Overview** page (locally or at [https://pharmiq-2dzp.onrender.com](https://pharmiq-2dzp.onrender.com)) and click **Guided Demo** in the top-right header:
1. Launches a clean isolated session seeded with `official_example` (`Facility A/B/C`, `Medicine X/Y/Z`).
2. Steps through **1. Detect Shortage** → **2. Explain Cause** → **3. Identify Surplus** → **4. Check Constraints** → **5. Transfer Proposal** → **6. Approve & Simulate** → **7. Measure Impact**, executing live backend forecasting, approval, dispatch, completion, and post-transfer stock recalculation without touching the user's primary workspace.

### Automated Verification Commands
```bash
# Backend unit, integration, DB, security, & validation tests + coverage
cd backend
pytest tests --cov=app --cov-report=term-missing
ruff check app tests
pip-audit -r requirements.txt

# Frontend unit tests, lint, production build, & high-severity audit
cd ../frontend
npm run lint
npm test -- --pool=forks
npm run build
npm audit --audit-level=high

# Playwright E2E + axe-core WCAG checks (against running server at :8080 or Vite dev)
npx playwright test --project=chromium
```

---

## G. Official Problem Statement Validation Scenario

PharmIQ implements the exact 3-facility × 3-medicine validation matrix (`dataset_mode = "official_example"`) verified end-to-end by `test_official_problem_statement_validation_scenario` (`backend/tests/test_redistribution_and_procurement.py`):

| Medicine | Facility A (`VAL-FAC-A`) | Facility B (`VAL-FAC-B`) | Facility C (`VAL-FAC-C`) | Key Scenario Outcome |
|---|---:|---:|---:|---|
| **Medicine X (`VAL-MED-X`)** | `5` units (`~1.25/day`, `~4.0 days` left — **Critical**) | `100` units (`40` expiring in `25d` → `~15` predicted unused at `1.0/day`) | `20` units (`~1.25/day`) | PharmIQ detects imminent shortage at **Facility A**, identifies near-expiry unused stock at **Facility B**, proposes a validated transfer (`VAL-FAC-B` → `VAL-FAC-A`), preserves Facility B's safety floor (`>= 10.0` units), requires explicit `confirm: true` (`400` if omitted), completes reservation → dispatch → delivery, increases Facility A usable stock (`5 + transfer_qty`) & coverage days, and logs `1` completed transfer saving shortages in `/api/analytics`. |
| **Medicine Y (`VAL-MED-Y`)** | `80` units (`~1.20/day` surplus) | `10` units (`~2.50/day`, `~4.0 days` left) | `15` units (`~1.20/day`) | Surplus at Facility A covers Facility B shortage subject to all 7 safety rules. |
| **Medicine Z (`VAL-MED-Z`)** | `20` units (`~1.25/day`) | `15` units (`~1.25/day`) | `120` units (`~1.00/day` surplus) | Balanced baseline & donor opportunity validation. |

All safety checks (`batch_availability`, `non_expired_batch >= 3d`, `donor_safety_stock >= max(safety_stock, 7d demand)`, `transport_lane`, `storage_compatibility`, `expiry_before_consumption >= 90%`, `arrival_before_stockout`) run identically across `standard` and `official_example` networks before any transfer can be proposed or approved.
