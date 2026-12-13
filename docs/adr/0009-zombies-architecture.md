# ADR-0009: Zombies are grid-walking server NPCs on a shared flow field, drawn with the player rig

- Status: Accepted (2026-12-13)
- Context: [ZOMBIES](../design/ZOMBIES.md), [TRD-006](../trd/TRD-006-zombies.md), builds on [ADR-0007](0007-character-rendering.md) and [ADR-0008](0008-server-bots.md)

## Context

Zombies mode needs up to 24 zombies alive with 8 players, server-authoritative, at 60 fps on the M4 Air and a cheap
server tick. Bots already gave us a nav grid per map; players already use a one-draw-call skinned character.

## Decision

1. **Zombies don't use the Rapier character controller.** They walk on the nav grid: free x/z steering, y from the
   floor under them. This is cheap, can't fall through the map, and can't get stuck on steps.
2. **One flow field per room, not A\* per zombie.** An incremental Dijkstra from all standing players over the nav grid
   (budgeted per tick, double-buffered) tells every zombie which way to go. Closed gates block grid nodes. Breaches
   are special edges that open when their planks are gone.
3. **Zombies are `Character`s wearing zombie skins** (same rig, hitboxes and lighting as players), with their own lean
   animator, a pre-made pool of 32 and distance LOD.
4. **One map, two modes:** blocks and props carry an optional `modes` tag; the zombies-only interactive layout
   (gates, breaches, wall-buys, spawns, machines) lives in a shared `mudline-zombies.ts`. Moving pieces are dynamic
   colliders, so one lightmap bake serves both modes.
5. **Mode rules sit behind an interface** in `MatchRoom` (`TdmMode`, `ZombiesMode`); networking, physics, weapons and
   lag-compensated hits stay shared.

## Alternatives considered

- **Zombies as bots (`PlayerBody` + `BotBrain` each):** reuses the most code, but per-zombie A* and character
  controllers cost too much at 24+ and the CS perception model is wrong for a horde.
- **Instanced, vertex-animated zombie mesh (baked animation texture):** cheapest for hundreds, but it means a second
  character pipeline and art that doesn't match players. 32 skinned meshes fit the budget; revisit only if we ever want
  hundreds.
- **A separate `ZombiesRoom`:** duplicates rooms, physics, weapons and snapshots; two copies to keep in sync.

## Consequences

- New maps get zombies support from the nav grid; each map still needs its zombies layout file.
- The `modes` tag and flare lights touch map building and shaders once, for both modes.
- TDM must not change: the `Mode` split is verified with the bot soak test before and after.
