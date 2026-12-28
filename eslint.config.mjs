import { react } from '@digitalcanopy/eslint-config/react';
import { staged } from '@digitalcanopy/eslint-config/staged';
import globals from 'globals';

// Ecosystem lint rollout adoption (2026-12): monorepo root composition.
// Flat config does not cascade — a single root config covers all workspaces,
// with per-subtree environment scoping. Shared strict react config, staged
// burndown last so its severities win. Ratchet lives in the lint script
// (--max-warnings N). Explicit react version: eslint-plugin-react 7.x
// crashes on eslint 10 during version detection — pinning bypasses it.
//
// Note: apps/cast-web is Next 15 — eslint-config-next's flat composition is
// a v16 shape, so next-framework rules are not wired here yet. The substance
// (typescript strictness + react-hooks) comes from the shared config.
export default [
  ...react,
  {
    // Browser app code: the Next web app and the replay viewer.
    files: ['apps/cast-web/src/**/*.{ts,tsx,js,jsx}', 'packages/replay-viewer/src/**/*.{ts,tsx,js,jsx}'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // Node-side code: relay, core, scripts, config.
    files: ['apps/rtmp-relay/**/*.{ts,js}', 'packages/cast-core/src/**/*.{ts,js}', '**/scripts/**/*.{js,mjs,cjs,ts}', '**/*.config.{js,mjs,cjs,ts}'],
    languageOptions: { globals: { ...globals.node } },
  },
  staged,
  {
    settings: { react: { version: '19.0.0' } },
  },
  { ignores: ['**/dist/**', '**/coverage/**', '**/.next/**', '**/node_modules/**', 'apps/cast-web/next-env.d.ts'] },
];
