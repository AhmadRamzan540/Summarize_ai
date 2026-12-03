# SummarizeAI

Transformer-based AI text summarization that runs **entirely in your browser**.
Paste a long article, essay or report and get a short, faithful summary from
BART-large — Meta AI's full-size BART model fine-tuned for summarization.
Nothing is uploaded; your text never leaves your device.

> **Live demo:** deploy the `frontend/` folder on Vercel (see below).

## How it works

```
┌─────────────────────────────┐
│  Frontend (Vercel, static)  │
│  index.html + src/main.js   │
│  BART-large via Transformers│
│  .js — runs in the browser  │
│  WebAssembly engine (no     │
│  WebGPU — it gave wrong     │
│  output for this model)     │
└──────────────┬──────────────┘
               │ optional: History only
               │ (no backend = site still
               │  works fully, History off)
               ▼
┌─────────────────────────────┐
│  Backend (Render, free)     │
│  FastAPI + SQLAlchemy       │
│  GET  /api/health           │
│  POST /api/summaries        │
│  GET  /api/summaries        │
│  DELETE /api/summaries/{id} │
└──────────────┬──────────────┘
               │
               ▼
┌─────────────────────────────┐
│  Database (Neon, free)      │
│  Postgres — summaries table │
│  (SQLite file for local dev)│
└─────────────────────────────┘
```

The model itself is **not** served by the backend. It downloads once
(~466 MB, quantized) from Hugging Face into the visitor's browser cache
on first use, then runs locally. The backend only stores summary
**history** — and only when you connect one.

## Project structure

```
summarizeai/
├── README.md                 # this file
├── .gitignore
├── render.yaml               # Render blueprint — backend, free tier
├── frontend/                 # static site → Vercel
│   ├── index.html            # markup (links src/styles.css + src/*.js)
│   ├── package.json          # dev/preview scripts (no build step)
│   ├── vercel.json           # static deploy config
│   └── src/
│       ├── config.js         # apiBaseUrl — empty = no backend, History off
│       ├── main.js           # all summarizer logic + History feature
│       └── styles.css        # editorial design (paper, deep green, IBM Plex)
├── backend/                  # FastAPI → Render
│   ├── app/
│   │   ├── main.py           # app + CORS + /api/health
│   │   ├── database.py       # engine/session, DATABASE_URL or SQLite
│   │   ├── models.py         # Summary table model
│   │   ├── schemas.py        # Pydantic request/response schemas
│   │   └── routes/
│   │       └── summaries.py  # POST/GET/DELETE /api/summaries
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .env.example          # DATABASE_URL (empty = local SQLite)
└── database/
    ├── schema.sql            # summaries table (Postgres / Neon)
    └── README.md             # free Neon setup + Render wiring
```

## The model

- **Model:** `Xenova/bart-large-cnn` — BART-large (406M parameters),
  8-bit quantized, fine-tuned on CNN / DailyMail.
- **Runtime:** Transformers.js + ONNX Runtime, **WebAssembly only**.
  WebGPU is forced off (`createPipeline(lib, false)`): WebGPU execution
  produced garbage output that ignored the input (a repetition loop),
  and the page only falls back on errors — not on bad output. WASM is
  slower but correct in every modern browser.
- **Decoding:** beam search (4 beams), `no_repeat_ngram_size: 3`,
  `repetition_penalty: 1.5`, `early_stopping: true`, and
  `min_new_tokens: 0` — the model's own `generation_config` sets
  `min_length: 56` as the default, so omitting it would *not* remove
  the floor; a forced floor makes the model pad with loops on short inputs.
- **Chunking:** up to 1,024 tokens per pass, so documents are split at
  sentence boundaries into ~900-token chunks; chunk summaries are joined
  and, if still long, passed through once more (max 2 passes).
- **Lengths:** Short (20–60 words), Medium (50–130), Long (80–200).

## Run it locally

### Frontend only (no backend — History off)

```bash
cd frontend
npx serve -l 4173 .        # or: python3 -m http.server 4173
# open http://localhost:4173
```

### Backend only (SQLite, no setup needed)

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
# health:  curl http://localhost:8000/api/health
# docs:    http://localhost:8000/docs
```

### Frontend + backend together

Start the backend as above, then in `frontend/src/config.js` set:

```js
window.SUMMARIZEAI_CONFIG = { apiBaseUrl: "http://localhost:8000" };
```

Reload the frontend — the History section appears and every new summary
is saved. Set `apiBaseUrl` back to `""` to turn History off again.

## Deploy (all free)

### 1. Database — Neon (free)

See `database/README.md`. Short version: create a free project at
[neon.tech](https://neon.tech), copy the connection string. The table is
created automatically on first backend start; `database/schema.sql`
is the same table written out by hand.

### 2. Backend — Render (free)

Option A — blueprint (recommended):

1. Push this repo to GitHub.
2. Render dashboard → **New → Blueprint** → pick the repo.
3. Render reads `render.yaml` and creates the `summarizeai-api` web
   service (free plan). Set the `DATABASE_URL` env var to your Neon
   connection string when prompted.
4. Wait for the deploy, then check `https://<your-service>.onrender.com/api/health`.

Option B — manual: **New → Web Service** → connect the repo →
Root Directory `backend` → Build Command `pip install -r requirements.txt`
→ Start Command `uvicorn app.main:app --host 0.0.0.0 --port $PORT` →
add the `DATABASE_URL` env var.

> Render free tier sleeps after ~15 minutes idle; the first request
> after that takes ~30–60 seconds to wake the service. History still
> works — the frontend just waits. Summarization itself never depends
> on the backend.

### 3. Frontend — Vercel (free)

1. Push this repo to GitHub.
2. Vercel dashboard → **Add New → Project** → import the repo.
3. **Root Directory:** `frontend` (important — the site lives there).
4. Framework Preset: **Other**. Build Command: leave empty
   (static site, no build step). Output Directory: leave empty.
5. Deploy. Your site is live at `https://<project>.vercel.app`.
6. To enable History, set `apiBaseUrl` in `frontend/src/config.js`
   to your Render URL (step 2) and push again — Vercel redeploys.

## API

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/health` | `{"status": "ok", ...}` |
| POST | `/api/summaries` | Save a summary. Body: `original_text`, `summary_text`, `model`, `input_words`, `output_words`. Returns the saved record (201). |
| GET | `/api/summaries?limit=20` | List newest first. `limit` 1–100, default 20. |
| DELETE | `/api/summaries/{id}` | Delete one record (204). |

Interactive docs at `/docs` when the backend is running.

## Notes

- The site works with **no backend at all**: summarization is 100%
  client-side. History is an optional add-on, never a requirement.
- First visit downloads the model (~466 MB) from Hugging Face and
  caches it in the browser; later visits run offline from cache.
- Built by Ahmad Ramzan.
