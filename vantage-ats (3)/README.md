# Vantage ATS

AI-assisted Applicant Tracking System built with React, Vite, Express, Better Auth, Convex, and Google Gemini.

## Architecture
- **Frontend**: Static Vite React SPA built into `dist/`.
- **Backend**: Express app (`server.ts`) exported as a single Vercel Serverless Function at `api/index.ts` handling all `/api/*` routes.
- **Authentication**: [Better Auth](https://www.better-auth.com/) with compulsory login, HTTP-only SameSite=Lax cookies, 8-hour admin session TTL, 7-day standard user/client TTL, and automatic PostgreSQL (`pg.Pool`, max 5 connections) in production or SQLite locally.
- **Database & File Storage**: Convex (`convex/schema.ts`, `convex/ats.ts`) stores application data and direct-upload resume binaries. On Vercel (`process.env.VERCEL` set), local `.vantage-data` / `.ats_store` filesystem paths are never read or written.

## Local Development
1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your values:
   - `GEMINI_API_KEY`
   - `VITE_CONVEX_URL`, `CONVEX_URL`, `SERVICE_KEY`
   - `BETTER_AUTH_SECRET` (optional locally; required in production)
   - `DATABASE_URL` (optional locally — uses `.vantage-data/auth.db` when omitted)
3. Start the dev server (port `3000`):
   ```bash
   npm run dev
   ```

## Deploying to Vercel
1. Provision a PostgreSQL database (Neon, Supabase, Vercel Postgres, etc.) and a Convex deployment.
2. Push Convex schema and functions (`npx convex deploy`), and set `SERVICE_KEY` in Convex environment variables.
3. Configure Vercel Project Environment Variables:
   - `DATABASE_URL` — PostgreSQL connection string for Better Auth
   - `BETTER_AUTH_SECRET` — Random 32+ character secret
   - `CRON_SECRET` — Secret used by Vercel Cron (`GET /api/cron/missed-interviews`)
   - `GEMINI_API_KEY` — Google Gemini API key
   - `VITE_CONVEX_URL` & `CONVEX_URL` — Convex deployment URL
   - `SERVICE_KEY` — Matching server-only Convex mutation key
   - `APP_URL` — Optional custom domain (`https://...`); `VERCEL_PROJECT_PRODUCTION_URL` and `VERCEL_URL` are automatically trusted.
4. Deploy with Vercel (`vercel.json` builds `dist/`, deploys `api/index.ts`, rewrites `/api/*` and SPA routes, and schedules the daily missed-interviews cron).

## Health Endpoints
- `GET /api/health` — Basic API health
- `GET /api/convex/health` — Convex connectivity check
- `GET /api/health/gemini` — Gemini API configuration status
