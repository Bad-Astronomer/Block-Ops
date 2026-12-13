# Acoustics: baked sound maps (living document)

Owner, 2026-12-13: "precompute sound maps for each map such that inside a room the sound gets reverb, inside a tunnel
it's far louder, etc." Built in full: a baked sound map, reverb driven by it, a loudness boost in tight spaces, and
occlusion (walls and earth muffle sound). Your own footsteps, reloads and shots get your surroundings' reverb too.

## 1. The bake: `npm run bake:sound` (`scripts/bake-acoustics.ts`)

- **The grid.** A 3D grid of points, 1.5 m apart across and 1 m apart up, over each map. Tunnels under trenches get
  their own layers.
- **The rays.** From each point in free space, 96 rays go through the map's colliders (the ones the game collides
  with, including the hidden colliders under props).
- **What a point measures:**
  - **Cover:** how much of the sky overhead is blocked, weighted towards straight up.
  - **Walls:** how walled-in the point is at head height (hits within 15 m).
  - **Size:** the mean distance to what the rays hit.
  - **Hardness** of the hit surfaces:

    | Hardness | Surfaces |
    |---|---|
    | 0.8–0.95 | concrete, stone, tile, metal, plaster, brick |
    | 0.4–0.5 | wood, crates, props |
    | 0.1–0.15 | mud, sand, sandbags |
- **Stored per point** (4 bytes):
  - **`wet`:** reverb send. It's mostly the enclosure, scaled by hardness.
  - **`decay`:** about RT60. It grows with size and hardness and is capped at 2.5 s.
  - **`boost`:** dB. Tight, enclosed spaces are louder, up to +4 dB.
  - **`hard`.**
- **Points inside solid geometry** take their neighbours' values, so the client can interpolate anywhere.
- **Output:** `public/maps/<id>.sound.json` (grid header + geometry signature) and `<id>.sound.bin`. There's one per
  map, because geometry doesn't change with time of day or weather. A map whose geometry changes without a rebake is
  detected by its signature, and the client falls back to open air.
- **Size and time:** Saffron is 190 KB and bakes in about 3 s. Mudline is 250 KB and about 5 s.

**Measured** (listener at eye height):

| Spot | wet | decay | boost |
|---|---|---|---|
| Mudline no-man's-land | 0.05 | 0.31 s | 0 dB |
| Mudline open trench | 0.09 | 0.34 s | +0.1 |
| Mudline covered trench | 0.41 | 0.42 s | +3.1 |
| Mudline tunnel / cross tunnel | 0.45 | 0.45–0.49 s | +3.3 |
| Mudline bunker (concrete) | 0.84 | 0.89 s | +3.0 |
| Saffron open plaza / yard | 0.18–0.21 | ~0.6 s | ~0 |
| Saffron bazaar (cloth roof) | 0.44 | 1.0 s | +0.8 |
| Saffron workshop hall / upper room | 0.69–0.73 | 1.1–1.3 s | +1.9–2.4 |

**Enclosure** is 0.8 × cover + 0.3 × walls. The first version counted every ray that hit, which made a walled plaza
sound like a room. Weighting overhead cover fixed that: a plaza now gets a short slap off its walls, not hall reverb.

## 2. Playback (`audio/Sfx.ts`, `audio/Acoustics.ts`)

- **Three reverbs, generated at load.** Convolution reverbs with impulse responses made in code (no audio files): a
  few early reflections, then a noise tail that loses its highs as it decays. Decays are 0.45 s, 1.0 s and 1.9 s.
  A sound feeds the two nearest to its decay.
- **Sounds where you are** go through a "near" bus: your steps, reloads, jumps, your own shots and thunder. Its reverb
  sends and its loudness boost follow the sound map at the camera, eased over about 0.2 s. They update only when the
  value changes noticeably.
- **Sounds elsewhere** (other players' shots, grenades, fire) blend the source's environment (55 %) with the
  listener's (45 %):
  - A shot fired in a tunnel booms even if you're outside it.
  - It's louder (the boost) only if you're in a tight space too.
  - The farther away a sound is, the bigger the share of reverb in what you hear.
- **Interface sounds stay dry:** hit markers, kill stingers and chat blips.
- **Occlusion.** One ray from the camera to each positional sound, against the map. If earth or a wall is in between,
  the sound is low-passed to 750 Hz, plays at 45 % volume, and gets a little more reverb. Through the trench wall it
  sounds dull; in the open it sounds crisp.

**Cost:**
- **CPU:** three convolvers running all the time; the longest impulse is about 2.4 s. That's a small share of one core
  on the M4 Air, not yet measured on the machine itself.
- **Per sound:** a few audio nodes and one ray.
- **GPU:** nothing.

## Mix levels (measured, 2026-12-13)

Owner: "footsteps sound louder than gunshots". The levels were measured on the master bus (an analyser in the page,
average of 2–3 triggers, RMS over 300 ms) and levelled per sound:

| Sound | RMS (dB) |
|---|---|
| Longbow, Sparrow | −20, −22 |
| Breacher, Auto-12, Hand Cannon | −22 |
| KV-47, R4, BX, Whisper, Sixer | −24 |
| Buzz-5, Hornet, Service, G-18 | −26 |
| Footsteps, walking (all surfaces) | −39 to −40 (≈15–17 dB under a rifle; running +2.6 dB; rain halves them) |

- **Gun levels.** Each gun's `level` in `GUN_VOICES` trims it to its class target.
- **Footsteps.** The per-surface `gain` in `STEP_SOUNDS` evens out the recordings. Wood was 5 dB hotter than concrete.
- **Limiter.** It now starts at −3 dB with ratio 12. It used to start at −8 dB, which squashed loud shots back down.
- **What bypasses the sound map, deliberately:** interface sounds, the flashbang ring, the rain beds (they have their
  own cover mix) and the thunder rumble. Everything else goes through it: your steps, landings, reloads and shots via
  the near bus, and everyone else's sounds via `spatial()`.

## Footstep reverb (2026-12-13)

Owner: "can't tell the reverb on footsteps". Steps sit about 16 dB under a shot, so at the normal send their echo
fell below hearing. Two changes:
- **A foley bus.** Your footsteps and landings go through their own bus, which sends `FOLEY_SEND` (×6 after owner feedback, was ×9; capped at 4
  per reverb) times more into the room than other sounds. It also carries the full tight-space loudness boost.
- **Fully enclosed spaces ring longer.** The bake adds `enc³ × 0.45 s` of decay, giving the flutter between close
  walls. The tunnel decay went from 0.48 s to 0.94 s, the covered trench to 0.82 s, the bunker to 1.33 s.

Measured: a footstep's direct sound versus its tail 80–900 ms later.

| Spot | Direct | Tail |
|---|---|---|
| Open field | −36 dB | −66 dB (none) |
| Open trench | −35 dB | −65 dB (none) |
| Tunnel | −30 dB | −46 dB (clearly audible) |
| Bunker | −31 dB | −42 dB (big room) |

## Indoors vs outdoors (2026-12-13, second pass)

Owner: "narrow alleys of Saffron are getting reverb". The enclosure counted any ray above ~17° that hit something,
and tall alley walls caught most of those. The new rule:
- **Indoors** is decided by the **zenith cone only**: rays within ~37° of vertical, 160 rays per point, about 16 of them
  in the cone.
- **Room reverb** ramps in (smoothstep) between 60 % and 92 % of that cone being covered.
- **Outdoors**, walls at head height only add a quiet slap (send ≤ 0.08, decay ≤ 0.42 s).

Results:

| Place | wet |
|---|---|
| Saffron alleys, street, yards, canal | 0.07–0.10 |
| Mudline open trench | 0.06 |
| Farmhouse ruin (no roof) | 0.08 |
| Tunnels and covered trench | 0.39–0.44 (unchanged) |
| Bunker | 0.83 |
| Workshops | 0.68–0.72 |
| Under the canal bridge (it is covered) | 0.71 |

## Footsteps vs other players' shots (2026-12-13, third pass)

Owner: "footsteps are overpowering again with reverb; I can't hear other people's gunshots over them".
- **Footsteps.** `STEP_GAIN` 0.4 (−8 dB, landings too). The foley reverb send went from ×6 to ×4, and steps get half
  the tight-space boost.
- **Other players' shots carry further.** The panner's `refDistance` went from 6 to 10 and `rolloffFactor` from 0.9
  to 0.8.

Measured RMS:

| Sound | RMS |
|---|---|
| Your walking step | −49 dB |
| Your running step | −46 dB |
| Someone's KV-47 at 15 m | −33 dB |
| Someone's KV-47 at 30 m | −38 dB |
| Someone's Service pistol at 15 m | −34 dB |

Other players' gunfire now sits 10–15 dB over your own steps out to 30 m.

## The Longbow is a cannon (2026-12-13)

Owner: "the AWP should have a distinctly loud bang; people should hear it and be scared of getting one-tapped". The
Longbow's voice has `cannon: true`, which adds layers no other gun has:
- a short supersonic snap;
- a sub boom (72 → 26 Hz) you feel more than hear;
- two late low rumbles, the shot rolling back off the map.

It also carries: half the air muffling at range and up to +45 % level with distance.

Measured on the master bus:

| | Up close (RMS) | 40 m away (RMS) |
|---|---|---|
| KV-47 | −28 dB | −45 dB |
| Longbow | **−16 dB** (≈ +12 dB) | **−30 dB** (≈ +15 dB) |

**Boom, then a wind-down** (owner: "a big boom and then a wind down"; a long reverb tail and discrete echoes were
both tried and rejected). After the bang, one continuous decay: noise through a low-pass that sweeps from 2.8 kHz
down to 140 Hz over 1.9 s while it fades, with a triangle tone falling from 95 Hz to 32 Hz underneath (`windDown()`
in `audio/Sfx.ts`). It goes to the shot's own destination, so it pans and muffles with distance.

Measured on the master bus: it falls smoothly by about 10 dB per stage with no echo bumps, and its tone darkens as
it fades.

| After the shot | Level | Brightness |
|---|---|---|
| 0–0.1 s | −9 dB | 268 Hz (the sub boom dominates) |
| 0.3–0.6 s | −24 dB | 960 Hz |
| 1–1.5 s | −45 dB | 393 Hz |
| 1.5–2.2 s | −58 dB | 162 Hz |

**Second pass** (owner: "a bit lower; it sounds like a tin / aluminium sheet getting banged"):
- The gliding triangle tone is gone, and the sub thump only drops 60 → 38 Hz over 0.35 s. Pitched glides read as
  metal.
- The wind-down filter is non-resonant (Q 0.3) and runs 1.5 kHz → 110 Hz over 2.1 s.
- The crack is lower and wider (1.1 kHz, Q 0.35), and so are the body (260 Hz) and the snap (1.7 kHz).

Measured brightness, before → after:

| After the shot | Before | After |
|---|---|---|
| Brightest moment (0.3–0.6 s) | 960 Hz | 770 Hz |
| 0.6–1 s | 742 Hz | 488 Hz |
| 1–1.5 s | 393 Hz | 306 Hz |

Same smooth decay.

A Longbow 40 m away is about as loud as a rifle fired next to you. Its peak (+4 dB) is caught by the master limiter,
so the first version (+8.5 dB peak, +14 dB RMS) was trimmed to avoid squashing.

## Tuning knobs

- **Bake** (`scripts/bake-acoustics.ts`): the `HARD` table, the enclosure weights (0.8 cover, 0.3 walls), and the
  `wet`, `decay` and `boost` formulas. Rebake after changing them (`npm run bake:sound`).
- **Playback** (`audio/Sfx.ts`):
  - `REVERB_GAIN` (overall level) and `REVERB_DECAYS`.
  - The source/listener blend (55/45).
  - Occlusion: 750 Hz, ×0.45.
  - Near-bus boost: ×0.8.

## Open

- Owner listening test on both maps.
- Rain (WEATHER.md) has its own cover mix and doesn't use the sound map.
- Other players' footsteps don't exist yet. When they do, they should use `spatial()` like shots, so they get reverb
  and occlusion for free.
