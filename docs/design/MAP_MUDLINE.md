# Mudline: the dark trench map (living document)

Owner brief (2026-12-13): a map that is **exclusively dark, with barely any lights**. You can't see the other player without a
flashlight or (later) night vision. The vibe is body-cam trenches: bare dead trees, barbed-wire fences for the map edge, and a
dense forest that goes on forever, hidden by thick fog. It should also suit the planned **Zombies** mode (PvE, bosses).

Mudline is an **original** layout. It borrows WW1 trench ideas (fire steps, traverses, saps, duckboards, no-man's-land), not
any existing game's map.

Source: [`packages/shared/src/maps/mudline.ts`](../../packages/shared/src/maps/mudline.ts). Preview:
`/mapview.html?map=mudline` (`mapview.debug(true)` in the console turns the fog off and the exposure up, to inspect the layout).

<p align="center"><img src="../media/mudline-plan.jpg" alt="Top-down plan of Mudline (debug exposure, fog off)" width="100%" /></p>

| | | |
|---|---|---|
| ![Trench by flashlight](../media/mudline-trench.jpg) | ![No-man's-land: a dummy in the beam, misty dead forest behind](../media/mudline-nml.jpg) | ![The tunnel to the bunker](../media/mudline-tunnel.jpg) |

## Layout

68 × 88 m, mirrored north/south. North = team 1 (teal marks), south = team 0 (orange marks). Ground y = 0, trench floor y = −2,
tunnel floor y = −4.

| Area | What it is | Fights |
|---|---|---|
| **Spawn trench** | 32 m wide, 5 m deep trench at the back; three roofed dugouts (the middle one is the command dugout with the team's only lantern) | safe-ish, lit |
| **Communication trenches** ×3 | straight 2 m trenches from spawn to the front line (west, mid, east), **roofed over** with timber and earth for most of their length (owner: zig-zags were hard to follow in the dark; more underground wanted) | head-on, close |
| **Front line** | ten 6 m bays, **3 m wide**, stepping back/forward by 1 m and joining directly (owner, 2026-12-15: wider, less zig-zag; it was 2 m bays with 2 m dog-legs). Fire step (0.8 m) on the enemy side, sandbag parapet. Four 2 m exits climb out over the top | peeking over the parapet from the fire step |
| **Saps + MG nests** | trenches from both ends of the front line out to forward nests at z ±10–13, with a thicker parapet; each nest has a way out towards the middle | flank fights; the two nests on a side are ~20 m apart |
| **No-man's-land** | open, dark ground with 10 craters per side (2-level, crouch cover), two wire belts with gaps at the exits, dead trees, stumps, logs | long-range, deadly if you show a light |
| **Farmhouse** (west) | roofless brick ruin across the centre line: broken walls, a chimney stack, rubble | mid range |
| **Grove** (east) | close stand of dead trees and fallen logs | close range |
| **Tunnels → Bunker** (mid) | from a landing behind the middle of each front line, stairs go down to a 2 m tunnel (timber frames, a side ammo store) into a concrete bunker under the big central crater. Its roof has collapsed: a rubble slope climbs out into the crater | pitch black, CQB; flashlight/NVG/thermal territory |
| **Cross tunnel** (per side) | a straight 44 m tunnel under no-man's-land at z ±15, from a sandbagged stairwell beside each sap, through the mid tunnel, to the other sap. Flanks without crossing the open ground | long flashlight duels down a straight tunnel |

Heights in the trenches are set so that **standing on the fire step puts your eyes 12 cm over the parapet** (chest covered),
crouching on it hides you, and you can't climb out of a trench except at an exit (the walls are deeper than a jump).

**Trench bridges** (owner, 2026-12-13): duckboard bridges cross each spawn trench (2), each front line (4, mid-bay,
with gaps in the parapet) and each sap (1), so neither players nor the zombie horde are funnelled through the trench ends.

Spawns: 7 per team along the spawn trench, facing the enemy. Practice dummies: two in no-man's-land, one in the tunnel, one in
the farmhouse.

## Lighting: barely any

- Overcast night: **no moon, no stars**. The horizon colour equals the fog colour, so the forest fades into nothing.
- **Four lanterns in the whole map**: one in each command dugout and two in the bunker, all dim. Everything else is
  baked at near-black (the lightmap's range is 0.25).
- Fog: near 4 m, far 42 m. You see silhouettes against the mist out to ~25 m, nothing beyond.
- Kenney props are tinted down (`propTint`) so they don't glow against the mud.
- Avatars and dummies get only the map's very low ambient, so a player standing still in no-man's-land is close to
  invisible; a flashlight pops them out (see the screenshots).

This makes the planned vision modes matter: night vision amplifies what little light there is, and thermal shows players but
not through earth or sandbags.

## Boundary and the endless forest (cheap)

- **Barbed-wire fence** all round (`map.wires` with `fence: true`): posts, five sagging strands, cross braces. Invisible 8 m
  collider walls behind it.
- **Forest** (`map.forest`): ~1,400 bare trunks with broken branches, on a ground apron, from 2 m to 40 m outside the fence.
  It is one unlit mesh (~23k triangles, one draw call) that the fog swallows. It isn't baked and has no colliders.
- Wire belts inside the map use the same wire mesh with a concertina coil; their colliders are waist high, so you jump them.

Cost on top of the map: two draw calls (wire, forest) and ~58k triangles. Total map ≈ 90k triangles, about 15 draw calls.

## How it is built (for the next person editing it)

- The ground is a **1 m grid of columns** (`Cell`: solid up to `lo`, optional roof from `hi` to `top`). `carve()` edits a
  rectangle and its mirror. `emitGrid()` merges equal cells into as few boxes as possible.
- Faces that can never be seen (against solid ground) are marked **`Block.buried`**. They aren't drawn and get one lightmap
  texel, which keeps the atlas the same size as Saffron's (2048 × 1024, 270 KB).
- Revetments (plank facing on trench walls) are generated from the grid wherever the wall is 1 m or taller.
- Walk test: every route (spawn→front through the covered trenches, exits, saps, sap→cross tunnel→sap, tunnel→bunker→crater,
  farmhouse, grove, dugouts) passes for both halves. A scripted check also finds props or trees standing over a hole
  (owner caught floating dressing in the east MG nest; fixed).
- After changing it: `npm run bake:maps -- mudline` (about 30 s).

## Night-only maps

`timesOf()` returns `['night']` for a map that sets `time: 'night'` on itself and has no `night` variant. The room screen then
only offers Night, and the server picks it whatever the client asks.

## Zombies later

- The trenches are natural chokepoints. The dugouts and the bunker can take barricades and doors. The tunnels and the forest
  edge are where zombies come from. The central crater and bunker make the boss arena.
- Plan: a `modes` tag on blocks/props so barricades, wall-buys and doors only exist in Zombies, and one map serves both modes.
- Zombies should be **zombie skins on our own blocky character rig** (milestone CH), not a model pack, so hitboxes, lighting
  and animation match the players.

## Proposed next (owner to decide)

1. **Flares**: thrown or fired, lighting an area for 15–20 s (a dynamic light, like the flashlights). Mudline was laid out
   expecting them; no-man's-land is meant to be crossed under flare light.
2. **Muzzle flash light**: each shot briefly lights the shooter's surroundings, so firing gives you away.
3. **Body-cam filter** (per map or a setting): slight fisheye, grain, slow auto-exposure, vignette and a timestamp. It is one
   full-screen pass.
4. **Bullets through wire**: wire colliders currently stop bullets (all hidden blocks do). They need a "players only"
   collider flag.
5. Footstep sounds per surface (duckboards, mud, concrete) matter more in the dark.
6. Optional thicker "fog bank" at the fence, if the distance fog alone doesn't hide the edge well enough in play.
