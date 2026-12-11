# BlockOps

A blocky, Krunker-style multiplayer browser FPS for playing with friends on our own server.
**Hard requirement: a locked 60 fps on a MacBook Air M4.**

> Status: **Milestone 2: online rooms.** Create a room, share the 5-letter code, run around together.
> Next: combat and arsenal (damage, loadouts, grenades). See [docs/ROADMAP.md](docs/ROADMAP.md).

## Quick start

```bash
# Node 22+ (24 recommended)
npm install
npm run dev          # game server on :2567 + client on http://localhost:5173
```

Open it in **Chrome** (raw mouse input), enter a name, then **Create** a room or **Practice offline**.
Share the room code (or the COPY link in the Esc menu) with friends.

**Playing on your LAN:** friends open `http://<your-PC-ip>:5173` (Vite prints the Network URL).
Allow Node through the Windows firewall for ports 5173 and 2567 when prompted.

| Key | Action |
|---|---|
| WASD | Move |
| Space | Jump |
| Shift | Sprint (forward only; firing cancels it) |
| C / Ctrl | Crouch. While sprinting: **slide** |
| LMB / RMB | Fire / Aim down sights |
| R | Reload |
| Tab | Player list (online) |
| F3 | Performance overlay |
| Esc | Menu and settings |

Other scripts: `npm run dev:client` / `npm run dev:server` (one side only), `npm run build`, `npm run preview`,
`npm run start:server`, `npm run typecheck`.

## Stack

TypeScript monorepo (npm workspaces) · Vite · Three.js · Rapier (WASM physics) · Colyseus (from M2) · Node.

```
apps/client      browser game
apps/server      Colyseus game server (authoritative rooms)
packages/shared  movement math, constants, maps: shared by client and server
docs/            vision, roadmap, architecture, TRDs, ADRs, performance and art guides
```

## Docs

- [Vision](docs/VISION.md): what we're building and the design pillars
- [Roadmap](docs/ROADMAP.md): milestones
- [Architecture](docs/ARCHITECTURE.md): how the code fits together
- [Performance](docs/PERFORMANCE.md): the 60 fps contract, budgets and the M4 Air checklist
- [Art pipeline](docs/ART_PIPELINE.md): blocky style, CC0 sources, Blender baking
- [TRDs](docs/trd/): one per milestone or feature ([template](docs/trd/TEMPLATE.md))
- [ADRs](docs/adr/): decision records

## Hosting (planned, M4)

A 2 vCPU / 2–4 GB VPS (~$5–10/mo) in the region closest to all players. Docker Compose runs Caddy (HTTPS)
and the game server. For LAN or testing, `npm run dev` already listens on your network IP.
