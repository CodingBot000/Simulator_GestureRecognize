import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'gesture-lab-third-party-notices',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.md',
          source: readFileSync(new URL('./THIRD_PARTY_NOTICES.md', import.meta.url)) });
      },
    },
  ],
  resolve: { alias: { '@gesture-lab/engine': fileURLToPath(new URL('./packages/gesture-engine/src/index.ts', import.meta.url)) } },
  build: { target: 'chrome120' },
});
