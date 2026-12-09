# PharmIQ — Technical Evaluation & Verification Evidence

**Protected Submission Baseline (`d8285c2`):** Live at [https://pharmiq-2dzp.onrender.com](https://pharmiq-2dzp.onrender.com) (`96.68 / 100` official score: Code Quality `88`, Security `99`, Testing `97`, Efficiency `100`, Accessibility `100`, Problem Statement Alignment `100`).
**Current Repository State (`Phases A–E`):** Upgraded locally across all six evaluation criteria while preserving all existing UI/UX, domain logic, APIs, database schemas, and tests. Pending user approval for commit, push to `main`, and Render redeployment.

> [!IMPORTANT]
> Local test runs, complexity scores, and Lighthouse audits document reproducible verification results from this environment; they do not fabricate official rubric weights or guarantee a specific leaderboard score. Additionally, `docker build` could not be executed locally because the `docker` CLI is not installed on this workstation, and Linux `512 MB / 0.1 CPU` Render production behavior after `Phases A–E` will only be directly observable once redeployed.

---

## Executive Comparison: Protected Baseline (`d8285c2`) vs. Upgraded Local Build (`Phases A–E`)

| Metric | Baseline (`d8285c2`) | Verified Post-Upgrade (`Phases A–E`) | Change / Impact |
|---|---:|---:|---|
| **Backend Pytest Suite** | `23 passed` | **`35 passed` (`139.54s`)** | `+12` security, DB, negative-path, resilience, & characterization tests |
| **Backend Statement Coverage** | `88%` | **`95.73%`** (`3564 / 3723` stmts; rounded `96%`) | Genuine boundary/error-path coverage; no artificial exclusions |
| **Backend Max Cyclomatic Complexity** (`>= C` blocks) | `287` (`1,262`-line function) | **`37`** (`compute_expiry_intelligence`) | `-87.1%` peak complexity; `ai_service.py` MI raised `0.00 -> 11.04` (`A`-grade handlers) |
| **Backend Avg Cyclomatic Complexity** (`>= C` / All) | `32.79` (`>= C` blocks) | **`15.56`** (`>= C` blocks) / **`6.10`** (all blocks) | `-52.5%` average complexity across complex functions |
| **Backend Ruff Static Analysis** | Passed | **All checks passed** | Strict type annotations added across core modules |
| **Frontend Vitest Suite** | `9 passed` (`1` file) | **`15 passed`** (`2` files) | Added Expiry, Redistribution, Inventory Drawer, & Retry regression suite |
| **Frontend Test Coverage** | Baseline unmeasured | **`63.27%` stmts / `56.48%` branch / `64.93%` lines** | Measured via temporary `@vitest/coverage-v8` run (subsequently removed) |
| **Frontend ESLint** | `1` warning (`react-refresh`) | **`0 errors, 0 warnings`** | Context/hook split (`SessionProvider.jsx` / `sessionContext.js` / `useSession.js`) |
| **Frontend Max / Avg Complexity** | `107` / `5.49` (`254` funcs) | **`19` / `4.47`** (`326` funcs; **`0`** `>= 20`) | `-82.2%` peak component CC (`RedistributionPage` `1,456 -> 340` lines) |
| **8-Line Code Clones (`frontend/src`)** | `10` blocks | **`0` blocks** | Shared `DemandForecastLineChart` & `ModalShell` extractions |
| **Playwright E2E Workflows** | `3 passed` | **`3 passed` (`3.2m`)** | Live Gemini + Supabase PostgreSQL + Guided Demo + overflow checks (`5` viewports) |
| **Lighthouse Accessibility (9 Pages)** | `100 / 100` | **`100 / 100` on all 9 pages** | `0` failed accessibility audits across every route |
| **Axe-Core WCAG 2.1 AA Violations** | `0` | **`0` violations on all 9 pages** | Verified in live Playwright browser sessions |
| **Dependency Audits (`pip` & `npm`)** | Clean | **`0` Python / `0` npm high+ vulnerabilities** | Clean on both `pip-audit -r requirements.txt` & `npm audit --audit-level=high` |
| **Git Repository Size (`main`)** | `1.22 MB` (`87` files) | **`1.306 MB` (`144` tracked+staged files)** | `86.9%` headroom below the `10 MB` hackathon limit |

---

## 1. Code Quality Evidence

### Backend Modularization (`Phase B`)
- **AI Service Decomposition:** Replaced the `1,262`-line `_answer_open_ended_deterministic` monolith (`CC = 287`, `MI = 0.00`) in `backend/app/services/ai_service.py` with characterization-verified submodules: `ai_deterministic.py` (`MI 26.22`), `ai_entity_resolution.py` (`28.95`), `ai_explain_handlers.py` (`29.05`), `ai_gemini_tools.py` (`63.03`), `ai_history.py` (`31.06`), `ai_inventory_handlers.py` (`21.69`), `ai_redistribution_handlers.py` (`25.78`), `ai_response_builders.py` (`36.41`), and `ai_tool_inventory.py` (`34.73`), raising `ai_service.py` MI from `0.00` to `11.04` and `ai_tools.py` from `0.00` to `13.03`.
- **Domain Service Refactoring:**
  - `redistribution_service.py`: Extracted `redistribution_eligibility.py` (`MI 22.25`), `redistribution_transitions.py` (`MI 31.67`), and `redistribution_validation.py` (`MI 35.93`), dropping `sync_redistribution_proposals` (`CC 70`) below `20`.
  - `inventory_service.py`: Extracted `inventory_queries.py` (`MI 20.50`) and shared FEFO deduction/batch helpers (`list_inventory` `CC 62 -> <20`; `inventory_service.py` MI `5.61 -> 18.11`).
  - `forecasting/engine.py`: Split pair grouping, PO schedule/stockout horizon estimation, action/reason construction, and base-model fitting into focused typed functions (`98%` statement coverage).
- **Static Quality:** `ruff check app tests` passes with zero errors or warnings, enforcing modern typing, unused-import checks, and style consistency via `backend/pyproject.toml`.

### Frontend Modularization (`Phase C`)
- All 9 domain pages and shared modals were refactored into cohesive, single-purpose components preserving identical DOM structure, styling, accessibility attributes, and behavior:
  - `RedistributionPage.jsx`: `1,456 -> 340` lines (`CC 107 -> <=19`) via `components/redistribution/`
  - `AssistantPage.jsx`: `1,299 -> 424` lines (`CC 42 -> <=19`) via `components/assistant/`
  - `ProcurementPage.jsx`: `940 -> 274` lines (`CC 42 -> <=19`) via `components/procurement/`
  - `InventoryPage.jsx` (`868 -> 330` lines) & `InventoryDrawers.jsx` (`925 -> 8`-line compatibility barrel) via `components/inventory/` + shared `ModalShell`
  - `AnalyticsPage.jsx` (`795 -> 247` lines), `StockoutsPage.jsx` (`755 -> 300` lines), `ExpiryPage.jsx` (`639 -> 189` lines), `GuidedDemoModal.jsx` (`551 -> 235` lines), `OverviewPage.jsx` (`496 -> 222` lines)
- Extracted shared `DemandForecastLineChart.jsx`, removed 3 unused npm dependencies (`@radix-ui/react-slot`, `@radix-ui/react-tabs`, `class-variance-authority`), resolved the ESLint `react-refresh` warning (`0 errors, 0 warnings`), eliminated all `10` eight-line clones in `frontend/src` (`0` remaining in frontend; `1` benign parameter-passing window in `redistribution_service.py`), and achieved `max CC = 19` (`avg = 4.47`) across all `326` JS/JSX functions.

---

## 2. Security Evidence

- **CSV Formula Injection Prevention (`CWE-1236`):** `backend/app/services/analytics_service.py` sanitizes untrusted string cells prefixed with `=`, `+`, `-`, `@`, `\t`, or `\r` via `_sanitize_csv_cell()`, verified by `test_csv_formula_injection_sanitization`.
- **Secret Management & Safe Test Fixtures:** No real API keys, PostgreSQL passwords, or `.env` files are tracked or staged (`git ls-files` scan verifies zero Google `AIza...` keys and zero real secrets; only explicitly fake unit-test strings in `test_database_connection.py` and dynamically concatenated dummy test fixtures in `test_security_concurrency_and_ai.py` appear). `.env` and `*.db` are excluded in both `.gitignore` and `.dockerignore`. Log entries pass through `sanitize_log_text()` to scrub credentials.
- **Session Isolation & Auth:** Anonymous sessions require HMAC-SHA256 signed `X-Session-Token` headers checked with constant-time `hmac.compare_digest` and enforced `session_ttl_hours` expiration (`24h`), strictly isolating every workspace mutation and `ai_messages` thread by `session_id`. Production mode (`APP_ENV=production`) fails fast if `SESSION_SECRET` is empty or ephemeral.
- **Database Safety:** All queries run through parameterized placeholders (`UnifiedCursor` automatically translating `?` safely outside SQL string literals to `%s` for PostgreSQL `psycopg` pools vs SQLite).
- **Network & AI Hardening:** FastAPI enforces CORS allowlists (auto-including `RENDER_EXTERNAL_URL`), `524,288`-byte body limits (`HTTP 413`), bounded per-IP API rate limiting (`_MAX_TRACKED_IPS = 2048`, `HTTP 429`), security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `/api` `Cache-Control: no-store`), non-root container execution (`appuser`), unhandled exception masking, read-only AI tool allowlisting, clinical/mutation guardrails, and clean dependency audits (`0` high/critical issues in `pip-audit` and `npm audit --audit-level=high`).

---

## 3. Efficiency Evidence

- **Bounded Memory Caches (512 MB Free-Tier Protection):**
  - `_MAX_CACHED_SESSIONS = 30` in `session_service.py` (eviction drops RAM caches only; PostgreSQL/SQLite records remain intact).
  - `_MAX_BASE_FORECAST_ENTRIES = 1024` and `_MAX_REF_HISTORY_ENTRIES = 12` thread-safe LRU caches in `forecasting/engine.py`.
  - `_MAX_TRACKED_IPS = 2048` stale-swept bucket cap in `main.py`.
- **Single-Origin & Slim Runtime Packaging:** Separated `backend/requirements-dev.txt` (`pytest`, `pytest-cov`, `ruff`, `pip-audit`) from production `backend/requirements.txt`; Dockerfile uses multi-stage `node:22-alpine` + `python:3.12-slim` with `OPENBLAS_NUM_THREADS=1`, `OMP_NUM_THREADS=1`, `MKL_NUM_THREADS=1`, and `NUMEXPR_NUM_THREADS=1`.
- **Measured Local Server Performance (`127.0.0.1:8117`, connected live to remote Supabase PostgreSQL):**
  - Cold app startup (`uvicorn` ready on `/healthz`): **`14.73s`**
  - `/api/health`: **`0.42s`**
  - Cold session `/api/dashboard`: **`5.09s`** -> Warm cache `/api/dashboard`: **`0.67s`**
  - Memory footprint: **`211.0 MB`** Working Set (`236.6 MB` Private Bytes) at boot; **`50.3 MB`** Working Set (`276.1 MB` Private Bytes) after full E2E + 9-page Lighthouse suite.
  - *(Note: Exact startup/cold latency on Render's `0.1 CPU / 512 MB` Singapore instance depends on platform CPU throttling and network distance after redeployment.)*

---

## 4. Testing & Integration Evidence

| Test Suite | Scope & Isolation | Observed Result |
|---|---|---|
| **Backend (`pytest tests --cov=app`)** | Isolated temp SQLite WAL per test; unit, characterization (`test_ai_characterization.py`), PG pool mock & rollback (`test_database_connection.py`), negative & resilience paths (`test_negative_and_resilience.py`), security/concurrency (`test_security_concurrency_and_ai.py`), forecasting, expiry, redistribution, procurement, inventory, analytics | **`35 / 35 passed` (`139.54s`), `95.73%` statement coverage** (`3564 / 3723`; 100% on `config.py`, `schemas.py`, `analytics_service.py`, `formatters.py`, `logging.py`; 98–99% on `engine.py`, `api.py`, `session_service.py`, `expiry_service.py`, `procurement_service.py`, `redistribution_validation.py`, `ai_tools.py`) |
| **Frontend (`vitest run --pool=forks`)** | Component, routing, drawer/modal validation, delayed-PO UI, history persistence, & API 401/503 recovery tests | **`15 / 15 passed`** (`2` files: `App.test.jsx` `9`, `WorkflowsAndRetries.test.jsx` `6`; **`63.27%` stmts / `56.48%` branches / `64.93%` lines**) |
| **Playwright E2E (`e2e/pharmiq.spec.js`)** | Full Chromium E2E against `:8117` backed by live Supabase PostgreSQL & live Gemini (`EXPECT_LIVE_GEMINI=1`), verifying all 9 routes, Add Medicine DB persistence, 7-step Guided Demo, INR checks, & 5-viewport layout bounds (`1280x720`, `1366x768`, `1440x900`, `1920x1080`, `390x844`) | **`3 / 3 passed` (`3.2m`)** (`0px` horizontal overflow; all test sessions cleaned from Supabase after run) |
| **Live Gemini Multi-Turn & Fallback Check** | Isolated PostgreSQL session multi-turn query + history check (`gemini-3.5-flash-lite`), plus `GEMINI_API_KEY=""` fallback check | Live Gemini `provider='gemini'`, `model='gemini-3.5-flash-lite'`, `is_gemini=True`, `4` persisted `ai_messages` rows (`['user', 'assistant', 'user', 'assistant']`); Fallback `provider='deterministic_fallback'`, `is_gemini=False`, `5` facility rows for cross-network Oxytocin |

---

## 5. Accessibility Evidence

Verified on all 9 routes (`/`, `/inventory`, `/stockouts`, `/expiry`, `/redistribution`, `/procurement`, `/assistant`, `/analytics`, `/simulator`) against live compiled production build (`dist/` served by `:8117`):
- **Lighthouse Accessibility:** `100 / 100` (`failed = 0` checks) on every single one of the **9 pages**.
- **Axe-Core WCAG 2.1 AA:** `0` violations across every single one of the **9 pages**.
- **Interaction & Layout:** Persistent landmark navigation in `AppLayout`, accessible Radix/custom `ModalShell` focus trapping & Escape dismissal, keyboard-clickable summary cards/tabs, semantic status pills paired with text, and zero horizontal overflow verified from `390x844` mobile to `1920x1080` desktop.

---

## 6. Problem Statement Alignment

All core requirements map directly to verified UI workflows, backend calculations, and passing tests documented in [docs/requirement-traceability.md](docs/requirement-traceability.md), including the official `VAL-FAC-A/B/C` × `VAL-MED-X/Y/Z` validation matrix (`test_official_problem_statement_validation_scenario`):
1. Detects **Facility A** `Medicine X` critical `~4`-day stockout (`5` units at `~1.25/day`).
2. Flags **Facility B** near-expiry batch (`40` expiring in `25d`, predicted unused before expiry).
3. Validates all 7 transfer constraints (`safety_stock >= 10.0`, whole units, lane, storage, recipient consumption, arrival window).
4. Enforces human confirmation (`400` without `confirm: true`) and transitions `proposed` -> `approved_reserved` -> `in_transit` -> `completed`.
5. Updates post-transfer stock coverage and deduplicated `/api/analytics` completed transfer impact inside isolated judge demo sessions.
