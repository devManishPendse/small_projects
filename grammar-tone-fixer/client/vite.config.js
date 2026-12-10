import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true,
    // Forward API calls to the Node server (PORT in server/.env, default 3002).
    proxy: { '/api': 'http://localhost:3002' },
  },
  build: { chunkSizeWarningLimit: 700 },
});
