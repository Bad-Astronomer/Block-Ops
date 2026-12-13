# ADR-0008: Bots are server-side players driven by a CS-style brain and an automatic nav grid

- Status: Accepted (2026-12-13)
- Context: [BOTS](../design/BOTS.md)

## Context

The owner wants bots that replace missing players in TDM: fair, not aimbots, using weapons and grenades sensibly, based
on the CS 1.6 bot, and very cheap. The server is already authoritative (ADR-0004): it simulates every player from
input commands with the shared movement and weapon code.

## Decision

- **A bot is an ordinary `ServerPlayer`** with a stand-in `Client` that drops messages and a `BotBrain` that writes a
  `DecodedInput` every tick. The room feeds it through the same `processInput` path as a human. Bots get exactly the
  same movement, spread, recoil, damage and lag compensation, and need no client changes. Clients see them in
  snapshots like anyone else; the roster has a `bot` flag.
- **The brain ports the CS 1.6 / CZ bot's ideas and numbers** (ReGameDLL_CS): reaction queue, noticing rolls, aim
  error that shrinks with focus, spring-damped view, CS burst / weapon-switch / retreat / chase rules. We don't port
  its code. Fairness comes from those limits, not from nerfing damage.
- **Navigation is a grid built automatically from map colliders** (Rapier rays plus a capsule clearance test), cached
  per map per process. No authored waypoints or nav meshes.
- **Cost control:** think at 10 Hz staggered across bots; aim and steering every tick with no allocations; one planning
  job (A* or grenade-arc search) per room per tick.

## Alternatives considered

- **Hand-placed waypoints** (classic CS 1.6 POD-bot style). Every map needs authoring and every map edit breaks them.
  Rejected: maps are code and change often.
- **A Recast nav mesh** (recast-navigation-js). Better paths, but it adds a WASM dependency and a build step for each
  map. The grid is simpler and fast enough on our maps (path search averages ~0.2 ms). Worth revisiting for much
  bigger maps.
- **Learning-based AI.** Not cheap, not predictable, can't be tuned by hand. Rejected.

## Consequences

- New maps get bots for free. A gap narrower than ~1 m or a ledge over 1.05 m is invisible to bots.
- A 16-player room with 15 bots costs about 0.6 ms per server tick on the dev PC.
- The nav grid, perception and steering are the base for Zombies AI (M7) and FFA bots later.
