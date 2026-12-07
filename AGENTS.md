# SunShade Cast Agent Guidelines

You are working in `sunshade-cast` (`cast.sunshade.icu`), the broadcast console, OBS overlay, RTMP relay, and replay viewer monorepo.

## Non-negotiable boundaries

1. Use npm workspaces only. Do not introduce Yarn or pnpm.
2. Internal workspace packages use the `@digitalcanopy/*` namespace.
3. Never create `supabase/migrations/*.sql` here. PostgreSQL schemas, Vault references, and RLS policies for `broadcast.*` belong only in `sunshade-db-platform`.
4. Represent database rows with TypeScript interfaces, Zod schemas, and Supabase client wrappers in this repository.
5. Every Supabase query or mutation must destructure `{ data, error }` and explicitly check `error` before downstream state transitions or relay actions.
6. Never log plaintext RTMP stream keys, complete keyed ingest URLs, guest invite tokens, bearer tokens, or service secrets. Use `packages/cast-core/src/security/rtmpScrubber.ts` and `packages/cast-core/src/logger.ts`.
7. Never hardcode local machine paths. Use workspace-relative POSIX paths.
8. Staging hostnames use `-stag` (`cast-stag.sunshade.icu`, `links-stag.sunshade.icu`, `hub-stag.sunshade.icu`), never `-staging`.
9. Runtime source must not contain fake telemetry, fake live channels, or dev-bypass auth headers. Fixtures belong only in `tests/` and `scripts/seed-mock.ts`.
10. The gzipped replay viewer bundle must remain at or below 45 KiB (46,080 bytes). Run `npm run check:replay-budget` before finishing viewer work.
11. Pull requests target `staging`. Branch names use `feat/<task-ref-id>-<slug>` and commits carry DCO sign-off.

## Common commands

```powershell
npm install
npm run typecheck
npm test
npm run test:db
npm run build
npm run check:replay-budget
```

PowerShell command chains use `;` or separate lines, never `&&`.
