# PharmIQ — Pharmaceutical Intelligence

**Tagline:** *Stay stocked. Save lives.*  
**Hackathon:** PromptWars  
**Domain:** Healthcare Supply-Chain Intelligence  

> [!NOTE]
> **Simulated Data Disclaimer:** All healthcare facilities, medicine inventories, historical consumption series, purchase orders, and transfer workflows in PharmIQ are **100% synthetic and simulated** for decision-intelligence demonstration. PharmIQ collects no real patient data, initiates no physical medicine transport, places no real supplier orders, and does not provide clinical diagnoses or dosage advice.

---

## Problem Statement

Healthcare facilities frequently experience unexpected shortages of essential medicines while surplus stock sits unused—or approaches expiry—at nearby facilities. PharmIQ shifts hospital pharmacy operations from reactive crisis buying to **preventive supply intelligence** by predicting stockouts, flagging near-expiry wastage, validating inter-facility redistribution constraints, and optimizing procurement.

## Core Features

1. **Predictive Stockout Intelligence** — Compares `scikit-learn` Ridge Regression against a 14-day moving-average baseline on time-ordered historical consumption (7-, 14-, and 30-day horizons), classifying Critical/High/Moderate/Low risk, reporting whole-unit actionable shortfalls alongside decimal daily demand, and handling sparse, zero-consumption, or newly added formulations without fabricating history.
2. **Medicine Expiry Intelligence & Complete Inventory Operations** — Applies First Expiry, First Out (FEFO) batch tracking in INR (`₹`) distinguishing near-expiry stock, statistical predicted unused stock, expired quarantined stock, donor safety floors, whole-package `floor()` redistribution eligibility (`assess_batch_redistribution_eligibility`), and explicit constraint failure reasons, alongside full CRUD operations and `Movement History` ledgers with whole-number validation for indivisible packages.
3. **Smart Resource Redistribution** — Ranks shortage-driven and expiry-driven donor-to-recipient matches across 7 hard constraints (whole-package batch availability, >=3d shelf life, donor safety stock buffer, lane availability, cold-chain & controlled-substance handling restrictions, recipient consumption before expiry, and arrival before stockout), paired with full search/multi-filters, direct context-aware deep-linking from Expiry/Stockouts, and an atomic simulated workflow (`Proposed` → `Approved & Reserved` → `In Transit` → `Completed`).
4. **Intelligent Procurement Planning** — Calculates whole-unit net 30-day INR purchase recommendations only after subtracting feasible redistribution transfers, factoring in supplier lead times and reliability.
5. **AI Decision Intelligence, Guided Judge Demo & Scenario Simulator** — Combines Google Gemini function calling across 11 allowlisted read-only analytics tools (`ai_tools.py`) with a deterministic open-ended fallback engine, multi-turn conversation memory (`ai_messages`), proactive live risk insights, data-driven suggested prompts, adaptive charts/before-after impact tables, deep links to operational drawers, an interactive 7-step **Guided Demo** using the isolated Official Validation Scenario (`Facilities A/B/C` & `Medicines X/Y/Z`), and a live stress-test simulator.

---

## Architecture Diagram

```mermaid
flowchart LR
    React["React + Vite + Tailwind + Recharts"] -->|REST JSON + X-Session-Token| FastAPI["FastAPI Backend"]
    FastAPI --> ML["Forecasting (scikit-learn / Pandas)"]
    FastAPI --> Logic["Expiry / Redistribution / Procurement"]
    FastAPI --> Gemini["Google Gemini API + Deterministic Fallback"]
    ML --> DB[("SQLite WAL / Supabase PostgreSQL")]
    Logic --> DB
```

## Technology Stack

- **Frontend:** React 18, Vite, Tailwind CSS, Radix UI (shadcn/ui primitives), Lucide React, React Router, Recharts
- **Backend:** Python, FastAPI, Uvicorn, Pydantic v2, scikit-learn, Pandas, NumPy
- **Database:** Supabase PostgreSQL (`psycopg`), SQLite WAL fallback for local/offline operation
- **AI:** Google Gemini (`google-genai`) + Deterministic Supply-Chain Fallback Engine
- **Testing & Quality:** Pytest, pytest-cov, Vitest, React Testing Library, Playwright, axe-core, Ruff, ESLint, Prettier, pip-audit, npm audit
- **Deployment:** Docker, Render, Google Cloud Run, GitHub Actions

---

## Local Setup & Execution (Windows PowerShell)

The application runs locally out-of-the-box with **no Gemini or Supabase credentials required**.

### 1. Environment Configuration
```powershell
Copy-Item .env.example .env
```

### 2. Backend Setup & Start
```powershell
python -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
$env:PYTHONPATH = "backend"
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8080 --reload --reload-dir backend\app
```

### 3. Frontend Setup & Start
```powershell
npm install --prefix frontend
npm run dev --prefix frontend
```
Open `http://localhost:5173`.

### 4. Running Tests & Quality Checks
```powershell
# Backend tests & coverage
.\backend\.venv\Scripts\python.exe -m pytest backend\tests --cov=backend\app --cov-report=term-missing -c backend\pyproject.toml

# Backend lint & vulnerability audit
.\backend\.venv\Scripts\python.exe -m ruff check backend\app backend\tests
.\backend\.venv\Scripts\python.exe -m pip_audit -r backend\requirements.txt

# Frontend unit tests, lint, build & audit
npm test --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
npm audit --prefix frontend

# End-to-end Playwright + axe-core (against running server on :8080)
npm run e2e --prefix frontend
```

> [!NOTE]
> All monetary values across the UI, API responses, AI Decision Assistant, and CSV analytics exports are formatted in **Indian Rupees (INR / `₹`)** using Indian numbering grouping.

---

## Cloud Configuration & Deployment

### Configuring Gemini API
Set in `.env` (or Google Secret Manager in production):
```powershell
$env:GEMINI_API_KEY = "<your-gemini-api-key>"
$env:GEMINI_MODEL = "gemini-2.5-flash"
```

### Configuring Supabase PostgreSQL
1. Execute `database/schema.sql` in the Supabase SQL Editor (or let FastAPI `init_schema()` initialize it automatically on first boot).
2. Set `DATABASE_URL` (PostgreSQL connection URI) in `.env` or your cloud secret store.
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are **not required** when `DATABASE_URL` is configured (PharmIQ uses direct PostgreSQL via `psycopg`, so privileged service-role keys are unnecessary).

### Deploying to Render (Single Public URL via Docker)
1. Push the `main` branch to GitHub (`.env` and local `*.db` files are excluded via `.gitignore` and `.dockerignore`).
2. Create a **New Web Service** on Render linked to your GitHub repository:
   - **Environment / Language:** `Docker`
   - **Branch:** `main`
   - **Region:** `Singapore` (closest to Supabase Asia-Pacific if applicable)
   - **Instance Type:** `Free` (`512 MB` RAM, `0.1` CPU)
   - **Dockerfile Path:** `./Dockerfile` (serves the built React SPA + FastAPI API under one URL on `0.0.0.0:$PORT`, defaulting `PORT=8080`)
   - **Health Check Path:** `/healthz`
3. Configure **Environment Variables** in Render:
   - `APP_ENV=production`
   - `PORT=8080`
   - `LOG_LEVEL=INFO`
   - `SESSION_SECRET=<32+ char random secret>` *(required in production)*
   - `DATABASE_URL=<supabase-postgresql-uri>`
   - `GEMINI_API_KEY=<your-gemini-api-key>`
   - `GEMINI_MODEL=gemini-3.5-flash-lite`
   - `CORS_ORIGINS=https://<your-render-service>.onrender.com` *(Render's `RENDER_EXTERNAL_URL` is also auto-included)*

### Deploying to Google Cloud Run
```powershell
# Build & push container image (Cloud Build)
gcloud builds submit --tag gcr.io/YOUR_PROJECT_ID/pharmiq .

# Deploy to Cloud Run (bind 0.0.0.0:$PORT, inject secrets via Secret Manager)
gcloud run deploy pharmiq `
  --image gcr.io/YOUR_PROJECT_ID/pharmiq `
  --platform managed `
  --region us-central1 `
  --allow-unauthenticated `
  --set-env-vars "APP_ENV=production,LOG_LEVEL=INFO" `
  --set-secrets "SESSION_SECRET=pharmiq-session-secret:latest,DATABASE_URL=pharmiq-database-url:latest,GEMINI_API_KEY=pharmiq-gemini-key:latest"
```

---

## Methodology & Validation

### Forecasting Methodology
- Evaluates 120 days of daily consumption per `(facility, medicine)` using a strictly time-ordered 80/20 split.
- Trains a `scikit-learn` `Ridge(alpha=2.0)` model on trend, weekend indicator, 7-day rolling mean, and 7-day lag, comparing validation MAE against a 14-day trailing baseline.
- Handles sparse intermittent data and zero-consumption SKUs without fabricating confidence scores.

### Redistribution Constraints
Every proposed transfer must pass all 7 checks before approval and again before completion:
1. Unreserved batch availability (`quantity_on_hand - quantity_reserved >= qty`).
2. Non-expired FEFO batch with `>= 3` days remaining shelf life.
3. Donor post-transfer usable stock stays above donor safety stock and 7-day demand buffer.
4. Active transport lane (not disrupted) within per-shipment capacity.
5. Storage & cold-chain compatibility (`cold_chain_supported` lane + `cold_chain_capable` recipient).
6. Recipient predicted demand can consume the transferred quantity before expiry.
7. Estimated transit arrival precedes predicted recipient stockout.

### Official Problem Statement Validation Scenario
Available directly in the **Scenario Simulator** (`Official Validation Scenario (Facilities A/B/C)`) and verified via automated Pytest & Playwright E2E tests:
- **Medicine X:** Facility A = `5` (~4 days stockout), Facility B = `100` (includes 40 units expiring in 25d), Facility C = `20`.
- **Medicine Y:** Facility A = `80`, Facility B = `10`, Facility C = `15`.
- **Medicine Z:** Facility A = `20`, Facility B = `15`, Facility C = `120`.

## Security Considerations
- No secrets committed; `.env.example` contains placeholders only.
- HMAC-signed, TTL-expiring, isolated anonymous sessions (`X-Session-Token`).
- Parameterized SQL queries, Pydantic input validation, request size caps, IP & AI rate limits, security headers, and prompt-injection + clinical-scope guardrails.

## Known Limitations
- Simulated demand uses seeded synthetic patterns rather than live EHR/ERP feeds.
- Local SQLite persistence is intended for single-machine local demos; multi-instance Cloud Run deployments require `DATABASE_URL` (PostgreSQL).
