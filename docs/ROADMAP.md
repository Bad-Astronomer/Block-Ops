# Roadmap

Status legend: ✅ done · 🚧 in progress · ⏳ next · 💤 later

Each milestone has a TRD in [`trd/`](trd/) that defines its scope and acceptance criteria.
**Every milestone must still hit 60 fps on the M4 Air**. That check is part of "done".

## M1 — Single-player sandbox ✅ → [TRD-001](trd/TRD-001-single-player-sandbox.md)

- [x] Monorepo (client / server stub / shared), Vite + TS + Three.js + Rapier
- [x] Box "Arena" map authored in code, merged into ~6 draw calls, procedural pixel textures
- [x] FPS controller: walk, sprint, jump (with buffer + coyote time), crouch, sprint-slide, stairs, ramps.
      No bhop or air-strafe speed gain (ADR-0003)
- [x] Fixed 60 Hz sim + interpolated rendering, raw-input pointer lock
- [x] Hitscan rifle: spread/bloom, recoil + recovery, ADS, reload, decals, impact puffs
- [x] Chunky blocky tracers that visibly leave the barrel, blocky muzzle flash
- [x] Training dummies (head/body hitboxes, moving targets, respawn)
- [x] HUD, settings menu (sens/FOV/quality/volume), perf overlay (F3), adaptive resolution
- [x] Procedural WebAudio SFX
- [x] Owner verified 2026-12-12: 60 fps on the M4 Air (Chrome & Safari)

## M2 — Rooms & lobby (multiplayer foundation) ✅ → [TRD-002](trd/TRD-002-multiplayer-rooms.md)

- [x] Colyseus 0.18 server: live room list, create room (name, max players), join by 5-char code or invite link
- [x] Authoritative 60 Hz server sim using the same `@blockops/shared` PlayerBody (ADR-0004)
- [x] Client prediction + reconciliation (0 cm correction in tests), remote interpolation (100 ms)
- [x] Blocky avatars (walk swing, crouch, slide, aim pitch) with name tags. Tab player list, ping, room badge
- [x] Shots relayed to other players as tracers, impacts and distance-attenuated sound (visual only)
- [x] Practice-offline mode kept (targets)
- [ ] Owner: play a LAN session with a friend and check the feel

## Arsenal prep (between M2 and M3) ✅

- [x] Design docs from owner decisions: [WEAPONS](design/WEAPONS.md), [COMBAT_FEEL](design/COMBAT_FEEL.md), [GAME_MODES](design/GAME_MODES.md), [ASSETS](design/ASSETS.md)
- [x] Quaternius Ultimate Guns Pack (CC0) imported. "Chunkify" bake pipeline (`npm run assets:weapons`)
- [x] All 22 models wired in: per-class viewmodel poses + per-weapon nudges, muzzle flash on the barrel tip, sniper scope overlay
- [x] Minecraft-style **showcase hotbar** (1–9 / wheel) — replaced by real loadouts in M4
- [x] Avatars hold the AK model. `/armory.html` dev viewer. README with screenshots + attributions, pushed to GitHub

## M3 — Combat core ✅ → [TRD-003](trd/TRD-003-combat-core.md)

Design: [COMBAT_FEEL](design/COMBAT_FEEL.md) · [GAME_MODES](design/GAME_MODES.md)
- [x] Health 100 with COD-style regen (forgiving), server hitscan with lag compensation
- [x] KV-47 with a learnable spray pattern (seeded jitter), auto/semi toggle, plus the Karambit
- [x] Death: cube burst, killcam, death card (killer + weapon), 3 s respawn, 2 s spawn protection (cancelled when you fire)
- [x] Teams + no friendly fire, TDM match flow: room settings (15 min / 75 kills default), results screen, auto-restart, team switch, host restart
- [x] Kill feed, team scoreboard, team scores/timer HUD, team name tags (enemies only when visible), directional damage glow, skill pop-ups
- [x] Service pistol secondary (1 / 2 / 3 loadout), other players hold their current weapon, positional gunshot audio
- [x] Owner check: 60 fps on the M4 Air, LAN play Mac ↔ PC
- [x] **F4 / ` live tuning panel** (dev server only) so the owner can tune the feel; Copy JSON to bake values in
- [x] Latency test at 150 ms (prediction exact; lag-compensated hits 21/21 after raising the rewind cap to 30 ticks)

## M4 — Arsenal I ✅ → [TRD-004](trd/TRD-004-arsenal-1.md)

Design: [WEAPONS](design/WEAPONS.md) · [CS16_REFERENCE](design/CS16_REFERENCE.md) · Assets: [ASSETS](design/ASSETS.md)
- [x] Data-driven weapon framework on the CS 1.6 model: fire modes incl. burst, pellets + pellet falloff, shell-by-shell
      reloads (cancel by firing), bolt snipers that unscope after each shot, scoped move speed, one-shot ground rules
- [x] 14 guns (owner: only those in both CS and our asset pack + our Sixer revolver; cut 2026-12-12: KV-47 Folder, and the
      semi-auto snipers Hunter + Tactical): KV-47, R4, BX, Longbow (AWP), Sparrow (Scout, on the old Hunter model), Breacher, Auto-12, Buzz-5, Hornet, Service, Whisper, G-18, Hand Cannon, **Sixer**
- [x] Sniper scope overlay (ADR-0005) on the two snipers
- [x] **Loadout screen** (B / death screen / Esc menu): primary + secondary, remembered; applies right away within 10 s of
      spawning if you haven't fired, otherwise on respawn. Replaces the dev showcase hotbar.
- [x] Room setting: health per player (50–200); AWP / Scout / Sixer one-shot rules ignore it
- [x] Grenades on slots 4 / 5 (owner 2026-12-13: frag, flashbang, smoke, molotov; two types, one each per life; cooking, aim arc, server-owned): **G1 frag ✅**, **G2 smoke + molotov + tablet picker ✅**, **G3 flashbang ✅**, **G4 third-person wind-up + throw ✅** (HUD counts / kill feed: owner has bigger plans)
- [x] Suppressors on the R4 and Whisper (barrel attachment on the tablet; was an F toggle): quieter, less damage, better accuracy, no tracer/flash, visible on the gun
- [x] Weapon customization (Bodycam-style): click a gun on the tablet to customize it, MODIFY / SWAP buttons under each gun (F swaps); fixed
      attachment slots per gun ([WEAPONS → Attachments](design/WEAPONS.md#attachments-owner-decisions-2026-12-12))
- [x] R4: optic (4× 1× sights, 2× ×2 with lens shader + fisheye), barrel (suppressor), underbarrel (vertical / angled
      grip), rail (red / blue laser or flashlight). Whisper: Micro Dot, suppressor, rail. Trade-offs shown as stat changes
- [x] Lens-shader optics (ADR-0006), 1× glass shader, reticle customization (7 shapes × 4 colours, per optic)
- [x] Lasers (beam + dot for everyone, follow the barrel) and flashlights (T; light on baked maps via a shader term,
      soft beams for others). `Z` toggles aim (trackpad players)
- [x] KV-47 attachments (R4's set in its own colours, R4 suppressor model, damage only)
- [x] BX Bullpup attachments (optic, R4 suppressor model: damage only, rail; no grip: built-in foregrip)
- [x] Attachments on the whole cast: snipers (rail), shotguns (1× sights + lights, no lasers), SMGs, all pistols
- [x] Real weapon models from the chosen asset pack

## CH — Characters ✅ → [TRD-005](trd/TRD-005-characters.md)

Design: [CHARACTERS](design/CHARACTERS.md) · Rendering: [ADR-0007](adr/0007-character-rendering.md).
Owner direction 2026-12-12: blocky characters wearing **Minecraft-format skins** (PNG upload, classic + slim arms), animated
in code with TACZ / Punchy / Fresh Animations as visual references. Replaces the outfit plan (M6) and "real character models" (M8).
- [x] CH1 Character + skins (local): skin layout, bending limbs, both layers, default skins (SWAT, SAS, 3 insurgents, dummy), dummies, hitboxes, `/characters.html` (owner to check the look)
- [x] CH2 Skins online + **new main menu** (owner: character in the centre, easier for newcomers): Quick Play, Practice, join by code, rooms, create;
      locker with our skins + your uploads (drop a PNG anywhere), classic / slim arms; skins relayed to everyone in the room; skin-coloured death cubes
- [x] CH3 First-person arms from your skin (classic / slim, both layers) on every gun and the knife; hands shared with third person
- [x] CH4 Third-person animation: strafe / backpedal legs, sprint (gun across the chest), aim (cheek), fire kick, reload (mag / shells),
      bolt + pump cycle, weapon switch, knife slash / stab, landing dip. Also fixed: online knife stabs never reached the server
- [x] CH5 First-person animation: reload pose + left hand mag well → out → new mag → slap, shells fed one at a time (incl. Sixer),
      bolt / pump after each shot, knife slash / stab (no more gun kick on the knife)
- [x] CH6 16-character stress test (temporary practice crowd): owner's M4 Air holds 16.6 ms frames, worst 17.7 ms at 1.5× (2026-12-13)

## HUD — Heads-up display & killcam 📝 → [HUD](design/HUD.md)

Owner direction 2026-12-13: health bottom-left with your head, vertical weapon HUD bottom-right, rotating minimap
top-right, icon kill feed under it, event log above health, kill streaks, killcam in the same style; minimal HUD,
immersive in Zombies.
- [x] H1 Visual parts: skin heads, weapon silhouettes, glyph set, tokens
- [x] H2 Health bar + vertical weapon HUD (head, colour bands, damage chip, regen sweep, dims when full; slot list on switch, grenade pips, attachment glyphs, reload bar)
- [x] H3 Kill feed (heads, silhouettes, headshot / smoke / blind / no-scope glyphs) + event log + streaks / multi-kills / first blood / shutdown (server-decided, announced to everyone)
- [x] H4 Killcam card (killer head, name, streak, gun + how, their HP + distance) + damage taken / given (server per-life log), respawn ring, killer tinted red
- [x] H5 Minimap (zoomed 40 m, rotating, drawn from the map blocks; teammates, enemies 2 s after unsuppressed shots, smoke / fire)
- ~~H6 (optional) Replay killcam~~ skipped (owner 2026-12-13)

## B — Bots ✅ → [BOTS](design/BOTS.md), [ADR-0008](adr/0008-server-bots.md)

Owner request 2026-12-13: player-replacement bots in PvP modes, off by default, fair (no aimbots), based on the CS 1.6 bot, cheap.
- [x] B1 TDM fill bots: room setting (Off / Easy / Normal / Hard), auto nav grid per map, CS-style perception / aim / weapon rules / grenades, soak + bench scripts
- [x] B2 Owner playtest: plays nicely; all defaults approved, bots fill to max players (owner 2026-12-13)
- [ ] B3 FFA bots; nav + perception reused for Zombies AI (M7)

## M5 — Deploy & play with the office 💤

- Docker Compose: Caddy (HTTPS) + game server on a VPS (or an office machine on the LAN)
- Region choice, reconnects, basic host admin (kick, change map, restart match)
- Shrink the client bundle (Rapier `.wasm` loaded separately, code-split three.js); fix npm audit warnings
- _Can be pulled earlier if the office wants to start playing sooner._

## M6 — Arsenal II & customization 💤

- BX Bullpup (burst), Auto-12 (semi shotgun), Hornet (P90), Sixer (revolver), Whisper (suppressor toggle), knife variant
- **Weapon attachments** for the rest of the roster (started in M4 on the R4 + Whisper); mags; colours/camos
- ~~Character customization: colours, outfits, headwear~~ → replaced by skins (CH)
- Optional host setting: weapon ban list

## M7 — Zombies mode ("The Line Holds", Mudline) 🚧 → [ZOMBIES](design/ZOMBIES.md), [TRD-006](trd/TRD-006-zombies.md), [ADR-0009](adr/0009-zombies-architecture.md)

Owner decisions 2026-12-13: win at wave 10 + Endless, limited ammo, generator / trench lamps, all zombie types, crate + bench,
flares on the grenade slots, shared points; perks (rations) cut; bot squadmates later. Round 2: wire + exposure + gas hold the
play area, loot (the fallen) only in trenches, surges + loners, cap 75–100, 30 s breaks, big zombies must die.
- [ ] Z0 Zombie models 🚧: skins + glow eyes, twitchy animator, Sprinter / Lunger / Crawler / Gasser / Brute / Sapper, **the Major as his own model**, Zombie Lab `/zombies.html`, **horde engine** (shared flow field + grid-walking sim; 250 alive at 60 fps on the M4 Air) — owner look review left
- [ ] Z1 Survive (gameplay done 2026-12-14, Mode split left): mode setting + Mode split, `modes` map tag, Home Trench + comm trenches, **horde director (surges + loners)**, wave rules (cap 75–100, 30 s break + ready-up, big ones must die), points, wall-buys, gates, down / revive, lose screen
- [ ] Z2 The whole line: every area + gate, **wire over the top**, breaches + planks, limited ammo, **the fallen (searchable bodies)**, **no-man's-land exposure + gas + gas masks**, Crawler + Gasser, drops, immersive HUD, flares (~~Share 500~~ cut 2026-12-15: gun dropping / throwing replaces it)
- [ ] **Z3 The campaign** (owner, 2026-12-15; full plan in [ZOMBIES → The campaign](design/ZOMBIES.md)): south line (waves 1–5) → the Crossing (generator, bunker iron doors, gas push, south sealed) → the north (waves 6–9: mounted MGs, dearer doors) → north spawn trench (wave 10, flamethrower) → finale (second generator, field telephone, sirens, 45 s quiet, the Major up top with ~200 zombies, helicopter spotlight + door gun, extraction, "EXTRACTED")
  - [ ] **Part 1: the south line, finished** (built 2026-12-15; owner playtest next)
    - [x] Hold-to-buy: hold E ≈ 0.5 s (fill bar) for anything that costs points; server checks the hold on the same target; taps still pick up guns
    - [x] Airdrops: stay the whole wave; a scripted shell destroys them at the wave's end; squad-wide Max Ammo (full spare ammo + 2 frags + 2 molotovs, new carry limit); land 12–25 m beyond the parapet near an exit (open ones first), never in deep mud; HUD marker
    - [x] Fortress front line: the 4 lip barricades go; 2 corner barricades (west and east ends); a heavier parapet + wire belt; check with `zombie-areas` + the breach sim
    - [x] Exit gates (4 per line + the MG nests): buy once (1,000), then hold E to open / close for free; closed = a barricade for the dead (strands, repair for points); open = a way in for them; HUD marks open exits
    - [ ] Playtest push + owner feedback
  - [ ] **Part 2: the Crossing**
    - [x] The generator (side room by the bunker door, owner 2026-12-15): dead until wave 5 ends, then ready (marker + notice); hold E 3 s to start it (built 2026-12-16)
    - [x] Bunker lights + iron doors at both ends; the generator opens the south one (built 2026-12-16; the north one waits for the north half)
    - [x] The generator is the objective: after wave 5 the break waits for it; starting it brings the next wave in 10 s (2026-12-16)
    - [x] The barrage at the end of every wave: 8 s warning, then anyone up top dies (scripted), the surface is cleared, every exit shuts; no opening exits between waves (2026-12-16)
    - [x] One door on each way to the bunker (cross tunnel barricades gone); no way in for the dead but the barricades (sap wire, the collapse covered; `zombie-entries`); chalk arrows to the bunker; prompts styled by how much they matter (2026-12-16)
    - [x] Area gas: the south fills over 60 s (hurts anyone there), wave 6 starts 3 s after the generator and chases you through, "POISON GAS / Get through the bunker to the north side" card + north door marker (2026-12-16)
    - [x] Seal the south once everyone is through the bunker's south door (or 80 s); whoever's south dies; respawns in the north (2026-12-16)
    - [x] Airdrops (and the barrage's shells) switch to the north side; the north gets the south's barricades and two exits at 1,500 (2026-12-16)
  - [ ] **Part 3: the north** (built 2026-12-16; owner playtest next)
    - [x] North front line as a fortress (2 corner barricades, exit gates at 1,500; built with part 2, checked with `zombie-areas` / `zombie-entries`)
    - [x] Doors after the Crossing get dearer each time: 1,500 → 2,500 → 4,000 into the north comm trenches, 6,000 into the north spawn trench; the ways to the bunker 2,000 (owner, 2026-12-16)
    - [x] Mounted MGs in the north comm trenches: mount / dismount, endless ammo, overheat, repair for points (750), from wave 6 (`zombie-north-test`)
    - [x] North ammo crate (moves north when the south is sealed, a free refill again)
    - [ ] Playtest push + owner feedback
    - Moved to part 4 (owner, 2026-12-16): the flamethrower, for the boss fight (or a different weapon, not decided). Bodies / loot spots wait for the fallen.
  - [ ] **Part 4: the finale** (built 2026-12-17 except the boss weapon; ZOMBIES.md decision 88; owner playtest next)
    - [ ] The flamethrower (or another weapon, owner undecided) for the boss fight: a new weapon type (fire stream, burns the horde)
    - [x] Second generator (north command dugout, after wave 10) → field telephone (hold E) → sirens, north gas clears, shelling stops
    - [x] 45 s of quiet + the telephone message; the way up through the bunker's collapse
    - [x] The Major climbs out of the central crater with ~200 zombies; boss fight up top
    - [x] The helicopter: model, flight path, spotlight on the Major, door-gun bursts at the outer horde, arrives ~30 s in (the flare call not done)
    - [x] Extraction: lands by the crater, the squad boards (downed are carried) → "EXTRACTED" screen (waves, kills, time, points)
    - [ ] Performance check: 200 zombies + helicopter + spotlight at 60 fps on the M4 Air
  - Done earlier (2026-12-15): the special zombies: Brute charge + smashes a whole barricade, Sapper burrows up beside you, the Major (slam shockwave, calls up Shamblers from the central crater), Gasser death cloud (hurts + blurs)
  - Later: special ammo types (phase 2: incendiary, corrosive, FMJ), Endless, Quartermaster's crate / Armourer's bench (undecided)
- [x] **Zombies audio (2026-12-15, owner: before the rest of Z3):** per-kind voices (CC0 recordings through a dark "bodycam" chain + procedural rattle / creak / breathing), runners scream as they come, surges roar, footsteps (heavy for Brute / Major), plank tears, wave horns; Zombie Sound Lab `/zsounds.html`. Owner signed off the sounds 2026-12-15 (mix: loudest zombies ≈ a rifle shot; horns, artillery, interactions, planes all clearly heard)
- [x] **Airdrops (2026-12-15):** a supply plane each wave from wave 2 drops a parachuted crate on the surface; first to grab it gets full ammo + a frag or molotov
- [ ] Z4 Extras: bot squadmates, special waves, more skins
- **Ammo crate (owner, round 7, 2026-12-15):** one big crate per set of trenches at a random spot (south front line now;
  the north front line gets its own when built). One free refill per player a game, then paid.
- **Research: the random gun crate (Quartermaster's crate, bunker) — shared or per player? (owner asked 2026-12-15, not built yet)**
  - *Owner's idea:* a crate in the bunker where everyone gets their own drop, so nobody fights over it. But we have gun
    dropping / throwing now, so maybe one shared gun on the server instead.
  - *Industry standard (CoD Zombies Mystery Box, every game since World at War):* **one box on the map, shared by
    everyone, one player rolls at a time, each roll is paid by whoever rolls (950) and the gun is theirs alone.** Nobody
    can steal your roll; you can leave it and it vanishes after a few seconds. The box moves after a few uses (the
    teddy bear), which makes the team travel. Black Ops 4 added **gifting**: decline the roll with a held button and
    any teammate can take it from the box (but the roller can't take it back). Later CoD (BO6) dropped gifting; sharing
    is done through other systems (a GobbleGum that lets you drop a box gun, shared payments on doors).
  - *General co-op loot design:* instanced (per-player) loot removes competition and is what most co-op roguelites
    and Remnant use; shared loot creates social choices but devalues rare drops and causes friction. Many games mix
    them: a shared source, personal rewards.
  - *What it means for us:* "everyone gets their own drop" and "one box on the server" aren't opposites. CoD's model
    already gives that: **one shared crate, every roll personal and paid**, so there's nothing to fight over except
    the queue. A free per-player crate drop would clash with gun throwing (roll, throw it to a friend, roll again =
    free guns for the whole team), so a per-player crate needs a cost per roll or a cooldown either way.
  - *Recommendation (owner to decide):* one shared Quartermaster's crate (moves after a few uses, as in ZOMBIES.md),
    pay per roll, the rolled gun is yours for a few seconds. Our gun-throwing replaces BO4 gifting for free: take it,
    then throw it to whoever needs it (or leave it lying in the box for a teammate to take before it vanishes).
- Free-for-all mode (separate, later)

## M8 — Content & polish 💤

- Map pipeline: TrenchBroom or Blender → glTF + baked lightmaps (see ART_PIPELINE.md); 2–3 real maps
- Recorded SFX (character models → CH), post-processing pass
- Research: picture-in-picture scopes (ADR-0005)

## Ideas parking lot 💭

Grapple hook · Gun Game mode · In-browser map editor · Flashbangs (only if the group wants them) ·
Spectator cam · Emotes (Emotecraft-style) · Inspect key · Kill-cam · Custom crosshairs (reticles done for optics) · Squad voice (WebRTC) · Destructible blocks
