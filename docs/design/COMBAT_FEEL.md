# Combat feel (living document)

Owner decisions from 2026-12-12. Audience: **an office crowd on a relaxing break**, not competitive
players. When in doubt, choose forgiving, readable and low-stress.

## Health

- 100 HP, no armour.
- **COD-style regeneration, slightly more forgiving:** regen starts **3 s** after you last took damage,
  then heals **25 HP/s** (full in about 4 s). Values are tunable in F4.
- Low health: a gentle red vignette at the screen edges that fades as you heal. Never full-screen.

## Hit registration

- **Industry standard: server-authoritative hitscan with lag compensation.** The server rewinds
  other players to where they were on the shooter's screen (render time = server tick − interpolation delay,
  capped at 200 ms) and traces the shot there. "If it was on your crosshair, it hits."
- The shooter's client shows the hitmarker immediately (predicted). The server confirms the damage.
- The client never decides damage. It sends "I fired at tick T with these view angles". The server recomputes spread and pattern
  deterministically.

## Sprinting and shooting (owner, 2026-12-12)

- Firing stops the sprint (as before), but shots fired out of a sprint are **very inaccurate**: a sprint penalty
  builds over 0.25 s of sprinting and fades over 0.45 s after it ends; at full penalty spread is ×5 (Arena KV-47:
  0.0055 standing → 0.27). Shared code (`WeaponState.sprintPenalty`, `COMBAT.sprint*`, tunable in F4 → Movement),
  so the server and prediction agree; the crosshair blooms with it.
- The gun keeps its run pose (angled to the left) while sprinting, but **snaps straight to the firing pose on the
  first shot** (first person and third person), so tracers never leave a barrel that points the wrong way.

## Hit feedback

- **Hitmarker + sound** (white for body, red for head). We already have these. No floating damage numbers.
- **Getting hit:** a **subtle red glow at the screen edge in the direction of the attacker**, fading over about 1 s.
  Deliberately soft, not an obnoxious arrow.
- **Kill confirmation:** a small **"skill pop-up"** under the crosshair, e.g. `ELIMINATED`, `HEADSHOT`, `DOUBLE KILL`,
  `LONGSHOT`, `REVENGE`, `KNIFED`, plus the existing kill sound.
- Kill feed (top-right): `Killer [weapon icon] Victim`, with a headshot marker.
- **Assists:** you get an assist if you dealt ≥ 30 damage to the victim within the 5 s before someone else killed them.

## Death and respawn

1. **Death:** your avatar bursts into a shower of cubes in your player colour (blocky "gibs" that bounce and fade).
   Everyone sees it.
2. **Death screen and short killcam (about 2.5 s):** the camera turns from where you died to look at your killer
   (live view, not a replay), with a card: **killer's name and the weapon they used**. Remaining HP is
   deliberately **not** shown.
3. **Respawn after 3 s** at a spawn point away from enemies. The loadout screen can be opened during the countdown.
4. **Spawn protection for 2 s:** you take no damage and get a faint shimmer on your avatar. Firing your weapon **cancels it immediately**.

## Teams and friendly fire

- Friendly fire is **off**: teammates' bullets and grenades don't hurt you.
- Your own frag grenades **do** hurt you.
- Teammates get a team-colour outline/name tag. Enemy name tags show only when you're aiming at them (no wallhack-style tags).

## Sound

Positional gunshots (we have distance attenuation; add stereo panning), distinct sounds per weapon class,
footsteps audible to others at short range, hit and kill sounds. Suppressed weapons are much quieter and show no tracer.
