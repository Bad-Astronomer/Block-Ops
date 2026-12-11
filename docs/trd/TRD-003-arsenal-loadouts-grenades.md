# TRD-003 — Arsenal: weapons, loadouts & grenades (Milestone 3)

| | |
|---|---|
| Status | Draft |
| Milestone | M3 (after M2 rooms/netcode) |
| Last updated | 2026-12-11 |

## 1. Summary
Turn the single rifle into a small, data-driven arsenal: five weapons, a primary/secondary/throwable
loadout, and frag and smoke grenades. Everything runs server-authoritative on top of the M2 netcode.

## 2. Goals / Non-goals
- **Goals:** clear weapon roles, quick loadout picking, grenades that feel chunky and readable.
- **Non-goals:** attachments and cosmetics (M5), unlocks/progression, an economy.

## 3. Requirements
- FR-1 `WeaponDef` in `@blockops/shared`: fire mode, RPM, damage + range falloff, head multiplier, mag, reload,
  spread model, recoil pattern, ADS FOV, move-speed multiplier, pellets (shotgun), viewmodel parts.
- FR-2 Roster v1:

  | Weapon | Role | Notes |
  |---|---|---|
  | BLK-7 Rifle | all-rounder | the current rifle |
  | Buzz SMG | close range, fast | high RPM, more spread, faster movement |
  | Brick Shotgun | very close | 8 pellets, pump |
  | Longblock Sniper | long range | bolt action, scoped ADS, one-shot to the head |
  | Cube Pistol | secondary | semi-auto, fast draw |

- FR-3 Loadout = primary + secondary + 1 throwable (frag or smoke). Chosen on the death/spawn screen and
  remembered between matches.
- FR-4 Switching: `1`/`2`/`3`, mouse wheel and `Q` (last weapon). Draw time per weapon. Shows the gun model and HUD.
- FR-5 Frag grenade: hold `G` to cook (3 s fuse), release to throw. It bounces (Rapier dynamic ball, with restitution)
  and deals radius damage with falloff and a line-of-sight check. Blocky explosion: cube burst, screen shake.
- FR-6 Smoke grenade: pops into a cluster of soft grey cubes for 10 s that blocks vision (rendered instanced).
- NFR-1 60 fps on the M4 Air with 16 players throwing smokes (instanced cubes, capped particle count).
- NFR-2 The server owns grenade simulation. Clients predict the throw arc only.

## 4. Design notes
- Weapon logic is split into pure `shared/weapons/*` (timing, ammo, spread, recoil) and client presentation
  (viewmodel, SFX, tracers).
- Viewmodels are built from box parts described in each `WeaponDef`. The same parts later get attachment
  slots for M5 customization.
- Grenade physics: the same Rapier world on server and client. The server broadcasts spawn plus a few position keyframes.

## 5. Open questions
- Should frag damage hurt teammates? Proposal: a room setting, off by default.
- Is a sniper fun on small maps? Maybe limit it to one per team in TDM.
