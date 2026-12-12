# NEXT: handoff for the next session

_Last updated 2026-12-12. Read this first, then `docs/ROADMAP.md`, `docs/trd/TRD-003-combat-core.md` and `docs/design/*`._

## Where we are

| | State |
|---|---|
| **M1** single-player sandbox | ✅ done |
| **M2** online rooms (Colyseus 0.18, prediction/reconciliation, avatars) | ✅ done |
| **Arsenal prep** (design docs, Quaternius models, chunkify pipeline, showcase hotbar, README) | ✅ done |
| **M3 Combat core** | 🚧 **in progress**. Steps 1–3 and 6 done, step 5 partly. **Next: step 4 (TDM match flow) → rest of step 5 → step 7 (F4 panel)**. See TRD-003 §5 |
| Repo | https://github.com/Bad-Astronomer/Block-Ops (public, branch `main`) |

Run it: `npm run dev` (game server :2567 + client :5173). Practice offline or create a room.
Dev viewer for all weapon models: `http://localhost:5173/armory.html`.

## Working agreement with the owner (important)

- **The owner decides gameplay, feel and look** (weapons, TTK, feedback, modes, art). Present options with a
  recommendation and wait for their call. Engineering internals (netcode, perf) are ours to decide; explain them afterwards.
- Audience: **an office crowd on a relaxing break**. Forgiving, readable, low-stress. ~15-minute matches.
- **Movement stays simple** (ADR-0003): no bhop or air-strafe. **60 fps on a MacBook Air M4** is the hard requirement.
- The owner likes the **dev servers left running** while building (background, 2 h limit) and tunes visuals from screenshots.
- Commit with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` trailer. Push when the owner asks (they have been happy to).

## Step 0: owner decisions (resolved 2026-12-12)

- **TRD-003 approved.** Assists = ≥ 30 damage within 5 s before the kill. **No custom-rules badge** for F4 tuning.
- **Hotbar:** keep it while testing, only in a **dev-only practice route** (`?dev`). Normal Practice and online use
  KV-47 (`1`) + Karambit (`3`). M4 real loadouts replace the hotbar everywhere.
- **Teams:** Orange vs Teal.
- **Spray jitter:** keep it small and seeded with an integer-only PRNG from (player id, shot index). Remove it if it ever desyncs.

## M3 implementation plan (suggested order)

Each step should end playable. Verify with the two-tab test (see "Testing" below).

1. **Shared combat core** (`packages/shared`)
   - Move `RIFLE` from `apps/client/src/game/Weapon.ts` into `shared/weapons/defs.ts` as the first `WeaponDef` (KV-47).
   - `shared/weapons/pattern.ts`: a **learnable spray pattern** (fixed per-shot offsets) plus ~10% **seeded jitter**.
     The seed comes from (player id, shot index), so client and server get identical bullet directions.
   - `shared/combat.ts`: 100 HP, regen after 3 s at 25 HP/s, hit zones (head ×2.5, body ×1), damage application.
   - A shared, deterministic weapon state machine (cooldown, ammo, reload, burst/semi/auto, recoil index) driven
     by the **FIRE bit already in `InputCmd`**, so the server simulates shooting in lock-step with movement.
2. **Lag-compensated hits** (server)
   - Extend `InputCmd` with the client's **interpolation render tick** (what it was seeing).
   - Server keeps a **transform history ring buffer** per player (60 Hz, ≥1 s). On a shot, rewind other players to
     that tick (cap 200 ms), ray-test head/body boxes (AABB math or a separate hitbox Rapier world), apply damage.
   - Messages: `hit` → shooter (confirms the hitmarker), `dmg` → victim (amount + attacker direction), `death` broadcast.
   - The client keeps predicting hitmarkers locally. The server is the authority on damage.
3. **Death and respawn**
   - Server state per player: alive → dead (3 s) → respawn at the spawn furthest from enemies → 2 s **spawn protection**,
     cancelled when they fire.
   - Client: **cube burst** in the player's colour (instanced, capped), **killcam** (live camera from the death spot looking at the killer,
     ~2.5 s), **death card** (killer's name + weapon, no HP).
4. **TDM match flow**
   - Room settings at creation: mode (TDM), map, max players, **time limit (default 15 min)**, **kill limit (default 75)**;
     match ends at whichever comes first. Friendly fire off (own frags hurt you later in M4).
   - Teams: auto-balance on join, switch team in the Esc menu if it stays within ±1.
   - Match state message (scores, timer with 1 Hz sync, phase). Results screen (~10 s, top fragger / K/D / headshots), auto-restart.
5. **HUD and feedback**
   - Real health value. **Subtle red edge glow** toward the attacker. Gentle low-HP vignette.
   - Kill feed (top right), **skill pop-ups** (ELIMINATED / HEADSHOT / DOUBLE KILL / LONGSHOT / REVENGE / KNIFED).
   - Scoreboard on Tab (team, K/D/A, ping). Team scores + timer (top centre).
   - Team-coloured name tags. Enemy tags only when aimed at.
6. **Karambit + fire mode**: knife = `att-bayonet` model. Slash (LMB) 40 / stab (RMB) 70, backstab kills. Short
   melee range check on the server. `V` toggles KV-47 auto ↔ semi.
7. **F4 tuning panel** (host): sliders for health/regen, damage/RPM/pattern scale/spread, movement constants and
   respawn/protection timers. Applied live via a `tune` message. **Copy JSON** to paste values back into the shared defs.
8. **Close-out**: update the TRD-003 results, roadmap checkboxes and the README status badge, record the perf numbers, commit and push.

## Key files

| Area | Files |
|---|---|
| Shared sim | `packages/shared/src/movement.ts`, `physics/PlayerBody.ts`, `physics/world.ts`, `protocol.ts`, `maps/arena.ts` |
| Server | `apps/server/src/rooms/MatchRoom.ts`, `apps/server/src/index.ts` |
| Client loop | `apps/client/src/game/Game.ts` (sessions, tick, camera, shots), `game/Player.ts` (reconcile) |
| Weapons | `game/Weapon.ts` (current client-only rifle logic), `game/WeaponCatalog.ts`, `render/WeaponModels.ts`, `render/Viewmodel.ts` |
| Net | `net/Net.ts` (Lobby, NetSession), `net/RemotePlayers.ts`, `render/Avatar.ts` |
| UI | `ui/Hud.ts`, `ui/Hotbar.ts`, `main.ts` (menus), `index.html`, `style.css` |
| Assets | `assets-src/`, `scripts/chunkify-weapons.mjs`, `apps/client/public/models/weapons/quaternius/` |

## Testing tips (Windows + T3 Code preview)

- The preview tabs are hidden: `requestAnimationFrame` **never fires** and screenshots fail.
  - For **real-time netcode tests**, override `window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 16)`, then call `blockops.start()`.
  - For **deterministic single-tab tests**, stub rAF and call `window.blockops.frame(t)` manually with synthetic time.
  - To **see frames**, call `canvas.toDataURL()` right after a frame and POST it to a tiny local Node receiver
    (scratchpad `shotserver.mjs` on :5199), then read the JPG. DOM UI (hotbar, scope overlay, HUD) is not in the canvas.
- In tests, set `menu.hidden = true; game.setPaused(false); game.input.locked = true;`. Inputs go in `game.input.keys`,
  `game.input.pressed` (edge-triggered keys like `Space`, `Digit1`), `game.input.fire` and `game.input.ads`.
- Two-tab test: tab A clicks **Create** (name + room name), tab B types the code and clicks **Join**.
  `window.blockops.session` exposes `code` and `roster`. Unexpected extra players in a room may be the owner playing live, so don't disturb them.
- Background dev servers get killed at their time limit, but **Vite/tsx children can survive as orphans** and block
  the ports. Check with `Get-NetTCPConnection -LocalPort 5173,2567` and stop the owning PIDs before restarting.

## Known issues and tech debt

- Every hotbar gun fires the KV-47 profile. The knife can't attack. Remote players always see the AK.
- Shots are still **client-decided visuals only** online (no damage) until M3 step 2.
- Client bundle ~5 MB (1.9 MB gzip), mostly Rapier's inlined WASM. Planned fix in M5 (separate `.wasm`, code-split).
- `npm audit`: low/moderate warnings from Colyseus dependencies. Review in M5.
- Not yet verified by the owner: **60 fps on the M4 Air**, a real LAN session, 100+ ms ping, 16 players.
- Pistol ADS sits slightly below the sight line, and there are no first-person arms yet (planned with M4 assets work).
- No licence chosen for the repo yet (README says all rights reserved). Ask the owner (suggested: MIT).
