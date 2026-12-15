# TRD-006 — Zombies mode ("The Line Holds") on Mudline

| | |
|---|---|
| Status | Z0 in progress (models + lab built, owner reviewing) |
| Milestone | M7 |
| Owner | owner (gameplay / look calls), Claude (engineering) |
| Last updated | 2026-12-13 |

## 1. Summary

A co-op PvE mode on Mudline: 1–8 players hold the trenches against waves of blocky WW1 zombies, earn points, open the
map from south to north, restore power and call in the relief column at wave 10. Game design and every owner decision:
[ZOMBIES.md](../design/ZOMBIES.md). This TRD covers how we build it, in five playable phases (Z0–Z4). Architecture
choice: [ADR-0009](../adr/0009-zombies-architecture.md).

## 2. Goals / Non-goals

- Goal: the full loop in ZOMBIES.md on Mudline, server-authoritative like TDM.
- Goal: 24 zombies alive + 8 players at **60 fps on the M4 Air**, and a server tick well under budget.
- Goal: one map file serves TDM and Zombies (mode-tagged pieces), and the zombie tech (nav, flow field, NPC snapshots,
  zombie rig) is reusable for later modes and maps.
- Non-goal: other zombie maps, perks (cut), PvP inside Zombies, persistence between games.
- Non-goal (until Z4): bot squadmates, easter-egg quest.

## 3. Requirements

### Functional
- FR-1 Room setting **Mode: TDM / Zombies**; Zombies adds Goal (Relief at wave 10 / Endless) and Zombie difficulty
  (Easy / Normal / Hard). Max players 1–8.
- FR-2 Waves with a whistle start, intermission, zombie count and health formulas, an alive cap, special waves, the boss.
- FR-3 Zombie types Shambler, Crawler, Gasser, Sapper, Brute, The Major, with the behaviours in ZOMBIES.md.
- FR-4 Personal points (earn table), ~~Share 500~~ (cut 2026-12-15: gun dropping replaces it), buying: gates, wall-buys, ammo, Quartermaster's crate, Armourer's bench.
- FR-5 Limited reserve ammo in Zombies (TDM unchanged), ammo crates, drops.
- FR-6 Breaches with 5 planks: zombies tear, players repair (hold **E**).
- FR-7 Down → revive (hold **E** 3 s) → bleed out (30 s) → back next wave; solo self-revive once; lose when all are down.
- FR-8 Generator (power), trench lamps, stalls; field telephone → 90 s hold → win screen; Keep going / Endless.
- FR-9 **Flares** as a fifth grenade type (grenade slots, same throw / cook / arc system), also pickable in TDM.
- FR-10 Immersive HUD profile (HUD.md §2b) + buy prompts, teammate markers through walls, downed markers, end screen.

### Non-functional
- NFR-1 Holds 60 fps on the MacBook Air M4 with 24 zombies + 8 players in the busiest spot (always required).
- NFR-2 Server tick average ≤ 2 ms with 24 zombies + 8 players (bots took 0.6 ms for 15); no tick over 8 ms after warm-up.
- NFR-3 Zombie snapshots ≤ ~3 KB/s per client at 24 zombies.
- NFR-4 No new per-tick or per-frame allocations.

## 4. Design

### 4.1 Mode plumbing (Z1)
- `protocol.ts`: `CreateRoomOptions.mode: 'tdm' | 'zombies'`, `goal`, `zdifficulty`; `RoomMetadata.mode` widens to both.
- `MatchRoom` keeps rooms, players, physics, weapons, lag-comp hitscan and snapshots. Mode rules move behind an
  interface (`rooms/modes/Mode.ts`): `TdmMode` (today's match flow, scores, teams, bots) and `ZombiesMode` (waves,
  economy, zombies). Hooks: `onJoin / onLeave / tick / canDamage / onDamage / onKill / onUse / snapshotExtras / matchMsg`.
  TDM behaviour must stay byte-identical (soak test before / after).
- Zombies: everyone on team 0, no friendly fire, no team switch, respawn only at the next wave.

### 4.2 The map: mode-tagged pieces + a zombies layout (Z1, grows each phase)
- `Block.modes?` / `PropDef.modes?`: `('tdm' | 'zombies')[]`, omitted = both. `createMapWorld(map, mode)` and the client
  `MapBuilder` skip pieces that don't belong to the room's mode.
- **Lightmaps:** zombies-only *static* pieces (gate frames, wall-buy boards, crate shelves) are props or noCollide dressing
  drawn unbaked, so one bake still serves both modes. Moving pieces (gates, planks) are always dynamic objects.
- `packages/shared/src/maps/mudline-zombies.ts` exports `ZombiesLayout` (shared by client and server):

  ```ts
  interface ZombiesLayout {
    areas: { id: string; name: string; bounds: [x0, z0, x1, z1, y0, y1][] }[];   // for "who is where" + spawns
    gates: { id: string; cost: number; opens: string[]; blocks: Block[]; use: [x, y, z] }[];
    breaches: { id: string; area: string; inside: [x, y, z]; outside: [x, y, z]; planks: number }[];
    wallBuys: { weapon: string; cost: number; p: [x, y, z]; yaw: number }[];
    ammoCrates: { p: [x, y, z] }[];
    crateSpots: { p: [x, y, z]; yaw: number }[];                                  // Quartermaster's crate moves
    generator: [x, y, z]; bench: [x, y, z]; telephone: [x, y, z];
    zombieSpawns: { p: [x, y, z]; area: string; kind: 'crater' | 'forest' | 'tunnel' }[];
    playerSpawns: [x, y, z][]; bossSpawn: [x, y, z];
  }
  ```
- Gates and planks are server-owned colliders added / removed at runtime (Rapier fixed colliders, `MAP` group so
  players, bullets and grenades respect them). Clients mirror their state from a small `zstate` message.

### 4.3 Zombies on the server (Z1)
- **No character controller.** Zombies move **on the nav grid** (NavGrid from the bots, built with all gates *open*):
  x/z steer freely, y follows the floor height of the node under them, so they can't fall through or get stuck on a
  step. Each zombie is ~200 bytes of state in typed arrays (`ZombieSim`: x, y, z, yaw, vx, vz, hp, type, state, timers,
  node, target).
- **Flow field, not per-zombie A*.** A Dijkstra from every standing player's node over the nav grid gives each node a
  distance; a zombie steps toward its lowest neighbour. It's built **incrementally** (a node budget per tick, double-
  buffered, swapped when done; ≤ 0.5 s old) so it never spikes a tick. One field serves all 24 zombies.
- **Blockers on the grid:** nodes inside a closed gate's volume are impassable. A breach is a special edge from its
  `outside` node to its `inside` node that only opens when its planks are gone; until then the zombie at the breach
  tears planks. Zombies outside the trenches path to the nearest breach or open way in through the same field (breach
  edges cost extra while boarded, so they spread over several breaches).
- **Crowding:** a spatial hash (2 m cells) pushes zombies apart; zombies don't collide with players (like players with
  each other), but stop at melee range.
- **States:** `rise` (climbing out of a crater / forest, 1.5 s, can be shot) → `chase` → `tear` (at a breach) →
  `climb` (over the breach, scripted 1 s) → `attack` (wind-up 0.5 s, then hit if still in reach) → `stagger` (on heavy
  hits) → `dead`. Type behaviours (Crawler, Gasser cloud via AreaSim, Sapper dig, Brute charge, The Major) add states in
  Z2 / Z3.
- **Hits:** `fireHitscan` also tests zombies, rewound with a per-zombie pose history like players (`HitboxPose` +
  `scale` + `crawl`). `rayHitPlayer` gains a scale (Brute 1.35×, Major 1.7×) and a low crawler box. Grenades, fire and
  melee reuse the existing paths through the mode's `onDamage`.
- **Waves:** `ZombiesMode` owns the wave clock, the spawn queue (count formula, alive cap, special waves) and picks spawn
  points in or next to areas with players in them (never in sight within 8 m).
- **Players:** new fields `points`, `downed`, `bleedUntil`, `selfRevive`, `reserve[]`. Downed = forced crouch, 1 m/s
  crawl, secondary only, `PF.DOWNED` flag. New input bit **`BTN.USE`** (E): the server checks what you're near /
  looking at (`onUse`) and runs the hold timer (revive, repair, generator, telephone) or the purchase.

### 4.4 Network (Z1)
- `zsnap` at 20 Hz: `[tick, ZSnap[]]` with `ZSnap = [id, typeIdx, x, y, z, yaw, state | flags, hp% ]` (rounded like
  players) ≈ 24 × 20 B × 20 Hz ≈ 10 KB/s before msgpack packing; **send only zombies within 60 m** (fog far is 42 m) and
  quantise to bring it under NFR-3.
- `zmatch` (wave, phase, zombies left, goal, power, telephone timer), `zstate` (gates open, plank counts, crate spot),
  `points` (to the owner, plus a roster field for the scoreboard), `zdeath` (id, head-off, by whom, drop).
- Client interpolates zombies like remote players (same buffer code), 100 ms behind.

### 4.5 Zombies on the client (Z0 + Z1)
- **Same rig as players** (ADR-0007): every zombie is a `Character` (one SkinnedMesh, one draw call) with a zombie skin.
  A pool of 32 is created when the room starts (no runtime shader compiles or allocations).
- **The Major** is not player-shaped (owner): a code-built box model (`render/zombies/BoxModel.ts`: named bones + boxes,
  painted pixel-art atlas + glow atlas, one SkinnedMesh) with its own animator (`render/zombies/Major.ts`).
- **Skins** are painted in code like the default skins (`render/character/ZombieSkins.ts`, `Painter`): original designs,
  ~6 Shambler variants + Gasser, Brute, Sapper, The Major. Brute / Major use a bone scale; Gasser a swollen body
  (body bone scale); Crawler hides the legs (bone scale 0) and lies the body down.
- **Animation** (`render/character/ZombieAnimator.ts`): its own pose library on the same bones: shamble / jog / run (arms
  out, head lolling, per-zombie phase and limp so a crowd doesn't march in step), swipe, tear planks, climb over, stagger,
  death fall, head-off (head bone to 0 + cube burst in skin colours), crawl, Brute charge / slam, Gasser burst,
  Sapper dig-out, rise from the mud.
- **LOD:** full animation within 20 m; 30 Hz bone updates 20–42 m; past fog far (42 m) the mesh is hidden. Off-screen
  zombies skip bone updates.
- **Sound:** a small bank of groans / footsteps per type, positional, capped at 6 voices.

### 4.6 Weapons, ammo, flares
- `WeaponState.reserve[]` + `limitedAmmo` flag (shared, so client prediction matches). Reload takes from reserve. TDM
  keeps `limitedAmmo = false`. `AckMsg` gets the reserve of the held slot.
- Zombies loadout: two gun slots you buy into (an empty slot first, else it replaces the gun in your hands), knife,
  grenade slots. The loadout tablet only customises guns you own.
- **Flare** = `GrenadeType 'flare'` (cook: false, fuse 0, burns 20 s) with `area.kind: 'light'` in AreaSim. The client
  adds a **fixed pool of 8 point lights** as a uniform array in the lightmap / character shaders (no runtime light
  toggling → no shader recompiles), like the flashlight term. Usable in TDM grenade picks too.
- Armourer's bench: per-gun upgrade defs in `weapons/upgrades.ts` (damage ×, mag / reserve +, a finish colour).

### 4.7 HUD (Z1 basics, Z2 full)
- `hud: 'full' | 'immersive'` profile switch per mode (HUD.md §2b): wave / points chips, buy prompt, teammate markers
  through walls, downed markers + revive ring, end screen (stats + MVS), red vignette + heartbeat at low HP.

### 4.9 Horde director, wave rules, exposure, gas, loot (owner round 2, ZOMBIES.md)
- **Director** (server, `ZombiesMode`): a wave is a queue of **surges** (5–10, one spawn cluster, 25–40 m out, 15–25 s
  apart, rotating direction) and **loners** (≈ 30 %, any direction, 15–30 m). Spawn clusters come from the zombies layout
  (`zombieSpawns` grouped by `cluster`) or, until authored, from roam nodes grouped by distance. A surge picks its target:
  exposed player → lone player → quietest player. Members spawn within 3 m of each other with staggered rise times, so
  they climb out together and arrive as a mass (the flow field keeps them together).
- **Alive cap** `min(100, 75 + 8 × (players − 1))`; the horde sim's capacity goes to 128. Rendering: the 250-alive M4 Air
  test covers it; the zsnap only carries zombies within 60 m of each client.
- **Wave end** = all spawned && no living Brute / Major && small fry ≤ max(2, min(5, 15 % of the wave)). **Break 30 s**;
  'ready' input (hold F) per player, all standing players ready → start.
- **Exposed** = feet above ground level (y > −0.6) and not inside a dugout / tunnel volume (zombies layout `areas` tagged
  `trench`). Exposed players get surge priority, closer spawns (12–25 m) and ×2 sprinter share.
- **Gas attack:** a server event (start / end) on a schedule (from wave 3, ~every 2nd wave; long on Gas waves). Damage
  8 HP/s to exposed players without a mask; the client draws a green ground fog over no-man's-land (AreaSim-style volume,
  or a fog tint + particles) and plays the bell / whistles.
- **The fallen:** ~30 authored body spots in the trenches (layout `bodies`), ~12 active per wave (server picks; sent in
  `zstate`), drawn as player-rig characters in dead-soldier skins lying in poses. Search = `BTN.USE` hold 1.5 s; the
  server rolls the loot table and marks the body searched. Gas mask = a player flag (+ a head prop).
- **Wire:** zombies-only collider blocks at each over-the-top exit (`modes: ['zombies']`) removed when cut; the nav grid
  is built with them open and their nodes are blocked in the flow field until cut (like gates).

### 4.8 Bot squadmates (Z4)
- `BotBrain` gets a target list of zombies (the closest threat in its cone), revive and repair goals, and a simple buy
  rule (spend on the best wall-buy it passes). Its perception / aim limits stay as they are.

## 5. Phases

| Phase | Scope | Done when |
|---|---|---|
| **Z0 Zombie models** | Zombie skins (6 Shambler variants, Gasser, Brute, Sapper, The Major), `ZombieAnimator` with the full pose set, Crawler / Brute / Gasser / Major body variants, head-off + death, a **zombie lab** tab in `/characters.html` (spawn N walking zombies, scrub each animation), 32-character stress test in Mudline | Owner OKs the look and the walk; 32 animated characters hold 60 fps on the M4 Air |
| **Z1 Survive** | Mode setting + `Mode` split (TDM unchanged), `modes` tag, zombies layout for Home Trench + 3 comm trenches (3 gates), the **horde director** (surges + loners + pressure, §4.9) and **wave rules** (alive cap 75–100, sizes, 30 s break + ready-up, big ones must die), points, 3 wall-buys, `BTN.USE`, down / revive / bleed-out / self-revive, lose screen, basic immersive HUD | A group can play waves 1–10 in the first area; owner says the core loop is fun |
| **Z2 The whole line** | All areas + gates (front line, saps, tunnel, bunker door, cross tunnel, north), **wire over the top** (cut a lane), breaches + planks + repair, limited ammo + supply crates, **the fallen** (searchable bodies, loot table), **no-man's-land exposure + gas attacks + gas masks**, Crawler + Gasser, drops, full immersive HUD, **flares** (also in TDM), special Gas wave | All of Mudline is played in a full game; trenches pay, no-man's-land punishes |
| **Z3 Power and the win** | Generator + stalls + trench-lamp bake variant, Quartermaster's crate, Armourer's bench, Sapper + Brute, **The Major**, field telephone + relief hold + win screen, Goal / Endless settings, Keep going | A full game can be won at wave 10; owner signs off the ending |
| **Z4 Extras** | Bot squadmates, endless polish, more special waves and skins, easter-egg quest (optional) | Owner's call |

Order: Z0 first (owner: "start with the base zombie models"). Z1 could be started in parallel on the server side, but
the owner wants to see the zombies first.

## 6. Tuning values
- Waves, counts, health scaling, alive cap, difficulty multipliers, points, costs, timers: `packages/shared/src/zombies/rules.ts`
  (F4-tunable in dev, like `COMBAT`).
- Zombie types (speed per wave band, damage, reach, hp ×, scale): `packages/shared/src/zombies/types.ts`.
- Layout positions: `packages/shared/src/maps/mudline-zombies.ts`.
- Animation timings and skin palettes: `apps/client/src/render/character/Zombie*.ts`.

## 7. Acceptance criteria
- [ ] Z0: owner OKs zombie skins + animations in the zombie lab; 32 animated characters ≥ 60 fps on the M4 Air (F3)
- [ ] Z1: TDM soak (`scripts/bot-soak.ts`) unchanged after the `Mode` split
- [ ] Z1: 24 zombies + 8 players: server tick avg ≤ 2 ms, no tick > 8 ms after warm-up (zombie soak script)
- [ ] Z1: zombies reach players from every spawn and never get stuck for > 3 s (soak report)
- [ ] Z2: every gate / breach / area reachable; flares light characters and the map without a shader recompile hitch
- [ ] Z3: a full game won at wave 10 on Normal by a group; Endless reaches wave 20+ without perf loss
- [ ] Perf checklist from docs/PERFORMANCE.md passes in the busiest moment (wave 10, 24 zombies, flares, generator on)

## 8. Open questions / risks
- **Crowd readability in the dark:** 24 zombies you can barely see may be scary in a good way or frustrating. Eyes that
  glow faintly (an emissive patch on the skin) are a cheap fix if needed. Owner to judge in Z0 / Z1.
- **Character CPU cost:** today's `Character.update` does IK and weapon logic per player. Zombies hold no weapons, so
  their animator must stay lean (no IK); measure in Z0.
- **Flow field + breach edges** is new code: soak with zombies at every spawn early in Z1.
- **Flare lights in shaders:** adding a light array touches the map and character shaders; do it once for 8 lights.
- Working names "The Line Holds" / "The Major" not yet confirmed by the owner.

## 9. Results

**Z0 (2026-12-13, first pass, for the owner to review):**
- `render/zombies/ZombieSkins.ts`: 9 painted skins (rifleman, gas mask, bandaged, bareheaded, greatcoat, trench raider,
  gasser, brute, sapper), each with a glow map (eyes, lenses, lamp, gas).
- `render/zombies/Zombie.ts`: kinds Shambler / Sprinter / Lunger / Crawler / Gasser / Brute / Sapper on the player rig;
  layered animator (posture, gait shamble → sprint / crawl, swipe, lunge, tear, stagger, scream, rise, death + head-off,
  snap-twitches, stop-motion freezes), distance LOD.
- `render/zombies/BoxModel.ts` + `Major.ts`: the boss model and animations (idle, stomp / charge, slam, swing, roar,
  death), a real lantern light.
- **Zombie Lab** `/zombies.html` (`src/tools/zombies.ts`): Mudline at night, walk + flashlight, spawn any type, Hunt me /
  Stand / Parade modes, every animation on loop, shooting with headshots + blood, Stress 32, FPS + draw counters.
- Checked in headless Chrome (software GL): no errors; 8 actors = 30 draw calls, ~105k triangles with the map.
  **Still to do:** owner look sign-off.
**Horde engine (2026-12-13, pulled forward from Z1 after the owner saw the toy chase get stuck in trenches):**
- `packages/shared/src/nav/NavGrid.ts` (moved from the server bots), `nav/FlowField.ts` (incremental, double-buffered
  multi-source Dijkstra over reversed edges, 5000 nodes / tick), `zombies/Horde.ts` (struct-of-arrays sim: grid-walking
  along linked edges only, climbs at jump edges, drops at drop edges, direct charge in sight, lunges, melee, 1 m spatial
  hash for crowding, event queue). The lab runs it; the server will run the same code in Z1.
- `scripts/horde-bench.ts` (Mudline): zombies in the spawn trench reach a player standing on top (via comm trenches and
  exits) and swarm him; zombies in no-man's-land reach a player down in the trench (6/6). **200 zombies chasing two
  players: 0.18 ms per 60 Hz step** (worst 0.8 ms) on the dev PC.
- **Owner, M4 Air: 250 zombies alive at a steady 60 fps with consistent frame times** in the lab. In play we stay far
  below that (the map gets too cluttered); 24–40 alive is the plan, the rest is headroom.
- **Procedural dismemberment** (owner): `INJURY` bits rolled per zombie (`Zombie.ts rollInjuries`): missing limbs hide
  their bones; stumps, sockets, skull, jaw and scalp wounds are painted into textures cached per skin + mask. Z1: the
  server picks the bits (or a seed) and sends them, so every client sees the same wounds.
- **Voxel head layer** (owner: "3D skin layers" on most faces): `render/zombies/VoxelHead.ts` replaces the flat head
  overlay shell with 1 px voxels (side walls only at empty neighbours), ~600 extra triangles per zombie, still one draw
  call; geometry cached per look. `ZombieSkins.rollLook` picks headgear + face details (≈ 95 % of zombies get some).
- **Zombies test mode in the real game (dev server only, owner 2026-12-13):** Create room → Room settings → Mode →
  "Zombies (test, Mudline)" (shown only on dev builds; the server only accepts it with `--dev`). `apps/server/src/rooms/ZombieTest.ts`
  runs the shared horde in MatchRoom: waves (6 + 4·wave × player factor, 24 alive cap, kinds unlock by wave, The Major at
  wave 10), spawns 20–45 m from players, zombie hitboxes in the normal hitscan (head ×2, knife, frags, fire), swipes as
  damage, respawn on death. Client: `game/ZombiesClient.ts` draws `zsnap` (20 Hz) and plays `zev` events. No points,
  gates, barricades or down / revive yet (Z1 proper). `scripts/zombie-soak.ts` checks it headless.
- **Z1 started (2026-12-13): the horde director + wave rules** are live in the test mode (ZombieTest.ts): wave plans of
  surges (5-10, one spot, rotating bearing, 25-40 m; exposed targets 12-25 m and more sprinters) + ~30 % loners; extra
  crater loners near exposed players; alive cap 75 solo +8 per player (max 100); size (10 + 8 wave)(0.6 + 0.2 players);
  waves end only with no Brute / Major alive and <= 15 % small fry left; 30 s breaks with F = ready (all ready: 3 s);
  the Major joins the 2nd surge every 10th wave. scripts/director-sim.ts runs 10 waves in-process: surges clump as
  designed, a Brute held wave 9 open, about 0.1 ms per tick.
- **Trench bridges** on Mudline (owner): 16 duckboard bridges across the spawn trenches, front-line bays and saps, so the
  horde doesn't funnel through the trench ends. Lightmap + sound map re-baked.
- Skins darkened per owner ("more scary, darker, less cartoony, brutal"): a grime pass (darken, desaturate, grit; blood
  kept saturated) and wounds on every zombie (torn cheek, neck bite, body slash, forearm to the bone).
- **Z1 gameplay (2026-12-14):** the layout lives in `packages/shared/src/zombies/layout.ts` (3 comm-trench gates at 750,
  5 wall-buys, start kit Karambit + Service, spare mags). Points (start 500; hit 10, kill 60, head 100, knife 130, wave
  50, revive 50), E = `BTN.USE`. Wall-buys: the gun, or half price for ammo (refused when full). Limited ammo is
  `WeaponState.reserve` (-1 = unlimited, so TDM is untouched). Down at 0 HP: crawl at 35 %, pistol only (`applyDowned`
  runs on client and server), bleed out in 30 s, a teammate holds E for 3 s, solo players get one self-revive. The dead
  come back at the next wave. Everyone down: THE LINE FELL, a new game after 12 s. Closed gates are solid (Rapier, on
  both sides) and blocked in the horde: the flow-field seeds now flood outward from the player over the grid, so the far
  side of a gate never counts as next to you (comm-trench distance 3.4 m, now 44.6 m around through the next trench),
  and no swipe lands without a clear line. That seeding also fixed a horde-bench case (trench to top 3/6 to 6/6).
  `scripts/zombie-z1-test.ts` plays it over the network (wall-buy, gate, down, self-revive, game over, new game).
  Left in Z1: the `Mode` split (Zombies rules are still guarded hooks in MatchRoom) and per-client zsnap filtering.
- **Round 3 (2026-12-14, owner after playing Z1):** one gate opened the whole line (the comm trenches all join the front
  line). Now every way out of an area has a blocker (`GateKind` gate / wire / sandbags / barricade, 18 in all, E from
  either side via `gateReach`): comm trenches gated at both ends (750 / 1000), 4 front-line exits and 2 MG-nest exits
  wired (1000), saps sandbagged, tunnel + cross-tunnel ends barricaded (1000), bunker door (1250).
  `scripts/zombie-areas.ts` floods the nav grid per unlock set: each buy now opens exactly one area; the surface (cut
  wire or the bunker's collapsed roof) is the late hub. Balance: small zombies at about a third of the health (Shambler
  45, Sprinter 35, ...), headshots ×4 (`ZOMBIE_HEADSHOT`), waves 3x, surges 15–30, alive cap 150 + 25 a player (max
  200), horde capacity 256, kill points a third (hit 5, kill 20, head 35, knife 45). director-sim: 43 on wave 1, 219 on
  wave 10, tick avg 0.1 ms. Network: 200 alive is about 1 Mbit/s of zsnap per player, so the per-client filter matters more now.
- **Round 4 (2026-12-14, owner: make the trenches the place to fight).** zsnap went binary and per player (shared
  zombies/snap.ts: 12 bytes a zombie; near 20 Hz, mid 10, far ~7, full list every 0.3 s), about a quarter of the
  traffic. Lip wire: scripts/gen-zombie-wire.ts finds every ground-to-trench edge on the Zombies nav grid and writes
  mudlineWire.ts (453 runs, 677 m); a WIRE collision group stops player bodies only (PLAYER_BODY_FILTER), so bullets,
  grenades, sight lines and the horde pass through; runs over a fire step are drawn low. Shelling.ts: ambient shells on
  surface zombies plus a walking barrage on exposed players, 1.6 s warning ('zshell'), never within 7.5 m of a lip
  (blast 7 m). Deep mud (applyMud, shared) past |x| 17 on the surface. Fog by eye height. Fire steps and breaches:
  zombieNavFor builds a nav world with the fire steps and adds a drop link at each breach (NavGrid.addEdges: the scan
  leaves no node against a revetted wall, so lips had no drop edges; the horde used to walk in through stairs and
  trench ends). Horde.defineBreaches closes every other ground-to-trench drop in the flow field (FlowField.setEdge,
  per-room edge costs), and a zombie at a boarded breach tears (ZEvent.Tear) until it's open; drops now fly straight to
  their landing node. In-process: 14/14 zombies came in within ~1 m of a breach. zombie-areas.ts: nothing closed is
  reachable from the Home Trench or from the surface; players run and jump at every wire run and never get over it.

