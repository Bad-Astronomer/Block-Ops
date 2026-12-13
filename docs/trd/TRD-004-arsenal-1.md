# TRD-004 — Arsenal I: weapon framework, loadouts & grenades (Milestone 4)

| | |
|---|---|
| Status | Draft |
| Milestone | M4 (after M3 combat core) |
| Last updated | 2026-12-12 |
| Design ref | [WEAPONS.md](../design/WEAPONS.md) (roster, stats, keys, optics) · [ASSETS.md](../design/ASSETS.md) |

## 1. Summary
Generalise the M3 rifle into a data-driven weapon system and ship the first batch of the roster
with real models from the chosen asset pack, plus the loadout screen and frag and smoke grenades.

## 2. Scope
- **Framework:** a `WeaponDef` per gun in `@blockops/shared`: class, damage + range falloff, head multiplier, RPM,
  fire modes (auto/semi/burst-N), magazine and reload (incl. shell-by-shell), spray pattern, spread model, pellets,
  ADS FOV, scope type (`none | dot | overlay` + zoom levels), move-speed multiplier, sounds, model reference.
- **Weapons in this batch:** R4 Carbine, Longbow (AWP-like), Sparrow (Scout-like), Breacher (pump), Buzz-5 (SMG),
  Hand Cannon (Deagle-like), G-18 (burst pistol). KV-47 and Karambit come from M3.
- **Optics:** dot sights on weapons that have them. A scope overlay with 1–2 zoom levels for snipers (ADR-0005).
- **Loadout screen:** primary / secondary / melee / grenade type, opened during the respawn countdown or from the Esc menu,
  and remembered locally.
- **Grenades (owner, 2026-12-13):** frag, flashbang, smoke and molotov on slots 4 / 5 (two different types, one each per
  life), cooking with a fuse ring, wind-up, dotted aim arc without bounces. Server-owned after the throw (shared flight
  code; the thrower sees an instant local copy). Rules in WEAPONS.md → Grenades. Built in steps: G1 frag, G2 smoke +
  molotov, G3 flashbang, G4 loadout picker + third-person throw animation + HUD counts.
- **Assets:** import the chosen pack (glTF), normalise scale and orientation, a palette/atlas texture, first-person and
  third-person attachment points. Build missing items to match the style.

## 3. Non-goals
Arsenal II weapons (BX Bullpup, Auto-12, Hornet, Sixer, Whisper), attachments, camos. (Flashbangs and cooking moved into scope, owner 2026-12-13.)

## 4. Acceptance criteria
- [ ] Every weapon in the batch matches its WEAPONS.md row (TTK verified on dummies and online)
- [ ] `V` cycles fire modes. Burst fires exactly N rounds
- [ ] Breacher kills with ≥ 70% of pellets at close range and is weak beyond 20 m
- [ ] Longbow one-hit kills anywhere. Sparrow 1H/2B
- [ ] Grenades bounce identically on the client prediction and the server result; smoke blocks vision
- [ ] 60 fps on the M4 Air with real models and 8 players

## Progress (2026-12-12)
Built ahead of finishing M3, at the owner's request ("give me a place to try all guns or just implement loadouts"):
- Weapon framework in `packages/shared/src/weapons/` on the CS 1.6 model (see `docs/design/CS16_REFERENCE.md`): accuracy types
  `shots` / `time` / `recover` / `fixed`, spread branches (air, moving, walking, duck, stand, unscoped), kick types
  `kickback` / `punch` / `random`, pellets with CS pellet falloff, `shellReload` (one round at a time, firing cancels), `burst`
  (G-18), `unscopeOnShot` (AWP/Scout), `zoomSpeed`, `oneHit` ('any' AWP, 'head' Scout + Sixer), per-gun `zones`.
- 14 guns (owner cuts 2026-12-12: KV-47 Folder, Hunter, Tactical — no semi-auto snipers for now) in `PRIMARIES` / `SECONDARIES`, ids = catalog model ids. **Sixer** revolver (owner spec: slower than the Deagle,
  harder hitting, one headshot kills, loads one round at a time with cancel; model revolver-c chosen by the owner).
- Balance per the owner's pass: headshot ×2.5; AWP one hit anywhere; Scout/Sixer one headshot; auto-snipers 2 headshots
  (zone override); shotguns/pistols/SMGs buffed via armor ratio.
- Loadouts: per-player on the server (`loadout`, `loadoutIds`, `pendingLoadout`), `'loadout'` message both ways, loadout in
  roster/spawn/join options; client `LoadoutPanel` (B), icons from `WeaponIcons.ts`, saved in settings. Change applies now
  within 10 s of spawning if you haven't fired, else on respawn (owner decision).
- Room health setting (`MATCH.hpOptions` 50/75/100/150/200), sent in metadata/match/spawn; HUD vignette relative to it.
- Weapon customization (2026-12-12, details in WEAPONS.md → Attachments, ADR-0006): R4 optic / barrel / underbarrel / rail
  slots, Whisper optic / barrel / rail; trade-offs shown as stat bar changes; lens-shader optics with reticle
  customization; lasers + flashlights (T); model fixes baked by `scripts/fix-attachments.mjs`; `Z` aim toggle.
- Not done: third-person wind-up / throw animation and HUD grenade counts (G4).
- Owner follow-up (CS carry, no buying): three grenade slots (keys 4 / 5 / 6, `SLOT.grenadeC`, `NADE_SLOTS`), three
  different picks (`GrenadeIds` is a 3-tuple, default frag / flash / smoke), `GrenadeDef.carry` (flashbang 2, others 1);
  verified online: two flashes from one slot, then it switches back; tablet shows three tiles with "Flashbang ×2".

### G3 Flashbang (2026-12-13)
- Shared `flashBlind` (map ray + `smokeBlocks`, facing and distance scaling, `FLASH_BLIND` tunables); `'flash'`
  message (`FlashMsg`) from the server to each player it blinds (thrower + enemies).
- Client: white-out overlay (`#flashwhite`), ringing + ducked sound (`Sfx.flashRing`), bang + white burst, procedural
  flashbang model; practice runs the same rule on yourself.
- Verified: practice: looking at it from 6 m 3.2 s, from 25 m 2.0 s, side-on 1.1 s, behind 0.38 s; behind a wall 0;
  through smoke 0 (3.06 s without the smoke); the white-out holds, is half gone at 2.5 s and gone by 3.5 s. Online
  (private room): the server flashed the thrower for 3.06 s. Not yet checked online: an enemy being flashed, a
  teammate not being flashed (same code path, team rule on the server).

### G2 Smoke + molotov (2026-12-13)
- Shared: `GrenadeDef.area` (smoke cloud / fire patch), `AreaSim` (areas sit on the floor below; fire needs a floor and
  doesn't start in smoke; smoke puts out fires it covers; fire damage ticks every 0.25 s), `inFire`, `smokeBlocks`
  (segment vs cloud capsules). Picks: `GrenadeIds` in settings, join options, `'nades'` (C→S and S→C), spawn and
  roster; `makeLoadout(ids, nades)`.
- Server: areas stepped every tick, fire damage to the thrower + enemies (`'molotov'` in the kill feed), areas in
  snapshots (`SnapArea`, so late joiners see them).
- Client: `render/AreaFx.ts` (smoke = 64 self-lit grey cubes per cloud, fire = 52 unlit flame cubes per patch, each on
  the floor under it; two instanced meshes for all areas), steam when smoke puts a fire out, pop / shatter / crackle
  sounds, smoke hides name tags (`losFor`), procedural smoke canister and molotov bottle, tablet GRENADES tiles.
- Verified: practice: smoke blocks a line through it; a dummy in fire takes 25 in 1 s; smoke on a fire puts it out.
  Online (two tabs, private room): a late joiner sees an existing smoke at its right age; grenade picks reach the
  roster; your own molotov burns you (9 ticks of 6, 100 → 44) and the other player sees the fire. Tablet fits 1280 × 800.

### G1 Frag (2026-12-13)
- Shared: `weapons/grenades.ts` (defs, picks, `GRENADE_PHYS`), `physics/Grenades.ts` (`GrenadeSim`: a 7 cm ball swept
  against the map only and reflected; `throwStart`; `predictArc` for the aim arc; `blastDamage`). `WeaponDef` gains
  `GrenadeDef`; loadout slots 3 / 4; `tickWeapon` grenade branch (pin, wind-up, cook, overcook, one per slot per life;
  empty grenade slots can't be selected). Protocol: third slot bit (`BTN.SLOT_HI`, `PF.SLOT_HI`), `PF.COOKING`,
  grenades in snapshots (`SnapGrenade`), `'boom'` message.
- Server: `GrenadeSim` stepped every tick after the world; throws spawn on the input tick; frag damage via
  `blastDamage` to the thrower and enemies only; overcook goes off in hand; dying while cooking drops it live.
- Client: `game/Grenades.ts` (`ClientGrenades`: practice = local authority, online = server grenades interpolated on the
  remote timeline + your own instant copy, hidden server twin; dotted arc with screen-constant dots and a landing ring),
  procedural frag model, first-person hold / wind-up / cook tremble / throw, auto switch back after the throw, fuse ring,
  explosion effect (`Effects.explosion`), sound, screen shake; third-person: grenade held on top of the fist.
- Owner follow-up: a frag on you should kill → 2 m kill radius (any room health), then 100% → 0 of the room's health
  from 2 to 6 m (`blastShare`); unlimited grenades in practice. Re-checked on a dummy: 0.3 m / 1.8 m kill, 3 m 75,
  4 m 50, 5 m 25, 7 m 0; three throws in a row keep the grenade in hand.
- Verified (first version): practice falloff on a dummy (1 m 83, 3 m 50, 5 m 17, 7 m 0; a wall blocks it), overcook goes off once and
  uses the grenade; online (two tabs, private room): the server's boom reaches both, 11 self-damage from your own frag,
  the other player sees the grenade in 95 snapshots; your local copy vs the server at the fuse: **1 mm** apart.
  Not yet: an enemy caught by a frag online (same code path as self-damage; team rule on the server).

