# Zombies on Mudline (game design)

_Owner decisions 2026-12-13 (two rounds; see the list at the end). Technical spec and phases: [TRD-006](../trd/TRD-006-zombies.md).
Everything here is original to BlockOps: it uses the genre's familiar loop (waves, points, buying, reviving) but not
another game's names, items or maps. "The Line Holds" and "The Major" are working names._

## The pitch

> **"The Line Holds."** The war ended out here a long time ago, but the dead in no-man's-land never got the message.
> Your squad wakes up in the south trench at night with a pistol and a flashlight. Each wave they climb out of the
> craters and come over the parapet. Hold the line, push through the trenches, get the generator running and call in
> the relief column before the mud takes you.

Co-op, 1–8 players (the room's max players), everyone against waves of blocky WW1 dead. Dark, foggy, flashlight-lit and
tense, but still a **casual break-time game**: rounds that start slow, a clear win at the end, and nobody stuck watching
for long.

**The core tension (owner):** the **trenches are where you want to be** — that's where the loot, the guns and the way
forward are — and **no-man's-land is where you die**: open, gassed, and where the horde hunts hardest. The open map is a
choice with a price, never an easy escape.

## The campaign: south line → the Crossing → north → extraction (owner, 2026-12-15) — the Z3 roadmap

**This is the plan for the rest of Zombies.** It replaces the old win (crank the telephone, hold 90 s), the old bunker
generator, and the old "north by the cross tunnel or over the top" route further down this page (marked there).

A game is a journey with an ending: hold the south line, cross under no-man's-land through the bunker, fight back
through the north trenches, call for extraction, and kill the boss up top while a helicopter covers you.

| Waves | Where | What happens |
|---|---|---|
| 1–5 | **South**: Home Trench → comm trenches → south front line | The fortress front line (below). Airdrops from wave 2 are the only reason to go up top. |
| after 5 | **The Crossing** | Start the south generator; the bunker lights up, its iron doors open, gas pushes everyone north. The south is sealed behind you. |
| 6 | **North front line** (up the north tunnel from the bunker) | Fight on the north front line. The south's barricades don't matter any more. |
| 6–9 | **North comm trenches** | Mounted MGs, paid doors that get dearer each time. |
| by end of 9 | **The door into the north spawn trench** | The last and most expensive unlock. |
| 10 | **North spawn trench** | A hard wave; the map-only **flamethrower** on the wall. |
| after 10 | **The finale** | Second generator → field telephone → sirens → quiet → boss up top + helicopter → extraction → **"EXTRACTED"**. |

**Lose:** everyone down at once, anywhere, as now. **Win:** the boss is dead and the squad is extracted.

### Waves 1–5: the fortress front line

- **No barricades along the front line's lip.** Its enemy-side wall is a fortified parapet (sandbags, timber, a thick
  wire belt) that the dead can't climb anywhere. Owner: once the wire is cut and players can go up, the horde just pours
  over the cut fence and the lip barricades are useless.
- **Two barricades only, at the two corners** (the west and east ends of the line, by the saps). The dead break in
  there and flood along the 3 m line towards you: "hold the corridor" fights.
- **The Home Trench keeps its barricades** (the early game is unchanged).
- **The exits are gates**, not one-off wire cuts (see "Airdrops and exits" below).

### The Crossing (after wave 5)

- **The south generator** stands in the side room just outside the bunker's door (down the tunnel from the front line),
  with a work lamp that guides you there; a marker shows it once it's ready. It's broken until wave 5 is over; then
  **hold E (about 5 s)** to start it. It's free.
- Starting it **ends whatever is left of the break on purpose** (owner asked: it can be started in a break; it ends it).
  That's the Crossing: the squad chooses when to go, so waiting out the break first is allowed.
- **The bunker lights come on** and its **iron doors** (both ends, replacing the wooden bunker door) **can be opened and
  closed** with power. No points: power is the unlock.
- **Gas rolls over the south side over about 60 s**, pushing everyone to the bunker. A thin chasing horde from the south
  keeps people moving. On-screen: "Get to the bunker. Head north."
- When **every standing player is north** (or the gas has filled the south), the south iron doors **slam shut for
  good**; the south stays gassed (deadly to anyone up top on the south half). Wave 6 starts on the north side.
- Anyone dead or bleeding out in the south comes back **north** at the next wave.

### Waves 6–9: the north

- Up the **north tunnel** into the **north front line** (also a fortress: two corner barricades, exit gates).
- **Each door after the Crossing costs more than the last** (owner had 5–7k points by waves 6–8): about
  1,500 → 2,500 → 4,000 → 6,000 for the door into the north spawn trench. Tune after a playtest.
- **Mounted machine guns** on the north front line's fire steps, out over no-man's-land (decision 82; they were in the
  comm trenches): endless ammo (they
  overheat). **Broken until repaired** (hold E, costs points) and only from **wave 6**. Meant to carry the squad up to
  about wave 9, when Brutes arrive and the doors get expensive.

### Wave 10: the north spawn trench

- The squad should have the **final door** open by the end of wave 9. Wave 10 is hard.
- ~~**The flamethrower**: a map-only wall-buy here.~~ Parked (owner, 2026-12-16): it moves to the finale's boss
  fight, or gets swapped for a different weapon. Not decided.

### The finale (after wave 10)

1. **The second generator** (north command dugout) can be started once wave 10 is over (hold E). It powers the
   **field telephone**.
2. **Crank the telephone** (hold E): comms sent, **sirens** blare, the **north gas clears** and **the shelling stops**.
3. **45 s of quiet** (peace). On the telephone: go up top for extraction. The way up is **through the bunker**
   (its collapsed roof opens into the central crater), or any north exit gate that's open.
4. When the quiet ends, **the boss (the Major) climbs out of the central crater**. He calls up hordes and deals massive
   slams. Around **200 zombies** come with him: clearly too many to fight while killing the boss.
5. **The helicopter arrives for air support** (owner: a helicopter is fine, the guns are modern; it never shoots the
   boss, it's a spectacle for dealing with the hordes). Shaped so it helps without taking the fight away:
   - **It comes late:** the squad is alone with the boss and the growing horde for the first ~30 s, then the rotors.
   - **The spotlight is the real help:** it circles the Major with a big spotlight, so you always see him in the dark.
   - **The door gun thins the outer horde only:** zombies about 10–30 m from players, never the ones already on you.
   - **In bursts:** strafing runs with pauses while it circles, not nonstop fire.
   - Optional: **throw a flare** and the next strafing run goes there (flares are already a grenade type).
6. **Boss dead → the helicopter lands** by the crater. Everyone standing gets aboard (downed players are carried) →
   **"EXTRACTED"** (waves, kills, time, points per player).

### Airdrops and exits (owner: plan these thoroughly)

**Airdrops: going up top is for these, and only these.**

- **One drop a wave**, waves 2–5 on the south side and 6–9 on the north side. **None** during the Crossing, wave 10 or
  the finale (everyone is already in the open by then).
- **Where it lands:** no-man's-land in front of the line the squad holds: 12–25 m beyond the parapet, near an exit
  (preferring an exit that's already open), never in the deep mud on the flanks, never inside the gassed south after
  the Crossing. The plane pass announces it; a red flare smokes on the crate and the HUD marks it.
- **It stays the whole wave.** When the wave ends, a **scripted shell** whistles in (the usual 2.2 s warning) and blows
  it up: it's gone and you see why. Anyone still standing next to it gets hit like by any shell.
- **Grab it with a tap of E** (free). It works like Max Ammo **for the whole squad**: full spare ammo on both guns and
  grenades topped up to **2 frags + 2 molotovs** (raises the carry limit, which is 2 in all today).
- **Phase 2 (later):** drops also give **special ammo** instead of gun upgrades: incendiary, corrosive, FMJ for pistols
  (which normally fire weaker hollow points). Ammo types come as their own feature.

**Exits: the doors to the surface.**

- Each front line has **2 exits**, the two nearest the middle (owner, after playing part 1: the outer ones put you in
  the deep mud and sat by the corner barricades; they and the MG nests' ways out stay wired shut for good). Each has a
  tall pale frame with an arrow board and a lamp so it stands out from the wire. Its gate is a **wire-wrapped timber
  frame** (a knife rest).
- **The first time:** pay to cut the lane and set the gate (hold to buy: 1,000 south, 1,500 north).
- **After that it's free to open or close: a tap of E** (owner: holding was hard under pressure).
  - **Open:** a way up for you, and a way in for the horde (their pathfinding treats it as open).
  - **Closed:** a wall for everyone. **It can't be broken** (owner: the hold-to-repair next to hold-to-open didn't
    work).
- It **never closes on its own**: leave it open and the horde pours in, and that's on you. The HUD marks open exits
  (like the damaged-barricade markers) so the squad knows.
- Up top the surface stays deadly: the horde hunts exposed players, the guns walk shells in after 5 s, deep mud on the
  flanks, gas attacks.

### Keys: one interact key (owner asked what the standard is)

Everything stays on **E** (Call of Duty Zombies, Apex and Battlefield all use one interact key; a second key gets mixed
up mid-fight, and F is ready-up). **Tap** for quick harmless things, **hold** for anything that costs points or matters:

| Action | Input |
|---|---|
| Buying anything that costs points (wall guns, ammo, gates, crate refills, MG repair, cutting an exit) | **hold E ≈ 0.5 s**, with the fill bar; let go early and nothing is bought |
| Opening / closing an exit gate | tap E (free) |
| Picking up a gun, grabbing the airdrop | tap E |
| Repairing barricades and gates, reviving | hold E (as now) |
| Starting a generator, cranking the telephone | hold E, long (≈ 5 s) |

### Build order (each part playable when it's done)

1. **Hold-to-buy**, the **airdrop changes** (stays for the wave, shelled at the end, squad-wide Max Ammo with 2 + 2
   grenades), the **fortress front line** (two corner barricades) and the **exit gates**.
2. **The Crossing:** south generator, bunker lights + iron doors, the gas push, sealing the south, the north respawn.
3. **The north:** north front line as a fortress, north comm trenches with the mounted MGs, escalating door prices, the
   north spawn trench, the north ammo crate (built 2026-12-16; the flamethrower moved to part 4).
4. **The finale** (and the flamethrower, or another weapon, for the boss fight): second generator, telephone, sirens, the quiet, the Major up top, the helicopter (spotlight + door
   gun), extraction and the "EXTRACTED" screen.

Later: special ammo (phase 2), Endless (a room setting), Z4 (bot squadmates, special waves, more skins).

## How a game goes (the loop)

1. **Start** in the south spawn trench (the *Home Trench*) with a pistol, the knife, one frag, one flare and 500 points.
   Only the Home Trench is open. Gates block the three communication trenches; the trench walls are too deep to climb.
2. **A wave starts** with a trench whistle. The dead come in **surges** — clumps climbing out of the mud together —
   with loners in between from every side. They get in by **breaking through barricades** on the parapet and the
   dugout roofs, or by walking in through any area you've opened.
3. **Earn points** by shooting them, killing them and repairing barricades; **search the fallen** in the trenches for
   loot.
4. **Between waves: a 30 s break** with a countdown (owner). Buy guns off the trench walls, open gates, refill ammo,
   repair barricades, search bodies. When every standing player holds **F** (ready), the break ends early.
5. Each wave has more zombies, faster ones, and new types. **A wave only ends when its big ones are dead** (Brutes, the
   Major) and nothing but a handful of small fry is left.
6. **Going down:** at 0 HP you drop to the ground with your pistol. A teammate holds **E** for 3 s to pick you up. If
   nobody does within 30 s you bleed out and come back at the start of the next wave with a pistol (you keep half your
   points).
7. **Win** (superseded 2026-12-15 by *The campaign* above: the boss and extraction). Old plan: survive to wave 10, get the generator running and crank the **field telephone** in the north
   command dugout to call the relief column. Hold out for 90 s until the whistle blows and the screen fades to
   "THE LINE HELD". About **20–25 min** for a group that works together. After winning the host can pick **Keep going**,
   and there's an **Endless** room setting (score = wave reached).
   **Lose:** everyone is down at once.

## The map: what holds you in, and how it opens

One map serves both modes. In Zombies, gates, wire, barricades, wall-buys, bodies and the machines appear; in TDM they
don't.

**Three layers keep the play area in shape on an open map (owner ✅):**

1. **Physical locks.** The trench walls are deeper than a jump (already true). The communication trenches have
   **timber gates**, the tunnel and bunker have **doors**, and every way **over the top** — the front-line exits, the MG
   nests' exits — is **choked with barbed-wire coils**. You pay to cut a lane ("Hold E: cut the wire — 1000"). Wire stops
   zombies too: until a lane is cut, they come in only over the breaches.
2. **No-man's-land kills** (see below): out in the open the horde hunts you hardest, and **gas** rolls across it.
3. **Loot only in the trenches** (see "The fallen"): everything worth having is down in the mud.

```
              NORTH (the dead side)
   ┌───────────────────────────────────────┐
   │  North trench ── command dugout:      │  ⑦ Field telephone (win)
   │  FIELD TELEPHONE                      │
   │     │        │         │              │
   │  north front line (mirror)            │  ⑥ 1500 (or over the top, through cut wire)
   │                                       │
   │  craters · farmhouse · BUNKER · grove │  ⑤ No-man's-land: through a cut wire lane;
   │       (generator in the bunker)       │     exposure + gas — the most dangerous place
   │  ═════════ cross tunnel ═════════     │  ④ 1000 each end
   │  saps / MG nests   tunnel   saps      │  ③ 1000  ·  bunker door 1250
   │  south front line (10 bays)           │  ② gate in each comm trench 750
   │     │ west    │ mid     │ east        │
   │  HOME TRENCH  + 3 dugouts             │  ① start
   └───────────────────────────────────────┘
              SOUTH (players start here)
```

**Unlock order** (superseded after the south front line by *The campaign*: the bunker is reached only through the Crossing, and the north side through the bunker): Home Trench → comm trenches (gates) → front line → saps and tunnel → bunker + generator (door) →
the north side by the cross tunnel (door) **or** over the top through cut wire.

| # | Area | How to open | What's there |
|---|---|---|---|
| ① | **Home Trench** + dugouts | open at start | Buzz-5 wall-buy (no Service: pistols never run dry, round 7); 4 breaches (parapet + dugout roofs); bodies |
| ② | **Communication trenches** (west / mid / east) | timber gate in each, **750** | Narrow and roofed: the first good place to make a stand. A wall-buy in each (KV-47, Breacher, Sparrow) |
| ③ | **South front line** | a second gate at the far end of a comm trench, **1000** (round 3: one gate used to open everything) | Fire steps and parapet: zombies climb over at 4 breaches (round 7: the two jammed against the exits' wire were removed). R4, Auto-12 on the walls and one big ammo crate (random spot). **Quartermaster's crate** starts here. Its 4 exits are wired shut |
| ③ | **Saps + MG nests** | sandbag wall, **1000** | Good spots to make a stand; the nest exits are wired shut |
| ④ | **Tunnel → Bunker** | bunker door **1250** | **Generator** (see "Power"), the **Armourer's bench**, Hornet wall-buy |
| ④ | **Cross tunnel** | barricaded each end, **1000** | The safe-ish way across: dark, long, and under the gas |
| ⑤ | **No-man's-land**, farmhouse, grove | **cut a wire lane**, 1000 per exit | No loot. Exposure + gas. Farmhouse: BX wall-buy (the one reason to go) |
| ⑥ | **North front line + trench** | gate at each north exit, **1500** (or wire, from no-man's-land) | Mirror of the south |
| ⑦ | **North command dugout** | needs power | The field telephone (the win) |

## No-man's-land: exposure and gas (owner ✅)

- **Exposure.** A player above ground outside the trenches counts as **exposed**. The horde director (below) aims its
  next surge at exposed players, spawns them **closer** (12–25 m instead of 25–40 m) with **twice the sprinters**, and
  pulls lone zombies out of the craters right next to them. Crossing is possible — it's a sprint for your life.
- **Gas attacks.** From wave 3, roughly every second wave, the gas bell rings and whistles blow: 5 s later a green cloud
  rolls across no-man's-land and the ground between the trenches for **about 30 s**. It hurts anyone exposed (about
  8 HP/s, faster than regen) unless they wear a **gas mask**; trenches, dugouts and tunnels stay clear. The dead don't
  breathe: zombies keep coming through it. Every 5th wave is a **Gas wave**: thicker fog, faster Shamblers, many Gassers,
  a long gas attack, and a Resupply drop at the end.
- **Gas mask:** found on the fallen (below). Worn until you go down; it fogs your view a little at the edges.

## The fallen: loot in the trenches (owner ✅)

Trench play is high-risk (narrow, dark, breaches everywhere), so the trenches are where the rewards are:

- **Bodies of fallen soldiers** lie in the bays, dugouts, saps, tunnels and the bunker — about a dozen at a time, chosen
  each wave from ~30 places, so the squad has to move through the trenches to find them. **Hold E (1.5 s)** to search;
  each body can be searched once.

  | Find | Chance |
  |---|---|
  | Points (50–200) | 40 % |
  | Ammo for the gun in your hands | 25 % |
  | A frag or a flare | 15 % |
  | **Gas mask** (only if you have none) | 8 % |
  | An attachment for the gun in your hands | 7 % |
  | A random gun | 5 % |

- **Ammo crate** (owner, round 7): one big crate per set of trenches, at a random spot. The south front line has one now;
  the north front line gets its own when it's built. Each player gets one free refill from it a game, then it's paid.
- **The Quartermaster's crate** (random gun) only ever stands in the trenches.
- **No-man's-land has nothing** — no bodies, no crates, no drops' worth staying for.

## Power: the generator (superseded 2026-12-15: two generators, see *The campaign*; the trench-lamp bake idea may still be used for the bunker lights)

The bunker generator is off at the start. With it off, the map is as dark as TDM-Mudline: four lanterns and your
flashlight. Turning it on (hold E, then it takes 10 s to spin up, loud, and draws a horde) does three things:

- **The trench lamps come on**: a string of weak bulbs along the trenches and tunnels (a second lightmap bake, like the
  night variants). Fights get easier to read and the map looks different.
- The **Armourer's bench** and the **field telephone** start working.
- It **can stall** when a Sapper hits it. Someone has to go back down and restart it: an occasional "go fix it" moment.

## Sound (owner 2026-12-15)

Deep, dark and disturbing, "like Bodycam", never cliché groans, and **every kind sounds clearly different**: Shamblers
moan (human, a little dark), **Sprinters scream again and again as they run at you** (so you look all round you), Lungers
snarl and scream as they leap, Crawlers gurgle, Gassers wheeze behind the mask, Sappers snarl short and clipped, Brutes
are the deep distorted one, the Major a hollow drone. Surges roar as they climb out; close zombies breathe raggedly; heavy
footsteps for Brutes and the Major; planks splinter; a low horn starts and ends each wave. Built from CC0 recordings
(ASSETS.md) through `audio/ZombieVoice.ts`; auditioned in the Zombie Sound Lab (`/zsounds.html`).

## Points and buying

Points are **personal**. ~~A "Share 500" button~~ was cut (owner 2026-12-15): you help a teammate by dropping or
throwing them a gun instead.

| Earn | Points |
|---|---|
| Hit a zombie | +5 |
| Kill | +20 (headshot +35, knife +45) (round 3: 3x the zombies, so a third of the points each) |
| Repair a barricade plank | +10 (max 20 planks per wave) |
| Revive a teammate | +50 |
| Wave survived | +50 each, to everyone alive |
| Search a body | 50–200 (40 % of bodies) |

| Spend | Cost |
|---|---|
| Gates / doors | 750 → 1500 (see map) |
| Cut a wire lane | 1000 |
| Wall-buy gun | 500 (pistols) – 1500 (rifles) |
| Ammo from a wall-buy | half the gun's price |
| **Quartermaster's crate** (random gun, moves after a few uses) (owner ✅) | 950 |
| **Armourer's bench** (upgrade the gun in your hands: more damage, bigger mag and reserve, a coloured finish) (owner ✅) | 5000 |

No perks: rations were cut (owner). Your power comes from guns, upgrades, grenades, loot and teamwork.

### Ammo (owner ✅)

TDM has unlimited magazines. **Zombies has limited reserve ammo** (5 spare mags per gun, solo +2: 4 before the playtest, 7 after, cut to 5 in round 7; pistols never run dry). You
refill at the gun's wall-buy, from the front-line ammo crate (one free refill a game, then the gun's ammo price),
from bodies, or from drops, or from an airdrop (one a wave from wave 2).

### Drops (power-ups)

A small chance on a kill to drop a glowing item that lasts 20 s:

| Drop | Effect |
|---|---|
| **Resupply** | everyone's ammo, grenades and flares are refilled |
| **Barrage** | artillery hits every zombie on the map (+400 points each) |
| **Double Pay** | double points for 30 s |
| **Bayonet Charge** | one-hit kills for 30 s |
| **Sandbags** | every barricade fully repaired |

## The zombies (owner ✅ all types)

**Look (owner, 2026-12-13):** WW1 dead, close to body-cam horror; **glowing (emissive) eyes**; **slightly bloodier** than
TDM (blood on the skins, blood sprays on hits, heads come off in a burst of blood cubes); movement **twitchy, scary, cursed,
unnatural** (snap-twitches, stop-motion freezes, broken-neck tilts), and **some sprint, some lunge**. All regular zombies are
**the blocky character rig wearing zombie skins**, so hitboxes and animation match the players. **The boss gets his own
model**, not the player shape. **Dismemberment (owner):** every zombie rolls its own injuries: about half are missing part
of an arm (a forearm stump, a whole arm torn off at the shoulder, or both hands gone, in which case it bites), a third
have a face wound (half the face torn to the skull with the eye still burning, the jaw gone, or the scalp open), and
crawlers may drag a thigh stump. Brutes keep their arms. **3D head layers (owner):** the head's outer skin layer is drawn as
voxels with real depth (like the "3D skin layers" look), and nearly every zombie rolls headgear (burlap hood, bandage
wraps, balaclava, aviator cap and goggles, dented helmet, cap) and face details (hanging skin flaps, boils, barbed wire,
matted hair, mud crust, bone brow ridge). Headshots matter: ×4 damage (round 3: one pistol headshot drops a Shambler or a Sprinter), and a killing headshot knocks the head off.

Try them all in the **Zombie Lab**: `/zombies.html` on the dev server (TRD-006 Z0).

| Type | From wave | What it does | Counter |
|---|---|---|---|
| **Shambler** | 1 | Walks, then jogs, then runs as the waves rise. Swipes for 35. Breaks a barricade plank every 1.5 s | Headshots |
| **Sprinter** (Shambler variant) | 3 | Runs flat out, arms trailing, chin up | Stop it before it reaches you |
| **Lunger** (Shambler variant) | 4 | Closes in, coils, then leaps the last 3–6 m | Sidestep the leap |
| **Crawler** | 4 | Lost its legs (from a frag, or born that way): low to the ground, hard to see in the dark, slows you when it grabs | Look down; flashlight |
| **Gasser** | 6 | Swollen (each one differently), in one of three looks: **hooded** canvas mask, **box respirator** with a leaking chest canister, or **bare** (face swollen shut, boils, breathing gas); a third have half the face torn away. Sickly, muted glow. Bursts into a green cloud when it dies: the cloud hurts and blurs your view for 4 s | Kill it at range |
| **Sapper** (not on Mudline: decision 84) | 8 | Digs underground and comes up next to a player, or goes for the generator | Keep moving; guard the power |
| **Brute** | 9 | Big and slow, smashes a whole barricade at once, charges in a straight line. Three looks (owner: no cliché red): **plated** (rusted iron plate bolted over the eyes, jaw torn open, iron collar), **butcher** (bald, bloated, blood-soaked leather apron), **armoured** (WW1 trench armour, visored helmet). Each rolls its own hulk (chest, small sunk head, one swollen arm); ~70 % have half the face torn to the skull | Sidestep the charge, then shoot its back |

**Wave 10 boss: "The Major".** His own model (owner), **assembled from parts** so no two fights look alike (owner: variety; rolled from the server seed): coat **field grey / khaki / black**; weapon arm **iron club / fused trench-spade blade / long cleaver blade**; head **officer's cap / steel helmet / gas mask half torn away to the skull**; on his back **the torn standard / rifles and bayonets stuck in him / coils of barbed wire**. The base: a hunched ~3.7 m giant in a rotting officer's greatcoat and cap, a
gas mask with burning eyes, the ribcage torn open over a glowing ember, a right arm swollen into a club of iron and barbed
wire, a long thin left arm carrying a lantern (the only light out there), a tattered standard on his back. He climbs out of
the central crater. He slams the ground and calls up Shamblers. Beat him to unlock the field telephone
(which also needs power).

## The horde director: how they come (owner ✅)

Spread-out spawns get picked apart one by one; a mass overwhelms. So the dead come in two ways:

- **Surges (~70 % of a wave):** clumps of **15–30** (round 3; were 5–10) climb out of the mud **together** at one spawn cluster — a crater
  group, the forest edge, a tunnel mouth, the north trench — **25–40 m** out, and arrive as a mass. A wave is **3–5
  surges, 15–25 s apart, each from a different direction**.
- **Loners (~30 %):** single zombies from **every** direction, **15–30 m** out, trickling in between the surges, so you
  always feel surrounded.
- **Pressure:** each surge aims at the weakest point — an exposed player first (see no-man's-land), then a player on
  their own, then whoever has been quiet longest.

### Wave rules (owner ✅)

- **Size:** zombies per wave ≈ `3 × (10 + 8 × wave) × (0.6 + 0.2 × players)` (round 3: 3x the zombies at about a third of
  the health), e.g. solo: 43 on wave 1, 120 on wave 5, 219 on wave 10; four players: 76, 210, 378.
- **Alive cap: 150 solo, +25 per extra player, at most 200** (round 3; was 75–100) (the rest wait their turn). Performance is not the limit:
  the M4 Air holds 60 fps with 250 alive (owner's stress test); the cap is about the map not turning into soup.
- **Speed by wave:** every zombie except sprinters gets +7.5 % speed a wave (capped at +75 %, The Major +40 %), so
  shamblers shuffle early and jog late. Sprinters hold their speed to wave 3, then ramp so that from wave 8 they run
  9.0–9.6 m/s — faster than a player sprinting with the knife (8.45 m/s).
- **Health** stays flat for the small ones (round 3: a pistol headshot always kills a Shambler or Sprinter; waves get
  harder through numbers and speed). Health: Shambler 45, Sapper 45, Gasser 50, Lunger 40, Sprinter 35, Crawler 30,
  Brute 450, the Major 2600. Room setting **Zombie difficulty: Easy / Normal / Hard** scales health, speed and the cap.
- **When a wave ends:** everything has spawned, **every big one is dead (Brutes, the Major — they must be killed)**, and
  at most a handful of small fry is left (15 % of the wave, 2–5: Shamblers, Crawlers, Sprinters, Lungers). Those keep
  hunting into the break and the next wave, so nobody has to hunt the last straggler.
- **Break: 30 s** with a countdown; all standing players holding **F** skips it.
- **Stragglers:** a zombie that can't reach anyone, is over 55 m from everyone, or hasn't gained ground for 25 s is
  quietly respawned nearer.

## Barricades (how they get in)

Zombies can't climb the trench walls, just like players. They come in through **breaches**: gaps in the parapet and on
the dugout roofs, covered with **5 planks + sandbags**. A zombie at a breach tears off a plank every 1.5 s; with all
planks gone it climbs down into the trench. Hold **E** near a breach to put planks back (+10 each). Breaches are spread
along the Home Trench and the front line, so the team has to split up or move around.

Every opened area also has its open ends (gates you bought, wire lanes you cut), so zombies flood in from there too.
Holding a spot is never fully safe.

## Weapons and gear

- The same guns as TDM with the same CS-based feel. Wall-buys are fixed per spot (see the map table). The
  Quartermaster's crate can give any gun, including the Longbow.
- **Grenades (owner, round 7):** your loadout's grenade picks don't apply. **Frags and molotovs only** (no flashbangs, no
  smoke: useless against a horde). You spawn with **one molotov**, and carry **at most 2 grenades** in all (Left 4 Dead
  carries one throwable, CoD Zombies 4 lethals; ours hit far harder, so 2). More come from **ammo airdrops** (each one
  also gives a frag or a molotov, when airdrops are built). Against zombies only: frags reach **10 m** (TDM 6), and fire
  does a flat **80 dps** to every zombie in it, so a Sprinter running straight through dies about halfway across.
- **Flares (owner ✅: a grenade type on the grenade slots, same throw / cook / arc system):** thrown like a grenade, they
  land and burn for 20 s, lighting about 12 m around them in red. 2 per player per wave. This is how you see
  no-man's-land. They're also a TDM grenade pick (lighting Mudline is exactly what they were proposed for).
- **Gas mask** (from bodies): protects from gas attacks until you go down.
- Smoke doesn't hide you from zombies; it only blocks the view.
- Attachments: the loadout tablet still works, but only for guns you own.

## The HUD (already decided: "immersive")

HUD.md §2b already has a Zombies profile: no minimap, no kill feed, health hidden until you're hurt, a small wave number
top-left and points top-right, ammo only, a subtle hitmarker. Additions:
- Pop-up costs when you look at a buyable thing ("Hold E: KV-47 — 1200", "Hold E: search", "Hold E: cut the wire — 1000").
- The break countdown and who's ready ("2 / 3 ready — hold F").
- A gas warning (bell, "GAS!" and a green edge) and an "EXPOSED" hint the first time you go over the top.
- Teammates' names show through walls, so you can find each other in the dark. Downed teammates show a red marker with
  a timer.
- End screen: waves survived, kills, headshots, revives, points spent, "Most Valuable Soldier".

## Room settings for Zombies

| Setting | Options | Default |
|---|---|---|
| Mode | TDM / **Zombies** | TDM |
| Map | Mudline (the only zombies map for now) | Mudline |
| Goal | **Relief at wave 10** / Endless | Relief |
| Zombie difficulty | Easy / **Normal** / Hard | Normal |
| Max players | 1–8 | 4 |
| Bots as squadmates | Off / On (bots fill the squad) — **Z4** (owner ✅ later) | Off |

No time or kill limit, and no teams (everyone is on one squad). **Solo:** the first time you go down you get up on your
own (once a game), so playing alone works.

## Phases

See [TRD-006 §5](../trd/TRD-006-zombies.md#5-phases): **Z0** zombie models → **Z1** Survive (the core loop on a small
area, the horde director and wave rules) → **Z2** The whole line (wire, gas, the fallen) → **Z3** Power and the win →
**Z4** Extras (bot squadmates, endless polish). Z3 is now *The campaign* above (its build order).

## Owner decisions

**Round 1 (2026-12-13):**
1. Win at wave 10 + Endless option: ✅
2. Limited ammo in Zombies only: ✅
3. Generator / trench lamps: ✅
4. Zombie types (Shambler, Crawler, Gasser, Sapper, Brute, The Major): ✅
5. Rations (perks): ❌ cut entirely
6. Quartermaster's crate + Armourer's bench: ✅
7. Flares: ✅, as a grenade type using the grenade slots and system
8. Share points: ❌ cut (owner 2026-12-15): gun dropping / throwing replaces it
9. Bot squadmates: ✅ later (Z4)
10. Names "The Line Holds" / "The Major": working names, not yet confirmed

**Round 2 (2026-12-13, after the test mode):**
11. Play area: physical locks (gates, doors, **wire over the top**) + no-man's-land exposure + loot only in trenches: ✅
12. **Gas attacks** in no-man's-land, gas masks as loot: ✅
13. **Searchable fallen soldiers** as the trench loot: ✅
14. Horde in **surges (clumps) + loners**: ✅
15. Alive cap **75–100** (owner: "maybe higher like 75–100"): 75 solo, +8 per player, max 100
16. **30 s breaks** (+ ready-up to skip)
17. **Big zombies must die** for a wave to end: ✅
18. Unlock order: ✅

**Round 3 (2026-12-14, after playing Z1):**
19. Gates leaked (the comm trenches all join the front line): a **gate at both ends** of each comm trench (750 in,
    1000 out to the front line); the ways over the top are wired shut now (cut, 1000); sandbag walls on the saps,
    barricades on the tunnel and the cross tunnel (1000), the bunker door (1250). Each buy opens one area.
20. Zombie health cut about 3x and headshots ×4: one pistol headshot kills a Shambler or Sprinter, body shots take a few.
21. About 3x the zombies per wave; the alive cap doubles to **150–200** (not 3x: over 250 clutters the map).
22. Kill points cut about 3x so income per wave stays about the same.

**Round 4 (2026-12-14, after playing round 3).** The problem: fighting from the surface was easier than from the
trenches (long sightlines, room to kite), and the trench walls hid the horde.
23. Heads only come off on about 1 in 8 headshot kills: most fall with the head on, so you're never sure they're dead.
24. **Barbed wire along every trench lip** (Zombies only): players can't get over it, zombies climb through. From the
    surface the only ways back down are the exits you've cut, so nobody drops in behind a barricade.
25. **Shelling** during waves, fair: shells fall among the dead now and then, and on anyone who stays up top (after 5 s
    the first lands ~13 m off, each next one closer). Each one rushes in for 1.6 s first; none lands within 7.5 m of a
    trench lip.
26. **Deep mud** on the outer flanks only (past 17 m from the centre line): no sprint, a bit over half speed, a warning on
    the HUD, and you sink in a little. The middle of no-man's-land stays firm.
27. **Thicker ground fog**, thickest with your eyes above ground (about 30 m in a trench, 20 m up top).
28. **Fire steps + breaches** (pulled forward from Z2): fire steps along the Home Trench's front wall; the dead only come
    into a trench at breaches (4 in the Home Trench, 6 on the front line), boarded with 5 planks they tear off. Hold E
    below one to nail planks back (+10 each, 20 paid a wave).
29. A wave doesn't end while any zombie is within 12 m of a standing player: you're still fighting it (owner).
30. Barricades are a plank fence on posts in a gap in the wire; a red rag marks an open one, and the HUD marks damaged
    ones near you. Wall-buys are the guns themselves on pegs, bigger than in the hand so they read.

**Round 5 (2026-12-14):**
31. Solo players get 1.5x points and two extra spare magazines per gun.
32. Against zombies SMGs do 0.7x damage and shotguns 1.6x; shotgun pellets go on through up to 4 zombies (each one after
    the first takes 25 % less), so a shot chews through a crowd.
33. Head pops on about 35 % of headshot kills and always burst into blocks; other deaths only burst 8 % of the time and
    otherwise just tumble (the "is it dead?" doubt).

**Round 6 (2026-12-14):**
34. No loadouts in Zombies: the game hands out its own guns, all set up the same (a flashlight on every gun, a vertical
    grip and the Holo Hood sight where they fit). The LOADOUT page is hidden in a Zombies game.
35. The east comm trench sells the Auto-12 (1500) instead of the Sparrow sniper (useless against a horde).

**Round 7 (2026-12-15), after a 5-player playtest** (1 regular FPS player, 4 casual, 3 had never played an FPS; wave 4
reached consistently; "a ton of fun"; the problem was ammo and points):
36. **Points on every hit, by damage**: 1 point per 3 HP taken off (overkill doesn't count) + 20 for the kill, so a
    body-shot kill pays the same as a headshot kill (a Shambler is 35 either way). Knife kills still pay 45.
37. **Pistols never run dry** in Zombies (endless spare ammo, ∞ on the HUD): the fallback when you're out of ammo and
    points. You can't buy pistol ammo.
38. **About double the spare ammo** for other guns (7 magazines, was 4): 3x the zombies means more flicking between
    targets, more misses and more panic spraying.
39. **Throw your gun (G)** instead of sharing points. It flies; if it reaches a teammate it goes straight into their
    hands (aim at the one you want in a crowd; no "give" button to hit by mistake while reviving). Otherwise it lands
    and floats there turning, like a dropped item: walk over it with empty hands, or E to swap for your gun (yours is
    left where it lay). Ammo goes with the gun. Only the main gun; guns on the ground last 5 minutes.
40. **Ammo crates on the front line**, one beside each comm trench's mouth: fills the gun in your hands. One free refill
    per player per wave (any crate), then the gun's ammo price.
41. **Shelling**: more often (among the dead every 3.5 to 7 s, up to 3 at once), a longer whistle (2.2 s), and every
    shell is seen arcing in as a big glowing round with a trail. The far-off front keeps flashing on the horizon during a
    wave, with low distant booms and now and then a far shell you can watch fall.
42. **Airdrops: built 2026-12-15** (one a wave from wave 2, 20–60 s in; a ~35 s plane pass; the crate falls 9 s under a red-flare parachute onto the surface 15–35 m from a player and stays 45 s; first to press E gets full ammo + a frag or molotov; `AIRDROP` in layout.ts). Original note: A plane roars over, a contrail overhead, and a crate under a flare-lit
    parachute drifts down somewhere on the surface: a limited-time Max Ammo for whoever reaches it. How it goes away
    is open (the guns shell it after a while, or the dead tear it apart).
    Owner, round 7: it also gives a **frag or a molotov** (up to the 2-grenade limit; `zGiveNade` on the server is ready for it).

**Round 8 (2026-12-15), solo to wave 6:**
43. **Wall guns are bought by looking at them**: the gun outlines when your aim is on it (within about 3 m, from in
    front), and only then does E buy it. Standing near one no longer buys it by accident. Gates, crates and guns on the
    ground still work by standing close. (`WALL_BUY_AIM`, `aimedWallBuy` in layout.ts, same test on server and client.)
44. A gun you buy, catch or pick up goes **straight into your hands**; throw the one you hold and you're on the pistol.
    No "loadout updated" toast in Zombies.
45. The **Buzz-5 moved** off the trench wall by a barricade into the **command dugout**, on a solid free-standing
    rack planted in the floor in front of the map table, facing the door (on the back wall it was hard to see behind
    the table's chest and lamp). Every wall gun now hangs on a **timber rack** (backboard, uprights, rails, hooks)
    instead of two pegs.
46. The dugouts' team-colour cloth is gone (it hung at eye height in the doorway, then still blocked the view on the
    door beam). TDM too.

**Round 9 (2026-12-15):**
47. **The front line is wider and less zig-zag** (owner: the bays were the real problem): each bay is 3 m wide
    (widened backwards, so the fire steps, barricades and exits stay on the lip) and neighbouring bays step back and
    forth by only 1 m, so they join directly (no dog-legs). Everything else (comm trenches, saps, nests, tunnels) stays
    as it was (a first try widened all of them; reverted). The surface still only gets in through a cut exit or a
    barricade (`scripts/zombie-areas.ts` matches the old map). Duckboards down the bays; kit against the back walls.
48. Tidied: sandbags no longer hang over open trench (comm roof ends, the sap openings, slivers by the parapet gaps,
    dugout roofs), two craters under the cross tunnel's stairwell sandbags removed (`scripts/map-audit.ts`).
49. The ammo count no longer disappears on your last magazine.

**Round 10 (2026-12-15): campaign part 1 built** (owner: "still unsure about the exit gates"; built to judge in a playtest):
50. **Hold to buy:** hold E ≈ 0.5 s (a bar fills) for wall guns, ammo, gates, crate refills and exit gates; a tap still
    picks up guns and grabs airdrops. One action per press (let go of E before the next).
51. **The fortress front line:** its lip barricades are gone; one barricade at each end (x −25.5 and x 25). A second
    wire belt runs 1.8 m out in front of the parapet (players can't cross it), with gaps at the exits, the bridges and
    the corner barricades.
52. **Exit gates** (the 4 exits on each front line and the MG nests): 1,000 to cut the wire and set the gate (it starts
    open); then hold E to close / open it for free. Closed, the dead tear its 5 strands like planks (a Brute flattens it)
    and you repair it the same way; torn down or open, they walk in. A red "GATE OPEN" marker shows open gates. It won't
    close on someone standing in it.
53. **Airdrops:** land 12–25 m out from the front line near an exit (open ones first), never in the deep mud; stay the
    whole wave with a "SUPPLIES 32 m" marker; a shell blows them up when the wave ends. Grabbing one is a Max Ammo for
    the whole squad: full spare ammo and grenades up to 2 frags + 2 molotovs (the new carry limit, per type).
54. **"YOU'RE IN THE OPEN"** warning while you're above ground during a wave: stay up there and the artillery finds you.
55. Found while testing: the dead could never step down from a fire step to the trench floor (the nav had no link), so
    the old front-line barricades only ever led onto the step. Fixed with step links in the Zombies nav.

**Round 11 (2026-12-16), after playing part 1:**
56. **Exit gates can't be broken**, and a **tap of E** opens / closes them (buying one is still a hold). Hold E to open,
    close and repair on the same gate didn't work under pressure.
57. **Two exits per front line**, the middle ones (x −9 and 8). The outer ones (into the deep mud, next to the corner
    barricades) and the MG nests' ways out stay wired shut. Airdrops land near the two.
58. Exits stand out: tall pale posts, a board with an arrow, a small lamp. The open / shut markers are icons.
59. The in-the-open and deep-mud warnings are alert cards (icon in a ring, small-caps title, one line; red for the
    artillery, muted amber for the mud).
60. Nothing floating: the parapet has a gap at each corner barricade (it ran through the planks), the wire belt skips
    the craters, and wire coils stop at solid ground at the trench corners (`groundHeight`, `wireOnGround`).
61. **The dead never appear underground:** spawns only where there's open sky; a Sapper chasing someone in a tunnel
    comes up at the nearest open spot.
62. **The generator** sits in the side room by the bunker's door (was planned for the front line), solid, with a caged
    work lamp that's always on. Its marker and the hold-to-start come with part 2 (the Crossing).

63. A set exit gate opens / closes from up to 4 m away (it swings back into the trench, and stepping close enough to
    close it used to put you in the gateway).

Owner, 2026-12-16 (after playing part 1 again):

64. **One door on each way to the bunker.** The cross tunnel's own barricades are gone: the saps' sandbags open the
    sap, the cross tunnel and the far sap; the tunnel barricade opens the middle tunnel. Both end at the bunker's door.
65. **The dead only come in at a barricade.** Two leaks closed: the no-man's-land wire belt ran over both saps (the dead
    walked on top of it and dropped in), and the bunker's collapsed roof was an open way down (now covered with
    timber and sandbags; the finale opens it). `npx tsx scripts/zombie-entries.ts` lists every way down that skips a
    barricade, by the horde's own rules (it should say 0).
66. **The bunker door is iron and the generator opens it.** Not for sale any more. The generator is dead until wave 5 is
    over, then it's ready: a blinking amber light on its panel, a notice, and a bolt marker with its distance on screen
    from anywhere. Hold E 3 s at it: the bunker's lights come on and the iron door rolls up into the roof. A cable runs
    along the floor from the generator to the door. The north iron door stays shut until the Crossing's north half.
    (Starting it doesn't end the break yet: that comes with the gas push, when there's a reason to move.)
67. **White chalk arrows** on the tunnel walls point the way to the bunker door: down the middle tunnel, and along both
    halves of the cross tunnel towards the middle. Hand drawn, unlit so they read in the dark.
68. **Prompts say how much they matter, at a glance.** Opening an area, setting an exit, repairing a barricade, starting
    the generator, buying a gun, picking someone up: a card with a coloured tag over the line (NEW AREA, WAY OUT,
    BARRICADE, GENERATOR, WEAPON, TEAMMATE DOWN). Ammo, the crate, picking up a gun, opening / closing a set gate:
    plain, smaller, with a quiet italic line under it (Ammo refill, Ammo crate, Exit gate).
69. The generator and the airdrop look like what they are (still low poly): the generator an olive engine on a skid
    with a radiator, a strapped fuel tank, gauges and a spoked flywheel (it turns when running), an exhaust, a shaded
    work lamp; the airdrop a battened, strapped crate on a pallet under a two-tone parachute with its rigging lines, a
    red flare on top, the canopy left crumpled beside it once it's down.

Owner, 2026-12-16 (the break and the surface):

70. **The barrage ends every wave.** The moment a wave is cleared, everyone gets a red alert card: "BARRAGE INCOMING.
    Get back in the trenches. Anyone up top in 8 is dead", counting down. The exit gates stay open for those 8 s. Then
    it lands: shells all over no-man's-land (for show), and, scripted, **anyone still above ground dies on the spot**
    (no running from it: it isn't the shells that kill, it's being up there when it lands). Every zombie on the
    surface dies with them, the airdrop goes (this replaces the single shell that took it), and **every exit gate
    slams shut** (one with someone standing in it shuts as soon as they step out).
    Owner, later the same day: the shells **land on the dead up top** too (one on each bunch of them, one after another
    as it hits, alongside the random fire), and **the break starts once the barrage is over**: its clock (and ready-up)
    waits through the warning, and the break panel stays hidden while the barrage card is up.
    After playing it: **a wave ends only when no zombie in the trenches is still getting anywhere** (stuck ones, with no
    way to anyone or no ground gained for 8 s, don't count; the barrage quietly clears those that are out of sight).
    Up top it's unchanged: a handful may be left for the shells. "Up top" now takes in the craters (above −1.05: the
    barrage used to miss the dead standing in a crater, and spare a player in one). While the warning runs, the dead
    can't get in: the barricades and the open exits are shut to them (you can still come back down), and nobody
    tears planks.
76. Owner, 2026-12-16: **chalk arrows are sparse**, one where each tunnel starts (the middle tunnel where you come down,
    each end of the cross tunnel, just out of the north door) and one on the tunnel floor pointing into the generator's
    room. **Looking at the generator outlines it** and says how it is: broken ("Hold out until wave 5 is over"), ready
    ("Get up close and hold E to start it"), running. **The supply plane is sent right at the start of a wave** (it
    takes ~17 s to get there). **The wave ends with the barrage:** its points come when it lands, and the "wave
    cleared" horn sounds a moment after (the barrage drowned it out).
77. Owner, 2026-12-16 (another round):
    - **Slot 1 is empty until you get a gun:** 1 does nothing, you start on the pistol (2), the knife is on 3.
    - **Repairing a barricade needs it on your screen** (within ~55° of where you look; you can still be shooting).
    - **The barrage brings decoys:** as the warning starts, three hordes of eight climb out in the middle of
      no-man's-land, well away from the trenches, for the shells to land on.
    - **Waiting on the generator with no way to it open** (the tunnel barricade or a sap's sandbags), a lone zombie
      turns up every 7 s or so (at most 3 about), so there are points to earn the way with. No more stuck games.
    - **Once the south is sealed** its barricade and exit markers go.
    - **Poison gas looks like the smoke grenade:** big voxel cubes, poison green. The Crossing's front is a bank of
      them across the map, rolling over as it comes on, the haze behind; a Gasser's cloud is a puff of them (the
      burst of small cubes is gone).
    - Map: the left corner barricade moved onto solid ground (x −24.4; its end hung over the sap), the loose shovel
      is a shovel in a dirt pile, the pickaxe is gone, the crate that made a step on the east of the front line is
      against the back wall.
78. After playing it: the barrage now really kills everything up top (a bug stopped all but its first aimed shell; and
    the dead still climbing out of the mud up there count as up top); the decoy hordes come up in the middle of
    no-man's-land (2 to 8 m from the centre line), too far to reach the trench before it lands. The gas glows, all of
    it alike (the cubes only showed under a flashlight next to a glowing haze). A Gasser's cloud always comes (it
    hung on the sounds having loaded) and is see-through. The west corner's ground is widened (a metre of the next
    bay's fire step filled in) and its barricade centred on it (x −24.5), like the east one.
79. Owner, 2026-12-16 (6-8 player sessions): **everyone's points on the Tab board** (POINTS first, sorted by it).
    **The barrage goes by the ground under you, not your height** (upTopAt): jumping in a trench is safe, crouching
    on the surface or in a crater isn't. **Your own frag or fire puts you down like any other hurt** and never
    finishes you while you're down (it used to kill outright: downed players lying in their own fire vanished).
    **Downed teammates get a red skull marker** with their name and distance. **A budget on positional sounds**
    (zombie footsteps capped at 6 per half second; past ~48 live sounds the minor ones are skipped, past 90 all
    positional ones) against the audio cutting out.
80. Owner, 2026-12-16, **the north (campaign part 3)**: the ways on to the bunker (the tunnel barricade, both saps'
    sandbags) cost **2,000**. The north's doors: off the north front line into each comm trench, **dearer each time
    one is opened: 1,500 → 2,500 → 4,000**; on into the north spawn trench **6,000** (the last unlock). The two north
    exits stay 1,500, the ammo crate stays cheap. When the south is sealed **the crate moves to the north front line**
    and everyone gets a free refill from it again. **Mounted machine guns**, one at the back of each north comm trench
    behind a low sandbag wall, aimed up it at the front line: broken until repaired (hold E 1.5 s, **750**, from wave 6
    or once the south is sealed), a tap of E gets you on and off (you can't move; you look round 40° either side). 600
    rounds a minute, 50 damage (×2 on the head), through up to 2 of the dead, endless ammo; **45 rounds in a row (4.5 s)
    and it locks up too hot** until it has cooled right down (~2 s); a segmented HEAT bar shows it. Repaired once, they
    stay working. Turned round at the gun (looking back at the spawn trench door behind it), E is for the door. On the
    north side, guns nobody's on get an "MG" / "MG BROKEN" marker within 35 m. **The flamethrower is parked**: the
    finale's boss fight, or a different weapon (not decided).
81. Owner, 2026-12-16: **the Twins in Zombies**, the late-game secondary upgrade: a wall-buy on the bunker's north wall
    beside the iron door (everyone passes it in the Crossing; out of reach until the generator opens the bunker),
    **2,500**. **Endless ammo** like every pistol ("let's see"). Against the dead they do 0.56 of their damage (about
    17 a body shot up close): one body shot more than before on every small zombie, still a one-shot headshot on all
    of them up close (about 67; with range falloff that stops past ~17 m on a Shambler).
82. Owner, 2026-12-17, after playing the north: **the machine guns move to the north front line, and after the
    Crossing the dead come only from the south.** In the comm trenches one missed zombie was death, and with the rear
    open the dead came from behind too (fine in a team, bad solo).
    - **Three guns on the front line's fire steps** (bays between the exits; clear of the bridges and the dead trees out
      front), pointing out over the parapet at no-man's-land. The swing is wider: **62° either side** (was 40°).
      Repair, heat and damage unchanged. (Where they stand and what they look like: decision 85.)
    - **Spawns after the south is sealed:** only out of the north half of no-man's-land in front of the wire (z −17 to
      11) and out of the gas wall; **Gassers always walk out of the gas** (the cloud made them; they still start at
      wave 6). Spawn distances become a preference there (from the north spawn trench everything is over 40 m away).
    - **The ground behind the north front line is shut off:** a sandbag-and-wire wall at each end of the line (out past
      the map's edge) and a knife rest across each of the four bridges over it (the dead walked over them; the lip wire
      only stops players). Anything still up there when the south is sealed dies with the south. The north spawn
      trench's four barricades are gone (nothing can reach them now): the dead get in only at the north front line's
      two corners and any cut exits, and then up the comm trenches.
    - **Bullets go through the map's barbed wire in Zombies** (found here: every round from the new guns stopped in the
      belt 5 m out; from the fire steps nobody could hit past it either). It still stops players and the horde's paths.
      TDM is unchanged.
83. Owner, 2026-12-17 ("found out the hard way", then corrected the first fix): **the exit gates aren't locked while the
    barrage comes.** The "no opening an exit between waves" rule used to start at the whistle, so a gate shut then left
    whoever was up top no way back in. Now the gates stay as they were and work as in a wave until the shells land:
    open one to get back in, shut one behind you. Nothing forces them open (that would let the dead in), and the dead
    up top can't use an open one meanwhile. They shut when it lands, with everyone still up top dead.
84. Owner, 2026-12-17: **the barrage's dead and the Sappers.**
    - The hordes that climb out in no-man's-land for the barrage do it **once, then hold their ground**, twitching,
      until the shells come (they used to be pulled out and climb out again and again, because the way in is shut while
      it comes and they looked stuck). Any zombie standing still twitches about twice as often.
    - **No Sappers on Mudline** (too much for solo). Kept for a later Zombies map.
85. Owner, 2026-12-17, **polishing the machine guns** ("all kinds of attention to detail"): higher, planted, a clear
    view, the torch from the middle.
    - **Where:** x −13, −2.35 (on the tunnel landing's edge, clear of the next bridge's knife rest) and 12.7. The
      gunner stands on a **timber firing stand** (corner posts, plank facing, a duckboard deck) 0.7 m up the fire step,
      eyes 1.12 m over the ground, above the fallen trunks and the wire out front, with an **ammo crate to step up**.
      Get on from the stand or the trench floor behind it (reach 1.8 m). Facing the gun, E is the gun, not the ammo
      crate behind you.
    - **The emplacement:** the tripod's three feet on foot plates on one level sandbag top (the parapet, and a **sandbag
      nest** filling the fire step's front edge up to it), low **cheek walls** of bags either side, a course under the
      barrel, a spare ammo box and the jacket's water can on the bags. The wire's coils are cut away 4.2 m wide in front
      of each gun (the lip wire's collider stays: nobody climbs out there). Each gun sees 83 to 87% of no-man's-land in
      its swing at chest height; the rest is standing dead trees and the farmhouse ruin (`scripts/zombie-mg-view.ts`).
    - **Firing:** each round kicks, flashes (a small star with crossed blades, not a flat square), feeds the belt a link
      and throws a **brass case** out of the right side to rattle down on the bags; the jacket glows and **steams** when
      hot. Everyone sees it, not only the gunner.
    - **Your torch** on a gun shines from just over your eyes straight along it (it came from the hidden rifle's rail,
      from the side); others see a gunner's torch the same way. A gunner's own weapon is put away in third person and
      their hands are on the spade grips.
    - **First person on a gun** (owner asked the same day): your own arms come up from the bottom corners, both fists on
      the spade grips (a set of arms on the world camera, 0.55 of the character's size; at 0.75 they hid the gun's back).
86. Owner, 2026-12-17: **the Crossing's wave is a breather** ("too hard": a horde of sprinters followed you through the
    bunker and flanked you in an area you didn't know yet).
    - When the south door seals, **every zombie dies**, wherever it is (until then they all came from the south, so
      the ones chasing you through the bunker go too; decision 74 only took the ones south of the door).
    - Then **30 s with no new dead** (no surges, no loners, none climbing out near someone in the open). If the door
      seals before the wave has started, the break lasts at least those 30 s.
    - The wave itself (normally wave 6) is **three quarters the size of the wave before it**, planned fresh in the
      north once the lull is over, so the Gassers meet you in a quiet wave. (`scripts/zombie-seal-lull-test.ts`)
    - **After wave 5 the horde barely grows** (owner: the tougher kinds that come in later make up the difference;
      adding numbers on top was unfair). The count grows by 2 a wave instead of 8 (before the x3 and the per-player
      scaling). Solo: wave 5 120, wave 7 130, wave 10 144, wave 20 192 (was 216 at wave 10, 408 at wave 20).
87. Owner, 2026-12-17: **the dead hurt you in chunks** ("a tonne of zombies catch a player off guard, it's almost an
    insta death"; like Minecraft's damage cap). Once a swipe, a Brute's ram or the Major's slam lands, for **0.75 s**
    more of them only deal what they have over the biggest hit so far: five Shamblers at once count as one, a Brute
    arriving mid-window adds only its difference. Gas, the Crossing and shells aren't melee and always count. Surrounded
    with 100 hp you now last about 2 s (5 Shamblers: 0.6 s before; 12: 0.3 s), time for a shotgun shot or two.
    (`ZOMBIE_HIT_WINDOW` in MatchRoom.ts; `scripts/zombie-hit-window-test.ts`)
88. Owner, 2026-12-17: **the finale, built** (the plan above, "The finale"; the flamethrower left out, the boss-fight
    weapon is still open). Numbers to tune after a playtest are in `FINALE` (shared layout.ts) and `HELI` (ZombieTest.ts).
    - **Wave 10 over** (the barrage lands): the **second generator** is ready, in the north spawn trench right by the
      command dugout's door, under a work lamp on a timber gallows (the first one's model, its panel facing the dugout).
      The break waits for it. Hold E **5 s**; its cable runs along the floor into the dugout.
    - It powers the **field telephone** on the dugout's map table: a walnut case with its lid open (an instruction
      card inside), twin brass bells, a magneto crank, the handset on its cradle, a lamp (dark, then blinking amber,
      then green). Hold E **5 s** to crank it (the crank turns while you do): it rings, **sirens** wail over the front,
      the gas over the south **rolls back and clears**, the shelling stops, every zombie left goes, and the **collapse
      in the bunker's roof opens** onto the crater (the north exits also open and shut freely from now on).
    - **45 s of quiet** ("EXTRACTION IN 45 / Get up top by the crater"), then **the Major** climbs out of the central
      crater and **200 of the dead** come out of no-man's-land (both halves now), 5 a second up to the alive cap, then a
      steady trickle. Everyone dead comes back for it.
    - **The helicopter** comes 30 s in, high from the north: a modern utility helicopter (its own design: olive, a
      tinted canopy with two pilots, open cabin doors with a red-lit inside, skids, four blades and a blur disc, nav
      lights and red beacons, a door gunner in the right door). It circles the Major 17 m out and 15 m up, its
      **searchlight** on him (a shaft through the air and a pool of light round him). The **door gun** fires in bursts
      (3.5 s on, about 5 off, 9 rounds a second) at the dead 10–30 m from the nearest player, never the ones on you,
      never the Major; some rounds kick up the mud beside them. No points for its kills.
    - **The Major dead:** it lands just north of the crater (x 0, z −12.5), throwing the mud about as it comes down.
      When everyone standing is within 5 m of it (the downed are carried): **EXTRACTED**, with the waves, the kills, the
      time and everyone's points. A new game after 20 s.
    - Dev: `zfinale` skips to the finale (everyone to the north spawn trench, wave 10 over); `zfinale heli` puts
      everyone at the landing spot. `scripts/zombie-finale-test.ts` plays it through.
90. Owner, 2026-12-17: **stims** (a revive you carry; `STIMS` in shared layout.ts).
    - **Down, hold E 1 s** to use one: back up with **half your health** and the same few seconds' safety as being
      picked up. Only for yourself; a teammate is still picked up by hand. Someone down with a stim left isn't out yet
      (the line hasn't fallen).
    - **Carry 2 at most.** One each, **free, once a game**, from the **medical supplies** (a field medical chest, lid
      open, a red cross, a rack of injectors) on the bunker floor **under the Twins**. One more for **whoever grabs an
      airdrop** (a second chance if they go down getting back: going up for the team shouldn't feel like a sacrifice).
      **No refills** (owner: people would stock up, and one player could carry the whole team).
    - Solo's one free self-revive stays as it was (the **emergency stim**: decided when you go down alone, so nobody in a
      group game gets it).
    - **The Twins are free** now: with the stims under them, the reward for getting through wave V (a tap of E).
    - The HUD: STIM pips under your points; down, "Hold to use a stim · n left" with a bar. (`scripts/zombie-stim-test.ts`)
89. Owner, 2026-12-17: **exit gates go in shut**, and **can be set during the break**. Cutting the wire and setting a
    gate (1,000) leaves it closed; a tap of E opens it. Between waves you can still set one (it goes in shut), you just
    can't open it till the wave starts (decision 71); while the barrage is coming they work as before.
    (`scripts/zombie-part1-test.ts`, `scripts/zombie-barrage-gate-test.ts`)
91. Owner, 2026-12-18, after playing the whole campaign through (about 22 minutes: "perfect for the office break"):
    - **No Major in wave 10** (the finale's Major is the boss). He still comes every 10th wave after that, if a game
      ever gets there.
    - **The finale's Major has 2× his health** (5,200; 4-5 shotgun blasts killed him; 4× was tried first), `FINALE.majorHp`,
      and **headshots on the Major count only 2×** (4× on the others), any gun, the machine guns too (`ZOMBIE_HEADSHOT_CAP`).
    - **The finale's dead are far fewer and mostly the basic kinds:** 90 of them (was 200), 2.5 a second then 0.6, at
      most 45 alive solo (+15 a player); Shamblers 10 : crawlers 5 : Lungers 0.6 : Sprinters 0.5 : Gassers 0.5 :
      Brutes 0.25 (`FIN_MIX`).
    - **Extraction doesn't keep you waiting:** it always ended the moment everyone standing was at the landed
      helicopter; the wait was the helicopter flying in from 95 m out, because the Major died before it had come. Now
      if he dies first it comes from 45 m and lands faster: down about 5 s after he dies.
    - **Zombies shot at a barricade fall back, off it,** and sink into the mud after about 1 s (gone by 2.5 s), so they
      don't lie across the planks in your view.
    - **Cheat `/finale`** (host, cheats on): straight to the finale (everyone in the north spawn trench, wave 10 over,
      start the second generator); **`/finale boss`**: past the telephone, everyone up by the crater, the Major in 5 s.
      (`scripts/zombie-finale-boss-test.ts`)
92. Owner, 2026-12-18: **the finale Major makes an entrance** (he just popped in), and **the horde is quieter**.
    - **The stir (5 s):** the ground shakes (camera shake, more the closer you are), an ember glow comes up out of the
      crater, mud sprays up from it, and a cue from right there that carries across the map (a swelling rumble, thuds
      from below, a hollow groan) so everyone looks. "The ground is shaking by the crater".
    - **He climbs out (4.5 s)** in three heaves, clawing at the mud, a jolt and a spray of mud with each. He can't be
      hurt until he's out.
    - **Then he screams (3.2 s)**, standing there (he can be shot now): a scripted scream of its own, not one of the
      horde's voices (his drone, a growl and a runner's torn scream slowed right down, stacked, with a sub drop and
      long reverb), a flash of the glow, mud bursting all round him, a big shake. "The Major".
    - **The horde comes 12 s after that** (was 2 s after he appeared): about 25 s of just him. The helicopter now
      comes 40 s into the fight (was 30), so it's still about 27 s after he's up. `FINALE.entrance`, 'zmajor'.
    - **Zombie voices about 40% quieter** (the murmur and breathing too), all but the Major's, who's as loud as before.
93. Owner, 2026-12-18, more from the playthrough:
    - **The second generator stands in the command dugout** with the telephone (west end, beside the map table), its
      panel facing out of the doorway; it stood side-on out in the trench before. Its lamp hangs from the dugout roof
      and its cable runs along the back wall to the table. (The ammo crate there moved next to the table.)
    - **The work lamps are finished** (both generators, and the exits'): a hook, cap and enamel shade with a rolled
      rim, the bulb in a cage of six bars on two rings. The exits' lamp hangs off an iron bracket on the post (it used to
      float over it).
    - **No timber strip across the top of the dugout doorways** (all of them, both sides).
    - **The helicopter's body has some shape:** the cabin tapers into the tail boom, fuel sponsons, door frames, seams,
      stencils, a rescue hoist, grab handles, belly details.
    - **The bunker's north door shuts behind the squad** once the south is sealed and everyone is out of the bunker on
      the north side (nothing follows them through it, nobody wanders back). The telephone opens it again, the way to
      the collapse.
    - **The quiet cuts to 3, 2, 1 once everyone is up top** (out of the bunker and the trenches): no waiting out 45 s
      by the crater. (`FIN_ALL_UP`, `scripts/zombie-finale-test.ts`)
    - **The key moments get a title on everyone's screen, like a wave's:** START THE GENERATOR (it opens the bunker
      doors) once wave 5 and its barrage are over, START THE GENERATOR (it powers the field telephone) once wave 10's
      are, CALL FOR EXTRACTION once it's running, then COMMS SENT, THE MAJOR and EXTRACTION as before.
94. Owner, 2026-12-18, after v1.4:
    - **Extraction has a cutscene** (about 9 s, then the end screen): the helicopter spools up, lifts off turning north,
      noses down and flies away climbing; the camera stands on the ground nearby looking up and follows it, the lens
      closing in as it goes. No HUD, no gun, nobody standing about while it plays; the dead stop chasing anyone aboard.
    - **The Major climbs out of the big crater east of the landing spot** (13, -11), in the mud, not out of the bunker's
      concrete roof.
    - **His slam ripples out through the ground** (`MAJOR_RIPPLE`), like a Minecraft slam: blocks of mud jump up and fall
      back in a ring going out 8 m/s to 11 m from where the club lands. Anyone on the ground in the ring as it passes
      takes 30 (jump it; it goes over a trench). He slams at someone keeping 3.5-10 m away (he stops, the club goes up,
      1 s later it lands), at most every 7 s; his blows up close ripple too, on the same clock.
    - **Air support no longer leaves the field empty:** the door gun thins the horde when it gets there (that's when
      it's needed), then 20 s on (or sooner if they're down to 40% of the cap) a steady churn keeps them coming, 1.6 a
      second up to 75% of the cap (`FIN_CHURN`). The door gun has never aimed at the Major or hurt him.
    - **The key moments' titles stay up three times as long** (7.8 s, not 2.6): they have a line under them to read.
      Waves' titles are as before.
95. Owner, 2026-12-18 ("the difficulty is good"):
    - **The Major no longer teleports:** the stuck-zombie recycler (one that can't reach anyone or hasn't gained ground
      is replaced by a fresh one nearer the players) skips him. It was swapping him for a new Major across the map, at
      his usual health.
    - **The bunker is no place to sit out the fight.** Once everyone standing is up top for the extraction, its north
      door and the collapse shut behind them for good. Until then, from the Major's fight on, the gas gets into it:
      anyone down there takes 12 a second (and the blur) and is told to get up top.
    - **No gas left on the field during the fight:** once the telephone clears it, it rolls back south at 6.5 m/s (was
      2.2), gone in about 6 s, before the Major can be out even when the quiet's cut to 3.
96. Owner, 2026-12-18: **the end of a game is a results tablet**, like TDM's: after the extraction cutscene (or a moment
    after the squad is overrun) the room goes to its results phase (20 s, the map vote, then a new game), the game
    hidden behind it and the main menu's slow orbit of the map instead. EXTRACTED / OVERRUN, the wave, the time, every
    zombie killed; awards (top scorer, most kills, lifesaver or headhunter); each player's points, kills, headshot
    kills, times downed, deaths and pick-ups; the game's and the squad's totals (`ZResults`, MatchMsg.zres).
    **The boss theme comes in a beat (0.6 s) after the Major's scream**, as he starts to move, straight into the riff
    (its build-up skipped: his entrance was that), and fades out over about 4 s when he dies.
97. Owner, 2026-12-18 ("the boss gets a little boring once the heli support arrives"): **the Major's second phase**
    (`MAJOR_P2`), for the second half of the same health (no extra). At half his health: down on a knee, the mace flung
    away (it lies where it lands), a machete drawn from his hip, up and roaring (3.2 s, can't be hurt); the music cuts
    out, the title THE MAJOR / HE'S DONE PLAYING, the horde holds off 5 s, then the theme comes back harder (150 BPM,
    the melody up an octave, the kick on every 8th) a beat after his roar. Then: 30% faster, attacks twice as often;
    each blow is a wide slash (55 in a 160° arc, 4.8 m) or, every other time, a three-cut combo (25 a cut, 0.45 s
    apart) after which he stands catching his breath for 2 s (the time to hit back); from 4-9 m he coils (0.6 s, the
    tell) and leaps, cutting down as he lands (50 within 3.4 m); the ripple slam stays, every 15 s. The finale's Major
    always starts with the mace (club). Every move has a wind-up you can read; the Zombie Lab's parade shows each one.
98. Owner, 2026-12-18: **the medical supplies are a field medical cabinet** on the bunker's north wall just right of
    the Twins, at their height (was a chest on the floor under them): pressed steel painted pale, the door swung open
    with a red cross inside and out, shelves of bandages and brown bottles, a clip rack of stims (yours is the one that
    goes), tins and a field dressing.
    **Lamps** (owner, 2026-12-18: the caged, dangling work lamps didn't fit the look): the generators and the exit posts
    have the map's own chunky lantern instead, standing on the generator's tank and on a plank cap on top of the post.
99. Owner, 2026-12-18: **the machine-gun nests, easy to get on** (you had to jump onto the fire step and then
    awkwardly again onto the gunner's stand: "no novice player is gonna be able to do that"): the gunner now stands on
    its stand (−0.5, where it always was) up a stair of ammo crates: −1.6, −1.2, −0.85, then the stand, every rise under
    the 0.45 m step-up, so you just walk up. The guns sit half a metre further forward than they did (the stand on the
    fire step's front half, the nest over the trench's edge), so the stair stops short of the duckboards down the
    trench's middle. (A metre of trench dug out behind each gun came first; not needed once they moved forward.) (A first go stood the gunner lower and lifted the camera instead: it
    looked wrong to everyone else and to spectators, so the gunner really stands at the gun now.) Tap E
    anywhere on the trench floor behind the gun (2.4 m from the seat) and you're on it; tap E again and you're back down
    on the floor behind it (`MG_POSTS.off`). Downed on it, you drop to the floor behind it, where you can be picked up.
100. Owner, 2026-12-18 (after a playthrough): **the north's guns and respawns.** The dead come back with the next wave
    in the side room off the tunnel just outside the bunker's north door (`NORTH_RESPAWN`, a lantern on the ammo box
    there), keeping the Twins; the cheap SMG (Buzz-5) hangs behind them on that room's far wall. On the north front
    line's back wall: the R4 Carbine, the BX Bullpup and the Breacher, and only that one shotgun (the Major's fight
    is at mid range: close in, his slams get you). A second ammo crate in the bunker by its south door, near the collapse
    (`BUNKER_CRATE`), chained shut until the telephone. Objective markers never leave the screen (pinned to its edge
    with an arrow). The barrage's card is big and clear and looks nothing like the in-the-open line, which is quiet
    and no longer reads as if the guns were after you; machine gunners don't count as in the open at all (no warning,
    no shells walked onto them, no dead climbing out round them). After wave X a trickle while the second generator
    and the telephone wait. When the barrage lands, every straggler below ground goes too (waves VIII to X felt like
    one long wave).
101. Owner, 2026-12-18: **the guns, reshuffled** (replaces the wall buys of decision 100 and the comm trenches' ones):
    waves I to V have only two, both on the south front line's back wall (out of the comm trenches and on to the front):
    the BX Bullpup and the Breacher. The north front line has the R4, the KV-47 and the Auto-12. No SMG buy anywhere.
    Rifles 1,500, shotguns 2,000. The BX hits the dead a touch softer than the KV-47 and the R4
    (`ZOMBIE_GUN_MUL_BY_ID.bx` 0.94: 30 a round against 32 and 36; TDM untouched).
102. Owner, 2026-12-18 (the machine guns unbalanced: the east one perfect, the middle one "almost OP", the west one too
    far back in its trench): **the front lines are symmetric about x = 0** (Mudline's `fireRow`, both lines, TDM too):
    the east half kept as it was, the west half its mirror (bays, exits −23 / −10, bridges ±4 / ±15, the corner
    barricade at x −25, the north flank). **Two guns**: the middle one is gone; the west one (−12.7) mirrors the east
    one (12.7), each in a forward bay beside its comm trench's mouth. The west crate spot moved to −9.8 (the east one's
    mirror) and the middle one to the forward middle bay's back wall; the wall guns sit at ±4.5 either side of the
    middle comm trench (BX / Breacher south, R4 / KV-47 north). Mudline rebaked, wire regenerated.
103. Owner, 2026-12-18: **the Buzz-5 is back** (the early game needs it), on the Home Trench's front wall right in front
    of where you start, over the fire step; **The north has two guns**: the
    KV-47 and the Auto-12, either side of the middle comm trench. **Zombies' lighting** (`ZOMBIE_LAMPS`): the
    lanterns on the racks, exit gates, generators and in the north respawn room, the medical cabinet and the bunker's
    crate are faint warm lamps baked into Zombies' own lightmap (`mudline-zombies`, `MUDLINE_ZOMBIES_LIT`; the server
    tells the client it's a Zombies room in its welcome), so TDM is untouched; this game's ammo crate (its spot is
    random) gets a live point light near you. Those objects are also lit a little by themselves (a share of their
    own colour as emission), so they read without a torch.
    (Later the same day, owner: "remove the lamp spam": no lanterns on the gun racks or in the respawn room; the wall
    guns and the cabinet get a fainter copy of the ammo crate's glow, their baked lamps are faint and low, and baked
    Zombies lamps draw no halo or live light (`LightDef.bakedOnly`).) (And after that, owner: "the glow is not looking
    good no matter what we do; the ammo crates with glow were looking good": no baked lights behind the wall guns or
    the cabinet (they drew circles on the walls); they get the crate's glow plane, and the objects' own light is shaded
    as if from over your shoulder (view space), not flat, so they keep their form.)
    (2026-12-19, owner: no live lights for anything that stays put. The ammo crate has **one fixed spot each side**,
    the middle of the front line by the middle comm trench, so its light (about the generator lamp's) is baked; both
    crates always stand there, the one in use is this game's.)
104. Owner, 2026-12-19: **the Major's second phase** slams far less (`MAJOR_P2.rippleEvery` 28 s) and gets a **spin
    slash**: his blows go slash, combo, spin in turn; the spin (zev 22, sent at the wind-up so clients play it from
    the start) is a crouched wind-up (the tell), then one full turn with the machete out, `MAJOR_P2.spin` all round
    him. **No crawlers from wave VI on** (from the machine guns they were just annoying); the finale's mix keeps them.
    The bunker's crate stands against the rubble's north face, facing the north door; no handrail round the collapse
    (gen-zombie-wire leaves its rim out).
105. Owner, 2026-12-19: **the Major's fight has a pace** (`FINALE.bossCap`): each hit on him at most 120, and the damage
    he can take comes from a budget refilling at his whole health over 150 s (3 s of it banked), so the fight runs
    about 2.5 minutes at least whatever the squad's firepower; scripted kills (99999) skip it. **The Auto-12 is the
    Breacher made faster**: `ZOMBIE_GUN_MUL_BY_ID.auto12` 2.4 so 6 pellets do what the Breacher's 9 do at 1.6, the
    same pierce. **Wall guns show their Zombies kit** (zombieKit: holo, flashlight, foregrip).
106. Owner, 2026-12-19: **the collapse's cover is floor** for the dead: it's in their nav grid (zombieNavFor), so they
    and the Major cross it straight; only the rubble under it is blocked (`COLLAPSE_RUBBLE`), and the cover's nodes
    too while it's open (`COLLAPSE_NAV`). Nobody spawns up out of it, and the Major doesn't lunge at anyone over the
    open hole. **The helicopter's ammo drop** (`FINALE.heliDrop`): once, 8 s into the second phase (circling), a crate
    falls free from its door onto firm ground under it, at least 7 m from the Major. Ammo for everyone, nothing else;
    its own model and marker. 'zair' 5 / 6.
107. Owner, 2026-12-19: **no clock after the telephone** (FINALE.quiet is gone). The quiet lasts until everyone standing
    is up top, like the generator at wave V waits for someone (an AFK player holds the squad up; accepted). The
    bunker's north door shuts behind them once they're all through it. Everyone up top: the bunker is boarded up
    (north door, collapse) and every exit gate shuts and can't be opened again, so nobody sits the fight out in the
    trenches; then the Major, and the HUD counts down to air support (`heliAfter`). The finale's bunker gas is gone
    (owner: why gas them after a distress call). The dead come back by the landing spot (`finaleSpawns`).
108. Owner, 2026-12-19: **the dead come back in the peace**: `PEACE_RESPAWN` (3) s after the barrage is over and the
    exit gates are shut, not when the next wave starts (that stays as a fallback). After wave V they came back 3 s
    before wave VI in the gas's path (or behind a shut bunker door); after wave X not until the Major, with nothing
    but a pistol. Like Killing Floor's (the dead are back for the trader time) rather than CoD Zombies' (next round).
    **The ready vote** (readyVote): the whole squad counts, alive or dead; only the living vote (F does nothing
    dead). The dead are back 3 s in and vote then.
109. Owner, 2026-12-19: **the Crossing holds the clock**: wave VI no longer starts 3 s after the generator (its 30 s
    lull after the seal had no countdown). The break waits (objective 9, "GET TO THE NORTH SIDE") until the south is
    sealed, then runs SEAL_LULL with the ready vote, and the dead come back 3 s in. After the telephone the barricade,
    gate and MG markers go.
110. Owner, 2026-12-19: **checkpoints** (`CHECKPOINTS`): both at "start the generator": `south` when wave V's barrage is over (no gas yet),
    `north` when wave X's barrage is over (the second generator). Saved in memory (a few KB, once): the wave, power,
    the Crossing, doors and gates, exits, planks, the crate, the MGs, the finale stage, and per player points, stats,
    stims, self-revive, and their kit (guns, ammo, grenades; the dead at that moment come back with the start kit).
    After the line falls the results tablet shows the checkpoint; the host resumes ('zresume'), unlimited; the results
    count the retries. A player who joined later gets the start kit and the squad's lowest points. Cheats:
    `/checkpoint south|north` (sets the game up as if reached, saves, resumes), `/boss`.
111. Owner, 2026-12-19: **the Major's threat table** (`MAJOR_AGGRO`): threat = damage dealt to him (1 per 120, halving
    every 5 s) + nearness (2 for the nearest, less further off) − 0.12 a second on his current target + a little
    chance. Re-picked every 6–12 s (at least 3 s on one), or at once if his target is gone or more than 8 m behind the
    nearest; only players within 8 m of the nearest count. The horde's `focus` sends him at them (his own path when
    they're out of sight); the second phase's lunges go for him too, the spin for whoever's close. **His slam's sound**:
    `Sfx.majorSlam` (bang, shockwave, tail).
112. Owner, 2026-12-19: **the north's pressure**. The guns keep their 62° swing (owner: wider made a barricade too easy
    to hold). The dead walked along the trench's edge to the gunner's side (a single file out of the swing) and hit
    them from there: `MG_FLANK_BLOCK` / `MG_FLANK_WIRE`, wire on the lip either side of each gun (x ±4.7…±20.3, gaps at
    the exits) they can't cross, so they come at the gun from in front (zombie-mg-funnel-sim: no zombie over 1.5 s
    close and out of the swing, none at the gun from the side; the corner barricades' 4.5 m don't count, no gun covers
    its own line's corner). MG kills pay `MG_POINTS` (30%). `MG_PRESSURE`: every 7 s in a north wave a pack of 3 + 5
    per gunner far out in no-man's-land, × (1 − dead in the trenches / full), full 10 / 14 / 17 / 19 / 20 by players
    alive. **Committed to a barricade** (Horde `COMMIT`): a zombie whose way goes through a barricade within 10 m sees
    it through, unless it can walk straight at someone or 25 s pass (zombie-bait-sim: a door opened and shut doesn't
    pull them off). `SHELL_REFUND`: 80% of the shelling's mid-wave kills come back as loners.
    `TEAR`: each extra zombie on a barricade shortens the wait between planks (crowd 0.2 solo, 0.35 for two, 0.45
    more), swipes that come too soon are banked, not lost; a Brute's smash locks repairs 1.2 / 2 / 2.5 s
    (zombie-barricade-sim: solo ~8 Shamblers break through one player holding E, two players ~5).
113. Owner, 2026-12-19: **nests can be torn apart** (`NEST`): a blow at a gunner from in front of their gun lands on the
    nest (4 blows), and the gun breaks with it (MG.repairCost to fix, nest and all); zombies that hit it keep at it up to
    12 s after the gunner leaves if they're within 5 m (a focus-only horde target at the gun). Unmanned and untouched,
    a gun isn't a target. zev 25 [gun, blows left]. **Decoys** (`DECOY`): the barrage's hordes walk at a quarter of
    their pace and straight on (Horde `lurch`: the way in is shut till it lands), pay a fifth of the points
    (zombie-decoy-sim: they move a few metres, stay ~20 m from any barricade, all die). **The flanks' look**:
    `MG_FLANK_RUBBLE` (solid, in the map pieces) on the blocked strips instead of coils. Sims: zombie-nest-sim.
114. Owner, 2026-12-19: **the doors' overhaul** (Horde `setDoor`, `DOOR`): exit gates are never in the horde's flow field,
    open or shut, so opening and shutting one doesn't turn the horde round (zombie-bait-sim: the far ones' progress
    towards the barricade with a door opened and shut, 11.4 m against 12.6 m with it left shut; 7.4 m before). An open
    door is a way in only for the dead within 8 m of it, when their own path through it is shorter than the field's
    way (5 of 5 put by one came down it). **A player at a nest, not on the gun**, is where the trench floor behind it
    is (`MG_POSTS.off`) as far as the dead are concerned: nothing draws them to the lip.
71. **No way up during the break.** An exit gate can't be opened between waves ("The way up stays shut between
    waves"); closing one still works. The surface is only ever reached during a wave, under the guns. (Setting a new
    gate in the break is allowed since decision 89.)
72. **The generator is the objective.** Once wave 5 is over the break doesn't count down (no ready-up either): the
    HUD says START THE GENERATOR, "The next wave waits for it". Starting it opens the bunker door and the next wave
    comes 10 s later. With the barrage and the shut exits, everyone is in the trenches when it starts, ready to be
    drawn north.
73. **The Crossing** (built the same day): starting the generator opens **both** iron doors, and poison gas rolls in
    over the south, from the back of the Home Trench to the bunker's south door in 60 s (a sick green haze, thick at
    the ground and thinning upwards, with churning banks at its front; you see it coming from anywhere). Wave 6 starts
    3 s after the generator (it replaces the 10 s of decision 72), so the horde chases you through. Inside the gas the
    screen goes sick and it hurts (20 a second: down in about 5 s). A card says POISON GAS, "Get through the bunker
    to the north side", and a marker shows the north door with its distance; chalk arrows in the north tunnel point
    out to the north front line.
74. **The south is sealed** as soon as everyone alive is through the bunker's south door (or 80 s after the generator):
    the door shuts for good, anyone still south dies ("didn't make it out of the gas"), the zombies there with them.
    From then on the game is in the north: respawns are in the north spawn trench, the airdrops land in front of the
    north line, the barrage's shells fall on the north side.
75. **The north has the south's barricades** (the Home Trench's four, the front line's two corners), mirrored, so the
    dead get in there only at barricades too, and its two middle exits can be cut (1,500). (The rest of the north, its
    MGs, dearer doors, an ammo crate and the flamethrower, is part 3.)