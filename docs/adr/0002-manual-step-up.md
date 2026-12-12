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

## Addendum 2 (2026-12-12): our own grounded check; fixes "jumping next to an object sinks you"
- **Bug (long-standing):** jumping beside a crate / block / some walls stalled the jump, sank the player and could make
  jumping impossible. Two Rapier character-controller quirks, both made worse by trusting Rapier's flags:
  1. `computedGrounded()` turned **true mid-air** while rising beside a vertical face (contacts were only wall normals).
     We then zeroed the jump, Rapier's 0.35 m snap-to-ground yanked the player down, and the step-up "climbed" the wall.
  2. Moving **up or down while pressed against some walls** cancelled the whole move, vertical included (only wall
     contacts, no ceiling / floor). Our "bonked head" rule then killed the jump; falling players hung in the air.
- **Decision:** Rapier's grounded flag and snap-to-ground are no longer used (`disableSnapToGround`).
  - `groundProbe`: cast the capsule straight down; ground = a contact whose normal is at least 0.2 up (block maps only
    have flat floors and vertical walls, so slanted normals are edges, which must count). Only runs when not rising.
    It first counts a contact we're already touching (resting on a stair edge), then looks past wall contacts.
  - Our snap-to-ground: if on the ground last tick and not jumping, snap down up to `STEP_HEIGHT` (stairs / ramps down).
  - Quirk 2: when the vertical part is blocked with no ceiling (rising) / floor (falling, airborne only) contact, redo
    the move in two parts: vertical first, then horizontal from the new height.
  - Step-up never runs while rising, and moves at least 0.2 m forward so the round-bottomed capsule ends up on the
    step instead of balanced on its edge (it used to slide back off; only Rapier's loose grounded flag hid that).
  - Practice dummies are in the hitbox group: shots hit them, movement passes through (like other players; movement
    only collides with the map).
- **Verified** (Arena + Saffron, scripted): full jump (1.12 m) in the open, against walls, beside the 1.2 m block
  (now also jumpable onto), on the platform; stairs up on every lane in 34 ticks with 0 airborne ticks (sprint 28),
  stairs down with 0 airborne ticks, ramp up, walking off ledges falls normally, a real ceiling stops the jump
  (0.46 m under a 2.3 m slab); 64 s of wandering Saffron with 80 jumps: no hangs; online prediction 0.00 cm corrections.
