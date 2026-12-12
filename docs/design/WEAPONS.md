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
| Grenade | `4` or `G` to throw | **frag _or_ smoke**, chosen in the loadout. **2 per life** |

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
| **Whisper** | USP-S / silenced USP (CS CZ) | 30 / 34 | 0.15 s | 12 | `V` = suppressor on/off | 4B · 2H | **Suppressor on: better accuracy, quieter, no tracer, slightly less damage** |
| **G-18** | Glock-18 (CS: 25 dmg, burst) | 22 | 0.12 s | 20 | semi/burst-3 | 5B · 2H | Burst is deadly up close |

### Melee

| Name | Attack | Dmg | Notes |
|---|---|---|---|
| **Karambit** (knife variant later) | LMB slash | 40 | fast (0.4 s), 3-hit kill |
| | RMB stab | 70 | slow (1 s), **backstab = instant kill** |
| | | | Holding the knife: move ×1.1 (fastest) |

### Grenades (2 per life, frag _or_ smoke)

| Name | Behaviour |
|---|---|
| **Frag** | **Short throw only** (no cooking in v1). Bouncy physics, 2.5 s fuse from release. 100 damage at the centre, falloff to 0 at 6 m, blocked by walls (line-of-sight check). **Hurts yourself, not teammates.** Blocky cube explosion and screen shake |
| **Smoke** | Pops after 1.5 s into a cloud of soft grey cubes for ~12 s that blocks vision (and blocks bullets' tracers visually, not damage) |
| _Flashbang_ | **Not planned for now**, because teammates would flash each other constantly |

## Movement speed by weapon held

CS max speed / 250: knife and pistols 1.0 (6.25 m/s), AK 0.884, M4 0.92, AWP 0.84 (scoped 0.6), Scout 1.04, P90 0.98.
Shift sprint (ours) is ≈1.35× on top. Implemented for the M3 loadout (`speedMulOf` in defs.ts).

## Optics

- **Iron sights / dot sights (red dot, holo):** a real 3D sight on the gun with a glowing reticle. When
  aiming down sights the sight lines up with the screen centre. Cheap, no extra rendering, so it can always be on.
- **Magnified scopes (snipers, later 2×/4× optics):** **full-screen scope overlay** (black vignette with a
  reticle image) plus a FOV zoom and the viewmodel hidden. No second scene render, so it's cheap.
- **Future research:** picture-in-picture "real" scopes (render a magnified view only inside the lens, like
  Bodycam or Escape from Tarkov). Needs a render target or shader trick. Revisit once the performance budget is known
  with real assets. See [ADR-0005](../adr/0005-scope-rendering.md).
- **More guns vs attachments for scope variety:** attachments win. A sight slot (irons / red dot / holo / 2× / 4×)
  on rifles and SMGs multiplies variety without new gun models. Planned with weapon customization (later milestone).

## Delivery plan

| Batch | Contents |
|---|---|
| **M3 Combat core** | Health and damage loop with the existing rifle (becomes the KV-47) plus the Karambit |
| **M4 Arsenal I** | Weapon framework (data-driven defs, fire modes, patterns, pellets, scope overlay, dot sights) + R4, Longbow, Sparrow, Breacher, Buzz-5, Hand Cannon, G-18 + frag and smoke + loadout screen |
| **Arsenal II** | BX Bullpup, Auto-12, Hornet, Sixer, Whisper (suppressor toggle), knife variant |
| **Customization** | Attachments (sights, suppressors, mags, grips), colours/camos |
