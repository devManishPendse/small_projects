import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5179,
    strictPort: true,
    // Forward API calls (uploads, PDF files and the streaming SSE endpoint) to the Node server.
    proxy: { '/api': 'http://localhost:3007' },
  },
});
