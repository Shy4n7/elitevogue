import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The built copy is served on the salon PC by local/server.mjs, which adds the counter key.
// In development the API runs on wrangler (port 8787) with the key from api/.dev.vars.
const devKey = { 'X-Counter-Key': process.env.COUNTER_KEY ?? 'local-dev-key' };

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: 'http://localhost:8787', headers: devKey },
      '/media': 'http://localhost:8787',
    },
  },
});
