# SunShade Cast

SunShade Cast is the broadcast companion for SunShade Systems. It gives approved guests a caster console, gives OBS a transparent browser-source overlay, keeps a persistent Twitch relay worker alive, and serves compact replay pages for clips.

## What lives here

- `apps/cast-web` — Next.js 15 routes for `/console`, `/overlay`, `/replay`, `/api/health`, and `/api/clips`.
- `apps/rtmp-relay` — Node.js 22 and FFmpeg worker for persistent RTMP supervision and worker health telemetry.
- `packages/cast-core` — shared Zod contracts, presence contracts, invite-token security, RTMP scrubbing, and NDJSON logging.
- `packages/replay-viewer` — dependency-free replay player bundled as minified ESM with a hard 45 KiB gzip budget.
- `tests/unit` — fast tests that need no network or Docker.
- `tests/integration` — optional local Docker Supabase checks for `broadcast.*` exposure and RLS isolation.

## Boundary map

```text
sunshade-hub
  | producer SSO through .sunshade.icu cookies
  v
apps/cast-web ------------------> sunshade-links
  | console / overlay / replay       mints channel_tag='cast_clip' shortlinks
  |
  | typed broadcast.* queries only
  v
sunshade-db-platform (owns all SQL, Vault refs, RLS)
  ^
  | service-role channel status and telemetry reads
apps/rtmp-relay ---> Twitch RTMP ingest
```

`packages/replay-viewer` reads immutable replay binaries from the public R2 replay base URL. It does not call Supabase and does not require a player account.

## Local setup

```powershell
npm install
cp .env.example .env.local
```

Fill `.env.local` with local development values. Start local Docker Supabase from `sunshade-db-platform` when testing database integration.

Useful commands:

```powershell
npm run dev:web
npm run dev:relay
npm run typecheck
npm test
npm run test:db
npm run build
npm run check:replay-budget
npm run seed:mock
```

## Health checks

Both deployables expose `GET /api/health` with `Cache-Control: no-store, no-cache, must-revalidate`.

Public responses contain:

```json
{ "status": "healthy", "service": "sunshade-cast-web", "buildTime": "...", "timestamp": "..." }
```

The relay uses service name `sunshade-cast-relay`. Requests with `Authorization: Bearer <INTERNAL_HEALTH_TOKEN>` also receive `metrics.activeStreams`, `metrics.relayUptimeSec`, and `metrics.degradedChannels`.

## Database boundary

This repository intentionally contains no SQL migrations. `broadcast.channels`, `broadcast.v_live_channels`, `broadcast.sessions`, `broadcast.guest_casters`, and `broadcast.clips` are owned by `sunshade-db-platform`. This repo consumes them through typed contracts and Supabase clients only.
