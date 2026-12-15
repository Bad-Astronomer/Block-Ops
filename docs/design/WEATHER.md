# Weather: thunderstorms (living document)

Owner decisions, 2026-12-13:
- A storm is **its own map card**. The card shows a third icon, a rain cloud, next to the sun or moon. Mudline ☾🌧 is the
  first one.
- **No global muffling.** The only audio change is a rain loop that ducks and dulls when you're under cover (tunnels,
  dugouts, covered trenches).
- **Lightning:** distant strikes every **10–15 s** (was 15–40 s; owner wanted them more often), each a short double (sometimes triple) flicker that lights the map for
  a moment. The aim is the feel of a body-cam trench shooter.
- **Footsteps in rain:** **50 % volume, 60 % carry distance.** Today only your own footsteps play, so only the volume
  applies. The distance rule is for when other players' footsteps are added.
- **Night vision + lightning:** later. The idea is recorded below.

| Strike, mid-flash | Between strikes, flashlight on |
|---|---|
| ![Mudline in a storm: a strike lights no-man's-land](../media/mudline-storm-flash.jpg) | ![Rain by flashlight](../media/mudline-storm-beam.jpg) |

## How it works (all cheap enough for 60 fps on the M4 Air)

**Lightning** (`render/Storm.ts`):
- **The bake.** `npm run bake:maps` writes `<map>.sky.webp` next to each lightmap. It's a greyscale image in the same
  atlas layout, holding how much open sky each texel sees, weighted towards upward-facing surfaces.
- **Map surfaces.** In a storm, the shader adds `flashColour × flash × sky`. Open ground lights up. Undersides and
  overhangs light up less. Tunnels, dugouts and covered trenches stay black. Between strikes `flash` is 0, so the cost is
  one texture read.
- **Props.** The same term comes in per vertex from the bake's existing openness value (`aSky`), at a smaller share
  (×0.45), because Kenney's palette is much brighter than the mud.
- **Forest, wire and sky.** These get a flat share. The sky dome and fog flash with each strike, so the dead forest stands
  out in silhouette.
- **Avatars and your gun.** The hemisphere light and the gun's light rig get a boost, so a player standing in the open
  shows up.
- **The flicker.** Each strike is a bright pulse, a second pulse about 0.13 s later, and sometimes a third. Brightness
  depends on distance: overhead strikes are brightest and the thunder comes at once. Far strikes are dimmer and rumble
  up to about 3 s later.
- **Same moment for everyone.** The **server** decides strikes (`'strike'` message: bearing, distance, seed) on the
  map's `storm.every` schedule. Practice schedules its own, with the first one 4–10 s in so you see it straight away.

**Rain:**
- **The drops.** 5,000 streaks in one `LineSegments` draw, placed and moved entirely in the vertex shader. They're
  anchored to the world on a tile that wraps around the camera, so walking doesn't drag them along. They fade out within
  16 m and very close to the camera.
- **The roof map.** On map load, the map is rendered once from above into a 0.5 m height texture: the highest surface
  over each point. Drops below that height are culled, so rain never falls in tunnels, the bunker, dugouts or covered
  trenches. The CPU keeps a copy, used to decide whether the listener is under cover.
- **Flashlight.** Drops caught in a flashlight beam brighten, for the classic rain-in-the-beam look. They use the
  flashlights' shared uniforms.
- **Fog.** Thicker in a storm (`storm.fog`).

**Audio** (`audio/Sfx.ts`): two separate rain beds, crossfaded, not one sound behind a filter (owner, 2026-12-13).
- **Outside bed.** A broad hiss plus a crackle of drops landing around you (a generated buffer of tiny decaying
  clicks). 0.07 (lowered twice by the owner so gunfire carries).
- **Inside bed.** The deep, dull roar of the rain outside, heavier patter on the roof (the same clicks, slowed and
  low-passed) and the odd drip (falling "plinks"). 0.055.
- **Mixing by exposure, not a switch.** `StormFx` works out how much open sky is around the listener: 1 in the open.
  Under cover, it uses the open share of rings 1.5, 3 and 5 m out, nearer rings counting more, capped at 0.65. The
  value is eased over about 0.25 s, and the two beds crossfade with equal power. Near a tunnel mouth, a stairwell or a
  dugout door you still hear the rain outside, dulled (the outside bed is low-passed by exposure), and it fades as you
  go deeper. Measured on Mudline:

  | Spot | Exposure |
  |---|---|
  | No-man's-land | 1 |
  | Under the bunker's roof hole | 1 |
  | Dugout | 0.65 |
  | Covered trench, at its mouth | 0.56 |
  | Bottom of the tunnel stairs | 0.16 |
  | Covered trench, in the middle | 0.08 |
  | Deep in the tunnel | 0 |
- **No audible loop.** Each bed plays two copies of a long stereo buffer (7.3 s of noise, 9.7 s of patter) at
  slightly different speeds, so their sum only repeats after minutes. Drips are scheduled one at a time at random
  moments. The first version looped a 1-second noise buffer, and you could hear it repeat (owner).
- **Thunder.** Near strikes have a crack (band noise) and a low rumble. Far ones have only a long low-pass rumble.
- **Footsteps.** Your own are ×0.5 while it rains.

**Cost:**
- **Per frame:** about 5,000 line segments, one draw call, and a few ALU ops per map pixel. The rain uses additive
  blending and doesn't write depth.
- **Per map load:** one small render-target pass.
- **Measured:** a hidden-tab CPU sample of 120 storm frames took 85 ms. That's indicative only; a check on the M4 Air
  is still to do.

**Menu:** rain and thunder play only in a match that isn't paused. The main menu and the pause screen are quiet
(owner). `Game.stormAudible` gates the storm's audio hooks.

## Adding a storm to a map

1. Give the map's definition a `storm` field: `every`, `flash`, `color`, `drops`, `fog`.
2. Rebake it: `npm run bake:maps -- <map>`. This writes `.sky.webp`.
3. Add a thumbnail at `public/maps/thumbs/<map>-<time>-rain.jpg`. It's easiest from a practice session with the
   viewmodel hidden; see the 640 × 400 crop in the NEXT.md testing tips.

The picker shows a card for every map × time × weather (`weathersOf`). The server accepts `weather: 'rain'` only for
maps that have a storm.

## Later: night vision + lightning (idea, not built)

A strike while night vision is on would **white out the goggles** for about 0.5–1 s, fading back the way real
image-intensifier tubes recover. That gives a trade-off: night vision sees everything between strikes, but every strike
blinds you, while players without it get a free look at the field. Implementation is a few lines: the NVG pass already
multiplies brightness, so it would read `stormUniforms.uStormFlash` and clamp to white while it's above a threshold. The
same idea applies to thermal: a strike is "cold", so no effect, which keeps thermal the steady option.

## Open / not done

- The storm flash wasn't checked with a second player online (the server path is built and typechecks).
- Splashes on the ground and wet-looking surfaces are not done (optional; puddle shine would need a specular term the
  baked look doesn't have).
- Saffron could get a storm card too (a `storm` field plus a rebake).
