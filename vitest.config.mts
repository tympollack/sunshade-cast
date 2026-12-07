import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@digitalcanopy/cast-core': `${root}packages/cast-core/src/index.ts`,
      '@digitalcanopy/replay-viewer': `${root}packages/replay-viewer/src/index.ts`,
      '@cast-web': `${root}apps/cast-web/src`,
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    exclude: ['tests/integration/**', 'node_modules/**'],
    environment: 'node',
    restoreMocks: true,
    unstubEnvs: true,
    testTimeout: 5_000,
    isolate: false,
    pool: 'vmThreads',
  },
});
