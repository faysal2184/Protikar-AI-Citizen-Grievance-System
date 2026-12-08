# Nagorik Protikar — National AI Citizen Grievance & Redress Grid

Production-grade national AI citizen grievance triage platform for Bangladesh:
Doptor seat-based routing, Two-Key verification, SLA escalation, and Uber H3
disaster command — with a React frontend, an Express backend, a Prisma/PostGIS
database schema, and the JanataVoice-BD AI triage microservice.

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/` | React frontend (portals, i18n, API client, shared types) |
| `server.ts` | Express backend serving the API and the Vite frontend |
| `src/server/` | Auth/RBAC, workflow & SLA engine, organogram, AI triage orchestrator |
| `prisma/` | Prisma schema + seed for PostgreSQL 16 / PostGIS |
| `database/` | PostGIS init SQL migration (auto-applied by docker-compose) |
| `contracts/` | OpenAPI spec and webhook event schema |
| `ai_service/` | JanataVoice-BD FastAPI triage microservice (CPU-only) |
| `docker-compose.yml` | Local PostGIS, Redis, Kafka, MinIO, Vault |

## Prerequisites

- Node.js 20+
- PostgreSQL 16 + PostGIS (optional for UI-only runs; the dev server keeps
  workflow state in memory, but the schema is required for production)
- Python 3.10–3.12 (only for the AI microservice)

## Full-stack setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Configure secrets:

   ```bash
   cp .env.example .env
   ```

   Set at minimum `GEMINI_API_KEY` (optional fallback triage), `JWT_SECRET`,
   and `DEMO_ACCESS_PASSWORD`. Point `AI_TRIAGE_URL` at your triage service
   (defaults to `http://127.0.0.1:8000/triage`).

3. Run the frontend + backend together (Express serves the Vite app on port 3000):

   ```bash
   npm run dev
   ```

   Open http://localhost:3000.

4. Production build:

   ```bash
   npm run build
   npm start
   ```

## Database (PostgreSQL + PostGIS)

Start the database stack (the SQL migration in `database/migrations/` is applied
automatically on first boot):

```bash
docker compose up -d postgres-postgis
```

The Prisma schema (`prisma/schema.prisma`, with H3 spatial indexes and the
SHA-256 ledger) expects `DATABASE_URL` in `.env`, e.g.:

```
DATABASE_URL="postgresql://grs_core:<password>@localhost:5432/nagorik_grievance?schema=public"
```

Then generate the client / apply the schema with your Prisma tooling
(`prisma db push` or `prisma migrate deploy`) and seed via `prisma/seed.ts`.

## AI triage microservice (JanataVoice-BD)

```bash
cd ai_service
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Model weights live in `ai_service/models/` and are **not** committed (they are
gitignored). Obtain them separately or retrain. The backend falls back
gracefully (Gemini → rule-based mock) when the service is unreachable.

To deploy free on Modal (scale-to-zero):

```bash
pip install modal
modal setup
modal deploy ai_service/modal_app.py
```

Then set `AI_TRIAGE_URL` in `.env` to the printed Modal URL (keep the `/triage`
path). Hugging Face Spaces (Docker, port 7860) also works — see
`ai_service/README.md` for details.

## Deploy on Render (free)

The repo includes a `render.yaml` Blueprint for a free Node web service:

1. In Render, choose **New > Blueprint** and connect this repository.
2. Render runs `npm install && npm run build`, then starts with `npm start`.
3. Set the prompted values: `AI_TRIAGE_URL` (or leave blank for fallback
   triage), `DEMO_ACCESS_PASSWORD`, and optionally `GEMINI_API_KEY` for the
   Gemini fallback. `NODE_ENV=production` and `JWT_SECRET` are provisioned
   automatically by the Blueprint.

In production the Express server serves the built frontend from `dist/` and
falls back to `dist/index.html` for SPA routes such as `/portal/*` and `/login`,
while `/api/*` stays JSON-only.

## Security notes

- Never commit `.env`, `.env.local`, model weights, or virtualenvs — all are
  covered by `.gitignore`.
- Use `.env.example` as the template for required environment variables.
