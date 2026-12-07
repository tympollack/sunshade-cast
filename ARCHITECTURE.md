# SunShade Cast Architecture

## Plain-language overview

SunShade Cast splits broadcast work into four small pieces. The web app renders producer and guest screens. The relay worker keeps FFmpeg running. The core package holds shared rules. The replay viewer plays clips with as little JavaScript as possible.

## Components

### cast-web

`apps/cast-web` is a stateless Next.js 15 App Router application.

- `/console/[channelSlug]` is protected by Hub SSO cookies shared on `.sunshade.icu`.
- `/overlay/[channelSlug]` is a transparent 1920×1080 page intended for OBS browser sources.
- `/replay/[clipId]` mounts the compact replay viewer and emits Open Graph metadata.
- `/api/health` implements the SunShade observability contract.
- `/api/clips` validates clip registration, writes to `broadcast.clips` through the service role, and asks SunShade Links for a `cast_clip` shortlink.

### rtmp-relay

`apps/rtmp-relay` is a stateful Node.js 22 container. It owns FFmpeg child processes, exponential backoff, reconnect supervision, and relay telemetry. FFmpeg stderr passes through the RTMP scrubber before logging. The worker never prints stream keys or complete keyed ingest URLs.

The first implementation polls `broadcast.channels` for live or degraded channels. Vault stream-key materialization remains upstream in `sunshade-db-platform`; this repository only stores the typed seam and never creates SQL.

### cast-core

`packages/cast-core` contains pure TypeScript logic:

- Zod contracts for channels, sessions, guest casters, clips, overlay state, live channel views, and telemetry packets.
- `CreatorPresenceTrack`, where V1 uses `webrtc_pip` and V2 can use `avatar_rig` without changing overlay storage shape.
- SHA-256 guest invite hashing with constant-time comparison, expiry, and revocation evaluation.
- Recursive sensitive-key redaction and single-line NDJSON logging.
- RTMP stream-key scrubbing for URLs and FFmpeg stderr.

### replay-viewer

`packages/replay-viewer` is a framework-free ESM bundle. It fetches a versioned `SCRP` binary payload from R2, decodes timestamped RGBA frames, and renders play, pause, and scrub controls on a canvas. CI fails when the gzip size exceeds 46,080 bytes.

## Data boundaries

```text
+----------------------------+        cookie SSO        +----------------+
| sunshade-hub               | -----------------------> | cast-web       |
+----------------------------+                          +-------+--------+
                                                                |
                                          typed queries only    |
                                                                v
+----------------------------+        owns SQL/RLS       +----------------+
| sunshade-db-platform       | <------------------------ | broadcast.*    |
+----------------------------+                          +-------+--------+
                                                                ^
+----------------------------+      service-role queries        |
| rtmp-relay                 | --------------------------------+
+------------+---------------+
              | keyed RTMP output, redacted logs
              v
        Twitch ingest

cast-web /api/clips ---> sunshade-links /api/v1/links (channel_tag='cast_clip')
replay viewer --------> immutable R2 replay objects
```

## Security rules

- `INTERNAL_HEALTH_TOKEN` protects operational metrics but is never required for the public health payload.
- `SUPABASE_SERVICE_ROLE_KEY` exists only on server runtimes.
- Guest invite plaintext is never stored or logged. Only SHA-256 hashes are compared.
- Supabase callers destructure and check `{ data, error }` before acting.
- Production and staging cookie domain is `.sunshade.icu`; local development leaves the host-only cookie domain unset.

## Deployment shape

- `cast-web` deploys as a stateless web service at `cast.sunshade.icu` and `cast-stag.sunshade.icu`.
- `rtmp-relay` deploys as a container built from `apps/rtmp-relay/Dockerfile` on a persistent worker platform.
- Replay payloads are immutable objects in R2; replay pages are cache-friendly and do not expose credentials.
