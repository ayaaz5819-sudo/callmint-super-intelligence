# Deploying the CallMint app (NOT approved yet: read only)

**C1 status:** hosted mode starts safely, but AI stays locked until accounts (C2) and credits (C4) exist. Do not deploy before C2.

## Planned host: Render free web service (no purchase)
- **Build command:** `npm ci && npm run build`
- **Start command:** `node backend/server.mjs`
- **Health check path:** `/api/health`
- **Environment:** the variables in `.env.example`, entered in Render's Environment tab only. Generate `SESSION_SECRET` with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
- **Free-tier limits:** it sleeps when idle, so the first request takes 30–60 s, and it has no permanent disk. That is why the database is MongoDB Atlas M0.

## What hosted mode enforces
- **Refuses to start** if `SESSION_SECRET` is shorter than 32 characters, `MONGODB_URI` is missing, or `PUBLIC_ORIGIN` isn't an `https://` address.
- **Accepts calls only** from `PUBLIC_ORIGIN`.
- **Identifies visitors** by the hosting proxy's `X-Forwarded-For` header.
- **AI routes** answer `401 login_required` until accounts exist.
