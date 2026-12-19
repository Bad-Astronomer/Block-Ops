# Changelog

Every major release of BlockOps, newest first. Each version is a git tag on the commit that shipped it.
From v0.6 on, a release is a build that went out to friends on the playtest server.

Versioning: the minor number goes up with each release. **v1.0** was the first full game (Team Deathmatch
plus the unified tablet UI). **v1.5** is reserved for Zombies leaving beta.

**Cutting a release** (every build that goes to the playtest server):
1. Bump `"version"` in the root `package.json`, `apps/client`, `apps/server` and `packages/shared`
   (and their entries in `package-lock.json`), e.g. `npm version 1.4.0 --workspaces --include-workspace-root --no-git-tag-version`.
2. Move the Unreleased items into a new section for that version and add it to the table.
3. Commit, tag it (`git tag -a v1.4.0 -m "BlockOps v1.4.0: ..."`) and push the tag. Deploy that tag to the playtest build.

| Version | Date | Commit | Headline |
|---|---|---|---|
| [Unreleased](#unreleased) | | `main` | |
| [v1.4.3](#v143--boss-theme-and-the-results-tablet) | 2026-12-18 | `6095f2b` | Zombies: the boss theme, a results tablet at the end |
| [v1.4.2](#v142--no-shelling-warning-in-the-majors-fight) | 2026-12-18 | `bd71776` | Zombies: no shelling warning in the Major's fight |
| [v1.4.1](#v141--extraction-cutscene-and-the-majors-slam) | 2026-12-18 | `351e340` | Zombies: extraction cutscene, the Major's ripple slam |
| [v1.4](#v14--the-finale) | 2026-12-18 | `4d1635c` | Zombies: the finale and extraction, stims, spectating |
| [v1.3](#v13--the-north-and-the-twins) | 2026-12-17 | `564ea69` | Zombies: the north, machine guns, the Twins |
| [v1.2](#v12--the-crossing) | 2026-12-16 | `beb3435` | Zombies campaign: fortress line, the Crossing |
| [v1.1](#v11--after-the-first-squad-playtest) | 2026-12-15 | `176ada4` | Zombies after the 5-player playtest, faster loading |
| [**v1.0**](#v10--team-deathmatch-and-the-tablet) | 2026-12-14 | `e3c6a54` | **Team Deathmatch + the unified tablet UI** |
| [v0.7](#v07--zombies-preview) | 2026-12-14 | `2212b5b` | Zombies playable outside the dev server |
| [v0.6](#v06--first-playtest-build) | 2026-12-14 | `fbacf6d` | First playtest build: grenades, HUD, Mudline, bots |
| [v0.5](#v05--characters) | 2026-12-13 | `5882689` | Blocky skinned characters and animation |
| [v0.4](#v04--arsenal-i) | 2026-12-12 | `d0935c3` | CS 1.6 arsenal, loadouts, attachments |
| [v0.3](#v03--combat-core) | 2026-12-12 | `d8237b4` | Server-authoritative combat and TDM match flow |
| [v0.2](#v02--online-rooms) | 2026-12-11 | `adc027f` | Online rooms with predicted movement |
| [v0.1](#v01--single-player-sandbox) | 2026-12-11 | `7a72e58` | Single-player sandbox |

## Planned

- **v1.5: Zombies out of beta.** The BETA tag comes off once the campaign (south line, the Crossing,
  the north, the finale and extraction) has been played through and signed off.

## Unreleased

On `main`, not yet on the playtest server.

- Zombies: doors (exit gates) no longer turn the whole horde round when they open or shut: an open one is a way in
  only for the dead within 8 m of it (if it's their shortest way), the rest keep on for the barricades. Leaving one
  open is still dangerous up close.
- Zombies: standing up at a machine gun's nest without manning it doesn't draw the dead to it; manning it does.
- Zombies: a machine gun's nest can be torn apart: the dead that reach a manned gun from in front hit its nest, not the
  gunner; four blows and it's gone, the gun with it (repaired as before, 750). Ones already at it finish it off even if
  the gunner leaves, as at a barricade. Nobody's gun is a target unless someone's on it.
- Zombies: the barrage's decoys shuffle towards the trenches, slowly, never getting near a barricade before the shells
  land on them all; they pay a fifth of the usual points.
- Zombies: rubble (sandbags, a fallen beam, broken stakes, a smashed crate, spoil) instead of more coils either side of
  the north guns; the ground there stays shut to the dead (no slipping between the pieces).
- Zombies: ground along the trench's edge either side of each north machine gun (gaps at the exits): the dead walked along
  the edge in a single file to the gunner's side, out of the gun's swing, and hit them from there; now they come at it
  from in front. An offline sim (scripts/zombie-mg-funnel-sim.ts) checks both guns: no zombie more than 1.5 s close and
  out of the swing (it was up to 7 s, both guns). Machine gun kills pay 30% of the usual points.
- Zombies: the north is unrelenting: while a wave's coming, packs climb out far off in no-man's-land every 7 s, bigger
  for every player on a gun, easing off as the dead fill the trenches (none once there are 10 down there solo, 14 with
  two alive, 17, 19, 20 with five or more).
- Zombies: a zombie close to a barricade it's going for sees it through: opening a door or getting on and off a gun no
  longer turns the crowd round and back (scripts/zombie-bait-sim.ts).
- Zombies: zombies the shelling kills mid-wave mostly come back later as loners (the first waves got thin).
- Zombies: a crowd at a barricade tears it faster than one player can nail it back (solo about 8, with two players
  about 5), every swipe counts; a Brute smashes it and nobody can nail it back for a moment. Scripts/
  zombie-barricade-sim.ts.
- Zombies: the map vote after a game offers only Mudline in the rain (the one map Zombies is made for, for now).
- Zombies: THE MAJOR's title comes up after his scream, as the music kicks in (it came as the crater started to stir).
- Zombies: where to board the helicopter: once it's coming down, a faint circle on the ground the size of the boarding
  reach, with a short glow round its edge fading out by half a metre, brightest once it's down. The marker says BOARD, and the card counts who's in the ring (1 / 2).
- Zombies: the Major no longer always goes for whoever's nearest. A threat table, as co-op bosses keep: who's hurt him
  lately and who's near, looked at again every 6 to 12 s (sooner if his target goes down or falls back), and whoever
  he's been after for a while counts for less, so he moves on. He only picks between players near the nearest one:
  he doesn't run off after someone far away while the others hit him. His lunges go for his target.
- Zombies: the Major's slam is louder and punchier (a kick and a crack), with a shockwave rumble through the ground and
  a long fading tail. In the sound lab.
- Zombies: checkpoints. Two, both at "start the generator": **The South** (wave V's barrage over, the
  bunker's generator to start, no gas yet) and **The North** (wave X's barrage over, the second generator). If the line falls after one, the results tablet shows it and the host can
  resume from it, as often as they like: the game as it was there, everyone's points, guns, ammo, grenades and
  stims as they were. The results count how many times the run went back. Someone who joined since gets the start kit
  and the squad's lowest points. The cheat `/finale` is now `/checkpoint south|north`, and `/boss` goes straight to
  the Major.
- Zombies: wave VI no longer starts with the gas. The run through the bunker has its own card (GET TO THE NORTH
  SIDE); once the south is sealed the break's countdown and the ready vote show, and the dead come back in it.
- Zombies: after the telephone, no more barricade, gate or machine gun markers.
- Zombies: the wall guns' attachments are lit like the guns. The gun in your hands takes much less light from steady
  lights near you (the Major's lantern, fires): it glowed against the dark in his fight. Shots and blasts still light
  it as before.
- Zombies: the dead come back in the peace, 3 s after the end-of-wave barrage is over and the exits are shut, instead
  of with the next wave. So after wave V they're back before the generator (no run in front of the gas), and after
  wave X before the second generator, with time to get a gun and the Twins before the Major.
  The ready vote counts the whole squad, the dead too, but only the living can vote: it can't pass while someone's
  waiting to come back.
  On the Tab board, a small READY tag after the names of those who've voted.
- Zombies: back from the dead with no more grenades than you died with: one molotov at most, none if you'd used it,
  no frags (dying used to hand out a fresh molotov).
- Zombies: no clock after the telephone. The bunker's north door shuts behind the squad once everyone is through
  it; the Major comes only once everyone standing is up top, and then the bunker is boarded up and every exit gate
  shuts for good (no sitting out the fight in the trenches). The clock that runs is the one to air support. No more
  gas in the bunker in the finale. The dead come back up top by the landing spot. The medical cabinet is brighter
  (its glow on the wall unchanged).
- Zombies: in the Major's second phase the helicopter pushes one ammo crate out of its door: no parachute, it drops
  straight down onto firm ground. A new look (ammo cans lashed to a pallet, a red chemlight) and its own marker; it
  fills everyone's ammo, nothing else (no stim, no grenades).
- Zombies: the covered collapse in the bunker's roof is floor for the dead: zombies and the Major run straight over it
  instead of going round. It's off limits to them only while it's open.
- **Zombies: the Major's second phase.** At half his health he goes down on a knee, throws his mace away, draws a
  machete and roars ("HE'S DRAWN THE MACHETE"); then he's faster, attacks twice as often, swings wide slashes and three-cut
  combos (and stops to catch his breath after), and leaps at anyone keeping their distance. The boss theme comes back
  harder. In the Zombie Lab's parade: every new move.
- Zombies: the Major's new look, darker and scarier: charred ash-grey skin split open with cracks of dried blood, a
  near-black greatcoat, wrapped in chains, half his face torn away to stained bone, red-hot eyes, and huge iron nails
  driven out through his hump, back, shoulders, arms and thighs. He twitches and jerks, and freezes like stop-motion,
  more so when he moves or attacks. Zombie Lab: Major line-up and skins.
- Zombies: the machine guns are easy to get to: steps cut in the earth and revetted like the fire steps up to the
  gunner's stand, every step walkable (no jumping); big, fat sandbags either side, built up from the ground (no
  floating), no higher than before; the guns pushed forward so the stair stops short of the duckboards; or tap E from the trench floor
  behind it. Tap E to get off and you're back down behind it. The gunner really stands at the gun (it looks right to
  everyone else and to spectators).
- Zombies: the generators and the exit posts have the map's own chunky lantern (on the generator, on top of the post)
  instead of a dangling work lamp.
- Zombies: the medical supplies are a proper field medical cabinet on the wall, right of the Twins (door open, shelves of
  bandages, bottles and a rack of stims).
- **Zombies: the guns, reshuffled.** The Buzz-5 (1,000) is back for the early game, on the Home Trench's front wall
  right where you start. On the south front line: the BX Bullpup (1,500) and the Breacher
  (2,000). On the north front line, just two: the KV-47 (2,000) and the Auto-12 (2,500). The BX does a touch less to
  the dead than the KV-47 (30 a round against 36). Whoever dies on the north side comes back with the next wave in the
  side room off the tunnel by the bunker's north door, keeping the Twins if they had them.
- **Zombies: readable in the dark without your torch.** The wall guns and the medical cabinet have the ammo crate's
  warm glow behind them, and they, the crates and the generators catch a soft light of their own from over your
  shoulder (shaded, so they keep their form). The lanterns on the exit gates and generators and the bunker's crate
  light their surroundings a little, baked into Zombies' own Mudline lightmap (no cost; Team Deathmatch's lighting is
  untouched). The ammo crate has one fixed spot on each front line (the middle, beside the middle comm trench, about
  as far from both corner barricades), with a soft baked light round it like the generator's lamp; the bunker's crate
  has the same.
- **Zombies: the Major's second phase, reworked.** "He's drawn the machete" (no more "done playing"). His slam is rarer
  and its ring much smaller (4.5 m). He spins far more: every other blow, and on its own whenever you're close (a
  crouched wind-up, then one whole turn with the machete straight out). Three lunges, picked by how far you are, each
  with its own tell: the leap (a coil, then the cut all round him as he lands), the dash (the blade dragged low behind
  him, then a long flat rush past you, slashing ahead) and the vault (a deep crouch, both arms up, then a high leap that
  comes down with a small ripple). All in the Zombie Lab's parade.
- **Zombies: the helicopter keeps firing** out in the distance the whole time it's up: a few of the dead stand about out
  in the deep mud on the flanks just to be cut down by the door gun when nothing's near you, and with nothing at all
  about it rakes the far treeline. Its aim sweeps smoothly (about 80° a second) from one target to the next nearest
  where it already points, its rounds walking onto each. Its gun isn't drawn any
  more (the rounds come out of its dark doorway).
- Zombies: after the call: the notice just says who called in the chopper; the title CHOPPER INBOUND, "Shelling has stopped. Get up top for extraction"; the marker says
  EXTRACTION. "Air support is here" (and the call, and the Major's death) stay up on screen longer.
- Zombies: no crawlers from wave VI on (they were a pain from the machine guns); the Major's fight still has them.
- Zombies: the bunker's crate stands against the north face of the rubble up through the collapse, facing the north
  door (hard to miss on the way through), its light baked. No rail round the collapse up top, not even an invisible one
  (you and the Major caught on it): its cover lies flush with the roof, and the dead never path into the hole.
- Zombies: the generators rumble while they run: a low-revving engine's chug and hum, heard close by (sound lab:
  Generator running).
- **Zombies: the Major's fight has a pace.** No hit on him does more than 120, and the damage he can take refills at
  his whole health over 150 s (3 s of it banked for a good volley), so the fight lasts about two and a half minutes
  at least, however many of you pour fire into him.
- **Zombies: the send-off.** Everyone aboard, the helicopter holds on the ground about three seconds in the cutscene
  while its door gun (at its usual rate) sweeps round and cuts down every one of the dead near it, then lifts off over the cleared field.
- Zombies: the helicopter's searchlight no longer lights the gun in your hands (it glowed while everything round you
  stayed dark); nearby lights warm your gun less.
- Zombies: the Auto-12 does what the Breacher does per blast, and pierces the same: it's the Breacher made faster.
- Zombies: the guns on the walls show the kit they come with (holo sight, flashlight, foregrip).
- Zombies: the north's doors dearer: the comm trench doors 3,000, 3,500, 4,000 (were 1,500, 2,500, 4,000), the doors
  into the spawn trench 5,000 (were 6,000). The second generator starts in half the time (a 2.5 s hold).
- Zombies: the field telephone is bigger and off to the left of the lantern, with no chest or mug crowding it, its
  line flat along the table's back edge and down its leg; it rings like an army
  field set: a harsh call buzzer in short bursts, not a house phone's bells (in the sound lab: Field telephone).
- Mudline: the front lines decluttered (both sides, TDM too): no supply boxes or shovel in the bays (one stood in the
  middle of a bay's floor).
- **Every fixed lamp is baked, none is a live light** (all maps): no live lights for the map's lanterns and street
  lamps, the generators or the bunker (the bunker's generator lamp used to shine up through the ground). Live lights
  are left only for things that move or flash: muzzle flashes, explosions, fires, torches, the helicopter, the
  airdrop's flare and the Major.
- **Mudline: the front lines are symmetric** (both sides, so Team Deathmatch too): the west half of each front line
  is now the mirror of the east, with its bays, exits, bridges and corner. Zombies: two machine guns, not three (the
  middle one, by the tunnel, was too strong): the west one is the east one's mirror, in a forward bay by its comm
  trench, as far out as the line goes. The crates and wall guns moved to match (Bullpup and Breacher either side of the
  middle comm trench in the south; R4 and KV-47 in the north).
  The tree stumps in front of and beside the east gun and the stray coils beside both guns (they funnelled the dead onto the gunner)
  are gone; the coils in front of the guns stay.
- Zombies: a second ammo crate in the bunker by its south door, chained shut until the telephone gets through. Both
  crates are one baked mesh set (vertex colours, shared geometry): two draw calls and ~2k triangles for one in view.
- Zombies: objectives always show: off screen, their marker sits on the edge of the screen with an arrow to turn to
  (the generators, the telephone, the way north, the helicopter, the airdrop, a downed teammate).
- Zombies: the barrage warning has its own clear card, no icons: the countdown, BARRAGE INCOMING, "Get into the
  trenches" under it; the in-the-open
  warning is a quiet grey line ("Shells land up here. You could get caught in them") and doesn't show on a machine
  gun (gunners aren't counted as out in the open at all).
- Zombies: after wave X a few of the dead keep coming while the second generator and the telephone wait, as after
  wave V; and when the barrage lands every straggler left in the trenches goes too, so the break is a real break.
- Zombies: the machine guns and ammo crates, remodelled: the gun with its fluted water jacket, rivets, feed block, crank,
  coned flash hider, ladder sight, turned spade grips, a steam hose, a chipped shield, the traversing dial and leg
  clamps; the crate an olive ammunition chest, lid thrown back on rows of brass clips, a belt over the front, iron
  straps, rope handles, a stencilled band, two ammo cans beside it.

## v1.4.3: Boss theme and the results tablet

2026-12-18 · `6095f2b`

- **Zombies: a boss theme for the Major's fight.** Original 8-bit, D minor, 132 BPM: it builds while the crater shakes,
  then power-chord stabs, a galloping bass and a heroic minor melody. It hits a beat after the Major's scream, as he
  starts to move, and fades out when he dies. In the Zombie Lab:
  Boss fight (the Major and his horde, with the theme) and Boss theme on its own.
- **Zombies: a results tablet** at the end (extracted or overrun), like TDM's, over the menu's view of the map: everyone's
  points, kills, headshots, times downed, deaths and pick-ups, awards, the game's and the squad's totals, and the map vote.
- Losing the connection no longer says the host removed you (the kick code clashed with Colyseus' own).

## v1.4.2: No shelling warning in the Major's fight

2026-12-18 · `bd71776`

- Zombies: the "you're in the open" artillery warning no longer shows in the finale once the telephone's got through
  (the shelling has stopped).

## v1.4.1: Extraction cutscene and the Major's slam

2026-12-18 · `351e340`

- **Zombies: extraction cutscene.** The helicopter lifts off and flies away, the camera following it from the ground.
- Zombies: the Major climbs out of a mud crater; his slam ripples out through the ground (blocks jump up, jump it);
  after air support thins the horde a steady churn keeps it coming; the key moments' titles stay up three times as long.
- Zombies: the Major no longer teleports; the bunker shuts behind the squad for the extraction (and gas gets into it
  during the fight); the gas over the south clears before the fight.

## v1.4: The finale

2026-12-18 · `4d1635c`

- **Zombies finale.** Second generator, field telephone, sirens, the quiet, then the Major and his horde up top.
  A helicopter brings a searchlight and door gun, then extracts the squad.
- **Stims.** Carry two (one free from the medical supplies, one from the airdrop); hold E when down to get back up.
- **Spectating.** Watch any game (up to 4 watchers, host can turn it off), over the shoulder or in first person
  with their gun, ammo and health. Zombies' dead watch the squad.
- **Menu.** A HOST tab for hosted games (PLAY is matchmaking only); HOW TO PLAY moves to a "?" button;
  the PRACTICE button shows its map.
- Zombies: the dead hurt in chunks, exit gates start shut and can be set in the break, Gasser clouds fixed.
- Zombies, after the first full playthrough: no Major in wave 10, the finale's Major has 2x health (headshots on him 2x) and a smaller,
  plainer horde (mostly Shamblers and crawlers), the helicopter comes from close by if he dies early, zombies shot at
  a barricade fall back off it.
- Zombies: the finale's Major makes an entrance (the crater shakes and glows, he climbs out, then screams) and the horde
  waits for him; zombie voices about 40% quieter (not his).
- Zombies: the second generator stands in the command dugout facing out; finished work lamps (and the exits' lamp on a
  bracket); no strip across the top of the dugout doorways; a more detailed helicopter body; the bunker's north door
  shuts behind the squad; the quiet before the Major cuts to 3, 2, 1 once everyone is up top; both generators and the call for extraction get a
  title like a wave's.
- Cheats: `/give stim`, `/finale` and `/finale boss`.

## v1.3: The north and the Twins

2026-12-17 · `564ea69`

- **Zombies, the north (campaign part 3).** Mounted machine guns on the north front line (repair, mount,
  endless ammo) with first-person arms on the gun. The Crossing's wave is a breather, and after wave 5 the horde
  grows by 2 a wave instead of 8.
- **Twins.** New secondary: a pistol in each hand. They alternate while you hold fire, right-click fires both.
  Own first-person pose, low-ready run and draw twirl. On the bunker wall in Zombies.
- **`/creative`.** God mode, flight, ammo and grenades in one command (behind ALLOW CHEATS).
- Zombies: markers survive rejoining. Gunshots are pre-rendered with a bigger audio buffer off Windows.

## v1.2: The Crossing

2026-12-16 · `beb3435`

- **Zombies campaign, part 1.** Hold E to buy, a fortress front line with two corner barricades, exit gates you
  open and close, airdrops for the wave, a warning when you're in the open.
- **The Crossing.** After wave 5 the generator opens the iron bunker doors, poison gas rolls over the south and
  wave 6 chases the squad north. A barrage ends every wave and kills anything left up top.
- Chalk arrows to the tunnels and the generator. Look at the generator to see its state.
- **Match loading tablet** with in-game map art.
- **Chat commands** behind a host ALLOW CHEATS switch; `/fly` is Minecraft-style creative flight.

## v1.1: After the first squad playtest

2026-12-15 · `176ada4`

- **Zombies, tuned after the 5-player playtest.** Points per hit, endless pistol ammo, gun throwing, ammo crates,
  louder shelling.
- **Special zombies, airdrops, zombie audio**, and look-to-buy wall guns on racks.
- **Faster loading.** Tiered preloading behind the tablet loader, WebP lightmaps.
- **Teams.** Switch sides any time; uneven teams are allowed.
- Mudline: a wider 3 m front line with less zig-zag.

## v1.0: Team Deathmatch and the tablet

2026-12-14 · `e3c6a54`

The first full release. Team Deathmatch is complete, and every screen in the game now lives on one
Bodycam-style handheld tablet.

- **The tablet is the main menu.** PLAY, LOADOUT, CHARACTER and SETTINGS on one device, plus HOW TO PLAY.
  The loading screen is the tablet with a loading bar.
- **PLAY tablet.** Modes first, then maps. FIND MATCH matchmakes with no room picking; HOST A GAME sets custom
  rules shared by code. Zombies becomes an official mode, tagged BETA.
- **Scoreboard tablet** with ping and segmented bars. New Settings and How to Play pages.
- **LOADOUT customize overhaul.** Attachment options in one sideways row; grenade cards like the weapon cards,
  with each grenade's colour band.
- **Keyboard-first tablet.** Navigation everywhere, Q / E for tabs, a sound for every action, custom slim scrollbars.
  The in-match tablet is as big as the menu one, and its corner button leaves to the main menu.
- **HUD in the tablet's style.** Minimal and immersive: bare numbers and silhouettes, thin segmented health and
  reload lines, slots 1 to 6 in one column, ammo bottom centre, kill feed in the corner. Minimap off.
- Zombies: its own gun set-up, the Auto-12 in place of the Sparrow, and a solo buff.

## v0.7: Zombies preview

2026-12-14 · `2212b5b`

- **Zombies on Mudline.** Horde engine (shared nav grid, flow field, struct-of-arrays sim), WW1 zombie models,
  a horde director with surges and loners, points, gates, wall buys, limited ammo, down and revive.
- Barbed wire along the trench lips, ground fog, deep mud on the flanks, artillery on the surface,
  fire steps and breaches you repair.
- First build where Zombies runs outside the dev server.

## v0.6: First playtest build

2026-12-14 · `fbacf6d`

- **Grenades.** Frag, smoke, molotov and flashbang on three slots, with cooking, an aim arc and a server-owned
  flight. Bullets and frags carve holes in smoke.
- **HUD.** Health with your head, icon kill feed, streaks, killcam card, team heads beside the score, chat.
- **Mudline**, a dark WW1 trench map, with a day / night map picker. Thunderstorms, baked acoustics,
  recorded footsteps.
- **Server bots** that fill the room.
- **Original 8-bit soundtrack** for the menu, victory and defeat.
- **New palette** (monotone greys, red only on what matters) and a main menu in the tablet's style.
- **End of match.** Results tablet with awards and everyone's stats, map vote, slow-motion finale where the
  losing team bursts into cubes.
- Separate dev and playtest ports, plus a tunnel script for friends.

## v0.5: Characters

2026-12-13 · `5882689`

- Skinned blocky characters in Minecraft-format skins (classic and slim), with default SWAT / SAS / insurgent
  skins and hitboxes that match the model.
- New main menu with your character in the centre, a skin locker and skin uploads relayed to the room.
- First-person arms in your own skin, third-person animation, first-person reloads, shells, bolts and pumps.
- Karambit, sprint accuracy penalty, Saffron night lighting.
- Checked: 60 fps on the M4 Air with 16 characters on screen.

## v0.4: Arsenal I

2026-12-12 · `d0935c3`

- Gun feel from real CS 1.6 / Condition Zero numbers and recoil model.
- 14 guns plus the Sixer revolver, loadout tablet (Bodycam-style), room health setting.
- Weapon customization: optics with a lens shader, suppressors, grips, lasers and flashlights,
  reticle styles, trade-offs shown as stat changes.

## v0.3: Combat core

2026-12-12 · `d8237b4`

- Server-authoritative hitscan with lag compensation, health with regen, death cube burst, respawns.
- **Team Deathmatch** match flow, team name tags, kill feed, scoreboard, LAN play on fixed ports.
- Dev-only F4 live tuning panel. Latency test passed at 150 ms.

## v0.2: Online rooms

2026-12-11 · `adc027f`

- Colyseus rooms: room list, create, join by code or invite link.
- Authoritative 60 Hz server with client prediction and reconciliation; blocky avatars with name tags.

## v0.1: Single-player sandbox

2026-12-11 · `7a72e58`

- Three.js + Rapier sandbox: FPS controller (walk, sprint, jump, crouch, slide), hitscan rifle with recoil and ADS,
  training dummies, HUD, settings, perf overlay. 60 fps on the M4 Air.
