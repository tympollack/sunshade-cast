# SunShade Cast Deployment Guide

## Deployables & Domain Matrix

Staging hosts always use the `-stag` suffix (never `-staging`).

| Component | Staging | Production | Runtime |
| --- | --- | --- | --- |
| `apps/cast-web` | `https://cast-stag.sunshade.icu` | `https://cast.sunshade.icu` | Stateless Next.js web service |
| `apps/rtmp-relay` | Persistent worker (private/health port `8080`) | Persistent worker (private/health port `8080`) | Stateful Node.js 22 + FFmpeg container |
| SunShade Hub SSO | `https://hub-stag.sunshade.icu` | `https://hub.sunshade.icu` | Cookie domain `.sunshade.icu` |
| SunShade Links API | `https://links-stag.sunshade.icu` | `https://links.sunshade.icu` | `POST /api/v1/links` (`channel_tag='cast_clip'`) |
| Replay R2 Public Base | `https://replay-stag.sunshade.icu` | `https://replay.sunshade.icu` | Immutable `SCRP` binary objects |

## Pre-launch Prerequisites

1. **Database schema (`sunshade-db-platform`)**: Ensure the `broadcast` schema (`channels`, `sessions`, `guest_casters`, `clips`, `v_live_channels`, and `resolve_stream_key` RPC) is applied and exposed in the target Supabase project (`sunshade-stag` / `sunshade-prod`).
2. **SunShade Links credential**: Provision `SUNSHADE_MASTER_API_KEY` on `cast-web` server runtimes only.
3. **Health probe token**: Provision `INTERNAL_HEALTH_TOKEN` on both `cast-web` and `rtmp-relay` for protected operational metrics.
4. **Overlay & replay secrets**: Provision `OVERLAY_TOKEN_SECRET`, and optionally `R2_UPLOAD_ENDPOINT`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_REGION` for clip replay uploads.

## Building & Running `apps/rtmp-relay`

Build the container image from the repository root so npm workspaces resolve `@digitalcanopy/cast-core`:

```powershell
docker build -f apps/rtmp-relay/Dockerfile -t sunshade-cast-relay:latest .
```

Run with server-only environment variables (never pass stream keys via CLI arguments or log them):

```powershell
docker run --rm -p 8080:8080 `
  -e SUPABASE_URL=https://<project-ref>.supabase.co `
  -e SUPABASE_SERVICE_ROLE_KEY=<service-role-key> `
  -e INTERNAL_HEALTH_TOKEN=<health-token> `
  -e BUILD_TIME=2026-12-30T00:00:00.000Z `
  -e RTMP_RELAY_HEALTH_PORT=8080 `
  sunshade-cast-relay:latest
```

The container runs as the non-root `node` user and defines a Docker `HEALTHCHECK` against `GET /api/health` on `RTMP_RELAY_HEALTH_PORT`.

### Environment Variables (`apps/rtmp-relay`)

- `SUPABASE_URL` (required) — target Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY` (required) — server-only key for `broadcast.channels` polling and `broadcast.resolve_stream_key` RPC.
- `INTERNAL_HEALTH_TOKEN` (recommended) — bearer token protecting `metrics` in `GET /api/health`.
- `RTMP_RELAY_HEALTH_PORT` (optional, default `8080`) — HTTP health server bind port.
- `BUILD_TIME` (recommended) — ISO-8601 build timestamp emitted in health responses.
- `TWITCH_RTMP_INGEST_URL` (optional, default `rtmp://live.twitch.tv/app`) — RTMP ingest origin override.
- `RELAY_DEFAULT_INPUT_BASE_URL` (optional) — fallback live ingest base URL when channels do not specify `ingest_input_url`.

## Configuring `apps/cast-web`

Bind custom domains on the stateless web host:

- Staging: `cast-stag.sunshade.icu` with `NEXT_PUBLIC_CAST_URL=https://cast-stag.sunshade.icu`, `NEXT_PUBLIC_HUB_URL=https://hub-stag.sunshade.icu`, `LINKS_API_URL=https://links-stag.sunshade.icu`, `R2_PUBLIC_REPLAY_BASE_URL=https://replay-stag.sunshade.icu`.
- Production: `cast.sunshade.icu` with `NEXT_PUBLIC_CAST_URL=https://cast.sunshade.icu`, `NEXT_PUBLIC_HUB_URL=https://hub.sunshade.icu`, `LINKS_API_URL=https://links.sunshade.icu`, `R2_PUBLIC_REPLAY_BASE_URL=https://replay.sunshade.icu`.

Both environments share SSO cookies on `.sunshade.icu` (`getSharedCookieOptions`). Ensure DNS records and TLS certificates are active for both hostnames and verify:

```powershell
curl.exe -s https://cast-stag.sunshade.icu/api/health
curl.exe -s -H "Authorization: Bearer $env:INTERNAL_HEALTH_TOKEN" https://cast-stag.sunshade.icu/api/health
```

## Health Response Contract

Public `GET /api/health` responses return `Cache-Control: no-store, no-cache, must-revalidate`:

```json
{ "status": "healthy", "service": "sunshade-cast-web", "buildTime": "...", "timestamp": "..." }
```

The relay reports `"service": "sunshade-cast-relay"`. When `Authorization: Bearer <INTERNAL_HEALTH_TOKEN>` matches, responses include `metrics` (`activeStreams`, `relayUptimeSec`, `degradedChannels`).
