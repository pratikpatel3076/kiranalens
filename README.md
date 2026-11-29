# KiranaLens

KiranaLens is an AI-powered cash-flow credit underwriting tool for kirana (small Indian retail) stores. It scores lending risk from UPI and cash transaction patterns instead of formal credit history, streams AI narratives for lenders and store owners via Groq, and alerts when a store's financial health degrades.

![AI narrative streaming live](docs/demo.png)

## What it does

- Ingests 6–12 months of daily transaction data (synthetic generator, CSV, JSON, or Google Pay PDF export)
- Runs two independent scoring paths: explainable rule-based engine + logistic regression ML model trained at boot
- Streams an AI credit narrative via Groq (openai/gpt-oss-120b): lender brief, plain-language merchant explanation, and 3 specific improvement actions
- Automatically generates alerts when a store's score drops 8+ points between evaluations
- Persists all scores, history, and alerts in MongoDB with fingerprint-based cache invalidation

## Stack

| Layer | Technology |
|---|---|
| Backend | Node.js + Express (ESM), Mongoose + MongoDB |
| ML | In-process logistic regression trained on synthetic stores at boot |
| AI | Groq API — openai/gpt-oss-120b — streaming SSE |
| Frontend | Single-file React dashboard (CDN); served statically by Express in production |
| Infra | Docker Compose (Express + mongo:7) |

## Run it

### Docker (recommended)

```bash
# Windows PowerShell
$env:GROQ_API_KEY="your_groq_key_here"
docker-compose up --build

# Mac/Linux
GROQ_API_KEY=your_groq_key_here docker-compose up --build
```

Then open `http://localhost:4000` in a browser. Three stores are seeded automatically on first boot.

### Local dev (without Docker)

```bash
cd server
cp .env.example .env    # add your GROQ_API_KEY and set MONGO_URI to localhost
npm install
npm start               # http://localhost:4000
```

For local dev without Docker, open `client/index.html` directly in a browser while the server runs on :4000.

## API

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/stores` | List all stores |
| POST | `/api/stores/generate` | Generate a synthetic store |
| POST | `/api/stores/upload` | Upload a real export (CSV, JSON, GPay PDF ≤10 MB) |
| GET | `/api/stores/:id` | Raw transaction data |
| GET | `/api/stores/:id/score` | Dual score — rule-based + ML model |
| GET | `/api/stores/:id/narrative` | SSE stream — AI credit narrative via Groq |
| GET | `/health` | Service status, MongoDB connection state, uptime |

### Upload formats supported

- KiranaLens canonical daily-aggregate CSV (`date,upiAmount,cashAmount,upiTxnCount,cashTxnCount`)
- Same schema as JSON
- Google Pay "Get Statement" PDF — direction parsed from statement text ("Received from" vs "Paid to"); only inbound rows count as revenue. Bank names, account digits and UPI IDs are never stored or logged.

### Score response shape

```json
{
  "ruleBasedScore": { "score": 74, "recommendation": "APPROVE", "suggestedLoanRange": [64000, 192000], "factors": [] },
  "modelScore":     { "score": 100, "recommendation": "APPROVE", "suggestedLoanRange": [64000, 192000], "factors": [] },
  "avgDailySales": 4268,
  "avgMonthlyRevenue": 128039,
  "latestAlert": null
}
```

### Narrative SSE format

```
data: {"text": "chunk"}   ← repeated
data: [DONE]              ← stream end
```

## Scoring — two independent paths, same output shape

### Rule-based (explainable baseline)

Five hand-tuned factors, 0–100 total:

| Factor | Range | Signal |
|---|---|---|
| Revenue stability | 0–30 | Lower day-to-day volatility scores higher |
| Sales trend | −10 to +20 | Growing vs shrinking revenue over time |
| Digital payment adoption | 0–20 | UPI share — verifiable and traceable |
| Resilience to disruptions | 0–20 | Frequency of severe low-sales days |
| Inventory/restock consistency | 0–10 | Regularity of restock intervals |

Every factor score is answerable in one sentence — designed to be explainable to both lenders and store owners.

### Model-based (learned pattern)

Logistic regression trained at server boot on ~500 synthetic stores, labeled by the generator's latent parameters (volatility, bad-patch probability, UPI adoption, revenue scale) — independent of the rule engine, so the two scores can legitimately disagree.

Per-feature weights are projected onto the same five factor labels so both breakdowns render identically in the dashboard.

> This model has not been validated against real transaction data. Treat its output as experimental.

### Decision bands (both paths)

**≥ 70** → APPROVE · **45–69** → REVIEW · **< 45** → REJECT

Suggested loan range is sized off estimated monthly revenue.

## Structure

```
kiranalens/
  Dockerfile              root-level build for Railway / Render / Docker
  railway.json            Railway one-click deploy config
  docker-compose.yml      local full-stack dev (Express + mongo:7)
  client/
    index.html            React dashboard — Dashboard / Upload / Store Report / AI Analysis tabs
  server/
    Dockerfile            server-only local build
    .env.example          environment variable template
    models/               Store.js, StoreScore.js — Mongoose schemas
    dataGenerator.js      synthetic daily UPI+cash transactions
    scoring.js            rule-based scoring engine
    ml/model.js           logistic regression trained at boot
    ai/narrative.js       Groq streaming SSE narrative
    ai/alert.js           Groq alert generation on score drops
    normalizers/          CSV/JSON upload router + GPay PDF parser
    index.js              Express API, static client serving, MongoDB connect
```

## Deployment

### Railway
1. Push this repo to GitHub.
2. Create a new Railway project → Deploy from GitHub repo.
3. Set these environment variables in Railway's dashboard:
   - GROQ_API_KEY — your Groq API key
   - MONGO_URI — your MongoDB Atlas connection string
4. Railway auto-detects railway.json and uses the root Dockerfile.
5. The /health endpoint is used for health checks.

### Render
1. Create a new Web Service → connect your GitHub repo.
2. Set Build Command: docker build -t kiranalens .
3. Set Start Command: docker run -p 4000:4000 kiranalens
4. Add environment variables: GROQ_API_KEY and MONGO_URI (Atlas).

### MongoDB Atlas (required for both)
Create a free M0 cluster at mongodb.com/atlas. Use the connection string as MONGO_URI.
