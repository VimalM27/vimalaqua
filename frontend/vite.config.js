import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Dev: npm run dev -> http://localhost:5173, API proxied to the backend published by docker compose on :4000 (see README).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': { target: process.env.VITE_API_TARGET || 'http://localhost:4000', changeOrigin: false } } },
});
