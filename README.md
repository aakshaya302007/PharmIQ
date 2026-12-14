
# PharmIQ — Healthcare Supply Chain Intelligence

*Stay stocked. Save lives.*

**Live Demo:** [Explore PharmIQ](https://pharmiq-2dzp.onrender.com)

## Overview

PharmIQ is an AI-assisted healthcare supply-chain platform that helps hospitals predict medicine shortages, prevent expiry wastage, safely redistribute inventory and optimize procurement.

## Problem Statement

Hospitals experience medicine shortages while usable medicines expire at neighboring facilities. Fragmented inventory tracking and inefficient procurement lead to unnecessary expenses, medicine wastage and risks to patient care.

## Key Features

- **Stockout Prediction:** Forecasts medicine demand for 7, 14 and 30 days using machine learning.
- **Expiry Intelligence:** Identifies near-expiry medicines using FEFO (First-Expired, First-Out).
- **Smart Redistribution:** Recommends inter-hospital transfers through seven safety checks and human approval.
- **Procurement Optimization:** Calculates purchasing requirements and costs in INR.
- **Scenario Simulator:** Simulates demand surges, supplier delays and transport disruptions.
- **AI Assistant:** Provides database-grounded insights using Google Gemini with a rule-based fallback.

## What Makes PharmIQ Different?

- Prioritizes redistribution before purchasing new medicines.
- Integrates demand forecasting, expiry management and procurement into one platform.
- Preserves donor safety stock and validates cold-chain and controlled-substance requirements.
- Provides explainable recommendations without allowing autonomous AI inventory modifications.

## Tech Stack

| Component | Technology |
|---|---|
| Frontend | React, Vite, Tailwind CSS, Recharts |
| Backend | Python, FastAPI |
| Machine Learning | scikit-learn, Ridge Regression |
| AI | Google Gemini |
| Database | Supabase PostgreSQL, SQLite |
| Deployment | Docker, Render |

## Getting Started

**Prerequisites:** Python 3.12+ and Node.js 22+

Create a `.env` file using `.env.example`.

Database and Gemini API credentials are optional for local fallback mode.

### Backend

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

```powershell
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
```

```bash
# macOS/Linux
source .venv/bin/activate
```

```bash
pip install -r requirements-dev.txt
uvicorn app.main:app --port 8080 --reload
```

### Frontend

Open a separate terminal from the project root:

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173 and select **Guided Demo**.

### Docker (Alternative)

```bash
docker build -t pharmiq .
docker run -p 8080:8080 --env-file .env pharmiq
```

## Healthcare Impact

- Supports uninterrupted medicine availability.
- Reduces avoidable expiry wastage.
- Supports cost-efficient procurement.
- Promotes safer medicine redistribution.

## Limitations

- Uses synthetic data, not real patient records.
- Transfers and procurement actions are simulated.
- Forecasting depends on historical consumption data.
- Free-tier hosting may experience cold-start delays.

## Credits

Built using Google Gemini, scikit-learn, FastAPI, React, Supabase and other open-source libraries.

Synthetic dataset generated through `database/seed.py`.
