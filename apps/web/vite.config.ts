import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    // The web always calls the relative path /api (no hard-coded URLs). API_URL lets you point it elsewhere.
    proxy: { '/api': process.env.API_URL ?? 'http://localhost:3000' },
  },
});
