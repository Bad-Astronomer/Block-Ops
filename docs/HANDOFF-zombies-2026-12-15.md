# Handoff: Zombies gameplay work, 2026-12-14 → 15 (non-audio)

For another session picking this up. Read `docs/NEXT.md` and `docs/design/ZOMBIES.md` first; this file covers what
one session did on top of them. Audio (zombie voices, mix, horns, artillery and interaction sounds, the Zombie Sound
Lab `/zsounds.html`) was done in the same session and is **not** covered here: see `docs/design/ASSETS.md` → "Zombie
voices", `docs/design/ZOMBIES.md` → "Sound", and `apps/client/src/audio/ZombieVoice.ts` / `Sfx.ts`.

## State of the repo (important)

- **Nothing below is committed.** Last commit is `701d9c1`. About 20 tracked files are modified plus new files
  (`scripts/zombie-special-test.ts`, the audio files). Other sessions edit this repo at the same time: **stage
  explicit paths, never `git add -A`**, and check `git diff` per file before committing (one other session was seen
  editing `ZombieVoice.ts` in parallel).
- All of it is live only on the **dev server** (page `:5174`, game server `:2568`, `npm run dev`). The friends'
  **playtest build** (page `:5173`, server `:2567`, tunneled) runs from the worktree `D:\Cool Ideas\BlockOps-playtest`
  pinned at an older commit (`e3c6a54`) and has none of this. Only push a new playtest build after asking the owner.
- `npm run typecheck` passes.

## Playtest / hosting setup (committed earlier, for reference)

- Two setups side by side: **dev** 5174/2568 (`npm run dev`, server started with `--dev`), **playtest** 5173/2567
  (built client via `vite preview` + game server). Ports in `packages/shared/src/protocol.ts`, proxies in
  `apps/client/vite.config.ts`.
- Friends join through a **Cloudflare quick tunnel** to :5173 (`npm run tunnel` / `cloudflared tunnel --url
  http://localhost:5173`). The page reaches the game server through the Vite `/gs` proxy (the client uses it when the
  page is on a default port, `serverUrl()` in `apps/client/src/net/Net.ts`). The quick-tunnel URL changes whenever
  cloudflared restarts; fixed-URL options told to the owner: Tailscale Funnel, ngrok static domain, Cloudflare named
  tunnel + own domain.
- Long-running servers and the tunnel run in their **own PowerShell windows** (`Start-Process powershell -NoExit`),
  never as agent background tasks (those are killed after 30 min). Tunnel log: `BlockOps/.tunnel.log` (gitignored).
- To push a stable playtest build (after asking): in the worktree `git checkout --detach <commit>`, `npm ci` if
  package files changed, `npm run build`, restart that window.

## Zombies changes (owner decisions in quotes)

### Ammo and the ammo crate
- **Spare mags 7 → 5** (solo +2 → 7). It was 4 before the 5-player playtest, 7 after; owner wanted ~20 % less.
  `ZOMBIES_SPARE_MAGS` in `packages/shared/src/zombies/layout.ts`.
- **Service pistol wall-buy removed** (pistols never run dry, so it was useless). Layout `wallBuys`.
- **One big ammo crate per set of trenches**, at a **random spot per game** (3 candidate spots on the south front
  line in `ammoCrates`; north line gets its own when built). Drawn `CRATE.scale` (1.6×). Server picks `crateSpot` in
  `reset()`; `'zcrate'` is now `[free 0/1, spot]` (client buffers it as `lastZCrate` and replays after the world
  exists). Only that spot is drawn and usable.
- **Free refill: once per player per game** (not per wave), then the gun's ammo price. Prompt "Fill up the X,
  first one's free".

### Damage balance (all zombie-only; TDM / players unchanged)
- **SMG headshots nerfed**: `ZOMBIE_HEADSHOT_BY_CLASS = { smg: 1.6 }` (instead of ×4) in `ZombieTest.ts`. Buzz-5
  headshot ≈ 29 (two for a small zombie); the KV-47 still one-taps heads (144). Owner: the SMG one-tapped heads so the
  KV felt like a downgrade.
- **Frags reach 10 m on zombies** (TDM 6). **Molotov fire does a flat 80 dps to every zombie in it** (no falloff;
  `ZombieTest.burnArea`): a Sprinter running through dies about halfway. Constants in `ZOMBIES_NADES`.

### Grenades in Zombies
- Loadout grenade picks are ignored in Zombies. **Frags and molotovs only** (flash / smoke hidden in the HUD).
  **Spawn with one molotov**, carry **at most 2** in all. `ZOMBIES_NADES` (layout.ts); server `nadesOf()`,
  `zGiveNade()` in `MatchRoom.ts`; counts sent as `'znades' [slot4, slot5, slot6]`. A gun swap keeps grenade counts.
  The `'nades'` message is stored as pending in Zombies, not applied.

### Map fixes (Mudline, Zombies layout)
- Removed the two front-line breaches jammed against exit wire (x = −10.25 and x = 20); front line now has 4.
- The lip wire is no longer drawn through barricades (side runs cut, stakes skipped in a breach gap; `buildWire`).
- Removed a fence prop sunk into the fire step under the middle breach (`survival/fence-fortified` at (−2.6, ±24.6));
  this also removes it from TDM.
- **Left for the owner to decide** (found by a geometry audit, not fixed): breach x = 10.5 is also next to an exit;
  the remaining breaches' posts overhang openings by ~0.4 m; a large box at (25.4, −2, ±25.4) and a pickaxe at
  (16.3, −2, ±25.6) are stuck in the trench wall (moving them needs `npm run bake:maps`); the east sap's sandbag gate
  sits under the sap bridge.

### Special zombies (Z3 behaviours)
Shared sim `packages/shared/src/zombies/Horde.ts`: new states `ZState.Charge = 8`, `ZState.Burrow = 9`; new events
`ZEvent.Charge / Ram / Burrow / Emerge` (6–9); new kind flags `charge` (Brute) and `burrow` (Sapper).
- **Brute charge** (`BRUTE_CHARGE`): in sight 5–14 m → 0.8 s roaring wind-up → 8.5 m/s straight line for up to
  1.6 s; ram = 70 damage; hitting a wall stuns it 1.4 s (shoot its back). Every 7–10 s at most.
- **Brute (and the Major) smash a whole barricade at once** (`ZombieTest.tear`).
- **Sapper burrow** (`SAPPER_BURROW`): 9–45 m from someone → digs in 1.1 s → underground at 7 m/s (hidden, can't be
  shot or blasted: `Horde.underground(i)`) → comes up ~2.4 m from them. Every 12–17 s at most.
- **Gasser death cloud** (`GAS_CLOUD`): 3.2 m, 6 s, 8 dps, and `'zgas' [4]` blurs + greens your view
  (`ZombiesHud.setGas`, a CSS backdrop blur only while active).
- **The Major** (`MAJOR`): climbs out of the central crater (0, −0.5, 3.5); every blow's shockwave does 30 to others
  within 4.5 m; every 14 s a slam calls up 5 Shamblers around him (wave only).
- Client effects / animations in `ZombiesClient.ts` (`'zev'` codes 11 charge, 12 ram, 13 burrow, 14 emerge, 15 Major
  call; Sapper hidden with a mud trail while under).
- Headless test: `npx tsx scripts/zombie-special-test.ts` (Brute charges and rams; Sapper burrows ~33 m and emerges
  2.3 m away). **Not yet seen in a real game** (they appear from wave 6–10).

### Airdrops (new)
- `AIRDROP` in layout.ts. One a wave from wave 2, launched 20–60 s in. A plane crosses (~35 s, 1 km pass at 90 m),
  drops a crate overhead that falls 9 s under a red-flare parachute onto the surface 15–35 m from a player; it stays
  45 s. First to press E ("Grab the supplies") gets full ammo on both guns + a frag or molotov (within the carry
  limit); everyone gets "<name> grabbed the supplies".
- Server: `ZombieTest.launchAirdrop / tickAirdrop / takeAirdrop`, host hook `resupply(id)` in `MatchRoom.ts`.
  Message `'zair'`: `[0, x, y, z, bearing]` plane · `[1, x, y, z]` crate drops · `[4, x, y, z]` crate already down (late
  join) · `[2]` gone. Client: `ZombiesWorld.onAir / updateAir`, `planeModel()`.
- Client path tested by injecting messages in a live game; **the full server loop hasn't been watched yet** (needs
  reaching wave 2).

### Other
- **Dev-only infinite health**: Room settings → Health → "Infinite (dev)" (sent as `maxHp: 0`, `MATCH.infiniteHp`);
  the server honours it only when started with `--dev`. People take no damage; bots still do.
- **"Share 500" is cut** (owner: gun dropping / throwing replaces it). Struck from ROADMAP, ZOMBIES.md, TRD-006.
- **Artillery shell visuals** (`ShellArcs.ts`): dark shell body, a small oblong **orange** glow at the nose only, short
  faint trail (owner: no shooting star, not bullet-yellow).
- **Research written up** in ROADMAP (M7): the random gun crate (Quartermaster's crate): industry standard is one
  shared box, each roll paid and personal, moves after a few uses; recommendation to the owner is that, with gun
  throwing replacing gifting. **Owner hasn't decided.**

## Known issues / loose ends
- `scripts/zombie-z1-test.ts` walks to the **Service wall-buy, which no longer exists**: update its goals.
- Owner's earlier question, answered by doing it: multiplayer ammo was reduced (above). Solo keeps +2 mags and 1.5×
  points.
- The gas blur uses `backdrop-filter`; check it holds 60 fps on the M4 Air during a Gas wave.

## What's next (owner's order)
Audio is done and signed off. Then "the rest" of Z3 and Z4:
1. Generator / power (trench-lamp bake variant, Sappers stall it, hold E + 10 s spin-up that draws a horde).
2. Quartermaster's crate (needs the owner's call on shared vs per-player; see ROADMAP research).
3. Armourer's bench (5000: more damage, bigger mag and reserve, a coloured finish).
4. The north side (north front line + trench, its own ammo crate) and the **field telephone** win (needs power; hold
   out 90 s; "THE LINE HELD"), then the **Endless** room setting and "Keep going".
5. Z4: bot squadmates, special waves, more skins.
Gameplay and feel calls belong to the owner (`docs/design/`); propose, don't silently change.
