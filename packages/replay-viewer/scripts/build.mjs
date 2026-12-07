#!/usr/bin/env node
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  minify: true,
  sourcemap: false,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/replay-viewer.js',
  logLevel: 'info',
});
