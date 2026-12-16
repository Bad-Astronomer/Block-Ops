# Arsenal design (living document)

Owner decisions from 2026-12-12. **Update (later on 2026-12-12): the owner wants the guns to feel like CS 1.6 /
Condition Zero, so weapons now use the real CS numbers and recoil/spread model.** Full data, formulas and the
weapon mapping: [CS16_REFERENCE.md](CS16_REFERENCE.md). That file wins where this one disagrees; the roster tables
below are the older adapted numbers, kept for names/roles until M4 ports each gun from the reference.
Still ours: 100 HP with regenerating health, everyone treated as wearing kevlar + helmet, Shift sprint, RMB aim.
Every number will be tuned live with the in-game tuning panel (F4) and stored in `@blockops/shared`
weapon definitions. Names are placeholders. Rename freely.

> **Models:** do **not** hand-build detailed gun models. We source a low-poly/voxel asset pack
> (see [ASSETS.md](ASSETS.md)) and only build the gaps ourselves to match its style.
> Until then, guns stay as simple box stand-ins.

## Loadout

| Slot | Key | Contents |
|---|---|---|
| Primary | `1` | rifle / sniper / shotgun / SMG |
| Secondary | `2` | pistol |
| Melee | `3` | knife / karambit |
| Grenades | `4`, `5`, `6` | **three different types** from frag / flashbang / smoke / molotov, picked in the loadout. **Flashbangs 2, the rest 1 per life**, so at most 4 like CS (owner, 2026-12-13; no buying) |

- Loadout is picked on the death/spawn screen and remembered between matches. **No team restrictions.**
  If a weapon is unpopular, the group can agree not to use it. A host-side "weapon ban" room setting is a possible later addition.
- Other keys: `Q` last weapon, mouse wheel cycles, `V` fire-mode toggle, `R` reload, `Z` toggle aim. Suppressor = barrel attachment (loadout tablet).

## Fire modes

Every automatic weapon can toggle with `V`: **auto ↔ semi**, or **auto ↔ burst** where the real gun has burst.
The current mode shows next to the ammo counter.

## Recoil: CS 1.6 view punch + accuracy (replaces the learnable-pattern design)

- **CS 1.6 KickBack:** each shot kicks the view up and to one side (random side flips), capped per gun; the kick fades
  by itself (HL `PM_DropPunchAngle`). Bullets go where view + kick points.
- **Accuracy:** rifles stay accurate for the first few bullets, then spread jumps (shots-fired model); pistols get less
  accurate the faster you click (time-based). Moving, jumping and (for some guns) crouching change spread per CS.
- All randomness uses the shared seeded RNG, so the **server computes exactly the same bullet directions** as the client.
- The old learnable-pattern design (CS:GO style) was replaced at the owner's request on 2026-12-12.

## Hit zones

| Zone | Multiplier (CS) | Notes |
|---|---|---|
| Head | **×2.5** (balance pass; CS is ×4) | Exceptions: AWP kills in one hit anywhere, Scout one-hit headshot |
| Chest (and arms) | ×1.0 | |
| Stomach | ×1.25 | |
| Legs | ×0.75 | not covered by armor |

Armor: everyone is treated as wearing kevlar + helmet (CS damage × 0.5 × the gun's armor ratio on head/chest/stomach).
Damage also falls off with distance (CS range modifier per 12.5 m).

## Roster v1

TTK = shots to kill at 100 HP, at close/mid range. B = body, H = head.

### Rifles

| Name | Based on | Dmg | RPM | Mag | Modes | TTK | Notes |
|---|---|---|---|---|---|---|---|
| **KV-47** | AK-47 (CS: 36 dmg, ~600 RPM) | 31 | 600 | 30 | auto/semi | 4B · 2H | Hard-hitting, strong vertical climb |
| **R4 Carbine** | M4A1 (CS: 33 dmg, ~685 RPM) | 27 | 690 | 30 | auto/semi | 4B · 2H | Easier pattern, faster fire |
| **BX Bullpup** | AUG / FAMAS | 26 | 680 | 25 | auto/burst-3 | 4B · 2H | Burst mode is very accurate. Built-in red dot |

### Snipers (scope overlay, see "Optics")

| Name | Based on | Dmg | Fire interval | Mag | TTK | Notes |
|---|---|---|---|---|---|---|
| **Longbow** | AWP / Operator (CS: 115 dmg, 1.45 s) | 120 | 1.5 s bolt | 5 | **1 hit anywhere** | Slow, heavy (move ×0.85, scoped ×0.55), 2 zoom levels |
| **Sparrow** | Scout / SSG (CS: 75 dmg, 1.25 s) | 55 | 1.1 s bolt | 10 | **1H · 2B** | Light (move ×1.0), accurate while moving slowly |

Scoped snipers are inaccurate when not scoped (no-scopes are a fun gamble, not reliable).

### Shotguns

| Name | Based on | Pellets × dmg | Fire interval | Mag | Notes |
|---|---|---|---|---|---|
| **Breacher** | M3 pump (CS: 9 pellets, 0.88 s) | 10 × 15 | 0.9 s pump | 7 | **Kills if ~70% of pellets connect** (7 × 15 = 105). Tight spread, falloff after 8 m, useless beyond ~20 m. Shell-by-shell reload |
| **Auto-12** | XM1014 semi (CS: 6 pellets, 0.25 s) | 7 × 11 | 0.28 s semi | 7 | Two-shot close kills, wider spread |

### SMGs

| Name | Based on | Dmg | RPM | Mag | Modes | TTK | Notes |
|---|---|---|---|---|---|---|---|
| **Buzz-5** | MP5 (CS: 26 dmg, 800 RPM) | 21 | 800 | 30 | auto/semi | 5B · 2H | Run-and-gun, move ×1.05, little recoil |
| **Hornet** | P90 (CS: 26 dmg, ~900 RPM) | 18 | 900 | 50 | auto/semi | 6B · 3H | Big mag, short range |

### Pistols

| Name | Based on | Dmg | Fire interval | Mag | Modes | TTK | Notes |
|---|---|---|---|---|---|---|---|
| **Sixer** | Revolver (R8-ish) | 60 | 0.45 s | 6 | semi | 2B · 1H | Slow, punchy |
| **Service** (M3 default secondary) | generic 9 mm | 28 | 0.15 s | 12 | semi | 4B · 2H | Added 2026-12-12 at the owner's request; default numbers, tune with F4 |
| **Hand Cannon** | Desert Eagle (CS: 54 dmg) | 50 | 0.3 s | 7 | semi | 2B · 1H | Big recoil, rewards aim |
| **Whisper** | USP-S / silenced USP (CS CZ) | 30 / 34 | 0.15 s | 12 | Barrel slot: suppressor | 4B · 2H | **Suppressor on: better accuracy, quieter, slightly fainter tracer, slightly less damage** |
| **G-18** | Glock-18 (CS: 25 dmg, burst) | 22 | 0.12 s | 20 | semi/burst-3 | 5B · 2H | Burst is deadly up close |
| **Twins** | CS dual pistols (Dual Elites: 36 dmg) | 30 | 0.12 s | 30 (15 + 15) | auto (they alternate) | 4B · 1H | A pistol in each hand; never aims. See below |

#### The Twins (owner, 2026-12-16)

A secondary in every mode, and in Zombies the late-game secondary upgrade (people keep their primary's ammo and switch
to the pistol; late in a game chewing through the horde matters more than ammo).
- **Hold to fire**: the guns alternate right, left, about 480 a minute. **Right-click fires both at once** (2 rounds,
  then 0.32 s). **No aiming at all** (no zoom, no optic slot): the fire rate is paid for in accuracy.
- **"Not too strong in TDM"** (owner): 30 damage (CS 36), armor ratio 1.3 (the single pistols 1.5), range modifier 0.75,
  walk 245, and pistol accuracy that falls apart within six rounds of holding the trigger (spread 0.012 → 0.045).
- **Reload ~3.5 s** (CS 4.5): both empty mags drop out, both guns go down off screen, they come back up one at a time
  (left, then right), each with a slide snap. Always both.
- **Rail: the Compact Light on the right gun** (owner, after trying it: "lasers are just weird", so no laser pairs).
  Suppressors on both or neither. The HUD shows each gun's rounds (left | right).
- **Look** (owner, after trying it: "maximum coolness"): **Pistol_2** from the Ultimate Gun Pack (the Service's outline in silver and wood; owner: the silver Pistol_4 had an extended mag, and every other pistol in the packs is already in use) (was Pistol_4,
  brightened to read as silver), 0.18 m, the single pistols' size (owner, after trying 0.25, 0.163 and 0.2). Held **canted in, top towards the middle,
  and turned in towards the crosshair** (both in first person and as others see you); each shot flips its own gun's
  muzzle up and snaps the cant a little further; drawing them twirls both once round the trigger guard.
- Others see a pistol in each hand, canted the same way.

### Melee

| Name | Attack | Dmg | Notes |
|---|---|---|---|
| **Karambit** (knife variant later) | LMB slash | 40 | fast (0.4 s), 3-hit kill |
| | RMB stab | 70 | slow (1 s), **backstab = instant kill** |
| | | | Holding the knife: move ×1.1 (fastest) |

### Grenades (owner decisions 2026-12-13; replaces the earlier "frag or smoke, G to throw, no cooking" plan)

- **Slots 4, 5 and 6** hold three different types picked in the loadout tablet (owner: a GRENADES row under the weapon tiles, above EQUIPMENT; each tile shows the key, icon, name, a one-line note and the count, with ‹ › arrows to step through the types; clicking the tile steps forward). **Flashbangs come two to a slot, the rest one** (owner: CS's carry without the buying; at most 4). After a throw the next flash comes up; an empty slot switches back to your last weapon. Like guns, a new pick applies at once within 10 s of spawning if you haven't fired, otherwise on respawn. Once thrown, that slot is
  empty until you respawn (keys and the wheel skip it).
- **Throwing:** press = pull the pin and a short **wind-up** (0.25 s); hold = **cook** (frag and flash: the fuse is
  running, a ring beside the crosshair shows what's left, red near the end); release = throw (a release during the
  wind-up throws when it ends). While holding, a **faint dotted arc** shows the flight to where it first lands, with a
  ring there. **The arc doesn't show bounces.** The dots flow toward the landing spot and a ring pulses out from it to
  the kill radius (owner); the arc follows the smoothed view, so it doesn't drift while strafing or sprinting. Switching weapon with the pin out puts the pin back.
- **Overcooking blows up in your hand.** Dying with a cooking grenade drops it live at your feet.
- **Practice:** unlimited grenades (the slot refills after each throw).
- **Who it affects:** frags, flashbangs and molotovs hit **enemies and yourself, never teammates**.
- **Networking (agreed with the owner):** after the throw the **server owns the grenade**: its flight, bounces, fuse and
  the explosion with its damage. Everyone sees the server's grenade (snapshot positions). The thrower also sees an
  instant local copy run by the same code from the same start, so it leaves the hand without lag; it matches the
  server's to about a millimetre.

| Name | Behaviour |
|---|---|
| **Frag** ✅ | Cooks. 2.5 s fuse from the pin pull. Bounces (restitution 0.42, friction 0.72). **Kills within 2 m whatever the room's health** (owner: one landing on you should kill; CS 1.6's HE, 100 → 0 over ~8.7 m with kevlar soaking part of it, usually doesn't), then falls linearly to 0 at 6 m as a share of the room's health (4 m = half), measured to the best visible point of the body (chest / head / feet; walls block it). Blocky fireball of glowing cubes + debris, boom, screen shake |
| **Flashbang** ✅ | Cooks. 1.5 s fuse. Bang + white burst. Blinds its thrower and enemies (never teammates): up to 3.2 s looking straight at it within 8 m, scaled by how directly you look (full within ~53° of the view centre, a 0.4 s flicker from behind) and distance (to 30% at 40 m, nothing beyond). Walls and smoke block it. Full white that fades over its last 1.4 s, a high ring and muffled sound meanwhile; dying clears it. The server decides who is flashed (`FLASH_BLIND` in grenades.ts) |
| **Smoke** ✅ | Pops once it stops rolling (2 s at most; settles on the floor below) into a cloud of soft grey cubes, 3.6 m radius × 2.6 m tall (owner: wider than tall), for 12 s. Look (owner pass): upright voxel puffs, a solid core with a half-see-through shell, lighter on top; billows out over 1.2 s, then **settles** (sinks ~30% and spreads ~14% over its life), breaks up at the end. **Clears around you on your own screen** when you walk into it (client-side view aid; others still see the full cloud). **Bullets carve it** (owner, CS2-style, visual only for now): a cube a tracer passes through vanishes whole with a chance that depends on how close the bullet passes to its centre (owner: certain within 0.2 x its size, falling to never at 0.7 x its size; splitting alone was hard to see through, whole removal everywhere too clear); otherwise, and for grazes, it splits once into 8 half cubes and only the halves on the bullet's line vanish; any later bullet passing within 90% of a split cube's reach removes all its halves (owner). Either way for 0.5 s, then regrow and merge back (at most 24 split cubes per cloud at a time). **A frag blows it away** (owner, CS2-style): cubes within 3.5 m of the explosion vanish and start refilling after 2 s (owner; the centre 0.6 s later, so it closes from the edges in), regrowing slowly over 1.5 s (bullet holes: ~0.6 s): fully closed after ~3.5 s at the edge, ~4.1 s at the centre. Both are visual only for now: name tags and line of sight don't change. Hides what's behind it and name tags; bullets still pass. Puts out molotov fire it covers |
| **Molotov** ✅ | Breaks on landing on a floor (bounces off walls; 2 s at most). A patch of blocky flames on the floor below, **3.5 m radius** like CS:GO's spread (owner; was 1.6 m), catching outward from the break point over 0.5 s; walls stop it (no flames or damage behind them); 7 s, 40 damage per second like CS:GO (owner; ticks of 10 every 0.25 s; was 25) to its thrower and enemies standing in it. No fire if there's no floor within 6 m or it lands in smoke |

Throw: 15 m/s along the view tipped up 0.15 rad, plus 60% of your own velocity; grenade gravity 14 m/s². Tunables in
`packages/shared/src/weapons/grenades.ts`.

## Movement speed by weapon held

CS max speed / 250: knife and pistols 1.0 (6.25 m/s), AK 0.884, M4 0.92, AWP 0.84 (scoped 0.6), Scout 1.04, P90 0.98.
Shift sprint (ours) is ≈1.35× on top. Implemented for the M3 loadout (`speedMulOf` in defs.ts).

## Optics

- **1× sights and 2× optics:** real 3D sights on the gun with a **lens shader** (ADR-0006): the glass shows the world
  behind it (2× zoomed, with a mild fisheye, only inside the lens), and the reticle sits at the exact screen centre.
- **Snipers:** keep the full-screen scope overlay ([ADR-0005](../adr/0005-scope-rendering.md)).
- **No 4× / 6× scopes** on rifles (owner: 1–2× only).

## Attachments (owner decisions, 2026-12-12)

Bodycam-style customization: each loadout tile has MODIFY (customize; clicking the tile does the same) and SWAP (change the gun; also F) buttons under the gun. Each gun has
fixed slots; each gun remembers its own setup. **Rule: big gains must cost something**, and every effect shows up as
green/red changes on the gun's stat bars (Damage, Fire rate, Accuracy, Control, Handling, Mobility, Reload, Range).

| Slot | Guns | Options | Effect |
|---|---|---|---|
| Optic | R4, KV-47, BX, Buzz-5, Hornet | Holo Hood, Holo Square, Box Reflex, Tall Reflex (1×); Prism 2×, Combat 2× | 1×: no stat change. 2×: zoom inside the lens, aim-in 10% slower |
| Optic | Breacher, Auto-12 | The four 1× sights | — |
| Optic | Whisper, Service, G-18, Hand Cannon, Sixer | Micro Dot (1×; 60% bigger on the Hand Cannon and Sixer) | — |
| Optic | Longbow, Sparrow | — (built-in scopes, ADR-0005 overlay) | — |
| Barrel | R4, Whisper | Suppressor (R4: Silencer 3, Whisper: Silencer 2, see below) | Damage −6%, accuracy +20%, quiet, slightly fainter tracer, no flash |
| Barrel | KV-47, BX, Buzz-5, Hornet, Service, G-18 | Suppressor (Quaternius Silencer 3; Silencer 2 on pistols — owner 2026-12-13, 25% chubbier, true scale per gun) | About −12% damage: 36 → 31 (KV-47), 32 → 28 (BX), 26 → 23 (Buzz-5), 21 → 18 (Hornet), 32 → 28 (Service), 25 → 22 (G-18), **no accuracy change** (keeps them distinct from the R4), quiet, slightly fainter tracer, no flash |
| Underbarrel | R4, KV-47, Buzz-5 | Vertical Grip / Angled Grip | Vertical: recoil −20%, aim-in 15% slower. Angled: aim-in 20% faster, recoil +10%. (BX and Hornet: none, they have built-in foregrips) |
| Rail | R4, KV-47, BX, Buzz-5, Hornet, Longbow, Sparrow (side) | Red / Blue Laser, Flashlight / Compact Light | Laser: hip-fire spread −20%, beam visible to everyone. Light: no stats |
| Rail | Pistols (under the barrel) | Red / Blue Laser, Compact Light only (owner: no full-size Flashlight on secondaries) | As above |
| Rail | Breacher, Auto-12 (side) | Flashlight / Compact Light only | No lasers on shotguns (owner): the hip-spread bonus would tighten the pellets, a permanent range boost |

No suppressor on the Longbow / Sparrow (the AWP's crack is the price of its one-hit kill; keeps the Scout's one-headshot
rule simple), the Hand Cannon or the Sixer. No optics slot on snipers.

- **When changes apply:** optics apply at once (looks + aim speed). Barrel, underbarrel and rail change the simulation, so
  like a gun swap they apply within 10 s of spawning if you haven't fired, otherwise on your next respawn.
- **T** switches the rail device (laser or flashlight) on/off; it starts on, and the laser's bonus only counts while on.
- **Reticles:** per optic, purely cosmetic: Dot, Circle Dot, Cross, X, > <, T-Dot, Chevron in red / blue / purple / green.
- **Looks:** attachments take the gun's own colours: the R4's blue-grey on the R4, BX and Whisper; a neutral dark grey
  set on every other gun (the shared Quaternius metal). Suppressors stay black; sight accents are muted. Lasers sit close to
  the bore (less divergence); flashlights overlap the gun slightly so they read as one model.
- **Removed:** 4× / 6× scopes, Tube Red Dot (mesh too complex), the in-game F suppressor toggle.

## Delivery plan

| Batch | Contents |
|---|---|
| **M3 Combat core** | Health and damage loop with the existing rifle (becomes the KV-47) plus the Karambit |
| **M4 Arsenal I** | Weapon framework (data-driven defs, fire modes, patterns, pellets, scope overlay, dot sights) + R4, Longbow, Sparrow, Breacher, Buzz-5, Hand Cannon, G-18 + frag and smoke + loadout screen |
| **Arsenal II** | BX Bullpup, Auto-12, Hornet, Sixer, Whisper, knife variant (most shipped early in M4) |
| **Customization** | Attachments: every gun done in M4 (see Attachments); more guns, mags, colours/camos later |
