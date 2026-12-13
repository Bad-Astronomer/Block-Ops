import { defineConfig, type ProxyOptions } from 'vite';

// Two side-by-side setups (ports also in packages/shared/src/protocol.ts):
//  - playtest (`npm run playtest`, vite preview): page :5173 → game server :2567. Tunneled for friends.
//  - dev      (`npm run dev`):                    page :5174 → game server :2568.
// `/gs/*` → the game server, so a single public URL (one tunnel) serves both the page and the game
// server. The client uses this path when the page is opened on a default port (see serverUrl() in Net.ts).
const gsProxy = (port: number): Record<string, ProxyOptions> => ({
  '/gs': {
    target: `http://127.0.0.1:${port}`,
    ws: true,
    changeOrigin: true,
    rewrite: (p) => p.replace(/^\/gs/, '') || '/',
  },
});

// Hostnames friends reach us through (public tunnels). Extra ones: BLOCKOPS_HOSTS=a.com,b.com
const allowedHosts = [
  '.trycloudflare.com',
  '.ngrok-free.app',
  '.ngrok.app',
  '.ts.net',
  ...(process.env.BLOCKOPS_HOSTS?.split(',').map((h) => h.trim()).filter(Boolean) ?? []),
];

export default defineConfig({
  // Fixed ports on all interfaces so other machines on the LAN can join at http://<this-pc-ip>:<port>.
  server: { port: 5174, strictPort: true, host: true, proxy: gsProxy(2568), allowedHosts },
  preview: { port: 5173, strictPort: true, host: true, proxy: gsProxy(2567), allowedHosts },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 6000 },
});
