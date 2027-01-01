import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { serviceWorker } from './service-worker-plugin.ts';

export default defineConfig({
  plugins: [tailwindcss(), svelte(), serviceWorker()],
  server: { proxy: { '/api': 'http://localhost:8365' } },
  test: {
    projects: [
      { extends: true, test: { name: 'logic', environment: 'node', include: ['tests/*.test.ts'] } },
      {
        extends: true,
        // Screens need Svelte's browser version, and something to draw in.
        resolve: { conditions: ['browser'] },
        test: { name: 'screens', environment: 'happy-dom', include: ['tests/screens/*.test.ts'] },
      },
    ],
  },
});
