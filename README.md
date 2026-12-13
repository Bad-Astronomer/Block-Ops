<p align="center">
  <img src="docs/media/banner.svg" alt="BlockOps — a blocky browser FPS for the office break" width="100%" />
</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" />
  <img alt="three.js" src="https://img.shields.io/badge/three.js-r187-000000?logo=threedotjs&logoColor=white" />
  <img alt="Rapier" src="https://img.shields.io/badge/physics-Rapier%20(WASM)-ef7f3c" />
  <img alt="Colyseus" src="https://img.shields.io/badge/netcode-Colyseus%200.18-6b4fbb" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white" />
  <img alt="Target" src="https://img.shields.io/badge/target-60%20fps%20on%20MacBook%20Air%20M4-2ea043" />
  <img alt="Status" src="https://img.shields.io/badge/status-M3%20done%20%C2%B7%20M4%20arsenal%20in%20progress-f0c24b" />
</p>

**BlockOps** is a blocky, Krunker-style multiplayer FPS that runs in the browser. You host it yourself, create a
room, share a 5-letter code, and you and your colleagues are shooting each other within 30 seconds. No installs,
no accounts.

It's built for an **office crowd on a relaxing break**: simple movement, forgiving combat, ~15-minute matches. It also has one
hard technical rule: **a locked 60 fps on a MacBook Air M4.**

<p align="center">
  <img src="docs/media/hero-ak.jpg" alt="First-person view firing the KV-47 across the Arena map" width="100%" />
</p>

---

## ✨ What's in it today

| | |
|---|---|
| 🌐 **Online rooms** | Live room browser, create a room (name, max players), join by **5-letter code** or **invite link** (`?room=CODE`) |
| ⚡ **Netcode that feels local** | Authoritative 60 Hz server + **client-side prediction & reconciliation** (0 cm correction in tests) + 100 ms remote interpolation |
| 🏃 **Simple, readable movement** | Walk, sprint, jump (with buffer + coyote time), crouch, sprint-slide, stairs and ramps. No bunny-hopping, on purpose |
| 🔫 **Chunky arsenal** | 22 low-poly weapon models baked "chunkier" to fit the blocky style. Minecraft-style **hotbar** (1–9 / mouse wheel) |
| 🎯 **Gunfeel** | Recoil with recovery, ADS, blocky tracers, muzzle flash, bullet holes, impact cubes, hitmarkers, procedural sound |
| 🔭 **Scopes** | Snipers switch to a scope overlay with zoom when fully aimed (cheap: no second scene render) |
| 🧍 **Blocky avatars** | Walk/crouch/slide/aim poses, crisp team-coloured name tags (enemies only when you can see them; far players shrink to an arrow until you aim at them), holding whatever weapon they have out |
| 💥 **Server-authoritative combat** | **Counter-Strike 1.6 / CZ gun feel** (CS damage, armor, range falloff, KickBack recoil and spread; headshots 2.5× since blocky heads are easy to hit), lag-compensated hitscan, 100 HP with regen, 14 guns + Karambit with a loadout screen (B), Orange vs Teal, positional gunshot audio |
| 💀 **Deaths that feel good** | Cube-burst deaths, killcam toward your killer, death card, 3 s respawn with spawn protection, kill feed, skill pop-ups |
| 🏆 **Team deathmatch** | Pick time, kill limit and player health when you create a room; live team score + clock, results screen with awards (top fragger, best K/D, headhunter), auto-restart |
| 🧪 **Practice mode** | Offline range with head/body hitbox dummies, including strafing ones (try every gun with the `B` loadout screen) |
| 📈 **Built for 60 fps** | ~28 draw calls for the whole map, instanced effects, adaptive resolution, F3 perf overlay |

<table>
  <tr>
    <td><img src="docs/media/multiplayer.jpg" alt="Two other players on the platform holding AKs" /></td>
    <td><img src="docs/media/sniper-walkway.jpg" alt="Longbow sniper on the raised walkway, blue scope lens" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Online rooms:</b> blocky avatars with name tags</sub></td>
    <td align="center"><sub><b>Longbow</b> on the west walkway</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/r4-range.jpg" alt="Aiming down the R4 Carbine's sights at the firing range" /></td>
    <td><img src="docs/media/breacher-crates.jpg" alt="Breacher pump shotgun next to a crate stack" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>R4 Carbine</b> aiming down sights at the range</sub></td>
    <td align="center"><sub><b>Breacher</b> pump-action among the crates</sub></td>
  </tr>
</table>

## 🗺️ Featured map: Saffron

**Saffron** is our own three-lane market town, 84 × 72 m, built for team deathmatch. It is mirrored north/south so
both teams get the same ground, and each half carries its team's colour (teal in the north, orange in the south).

<p align="center">
  <img src="docs/media/saffron-plan.png" alt="Top-down plan of the Saffron map with its callouts" width="100%" />
</p>

| Lane | What it is | Fights |
|---|---|---|
| **West: Canal** | A sunken dry canal with a ramp at each end, steps up to the quay, a footbridge and two beached boats | Long range (44 m sightline) |
| **Mid: Bazaar** | A cloth-roofed market street between two arches, with a fountain plaza at each end | Mid range |
| **East: Workshops** | A two-floor workshop per side (tall hall, stairs, upper room, balcony) over an alley narrowed by a gatehouse | Close range |

Buildings and ground are the game's own blocks in a flat toon style; the palms, boats, barrels, boxes and stalls are
models from [Kenney](https://kenney.nl)'s Pirate Kit and Survival Kit (CC0), merged into two draw calls.
Pick it in the **Map** box when you create a room or start practice (Saffron by day is the default). Each
team spawns in its own yard. Dev tool: fly around it, or press `F` to walk it, at **`/mapview.html`**.
Source: [`packages/shared/src/maps/saffron.ts`](packages/shared/src/maps/saffron.ts).

### 🌑 Also: Mudline (night only)

A pitch-dark trench map: two trench lines with fire steps and saps, a cratered no-man's-land, a ruined farmhouse, a dead
grove, covered trenches, and tunnels under no-man's-land down to a collapsed bunker. Four dim lanterns light the whole map. Bring a flashlight. Barbed wire
marks the edge, and an endless dead forest fades into the fog. Design: [docs/design/MAP_MUDLINE.md](docs/design/MAP_MUDLINE.md).

<p align="center">
  <img src="docs/media/mudline-nml.jpg" alt="Mudline at night: a practice dummy caught in a flashlight beam in no-man's-land" width="49%" />
  <img src="docs/media/mudline-tunnel.jpg" alt="Mudline: the tunnel to the bunker by flashlight" width="49%" />
</p>

## 🔫 The arsenal (preview)

All 22 models from the [Quaternius Ultimate Guns Pack](https://quaternius.com/packs/ultimategun.html) (CC0), run
through our own **chunkify** step (`npm run assets:weapons`). It widens each gun and "inflates" thin parts along their
normals, so they match the blocky world. Hotbar icons are rendered from the 3D models at startup.

<p align="center">
  <img src="docs/media/hotbar-icons.png" alt="Hotbar icons for all 22 weapons" width="100%" />
</p>

<p align="center">
  <img src="docs/media/weapon-gallery.jpg" alt="KV-47, Longbow, Breacher and Hand Cannon in first person" width="100%" />
</p>

17 of these are playable, each with Counter-Strike 1.6 / Condition Zero stats (damage, armor, falloff, KickBack recoil,
spread), plus our **Sixer** revolver. Pick them on the in-game **loadout tablet** (press `B`). Numbers and balance rules:
[docs/design/CS16_REFERENCE.md](docs/design/CS16_REFERENCE.md). Grenades are next.

<details>
<summary><b>Armory dev tool</b>: every model in game lighting (<code>/armory.html</code>)</summary>
<br />
<img src="docs/media/armory.jpg" alt="Armory dev page showing all weapon models" width="100%" />
</details>

---

## 🚀 Quick start

```bash
# Node 22+ (24 recommended)
npm install
npm run dev          # game server on :2568 + client on http://localhost:5174
npm run playtest     # build, then serve it: game server :2567 + client http://localhost:5173
npm run tunnel       # public https URL for :5173 (Cloudflare quick tunnel) so friends can join
```

Open **http://localhost:5174** (dev) in **Chrome** (it supports raw mouse input), enter a name, then **Create** a room or
**Practice offline**. Share the room code, or the **COPY** link from the Esc menu.

**Playing on your LAN:** the ports are fixed (dev: **5174** client, **2568** game server; playtest build: **5173** / **2567**) and listen on every network
interface. On start the server prints `LAN: play at http://<your-PC-ip>:<client port>`. Open that on any other machine on the
same network (Chrome or Safari on a Mac both work). Allow Node through the firewall for those two ports when prompted.

**Creating a room:** pick Time (5–30 min, default 15), Kills (25–150, default 75) and Health (50–200, default 100; the AWP, Scout and Sixer one-shot rules ignore it). Orange vs Teal; the first team to
the kill limit, or the leading team when time runs out, wins. A 10 s results screen follows, then the next match starts
by itself. Esc menu: **Switch team**, and **Restart match** for the host (whoever created the room).

| Key | Action | | Key | Action |
|---|---|---|---|---|
| `WASD` | Move | | `LMB` / `RMB` | Fire / aim down sights (`Z` toggles aim, for trackpads) · `T` laser / flashlight on-off |
| `Space` | Jump | | `R` | Reload |
| `Shift` | Sprint (forward) | | `1` / `2` / `3` / `Q` | Primary / secondary / knife / last weapon |
| `B` | Loadout (pick your guns) | | | |
| `C` / `Ctrl` | Crouch (while sprinting: **slide**) | | `Tab` | Player list (online) |
| `V` | Fire mode (auto/semi/burst) | | `F3` | Performance overlay |
| `Esc` | Menu, settings, room code | | `/armory.html` | Model viewer (dev) |
| `F4` or `` ` `` | Tuning panel (dev server only) | | `/mapview.html` | Map viewer + walk mode (dev) |

<details>
<summary>All scripts</summary>

| Script | What it does |
|---|---|
| `npm run dev` | Game server (tsx watch) + client (Vite) together |
| `npm run dev:client` / `dev:server` | One side only |
| `npm run build` / `preview` | Production client build / serve it |
| `npm run start:server` | Run the game server without watch |
| `npm run typecheck` | Typecheck all workspaces |
| `npm run assets:weapons` | Re-bake the chunky weapon GLBs from `assets-src/` |
| `npm run bake:sound` | Re-bake map acoustics (reverb, tunnel loudness): run after changing a map's geometry |
| `npm run bake:maps` | Re-bake map lighting (run after changing a baked map such as Saffron) |

</details>

---

## 🏗️ How it works

```mermaid
flowchart LR
  subgraph Browser["Browser (Vite + TypeScript)"]
    R["three.js renderer<br/>merged map · instanced FX"]
    P["Prediction<br/>shared PlayerBody + Rapier"]
    I["Interpolation<br/>remote players −100 ms"]
  end
  subgraph Server["Node · Colyseus 0.18"]
    L["LobbyRoom<br/>live room list"]
    M["MatchRoom<br/>authoritative 60 Hz sim"]
  end
  S[("@blockops/shared<br/>movement · physics · protocol · maps")]
  P -- "inputs 60 Hz<br/>[seq, buttons, yaw, pitch]" --> M
  M -- "snapshots 30 Hz" --> I
  M -- "ack + full state 30 Hz" --> P
  L <-. "room list" .-> Browser
  S --- P
  S --- M
```

- **One physics codebase.** `PlayerBody` (movement math, Rapier character controller, step-up) lives in
  `packages/shared` and runs bit-for-bit identically in the browser and on the server.
- **Players don't collide with each other**, so each player's sim is independent. The server consumes each client's inputs
  in order, and the client predicts perfectly. When an ack arrives, the client rewinds, replays unacked inputs and fades out any error.
- **Rendering budget:** the whole map is ~6 merged meshes, effects are `InstancedMesh`es, weapons are baked to one
  draw call each, and resolution adapts to frame time. See [ADR-0004](docs/adr/0004-netcode-model.md) and
  [ARCHITECTURE.md](docs/ARCHITECTURE.md).

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server
  C->>C: tick N: apply input, predict
  C->>S: input #N
  S->>S: simulate input #N (authoritative)
  S-->>C: ack #N + state (30 Hz)
  C->>C: rewind to state, replay inputs > N, smooth error
```

```
apps/client       browser game: render/, game/, net/, ui/, input/, audio/, tools/armory
apps/server       Colyseus server: LobbyRoom + MatchRoom
packages/shared   movement, physics (PlayerBody), protocol, maps: used by both sides
assets-src/       untouched source models (Quaternius)
scripts/          asset pipeline (chunkify-weapons.mjs)
docs/             vision, roadmap, design docs, TRDs, ADRs, performance & art guides
```

---

## 🗺️ Roadmap

| | Milestone | Highlights |
|---|---|---|
| ✅ | **M1 Single-player sandbox** | Movement, rifle, targets, perf tooling |
| ✅ | **M2 Online rooms** | Lobby, codes, prediction/reconciliation, avatars |
| ✅ | **M3 Combat core** | Health/regen, lag-compensated hits (tested at 150 ms), deaths/killcam/respawn, kill feed, TDM match flow + results, name tags, F4 dev tuning panel |
| 🚧 | **M4 Arsenal I** | ✅ 17 CS-based guns + Sixer, loadout tablet (B), room health, Bodycam-style weapon customization (R4 + Whisper: optics with lens shader, suppressor, grips, lasers / flashlights, reticles) · ⏳ frag/smoke grenades, attachments for more guns |
| 💤 | **M5 Deploy** | VPS / office LAN hosting with Docker + Caddy |
| 💤 | **M6 Arsenal II & customization** | Attachments, more guns, blocky character customization |
| 💤 | **M7 Zombies** | Co-op wave survival |
| 💤 | **M8 Content & polish** | Real maps with baked lighting, character models, sound |

Details: [ROADMAP.md](docs/ROADMAP.md) · what's next: [NEXT.md](docs/NEXT.md) · design decisions: [docs/design/](docs/design/) ·
specs: [docs/trd/](docs/trd/) · decision records: [docs/adr/](docs/adr/) · [PERFORMANCE.md](docs/PERFORMANCE.md)

---

## 🙏 Attributions

### Assets
| Asset | Author | Licence | Used for |
|---|---|---|---|
| [Ultimate Guns Pack](https://quaternius.com/packs/ultimategun.html) ([poly.pizza](https://poly.pizza/bundle/Ultimate-Guns-Pack-cpgUfI4t2F)) | [Quaternius](https://quaternius.com) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | All weapon models (modified: "chunkified", scope glass recoloured) |

Everything else is made in this repo: the map, procedural pixel textures, sky, avatars, effects, UI, the banner, and **all
sound effects** (synthesised live with WebAudio). CC0 doesn't require credit, but Quaternius deserves it. Thank you!

### Open-source libraries
| Library | Licence |
|---|---|
| [three.js](https://threejs.org) (incl. GLTFLoader, OrbitControls, BufferGeometryUtils) | MIT |
| [Rapier](https://rapier.rs) (`@dimforge/rapier3d-compat`) | Apache-2.0 |
| [Colyseus](https://colyseus.io) (`colyseus`, `@colyseus/sdk`, `@colyseus/schema`) | MIT |
| [Vite](https://vite.dev) | MIT |
| [TypeScript](https://www.typescriptlang.org) | Apache-2.0 |
| [tsx](https://tsx.is) | MIT |
| [concurrently](https://github.com/open-cli-tools/concurrently) | MIT |

Badges by [shields.io](https://shields.io). Diagrams rendered by GitHub's [Mermaid](https://mermaid.js.org) support.

### Inspiration
Krunker, Counter-Strike 1.6 / Condition Zero / CS:GO, Valorant, Team Fortress 2, Paladins, BattleBit Remastered and
Unturned. BlockOps is an independent hobby project and is not affiliated with or endorsed by any of them. "BlockOps"
is a working title. Weapon names are original placeholders, and real-world guns are referenced only as design inspiration.

### Built with
Designed and directed by [@Bad-Astronomer](https://github.com/Bad-Astronomer), with code written alongside
[Claude Code](https://claude.com/claude-code).

See also [CREDITS.md](CREDITS.md).

## 📄 License
BlockOps' own code and assets are released under the [MIT License](LICENSE). Third-party assets and libraries keep their own
licences (above; see also [CREDITS.md](CREDITS.md)).
