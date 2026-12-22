import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { serviceWorker } from './service-worker-plugin.ts';

export default defineConfig({
  plugins: [tailwindcss(), svelte(), serviceWorker()],
  server: { proxy: { '/api': 'http://localhost:8365' } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
