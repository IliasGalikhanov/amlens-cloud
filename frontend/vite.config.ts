import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development Vite forwards each API path to the service that owns it.
// In the cloud the load balancer does the same routing (see backend/docs/contracts.md).
const service = (variable: string, port: number) => ({
  target: process.env[variable] ?? `http://127.0.0.1:${port}`,
  changeOrigin: true,
});

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '^/api/v1/(auth|users|accounts|monitoring)': service('ACCOUNTS_URL', 18081),
      '^/api/v1/(transactions|receipts|stats)': service('TRANSACTIONS_URL', 18091),
      '^/api/v1/(rules|policy|evaluations)': service('SCORING_URL', 18085),
    },
  },
});
