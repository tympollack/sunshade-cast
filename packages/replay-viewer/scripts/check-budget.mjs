#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGET_BYTES = 46_080;
const bundlePath = 'dist/replay-viewer.js';
if (!existsSync(bundlePath)) {
  console.error('[replay-budget] dist/replay-viewer.js is missing. Run npm --workspace=packages/replay-viewer run build first.');
  process.exit(1);
}
const bundle = readFileSync(bundlePath);
const gzippedSize = gzipSync(bundle).byteLength;
console.log(`[replay-budget] raw=${bundle.byteLength} bytes gzipped=${gzippedSize} bytes budget=${BUDGET_BYTES} bytes`);
if (gzippedSize > BUDGET_BYTES) {
  console.error(`[replay-budget] FAIL: gzipped bundle exceeds the 45 KiB budget by ${gzippedSize - BUDGET_BYTES} bytes.`);
  process.exit(1);
}
console.log('[replay-budget] PASS');
