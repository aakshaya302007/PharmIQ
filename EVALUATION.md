# PharmIQ Verification & Evaluation Report

This report records **actual, directly observed results** from automated tests, linters, security audits, and accessibility checks executed on the current codebase.

## 1. Automated Testing & Coverage

| Suite | Scope | Command | Result |
|---|---|---|---|
| **Backend Pytest + Coverage** | Forecasting, FEFO expiry & batch eligibility reasons (including On-Hand/Reserved/In-Transit/Unreserved accounting), 7-rule redistribution constraints, controlled-substance attestation enforcement (`400` without `controlled_compliance_ack`), official A/B/C validation scenario, procurement offset & deduplication, inventory data-entry & movement ledger, INR formatting, session isolation, `_MAX_CACHED_SESSIONS = 30` eviction persistence, SQLite WAL concurrency, 11-tool AI Decision Intelligence (44 open-ended + 7 explainability queries + multi-turn context + prompt/SQL injection & mutation guards) | `.\.venv\Scripts\python.exe -m pytest tests --cov=app --cov-report=term-missing` | **22 passed / 0 failed** (131.09s); **88% total backend coverage** (`analytics_service.py`: 100%, `schemas.py`: 99%, `expiry_service.py`: 98%, `procurement_service.py`: 97%, `api.py`: 95%, `engine.py`: 93%, `scenario_service.py`: 93%, `seed_loader.py`: 92%, `redistribution_service.py`: 91%, `ai_tools.py`: 91%, `config.py`: 90%, `session_service.py`: 90%, `inventory_service.py`: 89%, `ai_service.py`: 88%) |
| **Frontend Vitest + RTL** | Status badges, loading/error states, ExplainabilityCard (`HowCalculatedToggle`, `UnitBreakdownBadges`), Overview KPIs & INR formatting, Inventory batch breakdown modal (`vitest v5.1.2`) | `npm test` (`frontend`) | **5 passed / 0 failed** (1 test file, 3.85s tests, 11.77s total) |
| **Playwright E2E + axe-core** | Live Uvicorn server serving static `frontend/dist` + `/api/*` connected to Supabase PostgreSQL & live Gemini (`EXPECT_LIVE_GEMINI=1`): all 9 pages, 7-step Guided Judge Demo, Add Medicine + reload persistence, centered `<DetailModal>` reviews, Expiry → Diazepam integer Explore Redistribution + controlled-substance compliance checkbox, redistribution Approve→Dispatch→Complete, multi-turn AI Assistant, Explainable Analytics `How is this calculated?`, Scenario Simulator, Demo Reset, fixed full-height sidebar & multi-viewport responsiveness (`1280×720`, `1366×768`, `1440×900`, `1920×1080`, `390×844`) | `npm run e2e -- --reporter=list` (`frontend`) | **2 passed / 0 failed** (2.8m total, run prior to final dev-deps/doc split) |
| **Live PostgreSQL & Gemini Integration** | End-to-end API audit against Supabase PostgreSQL (`21,480` reference consumption rows, `5`/`34` standard + `3`/`3` official facilities/medicines) and live Gemini (`query_inventory` tool-calling across all 5 facilities + multi-turn follow-up + redistribution `complete` & `cancel`) | `audit_postgres_e2e.py` (temporary sessions cleaned up) | **Passed (exit 0)**: `GET /api/health` (`0.72s`), `POST /api/sessions` (`0.83s`), cold `/api/dashboard` (`3.67s`), cached-ref `/api/dashboard` (`1.88s`), `complete` (`1.68s`), `cancel` (`1.24s`), live Gemini Oxytocin (`23.16s`) & follow-up (`8.39s`) |

## 2. Accessibility Audit (`axe-core`)

- Executed `@axe-core/playwright` (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) against live rendered pages (Overview, Medicine Inventory).
- **Initial scan detected:** small-text color contrast ratios below 4.5:1 (`#FFFFFF` on `#0D9488`, `#64748B` on `#F5F7FA` / `#F1F5F9`, `#059669` on `#FFFFFF`).
- **Remediation applied:** updated text/filled-button tokens to palette-compliant high-contrast shades (`#0F766E`, `#475569`, `#047857`, `#B45309`, `#B91C1C`) while preserving `#0D9488` for borders, icons, and chart lines.
- **Post-fix scan result:** **0 critical or serious WCAG violations**.

## 3. Code Quality & Security Audits

| Check | Result | Notes |
|---|---|---|
| **Ruff (`ruff check`)** | **Passed (0 errors)** | Checked `backend/app` and `backend/tests`. |
| **ESLint (`npm run lint`)** | **0 errors** (1 fast-refresh warning) | Checked `frontend/src` (`useSession.jsx` hook export warning). |
| **Prettier (`prettier --write`)** | **Formatted** | All `src/**/*.{js,jsx,css}` formatted cleanly. |
| **Production Bundle (`vite build`)** | **Passed (17.10s)** | `vite v7.3.8` + `@vitejs/plugin-react v5.2.0`; lazy-loaded route chunks (`9.81 kB`–`40.44 kB` per page chunk). |
| **Python Dependency Audit (`pip_audit`)** | **0 vulnerabilities (`requirements.txt`)** | Scanned runtime production dependency list (`No known vulnerabilities found`). |
| **Node Dependency Audits (`npm audit`)** | **0 vulnerabilities (all 388 packages)** | Both `npm audit --audit-level=high` (CI gate) and `npm audit --omit=dev` passed with `0` vulnerabilities. |
| **Credential & Secret Scan** | **0 exposed secrets** | Only synthetic regex test input (`AIzaSyDummySecretValue1234567890`) in `test_security_concurrency_and_ai.py` across 88 candidate files & Git history. |
| **Render 512 MB / 0.1 CPU Footprint** | **176.8 MB WS / 235.5 MB Private peak** | Measured on live PostgreSQL startup (`1.07s` DB init) + full ML/cache load with `_MAX_CACHED_SESSIONS = 30`. |

## 4. Repository Size & Git Hygiene

- **Active branch:** `main` (sole branch)
- **Trackable repository files:** 88 files, **1.17 MB** (well below the 5 MB target and 10 MB limit)

## 5. Checks Not Executed Locally

- **Docker build (`docker build`) & live Render container run**: Not executed locally because Docker CLI is unavailable in this environment; `Dockerfile` and `.dockerignore` are configured for Render (`512 MB` RAM / `0.1` CPU) with optional container portability.
- **Lighthouse audit**: Not executed locally.
