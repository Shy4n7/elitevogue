import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs on wrangler (port 8787). In production set VITE_API_BASE.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
      '/media': 'http://localhost:8787',
    },
  },
});
