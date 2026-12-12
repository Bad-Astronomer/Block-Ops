import { defineConfig } from 'vite';

export default defineConfig({
  // Fixed port on all interfaces so other machines on the LAN can join at http://<this-pc-ip>:5173.
  server: { port: 5173, strictPort: true, host: true },
  preview: { port: 5173, strictPort: true, host: true },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 6000 },
});
