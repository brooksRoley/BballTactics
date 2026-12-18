import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { rulesVersion } from './scripts/rulesVersion.mjs';

export default defineConfig({
  base: '/BballTactics/',
  plugins: [vue()],
  // Content hash of the engine + fight rules (scripts/rulesVersion.mjs); the
  // server checks a round's result only when its rules hash the same.
  define: { __RULES_VERSION__: JSON.stringify(rulesVersion()) },
  server: {
    proxy: {
      // Backend is the zero-next Next.js app (/api/bball/*). Only used when
      // VITE_API_BASE is set to '' (same-origin mode); the default config
      // calls http://localhost:3000 directly with CORS.
      '/api': 'http://localhost:3000'
    }
  }
});
