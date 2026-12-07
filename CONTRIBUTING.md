# Contributing to SunShade Cast

## Setup

```powershell
npm install
cp .env.example .env.local
```

Fill `.env.local` with local Supabase and service credentials. Do not commit `.env.local` or any other secret file.

## Verification

```powershell
npm run typecheck
npm test
npm run test:db
npm run build
npm run check:replay-budget
```

`npm run test:db` expects Docker Supabase at `http://127.0.0.1:54321` and the `broadcast` schema owned by `sunshade-db-platform`. If either is missing, the integration harness prints a diagnostic and skips the database assertions.

## Branching and commits

1. Branch from `staging` using `feat/<task-ref-id>-<slug>`.
2. Reference the SunShade Tracker `external_ref_id` in the PR title or body.
3. Sign off every commit with DCO:

```powershell
git commit -s -m "feat: describe the change"
```

4. Open pull requests against `staging`, not `main`.
5. Do not commit SQL migrations, secrets, mock production telemetry, or local OS paths.
