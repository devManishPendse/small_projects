import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5187,
    // Forward API calls (scan uploads, expenses, receipt images) to the Node server.
    proxy: { '/api': 'http://localhost:3015' },
  },
});
