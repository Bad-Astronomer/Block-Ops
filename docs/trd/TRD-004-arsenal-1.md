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
