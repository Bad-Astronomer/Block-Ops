# ADR-0002 — Manual step-up instead of Rapier autostep

- **Status:** Accepted
- **Date:** 2026-12-11

## Context
Rapier 0.21's `KinematicCharacterController.enableAutostep()` returned zero movement when the player
walked into 0.4 m stairs on our static compound body (all map cuboids on one fixed rigid body).
We tried different min-width, snap-to-ground and slope settings, and none of them helped.

## Decision
Implement `Player.tryStepUp()`: when the player is grounded and horizontally blocked, shape-cast the capsule
up by `STEP_HEIGHT` (0.45 m), then forward by the desired move, then down. Accept the result if it lands on something
(normal.y ≥ 0.2, because edges give slanted normals), rises by at least 2 cm, and gets further than the blocked move.
The camera smooths over the rise.

## Consequences
- Deterministic and engine-query-only, so it can move to `packages/shared` for the server in M2.
- One to three extra shape casts per blocked tick. That's negligible.
- Revisit if a future Rapier version fixes autostep for this setup.

## Addendum (2026-12-11)
- The shape casts use `stopAtPenetration = false`. Otherwise a capsule that has sunk ~1 cm into the floor
  reports an immediate hit and the step-up fails intermittently.
- Related quirk: with the small downward "stick to ground" velocity, `computeColliderMovement` sometimes
  cancels a move because of the floor contact alone. `Player.tick` retries with `y = 0` when the move was
  blocked and every contact normal points up (`onlyFloorContacts()`).
