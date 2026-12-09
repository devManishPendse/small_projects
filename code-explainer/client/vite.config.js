import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5176,
    strictPort: true,
    // Forward API calls to the Node server (see server/.env.example, PORT=3004).
    proxy: { '/api': 'http://localhost:3004' },
  },
  build: { chunkSizeWarningLimit: 600 },
});
