# Database — Neon Postgres (free tier)

The backend stores summary history in a `summaries` table. Locally it
uses a SQLite file (`backend/summaries.db`, created automatically).
In production it uses **Neon Postgres — free tier, no card required**.

## 1. Create the free Neon database

1. Go to [neon.tech](https://neon.tech) and sign up (free tier).
2. Create a project (any region close to your Render service, e.g.
   Singapore or Frankfurt).
3. In the Neon dashboard, copy the **connection string** — it looks like:
   `postgresql://user:password@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`
4. The free tier includes 1 GB storage — far more than summary history needs.

## 2. Create the table

Option A — automatic: the backend creates the table itself on first
start (`Base.metadata.create_all` in `backend/app/main.py`). Nothing to do.

Option B — by hand: run `database/schema.sql` in the Neon SQL Editor.
It is the same table, written out explicitly.

## 3. Wire it to Render

1. In the Render dashboard, open the `summarizeai-api` web service.
2. Environment → add `DATABASE_URL` → paste the Neon connection string.
3. Save — Render redeploys, and the API now reads/writes Neon.

## 4. Wire the frontend to the backend

In `frontend/src/config.js`, set:

```js
window.SUMMARIZEAI_CONFIG = {
  apiBaseUrl: "https://summarizeai-api.onrender.com"
};
```

(Use your real Render URL.) Push to GitHub — Vercel redeploys — and the
History section appears. With `apiBaseUrl` empty, History stays off
and the site works exactly as before.
