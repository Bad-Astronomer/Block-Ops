# BlockOps

A blocky, Krunker-style multiplayer browser FPS for playing with friends on our own server.
**Hard requirement: a locked 60 fps on a MacBook Air M4.**

> Status: **Milestone 1 — single-player sandbox** (movement, rifle, targets in a box arena).
> Next: rooms and lobby over Colyseus. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Quick start

```bash
# Node 22+ (24 recommended)
npm install
npm run dev          # client on http://localhost:5173 (also exposed on your LAN)
```

Open it in **Chrome** (raw mouse input) and click to play.

| Key | Action |
|---|---|
| WASD | Move |
| Space | Jump |
| Shift | Sprint (forward only; firing cancels it) |
| C / Ctrl | Crouch. While sprinting: **slide** |
| LMB / RMB | Fire / Aim down sights |
| R | Reload |
| F3 | Performance overlay |
| Esc | Menu and settings |

Other scripts: `npm run build` (production client build), `npm run preview`, `npm run typecheck`,
`npm run dev:server` (server stub).

## Stack

TypeScript monorepo (npm workspaces) · Vite · Three.js · Rapier (WASM physics) · Colyseus (from M2) · Node.

```
apps/client      browser game
apps/server      game server (stub → Colyseus)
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
