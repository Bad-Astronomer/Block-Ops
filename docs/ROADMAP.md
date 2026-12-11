# Roadmap

Status legend: ✅ done · 🚧 in progress · ⏳ next · 💤 later

Each milestone has a TRD in [`trd/`](trd/) that defines its scope and acceptance criteria.
**Every milestone must still hit 60 fps on the M4 Air**. That check is part of "done".

## M1 — Single-player sandbox ✅ → [TRD-001](trd/TRD-001-single-player-sandbox.md)

- [x] Monorepo (client / server stub / shared), Vite + TS + Three.js + Rapier
- [x] Box "Arena" map authored in code, merged into ~6 draw calls, procedural pixel textures
- [x] FPS controller: walk, sprint, jump (with buffer + coyote time), crouch, sprint-slide, stairs, ramps.
      No bhop or air-strafe speed gain (ADR-0003)
- [x] Fixed 60 Hz sim + interpolated rendering, raw-input pointer lock
- [x] Hitscan rifle: spread/bloom, recoil + recovery, ADS, reload, decals, impact puffs
- [x] Chunky blocky tracers that visibly leave the barrel, blocky muzzle flash
- [x] Training dummies (head/body hitboxes, moving targets, respawn)
- [x] HUD, settings menu (sens/FOV/quality/volume), perf overlay (F3), adaptive resolution
- [x] Procedural WebAudio SFX
- [ ] **Owner to verify: 60 fps on the M4 Air in Chrome & Safari** (see PERFORMANCE.md checklist)

## M2 — Rooms & lobby (multiplayer foundation) ⏳ → [TRD-002](trd/TRD-002-multiplayer-rooms.md)

- Colyseus server: lobby list, create/join room by code, nickname
- Authoritative server sim using the same `@blockops/shared` movement + Rapier
- Client prediction + reconciliation, remote-player interpolation
- Blocky player avatars with simple animation (walk / crouch / jump poses)

## M3 — Combat & Arsenal over the network 💤 → [TRD-003](trd/TRD-003-arsenal-loadouts-grenades.md)

The "fundamentals" milestone: everything you need for a real match.
- Server-side hitscan with lag compensation (rewind)
- Health, death, respawn, kill feed, scoreboard
- **Data-driven weapons** in `@blockops/shared` (one `WeaponDef` per gun): rifle, SMG, shotgun, sniper, pistol
- **Loadouts**: primary + secondary + 1 throwable, picked on the spawn/death screen. Weapon switching (1/2/3, scroll)
- **Grenades**: frag (bouncy physics, fuse, falloff damage, blocky explosion) and smoke (blocky cube cloud)
- Free-for-all + Team Deathmatch, match timer, room host settings

## M4 — Deploy & play with mates 💤

- Docker Compose: Caddy (HTTPS) + game server, served from a VPS
- Region choice, ping display, reconnects
- Basic admin: kick, change map, restart match
- Shrink the client bundle (currently 4.9 MB / 1.8 MB gzip, mostly Rapier's inlined WASM): switch to
  `@dimforge/rapier3d` with a separately loaded `.wasm` and code-split three.js

## M5 — Customization 💤 → TRD-005 (to write)

- **Weapon customization**: attachment slots (sight, barrel, magazine, grip/stock), each a small stat tweak
  plus a visible blocky part on the gun. Colour/camo palettes per gun
- **Character customization**: blocky avatar with body/skin colour, outfit colours, headwear and face
  pieces (voxel parts), team-colour accent so teams stay readable
- A loadout/locker screen with a 3D preview. Saved in the browser and sent to the room as a small
  "appearance" blob (cosmetic only, never affects hitboxes)

## M6 — Content & polish 💤

- Map pipeline: TrenchBroom or Blender → glTF + baked lightmaps (see ART_PIPELINE.md)
- 2–3 real maps
- Real gun/character models (Kenney/Quaternius CC0), recorded SFX, post-processing pass

## Ideas parking lot 💭

Grapple hook · Gun Game mode · Zombies/PvE wave mode · In-browser map editor ·
Spectator cam · Kill-cam · Custom crosshairs · Squad voice (WebRTC) · Destructible blocks
