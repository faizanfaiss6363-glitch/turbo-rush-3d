# Cloudflare Free-Tier Deployment Guide (Turbo Rush 3D)

This project is configured for **\$0 Free-Tier** hosting on **Cloudflare Pages** (frontend) + **Cloudflare Workers + D1 + SQLite Durable Objects** (real-time multiplayer & database).

## 1. Authenticate Wrangler (One-Time)
```bash
npx wrangler login
```

## 2. Create & Initialize the Free-Tier D1 Database
```bash
npx wrangler d1 create turbo-rush-3d-db
```
Copy the printed `database_id` into `wrangler.jsonc` (`d1_databases[0].database_id`), then apply the schema remotely:
```bash
npx wrangler d1 execute turbo-rush-3d-db --remote --file=worker/schema.sql
```

## 3. Set Worker Secrets
```bash
npx wrangler secret put JWT_SECRET
npx wrangler secret put OWNER_ADMIN_TOKEN
```

## 4. Deploy the Worker + Durable Objects
```bash
npx wrangler deploy
```
Note the deployed Worker URL (e.g., `https://turbo-rush-3d-api.<your-subdomain>.workers.dev`).

## 5. Build & Deploy Frontend to Cloudflare Pages
```bash
# Set VITE_WORKER_API_URL and VITE_GOOGLE_CLIENT_ID in Cloudflare Pages Environment Variables
npm run build
npx wrangler pages deploy dist --project-name=turbo-rush-3d
```
Add your `https://turbo-rush-3d.pages.dev` URL to **Authorized JavaScript origins** in Google Cloud Console for Google Sign-In.

## Free-Tier Limits to Monitor
- **Cloudflare Pages:** Unlimited static requests & bandwidth on the Free plan.
- **Cloudflare Workers:** 100,000 requests/day, 10 ms CPU time per invocation.
- **Durable Objects (SQLite-backed + WebSocket Hibernation):** 100,000 requests/day, 5 GB stored data on Free plan. Hibernation avoids idle billing/duration when sockets are quiet.
- **Cloudflare D1:** 5 million rows read/day, 100,000 rows written/day, 5 GB storage.
- **Optional Voice Chat (WebRTC):** Peer-to-peer WebRTC audio works with free public STUN servers (`stun:stun.l.google.com:19302`), but players behind strict symmetric NATs/firewalls require a TURN relay (which typically has bandwidth costs or limited free quotas, so voice chat is kept separate/optional).
