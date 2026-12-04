import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  resolve: { alias: { '@gesture-lab/engine': fileURLToPath(new URL('./packages/gesture-engine/src/index.ts', import.meta.url)) } },
  test: { include: ['packages/**/*.test.ts', 'apps/lab/src/**/*.test.ts'] },
});
