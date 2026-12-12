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
- **Grenades:** 2 per life. Short throw only (`G`), no cooking. Frag: 2.5 s fuse, 100→0 dmg over 6 m, line-of-sight checked,
  self-damage on, team damage off. Smoke: a cube cloud for ~12 s. Server-simulated (Rapier dynamic ball). Clients
  predict only the throw.
- **Assets:** import the chosen pack (glTF), normalise scale and orientation, a palette/atlas texture, first-person and
  third-person attachment points. Build missing items to match the style.

## 3. Non-goals
Arsenal II weapons (BX Bullpup, Auto-12, Hornet, Sixer, Whisper), attachments, camos, flashbangs, cooking.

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
- Not done: frag / smoke grenades, attachment slots for the rest of the roster, shotgun pump animation.

