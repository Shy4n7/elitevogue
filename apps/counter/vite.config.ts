import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs on wrangler (port 8787).
// The built copy lives at /counter/ on the same Worker as the website and API.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/counter/' : '/',
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
      '/media': 'http://localhost:8787',
    },
  },
}));
