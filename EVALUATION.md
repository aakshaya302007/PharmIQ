# PharmIQ Verification & Evaluation Report

**Official Public Deployment (Render):** [https://pharmiq-2dzp.onrender.com](https://pharmiq-2dzp.onrender.com)

> [!IMPORTANT]
> **Verification Scope (Local Production Build vs. Public Render Deployment):**
> - **Local Production-Build Verification:** All test suites, security audits, Playwright E2E, `axe-core` WCAG 2.1 AA, and 9-page Lighthouse Accessibility (`100/100`) results below were executed locally against the current working tree serving the compiled `frontend/dist` bundle and FastAPI API (`127.0.0.1:8115`) connected to live Supabase PostgreSQL and Gemini (`EXPECT_LIVE_GEMINI=1`).
> - **Public Render Deployment (`https://pharmiq-2dzp.onrender.com`):** Hosts the live Render Docker service from `main`; changes in the current local working tree (discoverability tabs, contrast/ARIA fixes, and updated regression tests) require commit/push to `main` and Render redeploy before taking effect publicly.

## 1. Automated Testing & Coverage

| Suite | Scope | Command | Result |
|---|---|---|---|
| **Backend Pytest + Coverage** | Forecasting, FEFO expiry & batch eligibility reasons (including On-Hand/Reserved/In-Transit/Unreserved accounting), 7-rule redistribution constraints, controlled-substance attestation enforcement (`400` without `controlled_compliance_ack`), official A/B/C validation scenario, procurement offset & deduplication, inventory data-entry & movement ledger, INR formatting, session isolation, `_MAX_CACHED_SESSIONS = 30` eviction persistence, SQLite WAL concurrency, 11-tool AI Decision Intelligence (44 open-ended + 7 explainability queries + multi-turn context + chronological PostgreSQL/SQLite `ai_messages` persistence + prompt/SQL injection & mutation guards) | `.\backend\.venv\Scripts\python.exe -m pytest backend\tests --cov=backend\app --cov-report=term-missing -c backend\pyproject.toml` | **23 passed / 0 failed** (126.26s); **88% total backend coverage** (`3,528` stmts, `413` miss; `analytics_service.py`: 100%, `schemas.py`: 99%, `expiry_service.py`: 98%, `procurement_service.py`: 97%, `api.py`: 95%, `engine.py`: 93%, `scenario_service.py`: 93%, `seed_loader.py`: 92%, `redistribution_service.py`: 91%, `ai_tools.py`: 91%, `config.py`: 90%, `session_service.py`: 90%, `inventory_service.py`: 89%, `ai_service.py`: 88%) |
| **Frontend Vitest + RTL** | Status badges (including Confirmed/Delayed/Recommended), loading/error states, ExplainabilityCard, Overview KPIs & INR formatting, Inventory batch breakdown modal, AI conversation history persistence across navigation/reload, Procurement tabs & Delayed Orders filter, Reports & Analytics ARIA tabs, Stockout Predictions collapsible chart, Scenario Simulator auto-focus (`vitest v5.1.2`) | `npm test` (`frontend`) | **9 passed / 0 failed** (1 test file, 3.58s tests, 9.60s total) |
| **Playwright E2E + 9-Page axe-core** | Live Uvicorn server (`127.0.0.1:8115`) serving built `frontend/dist` + `/api/*` connected to live Supabase PostgreSQL & live Gemini (`EXPECT_LIVE_GEMINI=1`, model `gemini-3.5-flash-lite`): all 9 pages, 7-step Guided Judge Demo, Add Medicine + reload persistence, collapsible Stockouts chart, centered `<DetailModal>` reviews, Expiry → Diazepam integer Explore Redistribution + controlled-substance checkbox, redistribution Approve→Dispatch→Complete, Procurement tabs + Delayed Orders filter, live Gemini AI Assistant multi-turn + `ai_messages` persistence across navigation & hard reload, Analytics 3-tab navigation, Scenario Simulator `#simulation-impact` focus transfer, Demo Reset, fixed full-height sidebar & multi-viewport responsiveness (`1280×720`, `1366×768`, `1440×900`, `1920×1080`, `390×844`), plus dedicated 9-page WCAG 2.1 AA audit (`@axe-core/playwright`) | `npx playwright test` (`frontend`, temporary test sessions cleaned) | **3 passed / 0 failed** (3.8m total; **0 WCAG 2.1 AA violations** across all 9 routes) |
| **9-Page Lighthouse Accessibility** | Headless Chromium Lighthouse Accessibility audit (`1280×800`, desktop) across all 9 routes (`/`, `/inventory`, `/stockouts`, `/expiry`, `/redistribution`, `/procurement`, `/assistant`, `/analytics`, `/simulator`) against live local server | `lighthouse` (`onlyCategories: ['accessibility']`, scratch runner) | **100 / 100 on all 9 pages** (`failed=0` audits on every route) |
| **Live PostgreSQL & Gemini Integration** | End-to-end API audit against Supabase PostgreSQL (`21,480` reference consumption rows, `5`/`34` standard + `3`/`3` official facilities/medicines) and live Gemini (`query_inventory` tool-calling across all 5 facilities + multi-turn follow-up + redistribution `complete` & `cancel`) | Verified via live Playwright E2E (`EXPECT_LIVE_GEMINI=1`) and `audit_postgres_e2e.py` (temporary sessions cleaned up) | **Passed (exit 0)**: `GET /api/health` (`0.72s`), `POST /api/sessions` (`0.83s`), cold `/api/dashboard` (`3.67s`), cached-ref `/api/dashboard` (`1.88s`), `complete` (`1.68s`), `cancel` (`1.24s`), live Gemini Oxytocin (`23.16s`) & follow-up (`8.39s`) |

## 2. Accessibility Audit (`axe-core` & Lighthouse)

- Executed `@axe-core/playwright` (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) and **Google Lighthouse (Accessibility)** across all 9 rendered routes: Overview (`/`), Medicine Inventory (`/inventory`), Stockout Predictions (`/stockouts`), Expiry Intelligence (`/expiry`), Smart Redistribution (`/redistribution`), Procurement Planning (`/procurement`), AI Assistant (`/assistant`), Reports & Analytics (`/analytics`), and Scenario Simulator (`/simulator`).
- **Detected & remediated during audit:**
  - Contrast ratios below `4.5:1` on muted grey/red/green text tokens (`#DC2626` on `#F5F7FA` at `4.49:1` in Overview Expiry Summary; `#059669` on `#FFFFFF` at `3.76:1` in Stockout Predictions) → updated to WCAG AA compliant `#B91C1C` (`6.0:1`), `#C2410C`, `#B45309`, and `#047857` (`5.48:1`).
  - WCAG 2.5.3 Label-in-Name mismatches (`InventoryPage` action/details buttons, `AssistantPage` New button, `ProcurementPage` Delayed Orders summary button) → aligned `aria-label` strings / visible label semantics.
- **Post-fix verified scores:**
  - **Overview (`/`):** Lighthouse **100/100** (`failed=0`), axe-core **0 violations**
  - **Medicine Inventory (`/inventory`):** Lighthouse **100/100** (`failed=0`), axe-core **0 violations**
  - **Stockout Predictions (`/stockouts`):** Lighthouse **100/100** (`failed=0`), axe-core **0 violations**
  - **Expiry Intelligence (`/expiry`):** Lighthouse **100/100** (`failed=0`), axe-core **0 violations**
  - **Smart Redistribution (`/redistribution`):** Lighthouse **100/100** (`failed=0`), axe-core **0 violations**
  - **Procurement Planning (`/procurement`):** Lighthouse **100/100** (`failed=0`), axe-core **0 violations**
  - **AI Assistant (`/assistant`):** Lighthouse **100/100** (`failed=0`), axe-core **0 violations**
  - **Reports & Analytics (`/analytics`):** Lighthouse **100/100** (`failed=0`), axe-core **0 violations**
  - **Scenario Simulator (`/simulator`):** Lighthouse **100/100** (`failed=0`), axe-core **0 violations**

## 3. Code Quality & Security Audits

| Check | Result | Notes |
|---|---|---|
| **Ruff (`ruff check`)** | **Passed (`All checks passed!`)** | Checked `backend/app` and `backend/tests`. |
| **ESLint (`npm run lint`)** | **0 errors** (1 fast-refresh warning) | Checked `frontend/src` (`useSession.jsx` hook export warning). |
| **Production Bundle (`vite build`)** | **Passed (11.64s)** | `vite v7.3.8` + `@vitejs/plugin-react v5.2.0`; lazy-loaded route chunks (`10.35 kB`–`40.46 kB` per page chunk). |
| **Python Dependency Audit (`pip_audit`)** | **0 vulnerabilities (`requirements.txt`)** | Scanned runtime production dependency list (`No known vulnerabilities found`). |
| **Node Dependency Audits (`npm audit`)** | **0 vulnerabilities** | Both `npm audit --audit-level=high` (CI gate) and `npm audit --omit=dev` passed with `0` vulnerabilities. |
| **Credential & Secret Scan** | **0 exposed secrets** | Only non-secret URI scheme prefix in `backend/app/config.py:73` and synthetic regex test string in `test_security_concurrency_and_ai.py:213` across tracked files. |

## 4. Repository Size & Git Hygiene

- **Active branch:** `main` (sole branch)
- **Trackable repository files:** 87 files, **1.22 MB** (strictly below the 10 MB limit)

## 5. Checks Not Executed Locally

- **Docker build (`docker build`) & post-change live Render redeploy verification**: `docker build` was not executed locally because Docker CLI is unavailable in this environment, and the current uncommitted local updates have not yet been pushed or re-verified on `https://pharmiq-2dzp.onrender.com` (public Render serves the previously deployed `main` commit until push/redeploy). `Dockerfile` and `.dockerignore` remain configured for Render (`512 MB` RAM / `0.1` CPU) and `PORT` binding.
