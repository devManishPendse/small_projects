import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5178,
    strictPort: true,
    // Forward API calls to the Node server (same PORT variable the server reads; default 3006).
    proxy: { '/api': `http://localhost:${process.env.PORT || 3006}` },
  },
});
