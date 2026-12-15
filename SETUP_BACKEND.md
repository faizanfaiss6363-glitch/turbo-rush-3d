# Backend & Security Setup Guide (Turbo Rush 3D)

This project includes serverless API handlers in `netlify/functions/` and a PostgreSQL schema in `db/schema.sql`.
No hardcoded credentials, fake leaderboard records, or simulated multiplayer bots are used for online rankings.

## 1. Required Environment Variables

Configure these in your Netlify Site Settings (or `.env` for local `netlify dev`):

- `DATABASE_URL` — PostgreSQL connection string (e.g., Neon, Supabase, or Netlify DB).
- `OWNER_ADMIN_TOKEN` — High-entropy secret token (at least 32 chars) used to authenticate the **Owner-Only Developer Panel** via `Authorization: Bearer <token>`. Never commit this token to git or expose it in client code.
- `JWT_SECRET` — Secret for signing player session tokens.

## 2. Database Migration

Apply `db/schema.sql` to your PostgreSQL database:
```bash
psql "$DATABASE_URL" -f db/schema.sql
```

## 3. Endpoints

- `/.netlify/functions/auth` — Globally unique display name registration & player profile lookup.
- `/.netlify/functions/leaderboard` — Global Distance Mode Top 100, Country, Weekly, Monthly, Friends, and Personal Best rankings with Project Sentinel server-side physics validation.
- `/.netlify/functions/online-match` — Private & public 2–5 player matchmaking room management (fills remaining slots up to 5 with bots when <5 humans join).
- `/.netlify/functions/sentinel` — Project Sentinel 6-stage anti-cheat verification, ban enforcement, and appeal intake.
- `/.netlify/functions/admin` — Owner-Only Developer Panel API (requires `OWNER_ADMIN_TOKEN` Bearer auth; records every action in `admin_audit_log`; excludes test scores from public leaderboards).
