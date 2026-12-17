# NEXT: handoff for the next session

_Last updated 2026-12-12 (M3 closed out; most of M4 done: CS-based arsenal, loadout tablet, room health, Bodycam-style weapon customization). Read this first, then `docs/trd/TRD-003-combat-core.md` (§5 progress,
§7 decisions), `docs/design/*` and `docs/ARCHITECTURE.md`._

## TL;DR

- **Loading (2026-12-15, owner):** everything preloads in tiers behind the HTML loading tablet, which now also shows
  for every match (map card, real progress). Lightmaps are lossless WebP, sound maps gzipped, models gzipped by the
  playtest server, libraries cached separately. Read [docs/design/LOADING.md](design/LOADING.md) + ADR-0010 before adding
  assets: new files should go through `assets/Cache.ts` (or the model / map caches) and into `warmUp()` in main.ts.

- **The tablet is the main menu (2026-12-14, owner):** one device for everything. On the menu the loadout tablet (LoadoutPanel) is always up with PLAY, LOADOUT, CHARACTER, SETTINGS and HOW TO PLAY tabs; in a match Esc opens it on MATCH (+ LOADOUT, CHARACTER, SETTINGS). PLAY is ui/PlayTablet.ts as an embedded page; CHARACTER holds the pedestal stage, your name and the outfits (moved in from the old side cards, which are hidden). The old #menu panels and the settings / help windows are no longer shown.
- **PLAY tablet (2026-12-14, owner):** Zombies is an official mode (tagged BETA). The menu's PLAY opens a tablet (ui/PlayTablet.ts, same shell as the loadout tablet): pick a mode (Team Deathmatch / Zombies) or Practice, then a map. FIND MATCH = matchmaking (joins the busiest matchmade game in that mode and map, else starts one; TDM fills with normal bots); HOST A GAME = every rule, shared by code (room metadata `hosted: true`, which matchmaking never joins). The old open-rooms list and create-room modal are gone; join by code stays on the menu.
- **HOST tab (2026-12-17, owner, like Bodycam's tablet: matchmaking and hosting on separate tabs):** PLAY is now
  matchmaking only (mode, map, FIND MATCH; practice). The new menu-only HOST tab (a second PlayTablet, `flavor`
  'host') lists every hosted game (all modes) full height with map, code, rules, JOIN / WATCH, plus GOT A CODE? under
  them; HOST A GAME on the right is a tile per mode, then the rules form. The tab shows a red count while games are up.
- **Server tick fix (2026-12-14):** the game server ran at ~38-41 Hz, not 60, on Windows (a 16.7 ms interval fires late), so bots, match clocks, respawns, regen, grenades and the horde all ran at ~65 % speed. MatchRoom now runs a fixed 60 Hz step against the real clock. Check with `npx tsx scripts/server-tickrate.ts [port]`.
- **Zombies (M7, 2026-12-13):** design signed off in [docs/design/ZOMBIES.md](design/ZOMBIES.md); build plan in
  [TRD-006](trd/TRD-006-zombies.md) (phases Z0–Z4) + ADR-0009. Z0 models + the shared horde engine are built; the **Zombies test mode** is playable on the dev server (Room settings →
  Mode, dev builds only) and the Zombie Lab is at `/zombies.html`. **Z1 gameplay is in (2026-12-14):** points, wall-buys
  with limited ammo, 3 comm-trench gates, down / revive / bleed-out / solo self-revive, THE LINE FELL + new game (TRD-006
  §9). Left: the `Mode` split refactor, then Z2 (wire, gas + masks, the fallen, breaches). Test: `npx tsx scripts/zombie-z1-test.ts`.
- **Bots (2026-12-13, B1 built):** Room settings → Bots (Off / Easy / Normal / Hard, off by default) fills empty slots
  with server-side bots that humans replace. CS 1.6 bot ideas + numbers, automatic nav grid per map, ~0.6 ms/tick for
  15 bots. Code: `apps/server/src/bots/`. Read [docs/design/BOTS.md](design/BOTS.md) (defaults approved by the owner,
  the owner) and ADR-0008. Test with `npx tsx scripts/bot-soak.ts` (private room) / `scripts/bot-bench.ts`.
- **Where we are:** M1 ✅, M2 ✅, Arsenal prep ✅. **M3 Combat core 🚧**: players can kill each other through the server
  (lag-compensated hitscan, health/regen, deaths, killcam, respawn, kill feed, Orange vs Teal teams, KV-47 + Karambit).
- **Done since the handoff:** **(A) TDM match flow** (room settings, match clock + kill limit, results screen with awards,
  auto-restart, team switch, host restart) and the top-centre score/timer bar from B. Plus **LAN play on fixed ports**.
- **Then (step B, owner-requested):** team-coloured name tags (enemy tags only while actually visible), other players hold
  whatever they hold, **positional audio** for other players' shots, and a **pistol secondary** (loadout = primary / secondary / melee).
- **Owner confirmed:** 60 fps on the M4 Air and LAN multiplayer between the Mac and this PC both work.
- **Then (step C):** the dev-only **F4 / ` tuning panel**.
- **Then: CS 1.6 / CZ feel (owner request).** Weapons now use the real CS 1.6 numbers and logic: damage, ×4 headshots,
  stomach/legs zones, range falloff, everyone treated as wearing kevlar + helmet, CS KickBack recoil + view punch, CS
  spread/accuracy (rifles: shots fired; pistols: time between shots), and weapon-based move speed (+ our sprint).
  KV-47 = AK-47, Service = P228, Karambit = CS knife. Everything is in **docs/design/CS16_REFERENCE.md**.
- **Then: balance pass (owner).** Blocky heads are easy to hit, so headshot ×2.5 for everything (CS ×4), with ground rules
  AWP = one-hit kill anywhere, Scout = one-hit headshot; weak-vs-armor pistols/SMGs buffed via armor ratio; knife slash 40.
  Only guns in both CS and our asset pack get ported (Long Pump, Sawn-Off, revolvers dropped). Table in CS16_REFERENCE.md.
- **Then: loadouts + the whole arsenal (most of M4), room health setting, Sixer revolver.** B opens the loadout screen
  (14 guns: rifles, snipers, shotguns, SMGs, pistols + the new Sixer). See "Loadouts and the arsenal" below and TRD-004 progress.
- **M3 is closed out (2026-12-12).** Latency test done (see D below): prediction exact at 150 ms; lag compensation needed a
  bigger rewind cap (12 → 30 ticks) and now registers 21/21 shots on a strafing player.
- **Then: weapon customization (M4).** R4 + Whisper attachments (optics with a lens shader, suppressor, grips, lasers /
  flashlights), trade-offs on the stat bars, reticle customization, `Z` aim toggle. Owner decisions in
  `docs/design/WEAPONS.md` → Attachments; tech in ADR-0006; details in "Attachments" below.
- **Heads-up: a second Claude session works on maps** (Saffron, lightmaps, props) in this repo. Stage only your own files
  (never `git add -A`). The Vite watcher sometimes misses edits on this PC: if the browser serves old code, restart
  `npm run dev` (kill whatever holds ports 5174 / 2568 first — NOT 5173/2567, that's the tunneled playtest build).
- **What's next (owner to choose):** the rest of **M4** (frag + smoke grenades as a 5th tile in the tablet's equipment strip,
  attachment slots for more guns), then **M5 deploy** (production build with NODE_ENV=production so the dev tuning is off,
  hosting, HTTPS). Owner confirmed 60 fps on the Mac (2026-12-12); licence is MIT. Still owner-side: 8-player perf in the first office game. Detailed designs are below. Then **M4 Arsenal I** (TRD-004).
- Repo: https://github.com/Bad-Astronomer/Block-Ops (public, `main`, last pushed commit `6b973bd`).
- Run: `npm run dev` (server :2568 + client :5174). Dev showcase hotbar: `http://localhost:5174/?dev` → Practice.
- **Playtest build (friends, via tunnel):** `npm run playtest` (build + server :2567 + preview :5173) and `npm run tunnel`
  (Cloudflare quick tunnel → :5173; the page reaches the game server via the `/gs` proxy). Only push builds there
  after asking the owner — friends may be mid-match. Restarting playtest keeps the URL; restarting the tunnel changes it.
  Model viewer: `/armory.html`.
- **LAN play (owner plays from the M4 Air + this PC):** ports are fixed (dev: Vite `strictPort` 5174, server 2568; playtest: 5173/2567, all on all
  interfaces). The server prints `LAN: play at http://<ip>:5173` on start; this PC is currently `http://192.168.1.201:5173`
  (DHCP, so it can change). The client finds the server on the same host as the page. Windows Firewall already allows
  `node.exe` on the Public profile. `navigator.clipboard` doesn't work on plain-http LAN addresses, so COPY falls back to `execCommand`.

## Planned next: Characters (CH, 2026-12-12)
- Owner chose **Minecraft-format skins** for players and dummies (PNG upload only, classic + slim arms, no host switch).
  Plan: `docs/design/CHARACTERS.md` (owner decisions, skin layout, animation list), `docs/trd/TRD-005-characters.md`
  (phases CH1–CH6), `docs/adr/0007-character-rendering.md` (one rigid-skinned mesh per character).
- **Owner decisions:** no team markings (name tags; maybe a bandana later), hitboxes as proposed, death cubes in skin
  colours, default skins = SWAT / SAS operators + insurgents (original designs). Teal wears operators, Orange insurgents.
- **CH1 built** (see TRD-005 §9): `render/character/*` replaces `render/Avatar.ts`; dummies are characters; shared
  hitboxes follow the model; `/characters.html` viewer.
- **CH2 built** (TRD-005 §9): new main menu with your character in the centre (Quick Play, Practice, rooms, create;
  locker with skins + uploads + drop-anywhere; How to play + Settings modals); skins relayed to everyone in the room
  (`net/Skins.ts`, server `rooms/skins.ts`, `maxPayload` 32 KB).
- **CH3 built:** first-person arms in your skin (`render/character/FirstPersonArms.ts`, TRD-005 §9).
- **CH4 built:** third-person animation (TRD-005 §9); new snapshot flags RELOADING / SWING / STAB and input bit
  `BTN.ALT` (fixes online knife stabs).
- **CH5 built:** first-person reloads, shells, bolt / pump, knife slash / stab (TRD-005 §9). Next: **CH6** (16-character
  perf check on the M4 Air, close-out), then M4 grenades or M5 deploy (owner's call).
- **Testing etiquette:** never use Quick Play in tests: the owner may be playing and it joins their room. Create a
  private room with `blockopsLobby.create(...)` instead.

## Working agreement with the owner (important)

- **The owner decides gameplay, feel and look** (weapons, TTK, feedback, modes, art). Present options with a
  recommendation and wait for their call. Engineering internals (netcode, perf) are ours to decide; explain them afterwards.
- Audience: **an office crowd on a relaxing break**. Forgiving, readable, low-stress. ~15-minute matches. No flashbangs, no FF.
- **Movement stays simple** (ADR-0003). **60 fps on a MacBook Air M4** is the hard requirement.
- The owner likes the **dev servers left running** while building (background `npm run dev`, 2 h limit) and judges visuals from screenshots.
- Commit with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. The owner has been happy for us to push to `main`.
- When asked to "document / handoff", update this file plus the TRD, roadmap and README, then commit and push. Don't build features.

## Owner decisions in force (see TRD-003 §7 and docs/design)

- Assists = ≥ 30 damage to the victim within the 5 s before someone else kills them.
- **No "custom rules" badge** when the host tunes with F4.
- Showcase hotbar only on the **`?dev` practice route**. Normal play = KV-47 (`1`) + Karambit (`3`). M4 loadouts replace it everywhere.
- Teams **Orange vs Teal**. Friendly fire off. Your own frags will hurt you (M4).
- Spray = learnable pattern plus small **seeded** jitter (integer-only PRNG). Drop the jitter if it ever desyncs.
- Matches: time limit (default **15 min**) **or** kill limit (default **75** team kills), whichever comes first. Settings are chosen at room creation.

---

## What M3 has built so far (how it works)

**Shared (`packages/shared/src`)**
- `weapons/defs.ts`: `KV47` (31 dmg, ×2.5 head, 600 RPM, 30 rounds, 1.8 s reload, auto/semi, **AK_PATTERN** of 30
  per-shot [pitch, yaw] kicks, `recoil.scale` 0.85, `jitter` 0.12) and `KARAMBIT` (slash 40 / 0.4 s / 1.9 m, stab 70 / 1 s / 1.7 m,
  backstab kills). `LOADOUT = [KV47, KARAMBIT]` (slot 0 / 1).
- `weapons/rng.ts`: `hash3` + `mulberry32` + `shotRng(playerId, inputSeq, k)`. Integer-only, so browser and Node agree bit-for-bit.
- `weapons/WeaponState.ts`: `tickWeapon(loadout, state, input, moveCtx, dt, rngFor)` runs a deterministic **60 Hz** state machine:
  slot switching (draw time), ADS blend, auto/semi, cooldown from RPM, ammo, auto-reload at 0, bloom, spray index (resets
  0.35 s after the last shot), melee swings. Returns `shots` (spread offsets + view kick) / `swing` / events.
- `combat.ts`: `COMBAT` constants (maxHp 100, regenDelay 3 s, regenRate 25/s, respawn 3 s, protection 2 s, assist 30 dmg / 5 s,
  maxRewindTicks 30), `TEAMS`, `eyeOf`, `aimDir(yaw, pitch, spreadX, spreadY)`, `rayHitPlayer` (axis-aligned **head cube 0.44 m +
  body column 0.6 m wide** to shoulder 1.38 m; crouch drops it all by 0.6 m).
- `protocol.ts`: `InputCmd = [seq, buttons, yaw, pitch, renderTick]`. Buttons: move/jump/crouch/sprint/ADS + `FIRE`, `RELOAD`,
  `MODE`, `SLOT_MELEE`. Server→client `hit`, `dmg`, `death`, `spawn`. `ack` now = `[seq, bodyState, hp, mag]`. Roster has
  `team/kills/deaths/assists`. Snapshot flags add `DEAD`, `PROTECTED`, `MELEE`.

**Server (`apps/server/src/rooms/MatchRoom.ts`)**
- Per input: `PlayerBody.tick` then `tickWeapon` with `shotRng(player.id, seq, k)`. Any shot or swing **cancels spawn protection**.
- **Lag compensation:** a 64-tick pose history per player. A shot rewinds others to `clamp(input.renderTick, now−12, now)`
  (interpolated), then: map ray (Rapier, map-only filter) → nearest enemy hitbox → damage. Teammates are skipped.
  Shot visuals are broadcast as `shot` to everyone but the shooter.
- Melee: same trace with range 1.7–1.9 m, hitbox pad 0.15. Backstab = attacker→victim direction · victim facing > 0.5 → 999 dmg.
- Health: regen after 3 s. Death → `death` broadcast (killer, victim, weapon, head, assist, position), deaths/kills/assists counted,
  roster re-broadcast. Respawn after 3 s at the spawn furthest from living enemies, full HP, fresh weapon, 2 s protection, `spawn` sent.
  Falling below y = −25 counts as a death with killer 0 ("the void").
- Teams auto-balanced on join (smaller team).

**Client (`apps/client/src`)**
- `game/Weapon.ts`: wraps the shared state with the same seed as the server. Local Rapier ray for walls/practice dummies, plus
  `RemotePlayers.hitTest` for **predicted hitmarkers** on enemies at their rendered pose (the same pose the server rewinds to).
  Recoil kick is applied to the view, and `recoilDebt` recovers it when you stop firing (client-only feel).
- `game/Game.ts`: per tick it builds `WeaponInput` (fire / alt / R / V / slot), sends the input **before** the weapon tick (so pitch
  is pre-kick, matching the server), then ticks the weapon. Handles `hit` (marker if not already predicted), `dmg` (HP + directional
  glow), `death` (kill feed, cube burst, my death → killcam + death card, my kill → skill pop-ups), `spawn` (teleport, reset).
  Killcam = live camera at the death spot turning toward the killer. Slots `1`/`3`/`Q`/wheel. Dev hotbar only on `?dev` practice.
- `net/RemotePlayers.ts`: `renderTick` (sent with inputs), `hitTest`, avatars hidden while `DEAD`, shimmer while `PROTECTED`.
- `render/Effects.ts#cubeBurst` (200-instance pool, per-instance colour). `ui/Hud.ts`: HP, `damageFrom(angle)`, low-HP vignette,
  `killFeed`, death card + countdown, fire-mode label, team scoreboard with K/D/A.

**Verified** (two tabs on localhost): 4 body shots kill (31/31/31/7). Headshot ◆ shows in the kill feed. Victim HP 69→38→7→0. Killcam frames
the killer, the death card shows the countdown, respawn at 3 s with protection. Offline: knife kills a dummy in 3 slashes, semi = 1/click,
auto ≈ 10/s, reload → 30.

---

## Remaining M3 work (designs ready to implement)

### A. TDM match flow ✅ (built 2026-12-12, see "How match flow works" below; original design kept for reference)
- **Room settings at creation** (client `main.ts` + `index.html`): extend the Create row into a small settings panel: time limit
  (5/10/**15**/20/30 min), kill limit (25/50/**75**/100/150), max players (existing), mode = TDM (only option for now), map = Arena.
  Add `timeLimit` and `killLimit` to `CreateRoomOptions` (`shared/protocol.ts`), and store them in room metadata so the lobby list can show them.
- **Server match state machine** (`MatchRoom`): `phase: 'playing' | 'results'`, `endsAtTick`, `teamScores[2]`.
  On a kill, add +1 to the killer's team (no point for suicides or the void). End when the time is up or a team reaches the kill limit.
  `results` phase lasts ~10 s (freeze inputs, players invulnerable), then reset scores and K/D/A, respawn everyone, start a new `playing` phase.
- **New message `match`**: `{ phase, scores: [o, t], endsAt (server tick), killLimit, timeLimit, winner?, mvp? }`.
  Send it on every change, plus a 1 Hz timer sync (or compute client-side from `endsAt` and the snapshot tick offset).
- **Results screen** (client overlay): winning team banner, top fragger, best K/D, most headshots (track headshot kills on the
  server). Auto-hides when the next match starts.
- **Team switch** (Esc menu): a "Switch team" button sends `team` to the server. The server always allows it (uneven teams are fine, owner 2026-12-15),
  then respawns that player.
- **Host:** the first player in the room is host (`hostId` in `match`). Host-only "Restart match" and later "Change settings" in the Esc menu.

### B. Rest of the HUD + pistol ✅ (built 2026-12-12)
- ✅ **Top centre:** `ORANGE 12 · 14:32 · 9 TEAL` in team colours, my team underlined, clock turns red under 30 s.
- ✅ **Name tags (owner's calls, 2026-12-12):** screen-space DOM labels (`ui/NameTags.ts`, `#nametags` in the HUD), styled like
  Valorant/CoD: uppercase name with a dark outline + team-coloured arrow, no box (underline removed at the owner's request). Crisp and the same size at any distance.
  **Teammates: always on, even through walls. Enemies: any enemy you can actually see** (in front of the camera + clear map ray
  to head or chest; `RemotePlayers.updateTag` + `Game.losFor`, Rapier `castRay` excluding my capsule, ~1.5 µs per ray).
  **Beyond 35 m (`TAG_FAR_DIST`) a tag collapses to its arrow; aiming at that player** (`rayHitPlayer` from the camera with a
  distance-scaled pad) **brings the name back.** Fade ~0.07 s; hidden while dead. DOM is only written on change (transform
  per moving tag, class/opacity rarely, no layout reads). The camera matrix is updated before projecting, so tags don't lag when turning.
  (The first version used 3D sprites; the owner found them ugly and unreadable at range.)
  **Size:** follows viewport height (`clamp(8px, 0.6vh + 3.5px, 11px)`, arrows in `em`): ~8.5px on the MacBook Air, ~11px on
  a 1440p monitor (owner: the 13px version was too big on the Air).
  **Bug fixed:** a joiner's own team wasn't applied until the next roster (first kill/death), because the first `roster` can arrive
  before `Game.startOnline` installs `net.onRoster`. Joiners on Teal then treated enemies as teammates (tags always on, through
  walls). `startOnline` now calls `net.onRoster()` once after wiring the handlers.
- ✅ **Other players' weapons:** snapshot flags carry the held slot (bits 7–8, `snapSlot()`); `Avatar.setWeapon(slot)` swaps to
  the catalog model for that loadout weapon (cached shared geometry) with a per-class hold pose (`HOLD` table in `Avatar.ts`).
  Generic: works for any weapon id that's in `WeaponCatalog` (`MODEL_ALIAS` maps karambit → knife).
- ✅ **Positional audio:** other players' shots go through a `PannerNode` (equal-power, inverse distance, ref 6 m) at the shooter's
  avatar plus a distance low-pass (air muffling); the `AudioListener` follows the camera every frame. Pistols have their own
  lighter "crack" (`ShotKind`). Safari fallback for listener/panner setters included.
- ✅ **Pistol secondary (owner request):** `SERVICE` in `defs.ts`: 28 dmg ×2.5 head (4 body / 2 head), semi, 400 RPM cap,
  12 rounds, 1.4 s reload, 0.3 s draw, tighter recoil recovery. **Default numbers, not owner-tuned yet** (F4 panel will cover it).
  `LOADOUT = [KV47, SERVICE, KARAMBIT]`, `SLOT = { primary: 0, secondary: 1, melee: 2 }`. Keys **1 / 2 / 3**, **Q = last
  weapon**, wheel cycles. `WeaponState` now keeps **ammo and fire mode per slot** (`mags[]`, `modes[]`); switching resets the
  cooldown. Inputs carry the slot in 2 bits (`BTN.SLOT_SHIFT` 12). The server keeps the held slot through respawn (matches the
  client's `Weapon.reset()`), so draw timers stay in sync. In the `?dev` hotbar, every pistol model fires the Service profile.
- **Verified (two tabs over LAN, 2026-12-12):** Bob on `2` → Alice sees slot 1 and the pistol model; 4 pistol body shots kill
  (28, 28, 28, 16), kill feed says Service; enemy tag 1 when Bob is in view, 0 when Alice turns away; LOS ray blocked by walls;
  teammate tag depthTest off + always on; panners created and the listener follows the camera. The owner (playing live) showed up
  with an AK and an orange teammate tag. Screenshot: other player holding the pistol at arm's length.

### C. F4 tuning panel ✅ (built 2026-12-12) — DEV ONLY
- **Owner decision:** tuning is a development tool. It exists only on the dev server (`npm run dev`), for anyone connected to it,
  with no key or host check. It's **not in production**: the client panel is a dynamic import behind `import.meta.env.DEV`
  (verified absent from `npm run build` output), and the server ignores `tune` when `NODE_ENV=production` (set that in the M5 deploy).
- **Toggle:** `F4` or `` ` `` (backtick; the Mac's F4 is a system key). Opening releases the mouse and keeps the game running behind
  the panel; click the game (or close the panel) to grab the mouse again; Esc closes it (falls back to the pause menu if pointer lock is refused).
- **What's tunable:** `packages/shared/src/tuning.ts` `TUNABLES` (66 entries, each with min/max/step): Combat (max HP, regen
  delay/speed, respawn, spawn protection, assist threshold), KV-47 and Service (damage, head ×, RPM, mag, reload, draw, recoil
  strength/randomness/recovery/ADS ×, spread standing/moving/air/ADS ×/crouch ×, bloom per shot/max/recovery, aim zoom),
  Karambit (slash/stab damage/interval/reach, backstab toggle), Movement (walk/sprint/crouch speed, ADS speed ×, jump, gravity,
  ground accel, air control, friction, speed cap, slide boost/duration/cooldown/min/max). Not included: recoil pattern shape, visual-only feel.
- **How it syncs:** the shared defs are plain mutable objects (`MOVE` lost its `as const`). `applyTuning(overrides)` resets every
  tunable to its import-time default and applies the override map; server and clients call the same function. Online, the panel applies
  locally and sends `tune {path, value}` (throttled to 10 Hz while dragging) or `{reset: true}`; the server sanitises (whitelist +
  clamp), applies, and broadcasts the **full override map to every room** (the defs are process-wide). Late joiners get the map on join.
  Overrides reset when the last room closes, and on the client when you leave a room. Offline/practice: local only.
- **UI:** right-side panel, collapsible groups with "n changed" + group RESET, per-row ↺ reset, changed rows highlighted, number box
  + slider. **COPY JSON** copies only the changed values (`{"KV47.damage": 33, ...}`), so paste it to the assistant to bake into
  `defs.ts` / `combat.ts` / `movement.ts`. If the clipboard is refused, the JSON appears in a selected text box. No custom-rules badge.
- **Verified (two tabs over LAN):** panel opens in the menu (offline) and online; walk speed 9 + KV-47 damage 500 → clamped to 150,
  both rows marked changed; Bob received both broadcasts and walked at 9.04 m/s with **0.00 cm reconciliation corrections**;
  RESET ALL broadcast `{}` and restored 5.8 m/s. Production build contains no panel code.

### D. Latency test ✅ (2026-12-12)
- `?lag=150` (and optional `&jitter=20`) on a client URL delays every room message by half each way, order preserved
  (`Net.ts` `SIM`, `NetSession.on/send/later`). Test-only; harmless to leave in (needs the URL param).
- Results: 0.00 cm max reconciliation correction while sprinting/jumping/turning; strafing-target hit test 6/20 registered with
  the 12-tick rewind cap → **cap raised to 30 ticks** → 21/21, no false positives. Details in TRD-003 §5.

### E. Close-out ✅ (2026-12-12)
- TRD-003 marked done (§5 results, §6 acceptance), roadmap M3 ✅, README badge "M3 done · M4 arsenal in progress".
- Left to the owner: 8-player performance in a real office game; Safari 60 fps check.

---

## After M3: M4 Arsenal I (TRD-004, WEAPONS.md, ASSETS.md)
Data-driven `GunDef` for the batch: R4, Longbow (AWP), Sparrow (Scout), Breacher (pump, pellets), Buzz-5, Hand Cannon, G-18 (burst).
Fire modes incl. burst. Loadout screen (primary/secondary/melee/grenade). Frag + smoke (2 per life, short throw, server-simulated).
The `WeaponState` machine already handles auto/semi and slots; add `burst`, `pellets`, falloff, pump/shell reloads, scope zoom.
Models already exist (`WeaponCatalog.ts`). Replace the `?dev` hotbar with real loadouts.

## How match flow works (step A)
- **Shared:** `MATCH` in `combat.ts` (allowed time/kill limits, defaults 15 min / 75, `resultsTime` 10 s). `CreateRoomOptions`
  gains `timeLimit`, `killLimit` (+ test-only `matchSeconds`). `RoomMetadata` gains `mode`, `timeLimit`, `killLimit` (lobby list
  shows `TDM · Arena · 15 min · 75 kills · CODE`). New `MatchMsg { phase, scores, remaining, timeLimit, killLimit, hostId, winner?, awards? }`.
- **Server (`MatchRoom`):** `phase` `'playing' | 'results'`, `phaseEndsTick`, `scores`, `hostId`, per-player `headshots`.
  A kill by another player gives their team +1 (void/suicide: nothing). Time up or kill limit → `endMatch()` picks the winner
  (−1 = draw) and awards (top fragger, best K/D, headhunter; needs ≥ 1 to qualify). During results, inputs are replaced with
  neutral input (gravity still applies, matches what the client sends), damage is off and respawns wait. After 10 s
  `startMatch()` resets scores/K/D/A and respawns everyone. `match` goes out on join, every change, and every 5 s.
  Limits from the client are only accepted if they're in the allowed lists (`pick()`).
- **Host:** first player; when the host leaves, the longest-staying player takes over. `restart` (host only) → `startMatch()` +
  a `notice` to everyone. **Team switch:** `team` message, refused with a `notice` if teams would differ by more than 1;
  otherwise the player respawns on the new team (no death counted).
- **Client:** `NetSession.match` + `remaining` (counts down locally from the last sync), `isHost`, `switchTeam()`, `restartMatch()`.
  `Game.onMatch` shows/hides the results card (VICTORY / ORANGE WINS / DRAW, final score, awards, "NEXT MATCH IN n")
  and toasts NEW MATCH. While frozen, movement/fire/slot keys are ignored (mouse look still works). Esc menu: SWITCH TEAM
  for everyone, RESTART MATCH for the host. Create panel: Mode (TDM · Arena, fixed), Time, Kills, Players.
- **Verified (two tabs over the LAN address, 2026-12-12):** settings reach the server and lobby list; 1v1 team switch is refused
  ("TEAMS WOULD BE UNBALANCED"); a kill gives Orange 1–0 and the bar/clock update; the clock running out shows results
  (DRAW at 0–0; ORANGE WINS 1–0 for Teal, VICTORY for Orange, with Top fragger + Best K/D awards) and the next match starts
  10 s later with everyone respawned; host restart resets the clock and scores and toasts everyone. Not yet seen by the owner on a real screen.
- Not done (later): host "Change settings" mid-room, kick, a host crown on the scoreboard.

## CS 1.6 feel (2026-12-12)
- **Owner decisions:** headshot ×4 at first, **then ×2.5 after the balance pass** (see CS16_REFERENCE.md); everyone has kevlar + helmet (non-depleting, legs unarmored); port CS 1.6 recoil + spread
  exactly; CS weapon speeds with our sprint on top. Kept from before: 100 HP + regen, RMB aim (zoom + 0.85× spread), V auto/semi.
- **Data:** `docs/design/CS16_REFERENCE.md` (numbers, formulas, units: 1 CS unit = 0.025 m, our-name ↔ CS-name mapping).
  Pulled from ReGameDLL_CS (reverse-engineered CS 1.6) + HLSDK; values only, logic re-implemented.
- **Code:** `defs.ts` (new `GunDef`: damage, armorRatio, rangeMod, rpm, maxSpeed, `accuracy` shots/time, `spread` branches,
  `kick` KickBack/punch, adsSpreadMul; `MeleeDef` backstabMul/armorRatio/maxSpeed; `speedMulOf`), `WeaponState.ts` (shots,
  accuracy, lastFire, delayFire, decay timer, KickBack direction, `punchPitch/punchYaw` in degrees with PM_DropPunchAngle decay;
  shots carry `aimPitch/aimYaw` = punch at fire time; spread = two-uniform "circular gaussian"), `combat.ts` (`HitZone`,
  `rayHitPlayer` returns a zone by hit height, `bulletDamage` / `meleeDamage`, `COMBAT.headMul/chestMul/stomachMul/legsMul/
  armor/armorBase`), `movement.ts` (`MoveInput.speedMul`, not on the wire: client and server both derive it from the held slot
  before the movement step; walk 6.25 / sprint 8.45 / crouch 2.2 m/s base). Server: aims at view + punch, CS damage, backstab
  dot > 0.8 → ×3. Client: camera shows the punch (no more permanent recoil into the player's aim), same trace as the server.
  F4 tunables rebuilt for the new fields (spread terms, accuracy, kick up/side/max/flip, armor, zone multipliers).
- **Verified:** numeric check (AK at 15 m: head 108, chest 27, stomach 34, legs 26; P228 head 72 at 5 m / 45 at 30 m; knife stab
  55, backstab 166); AK spray: bullets 1–5 at accuracy 0.35, then 1.25 from bullet 6; kick climbs to ~4.5° then sways with flips.
  Live (two tabs + the owner in the room): AK run speed 5.53 m/s with 0.00 cm corrections; **one AK headshot at 13 m killed**
  (server: 100 dmg, head, killed; kill feed kv47 ◆). After the balance pass the AK needs 2 headshots (68 each).
- **Balance hooks:** `GunDef.zones` (per-gun zone multipliers overriding COMBAT, e.g. Scout `{ head: 4 }`, AWP `{ legs: 1 }`),
  `armorRatio` (buffed for weak guns), `COMBAT.headMul` 2.5.
- **Not yet:** the other 19 guns (M4) should be ported straight from the reference tables; snipers/shotguns need their own
  accuracy/kick types (documented in the reference). Long Pump, Sawn-Off and the revolvers have no CS equivalent (ask the owner).

## Loadouts and the arsenal (2026-12-12)
- **Owner asks:** room setting for health (rules hold regardless: AWP one-taps anywhere, Scout one-taps heads); a revolver
  (Sixer, model revolver-c) slower than the Deagle with more damage, one-tap headshots, one-round-at-a-time reload with cancel;
  "a place to try all guns or straight-up loadouts" → loadouts. Loadout changes: right away within 10 s of spawning if you
  haven't fired, otherwise on respawn. Only guns in both CS and our asset pack (Long Pump, Sawn-Off, Classic, Snub dropped).
- **Shared:** `defs.ts` (`GunDef.class/cs/shellReload/burst/zoomSpeed/pellets/pelletRange/unscopeOnShot/oneHit/zones`,
  `PRIMARIES`, `SECONDARIES`, `WEAPONS`, `makeLoadout`, `isValidLoadout`, `DEFAULT_LOADOUT`, `speedMulOf(def, ads)`),
  `WeaponState.ts` (`shellReloading`, `burstLeft/burstTimer`, `fire()` helper, recover/fixed accuracy, random kick, pellets),
  `combat.ts` (`ONE_HIT_KILL`, pellet falloff, `MATCH.hpOptions`), protocol (`loadout` msgs; `SpawnMsg.loadout/maxHp`;
  `RosterEntry.loadout`; `CreateRoomOptions extends JoinRoomOptions` with `loadout`; `maxHp` in options/metadata/match).
- **Server:** per-player loadout; pending loadout applied at respawn; `LOADOUT_GRACE_TICKS` = 10 s; `firedSinceSpawn`;
  per-room `maxHp`; pellets → one `fireHitscan` per pellet (one `shot` visual each).
- **Loadout tablet (owner redesign, same day):** styled like Bodycam's handheld in our low-poly look (chunky bezel, screws,
  camera dot, scanline/vignette "shader" in CSS, power-on flicker). Home = 3 big slots (primary / secondary / melee); click
  one → picker grid (icon + name) with a hover detail panel: SVG-icon stat bars (damage, fire rate, accuracy, mobility,
  range), head/body hits to kill, magazine, a one-hit rule badge. No instruction text (owner: a tutorial may come later).
  Guns sit on light plates and icons render with brighter lights + a rim light (they were hard to see on dark cards).
  A small chip shows NEXT SPAWN / EQUIPPING only when the choice isn't in your hands yet (`Game.loadoutState`).
- **Client:** `Weapon.loadout` / `setLoadout`; `Game.selectSlot`, `pickLoadout`, `loadoutState`; `ui/LoadoutPanel.ts` (B, Esc
  menu button, death-card hint) + `ui/WeaponIcons.ts`; avatars show the remote player's actual weapon (roster loadout +
  snapshot slot); new shot sounds (sniper, shotgun, SMG) + shell-insert click; one sound per shotgun blast; HUD counts shells
  up during shell reloads. **The `?dev` showcase hotbar is gone** (models are still in `/armory.html`).
- **Verified:** numeric roster table (hits to kill at 10 m); Sixer reload + cancel; G-18 burst timing; Breacher 9 pellets;
  AWP unscopes after a shot. Live: loadout screen 17 cards with icons, practice swap; online room with 200 HP: spawn with saved
  loadout, quick swap applied (LOADOUT UPDATED), swap after firing saved for respawn; **Longbow body shot killed a 200 HP player**.

## Attachments: suppressors (M4, 2026-12-12)
- **Asset pack (owner's pick):** "Gun Attachments" by Pichuliru on poly.pizza (CC0, 18 models: 2 suppressors, reflex ×2,
  red dot ×2, holographic ×2, magnified ×2, scopes ×2, lasers ×2, flashlights ×2, foregrips ×2). Originals in
  `assets-src/weapons/pichuliru/`, served from `apps/client/public/models/weapons/attachments/`; `loadWeaponModel` accepts
  `'attachments/<name>'`. Same bake as the guns (one vertex-coloured draw call, longest axis → −Z).
- **Suppressors (owner: R4 + Whisper; now a barrel attachment, see below):** `GunDef.suppressor`. **Owner rule: suppressed = a bit less damage, better
  accuracy** (replaces CS's silenced stats, which were inconsistent): R4 30 dmg (vs 32), standing spread 0.016 (vs 0.02);
  Whisper 30 dmg (vs 34), spread 1.1/0.2/0.065/0.08 (vs 1.2/0.225/0.08/0.1). `effectiveGun(def, suppressed)` returns a
  prototype-backed variant whose damage/rangeMod/spread read live from `def.suppressor`; `gunInHand(loadout, st)` for the client.
  `WeaponState.suppressed[]` (per slot, set at spawn); `PF.SUPPRESSED` (512) in snapshots.
- **Barrel slot (owner, 2026-12-12; replaces the F toggle):** `AttSlot` `'barrel'`, attachment `SUPPRESSOR` ('suppressor'), guns
  with `GunDef.suppressor` have `slots.barrel = SUPPRESSOR_SLOT`. Model + stats stay per gun (R4 suppressor-a, Whisper
  suppressor-b). It changes stats, so it follows the **loadout rule**: the server (`attach` handler, `canSwapNow`) applies it
  at once only within 10 s of spawning before the first shot and sends `suppressed` `[bool, bool, bool]`; otherwise
  `respawn()` applies `suppressedFrom(att)`. `SpawnMsg.suppressed` is authoritative for the client; practice applies at once.
  Tablet: Barrel slot + marker on the gun preview, None / Suppressor cards (per-gun icon), info = damage + "applies now if
  you just spawned…"; the NEXT SPAWN chip also covers a pending barrel change. F in game does nothing now (F = swap on the tablet).
- **Feel:** suppressed = slightly fainter tracer (owner, 2026-12-12; was no tracer), no muzzle flash, quiet "pfft" (others only hear it within 35 m), HUD shows `AUTO · SUPPRESSED`,
  click + toast when it's applied. Model on the barrel tip in first person and on
  other players' avatars (`WeaponCatalog` `suppressor: { file, length, thick }`, 1.2× thicker than the raw model (owner: the 1.5–1.7× version was too chunky)).
- **Verified:** practice: R4 attach 2 s → AUTO · SUPPRESSED, 0 tracers; Whisper 3 s; each slot keeps its own state. Online: the
  other player sees the flag + the suppressor on the avatar, hears only "suppressed" shots, 0 tracers; server damage 16/20 at
  12 m (suppressed Whisper, chest/stomach). Screenshots in the session scratchpad.
- **Weapon customization (owner, Bodycam-style):** on the tablet home, **clicking a weapon (or its MODIFY button) opens its customization**; **F**
  (or the SWAP button under the gun on each tile, or SWAP in the customization header) opens the weapon picker. Customization = big
  preview of the gun with its attachments (`WeaponIcons.weaponPreview`, re-rendered per choice) + slot markers on the gun +
  the gun's fixed slot list + option cards (icon, name, zoom badge) + info panel. Guns without slots show "NO ATTACHMENT SLOTS".
- **Shared:** `weapons/attachments.ts` (`ATTACHMENTS` 10 optics with `kind` dot/holo/magnified/scope, `adsFov`, `zoom`;
  `ALL_OPTICS`; `AttachmentSet`; `sanitizeAttachments`). `GunDef.slots` (only **R4: `{ optic: ALL_OPTICS }`** for now).
  Protocol: C→S `attach` `[AttachmentSet, AttachmentSet]` (applied at once: optics only change your zoom + looks);
  `RosterEntry.att` (validated vs the guns in hand); `JoinRoomOptions.att`. Server `p.att` + `attFor()`.
- **Client:** `WeaponCatalog` `ATT_VISUALS` (file, length, `flip` (scope-b), reticle style, eye relief) + per-gun `mounts.optic`
  (R4 `[0, 0.098, 0.035]` = top of the upper-receiver rail, over the mag well — moved back after the owner compared to a real
  M4). `render/Optics.ts` `mountOptic()` (glass stripped via `loadWeaponModel(file, len, stripGlass)` which also measures the
  glass bounds; red dot / holo ring+dot / magnified chevron / scope crosshair reticle at the window). `Viewmodel.setOptic`
  aims through the window at the optic's eye relief; **scopes switch to the full-screen sniper overlay** when fully aimed;
  `Game.fovMul` uses the optic's `adsFov`; HUD hides the centre dot while aiming through an optic. Avatars mount the optic too.
  Settings keep attachments **per gun id** (`settings.attachments`), so each gun remembers its setup.
- **Fixed on the way:** other players' avatars only switched to their real weapon after a slot change — now set on first sight.
- **Verified:** customization view (preview + marker + 11 options), F → picker; aiming through holo / red dot / 2× (screens in
  scratchpad); scope overlay on; online the other player sees the optic on the avatar.
- **Owner pruning (same day):** no 4×/6× scopes (1–2× only); Micro Dot off rifles (too small; kept for pistols). R4 list:
  Holo Hood, Holo Square, Box Reflex, Tall Reflex, Prism 2×, Combat 2× (`RIFLE_OPTICS`). Tube Red Dot was removed later
  (owner: mesh too complex); the bake script's `DROP` list keeps it out of the served models.
- **Orientation fix:** the auto-turn (longest side → barrel) rotated sights that are wider than long. Attachments now load
  with `loadWeaponModel(file, len, { native: true })`: the pack authors them upright with the window facing +Z (the shooter).
  This also fixed Holo Square (it has its own red ring → our reticle is 'none').
- **Colours:** `ATT_VISUALS[id].recolor` (material-name substring → hex) recolours parts at bake time; no recolours set yet.
- **Lens shader (replaces the 2× overlay the owner disliked):** after the WORLD render and before the viewmodel, the frame is
  copied into a `FramebufferTexture` (`Optics.captureScene`, one GPU copy, only while an optic is mounted). Optic glass is
  drawn with a `ShaderMaterial` that samples it at its own screen position, zoomed around the centre (`lensZoom` 1 or 2). The
  copy has no viewmodel, so you never see the inside of a tube; 2× magnifies only inside the lens — the gun and the rest of
  the view stay normal (the view itself keeps the gun's normal aim zoom). Cost: one framebuffer copy per frame.
- **Model fixes are baked into the files, not patched at runtime (owner rule).** `scripts/fix-attachments.mjs`
  (`npm run assets:attachments`) reads the untouched originals in `assets-src/weapons/pichuliru/` and writes the served GLBs:
  removes built-in reticles (Blue/Red faces inside the window; magnified also Black posts), moves Holo Square's glass up
  29% of its length (its panes were modelled below the window), narrows Tall Reflex to 72%, recolours black parts to the R4's colours (Black → R4 MainDark, Black_Lighter → R4 Main,
  read from the gun model; suppressors stay black — owner), sets suppressor girth
  (R4 ×1.2, Whisper ×0.85). Re-run it after changing `FIXES`; commit the regenerated GLBs. Code only does rendering
  (glass split → lens, native orientation), styling (`recolor`) and camera placement (`aimY`, `eyeRelief`).
- **Reticles:** 1× sights show a crisp HUD reticle (`#reticle`, dot or holo ring) at the aim point when fully aimed;
  magnified lenses draw a chevron in the shader. Both sit at the exact screen centre = where bullets go.
- **Optic body layer:** optic housings are on viewmodel layer `OPTIC_BODY_LAYER` (1). Frame order: world → clearDepth →
  optic bodies → `captureScene` → gun + lenses (layer 0). Lenses therefore show the optic's own housing but never its
  interior or the iron sights behind it (fixes see-through bodies).
- **Centring:** native attachments keep their authored x (the pack centres each sight on its glass; side knobs make the
  bounding box lopsided, which put optics up to 7 mm right of the gun's centreline). Tall Reflex's width bake scales about
  x = 0 for the same reason. Viewmodel: optic/suppressor picks made while a gun model loads are kept and applied when ready.
- **1× glass (owner: sights felt like cut-outs from the hip):** subtle lens look — hair of refraction at the rim, cool
  coating tint, rim darkening, sky reflection + diagonal glint scaled by a Fresnel term (strong side-on at the hip, nearly
  gone when aiming straight through). Lens-local coords from the rear glass box (`uCenter` / `uHalf`).
- **Fisheye (2×):** magnified lenses bulge (`1 − 0.28 r²`), add a slight colour fringe and a rim vignette.
- **Alignment:** eye goes behind the rear glass pane (`glassRear`); `aimY` raises Box Reflex 6.5 mm.
- **Whisper optic (owner, 2026-12-12):** Micro Dot (`reddot-b`, `PISTOL_OPTICS`) on the rear of the slide
  (`mounts.optic [0, 0.034, 0.05]`, sunk so its rail clamp sits inside the slide; model length 0.07, 40% up from 0.05 — owner), same lens + HUD-dot trick. `WeaponVisual.opticEyeRelief` 0.27 keeps the pistol at
  its iron-sight distance when aiming (the optic's own 0.16 put it too close to the face).
- **Foregrips + handling trade-offs (owner, 2026-12-12: big gains must cost something, Bodycam-style):** `underbarrel`
  slot on the R4 (`GRIP_SLOT`). Vertical Grip (`foregrip-a`): recoil ×0.8 (kicks and caps), aim-in ×0.85. Angled Grip
  (`foregrip-b`): aim-in ×1.2, recoil ×1.1. 2× optics: aim-in ×0.9. Stats live on `AttachmentDef.recoilMul / adsSpeedMul`,
  combined by `handlingOf()`. Sim state `WeaponState.grip[] / optic[]`; `WeaponMods { suppressed, grip, optic }` +
  `modsFrom(att)` / `modsFor(loadout, mods)` (`SpawnMsg.mods`, S→C `mods`). Grip + suppressor follow the spawn-grace rule;
  the optic's handling applies at once with the optic (server sets `weapon.optic` on every `attach`). Mounted under the
  handguard (`mounts.underbarrel [0, 0.04, -0.13]`, `mountGrip`), on avatars from roster att.
- **Tablet stats (`ui/gunStats.ts`):** 8 bars from the shared defs with the gun's attachments applied — Damage, Fire rate,
  Accuracy, Control (peak kick over 10 rounds, simulated, × recoilMul), Handling (aim speed), Mobility, Reload, Range.
  Gun detail shows them with the saved attachments; the attachment info panel lists only what an option changes vs
  what's equipped (green/red segment + %), e.g. Vertical Grip CONTROL +20% / HANDLING −15%; 1× sights "No stat change".
- **Rail slot: lasers + flashlights (owner, 2026-12-12):** one `rail` slot (`RAIL_SLOT`) on the R4 (right side of the
  handguard) and the Whisper (under the barrel, ×0.62 size): Red / Blue Laser (`laser-a/b`, `hipSpreadMul` 0.8 — fades out
  as you aim — beam visible to everyone) or Flashlight / Compact Light (`flashlight-a/b`, no stats). T switches the rail device on/off (starts on; the laser bonus only counts while on — `WeaponInput.railOn`).
  `WeaponMods.rail`, spawn-grace rule. Light state = input bit `BTN.LIGHT`; snapshots carry `PF.LASER` / `PF.LIGHT` for the
  held gun. Render (`render/Beams.ts`): laser beams + hit dots (instanced, additive) for everyone; your flashlight is the one
  real `SpotLight` (always in the scene, intensity 0 when off, so toggling never recompiles shaders); other players' lights
  are faint cones + lens glow. `mountRail()` turns models to the gun's side / underneath (lasers are authored for a top
  rail, lights hang); emitter = front face. Tablet: Rail slot, marker, Accuracy +20% for lasers.
- **Rail fixes (owner):** lasers follow the barrel, not the crosshair — your beam aims at the barrel's on-screen vanishing
  point (`Viewmodel.barrelVanishNDC`), others' along their avatar gun (`Avatar.barrelDirWorld`), so beams stay on the gun
  while running / reloading / jumping.
- **Flashlights light the map on any map, baked or not (`render/Flashlights.ts`):** a spot-light term injected into every
  map material's shader (`onBeforeCompile`, patched just before draw so async lightmap material swaps are covered): cone
  × facing × distance falloff, up to 4 lights (yours + the nearest others'), added on top of the baked light. Saffron's
  unlit MeshBasic + lightmap materials get it too. No shadows (cheap; short range). The old SpotLight + decal pools are
  gone; other players' lights show a soft camera-facing light shaft in the air (`Beams.cone`: fades across + along,
  cut at the first wall).
- **Micro Dot accent:** the red top strip is baked to a lighter R4 blue-grey (bake `recolor`, owner).
- **Reticle customization (owner, 2026-12-12):** per optic (`settings.reticles[opticId]`), cosmetic/local. Shapes: Dot,
  Circle Dot, Cross, X, > <, T-Dot (owner's favourite), Chevron; colours red / blue / purple / green
  (`render/Reticles.ts`). 1× sights: HUD SVG at the aim point (`Hud.setReticle`); 2×: lens shader styles (`uStyle` 0–7,
  `setLensReticle`). Defaults = the optic's own style, red. Tablet: a RETICLE row under the optic options (shape tiles drawn
  with the same SVG + colour swatches), shown when the equipped optic has a reticle.
- **Next:** attachment mounts for the other rifles / SMGs / pistols (each gun needs `mounts` in WeaponCatalog + `slots` in defs).

## Maps: Saffron + map selection (2026-12-12, built by a second session)
- **Saffron** (`packages/shared/src/maps/saffron.ts`): original three-lane market town, 84 × 72 m, mirrored north/south
  (west canal = long range, mid bazaar, east two-floor workshops). All blocks, no model assets. Owner approved the layout
  from the top-down plan; **not playtested yet**. Owner expects to replace some blocky props with real assets later.
- **Map selection:** `maps/index.ts` (`MAPS`, `mapById`, `DEFAULT_MAP_ID` = saffron). `CreateRoomOptions.map`, `WelcomeMsg.map`.
  Server picks the map in `onCreate`; `SpawnPoint.team` limits respawns to the team's yard (maps without it: any spawn).
  Client `Game.setMap()` swaps meshes/sky/light/fog between sessions; the create panel's Map box also sets the practice map.
- **Toon look + Kenney props (owner request, same day):** `MapDef.look: 'toon'` draws all blocks as one flat-colour
  `MeshToonMaterial` mesh (no pixel textures); Arena stays 'pixel'. `MapDef.props` (`PropDef`: model, position, yaw, scale)
  are loaded by `MapBuilder.addProps` and merged into one mesh per kit folder. Props are visual only: collision comes from
  `Block.hidden` blocks (collide, not drawn). Models: 16 from Kenney Pirate Kit + 11 from Survival Kit (CC0), served from
  `apps/client/public/models/props/{pirate,survival}/`, original zips + licences in `assets-src/props/kenney/`.
  **Not yet seen on screen by anyone**: prop scale and facing were set from the models' measured sizes, so expect a tuning pass.
- **Baked lighting (owner request, same day):** `MapDef.lightmap: { file, density }`. `npm run bake:maps`
  (`scripts/bake-lightmap.ts`, ~25 s for Saffron) ray-traces sun (soft cone) + sky occlusion for every block-face texel
  against ALL blocks and writes `apps/client/public/maps/<file>.light.webp` + `.light.json`. `shared/lightmap.ts` holds the
  atlas layout both sides compute, so no UVs are shipped. The client draws blocks as one unlit mesh × lightmap, lights props
  per vertex from the JSON (sun + sky share per prop), and **turns the realtime sun shadow off** on baked maps.
  **Re-run the bake after any change to a baked map's blocks or props**; if the files are stale the client warns in the
  console and falls back to live lighting. Why: three r187's PCF filter is noise-based, which showed as dither + acne on a
  map this size. Measured in practice on Saffron: 11 draw calls, ~33k triangles, no shadow pass.
  Known gaps: players and the viewmodel are still lit live and cast no shadow on the map; palm fronds cast no shadow
  (only the trunk collider does); no bounce light. `Game.followShadow` (camera-following shadow box) remains for big
  maps that are NOT baked.
- **Minimal textures (owner request, same day):** the toon look now has its own 16-px texture set in `render/textures.ts`
  (`minimalTexture`, `MINIMAL_SCALE`): mostly flat with a few bold marks (paving joints, plank lines, brick courses, sand grains,
  plaster chips). New `Surface` kinds `sand | plaster | stone | wood | flat`; Saffron picks them in `surfaceFor()` from each
  block's colour. Baked material = block colour × minimal texture (`map`, uv) × lightmap (`lightMap`, uv1), one mesh per surface.
  Textures don't change the lightmap layout, so no rebake is needed when only textures change.
- **Day / night per map (owner request, 2026-12-12):** a map can carry a `night` block (`MapMood` = sky, fog, moon as
  `sun`, ambient, plus `lightmapFile`) and `lights` (`LightDef` lamps). `mapAt(def, time)` in `maps/index.ts` resolves the
  map for a time of day (same blocks/props/collision; different mood + lightmap; `lampsOn`); `timesOf(def)` lists what a
  map offers. Room option `CreateRoomOptions.time`, sent back in `WelcomeMsg.time`, shown in the lobby list; the create
  panel has a **Light** box (Day / Night, night disabled for maps without one) that also sets practice.
  The bake runs once per time of day (`npm run bake:maps`, or `-- night` / `-- day` for one); at night every texel also
  gets each lamp it can see. The image range is fitted per bake, so the dark end keeps its precision.
  Saffron night: low blue moon from the east, very little fill, 19 warm lamps (Kenney Graveyard Kit lamp post + lantern,
  CC0, in `models/props/lamps/`). **Owner rule: every lamp is fixed to something** (posts against a wall with the arm over
  the path, lanterns resting on a surface); never free-standing in a street or on a spawn. Lit: yards, bazaar, fountain
  plazas, street corner by the canal ramp, top of the east alley, bridge, gatehouse, workshop hall. Dark on purpose:
  canal, quays, back alleys, links, upper workshop rooms.
  **Planned next (owner): night vision and thermal.** The design leaves room: darkness is real data in the lightmap (not a
  screen filter), so night vision = a full-screen pass that multiplies brightness and tints green, with lamps blooming;
  thermal = draw players with a flat hot colour over a desaturated scene. Neither needs a rebake. Known gap to close
  **Follow-ups done the same day (owner asks):** night made darker (moon 0.4, ambient 0.45, near-black sky and fog);
  crescent moon + blocky stars in `Sky.ts` (night only; the dome direction is now normalised per pixel); lamp posts recoloured
  to dark iron in the served `lamps/Textures/colormap.png` (original untouched in `assets-src`); flashlights now light model
  props (`enableFlashlights` hooks meshes added later; baked props keep their light in an `aLight` attribute applied at the end
  of the shader, so the flashlight term sees the true colour); players and held weapons are lit by lamps through real
  `PointLight`s (`Game.setupLamps`; the baked map ignores them, so only avatars pay); the gun's own light rig follows the
  map's time of day and warms up near lamps (`Viewmodel.setLight`, `Game.lightViewmodel`).
  Not verified with a second player on screen: lamp light on other players' avatars.
  **Bake softened (owner: "harsh, high contrast"):** the bake was direct light only, so shade fell straight to black next
  to lit surfaces. It now adds one gathered bounce (20 rays per texel read the direct light off whatever they hit, tinted by
  that block's colour, gain 1.5; reworked after it looked blotchy: gathered on a coarse grid, one sample per 3×3 texels
  with 128 rays each, per-ray clamp, smoothed and interpolated back up) and treats lamps as 0.3 m balls (8 samples) so their shadows have soft edges.
  Bake time ~40 s per time of day; lightmaps ~700 KB each. Tunables at the top of `scripts/bake-lightmap.ts`
  (`BOUNCE_GAIN`, `LAMP_RADIUS`, `SUN_SCALE`, `AMBIENT_SCALE`, `AO_FLOOR`).
- **Dev tool:** `/mapview.html` (`?map=mudline`, `?time=night`) (orbit, T top-down, R roofs, 1–6 views, F walk mode with the real `PlayerBody`;
  console `mapview.at(pos, target)`, `mapview.debug(true)` = fog off + exposure up for dark maps, `mapview.shot()`).
- Walk tests (scripted, both halves): ramps, canal steps, bridge, workshop stairs/balcony, all doors pass.
- Open: owner playtest feedback; shadow map covers ~107 m on Saffron (coarser than Arena); spawn-yard camping not assessed.

## Maps: Mudline, the dark trench map (2026-12-13)

Full design, layout table, screenshots and what's open: **[docs/design/MAP_MUDLINE.md](design/MAP_MUDLINE.md)**.
- Night-only: the map sets `time: 'night', lampsOn: true` on itself and has no `night` variant; `timesOf()` then returns
  `['night']`, the room screen offers only Night, and `MatchRoom` picks the first allowed time.
- New map features (all opt-in): `overcast` (sky without moon/stars), `wires` + `forest` (drawn by `render/Backdrop.ts`, one
  unlit mesh each, not baked), `propTint`, `Block.buried` (faces never seen: not drawn, one lightmap texel; Saffron
  unaffected), surfaces `mud` + `sandbag`.
- The ground is generated from a 1 m height grid in `mudline.ts` (`carve`, `emitGrid`); revetments come from the grid.
- `npm run bake:maps -- mudline` bakes one map (map ids and `day`/`night` can be combined).
- Verified: typecheck, walk tests on every route for both halves, the look in the map viewer and in practice with and without a
  flashlight. Not yet: an online two-player test, owner playtest, a frame-time check on the M4 Air (the map is ~90k triangles,
  similar draw calls to Saffron).
- Owner feedback round 1 (2026-12-13): zig-zag communication trenches replaced with straight roofed ones; a cross tunnel
  under no-man's-land links both saps through the mid tunnel; floating trees/rock in the east MG nest moved.
- Proposed, waiting on the owner: flares, muzzle-flash light, body-cam filter, bullets passing through wire, per-surface
  footsteps.

## Weather: thunderstorms (2026-12-13)

Design and how it works: **[docs/design/WEATHER.md](design/WEATHER.md)**. A storm is its own map card (Mudline ☾🌧).
- `MapDef.storm` + `mapAt(def, time, weather)` + `weathersOf()`; `weather` in room options, metadata and welcome; the
  server broadcasts `'strike'` on the storm's schedule (practice schedules locally).
- `render/Storm.ts`: flash uniform patched into lightmapped surfaces (via the bake's new `<map>.sky.webp`), props
  (`aSky`), forest/wire and sky; rain is one GPU-driven `LineSegments`, culled under roofs with a once-per-load roof map.
- `audio/Sfx.ts`: rain loop that ducks under cover, thunder, footsteps ×0.5 in rain. No global muffling (owner).
- Verified in practice: flash lights open ground, tunnels stay dark, no rain under cover, rain lit by the flashlight,
  no shader errors. Not yet: online two-player storm, frame time on the M4 Air.

## Acoustics: baked sound maps (2026-12-13)

Design, measurements and knobs: **[docs/design/ACOUSTICS.md](design/ACOUSTICS.md)**.
- `npm run bake:sound` (`scripts/bake-acoustics.ts`): rays from a 3D grid through each map →
  `public/maps/<id>.sound.json/.bin` (reverb send, decay, loudness boost, hardness). **Rerun it after changing a map's
  geometry** (the client detects a stale bake by signature and falls back to open air).
- `audio/Acoustics.ts` loads the map's sound map; `Sfx` has three generated convolution reverbs, a "near" bus for your own
  sounds (follows the listener's spot), per-sound reverb/boost for positional sounds (source + listener blend), and
  occlusion (one ray per sound via `Game.soundOccluded`). Interface sounds stay dry.
- Verified in practice: listener values follow the map (open field 0.05 → tunnel 0.45 → bunker 0.84), occlusion works
  (tunnel ↔ surface blocked), no audio errors. Not yet: owner listening test, CPU check on the M4 Air.

## Menu music (2026-12-13)

**Results-screen music.** `victory` and `defeat` live in the same engine. Each has a play-once opening and then a
loop, and they play from when the results card appears until the next match starts (or you leave). A draw counts as
a defeat.
- **Victory** (112 BPM): a fanfare on B♭ → C → D built from the melody's opening, then the warm `dawn` theme
  returns quietly.
- **Defeat** (64 BPM): a slow phrase falling over B♭maj7 → Gm9 → A7♭9 → Dm, then `dread`'s dark bed (drone,
  arpeggio, heartbeat).

`Game.playResultsMusic`, with the same *Menu music* level. Measured: about −30 dB RMS.

**Now playing: `dread`.** The owner liked the first theme (`dawn`) but wanted something darker and more brutal for
a game heading towards a dark zombie shooter, keeping its melody. `dread` (76 BPM) uses:
- the same melody, turned to D minor and an octave down, doubled an octave up quietly (the C♯ stays over the
  dominant);
- Dm9 – B♭maj7 – Gm9 – A7♭9 / E♭maj7 (♭II) – Gm9 – B♭maj7 – A7♭9;
- a soft-clipped driving 8th-note bass and a triangle drone;
- a heartbeat kick in the intro, then broken heavy drums with snare bodies and tom fills;
- dark low-passed wind under everything.

It's measured at about −32 dB RMS, peaks −17 dB. `dawn` is saved in the same file: set `MENU_THEME` in
`audio/MenuMusic.ts` to switch back. The original notes for `dawn` follow.


An original 8-bit main-menu theme (`audio/MenuMusic.ts`). The owner asked for a nostalgic mood, like the *Home*
*Resonance* or Valorant menu themes; that's the mood only, and the notes are our own. It's synthesised live, with no
files:
- a 50 % pulse lead with delayed vibrato;
- 25 % pulse arpeggios;
- a triangle bass;
- a soft noise kit.

It runs at 88 BPM in D major, over maj7 and 9th chords, through a dotted-eighth echo and a 5.2 kHz low-pass, and
loops every ~55 s. It plays on the main menu only (not the pause screen, not in a match), fading in and out. The
first click or key press unlocks browser audio. Settings → *Menu music* sets its level (0 = off) on top of the main
volume. Measured on the menu: about −31 dB RMS, peaks about −20 dB.

## Night lighting: muzzle flashes, fires, smoke (2026-12-13)

Owner: "light up the area by your gunshots so firefights look like firefights; molotovs emit light; smoke grey follows
the lighting".
- **Point lights in the flashlight shader term** (`render/Flashlights.ts`: `MAX_POINTS` = 6, `pointLights`). They
  light everything the flashlights do (map, props, players, dummies, smoke) with no shadows. Each frame the brightest 6
  go to the GPU; `lightAt()` gives the same light on the CPU.
- **Muzzle flashes.** Every shot, yours or anyone's, is a 0.07 s warm flash (radius 9 m). A suppressed shot barely
  glows. Your own gun picks it up through `lightViewmodel`.
- **Molotovs.** A flickering orange steady light while the fire burns, fading in and out.
- **Explosions** (owner: brighter than gunshots). A frag is a warm flash: intensity 10, radius 16 m, fading over
  0.35 s; a muzzle flash is 3.2, 9 m, 0.07 s. A flashbang is a near-white pop: 14, 18 m, 0.18 s.
- **Smoke.** Its self-lit glow is scaled per cloud (`aSmokeLit`, set in `AreaFx.lightCloud` from `Game.smokeLightAt`):
  - the map's sky light relative to Saffron by day: 1 by day, 0.09 on Mudline;
  - plus lamps, point lights and lightning.

  Flashlight beams light it too.
- **Dev-server note.** After rapid edits Vite can load two copies of `Flashlights.ts` (plain and `?t=`), and lights
  set in one never reach shaders compiled from the other. Touching the module and its importers, then reloading,
  fixes it. Production builds aren't affected.
- Verified in practice: a muzzle flash lights the trench and the gun, a fire lights the smoke next to it, day smoke is
  unchanged, and there are no shader errors.

## Footsteps (2026-12-13)

Footsteps are recorded clips from Kenney Impact Sounds (CC0; ASSETS.md), chosen by the surface under you
(`Physics.surfaceBelow`: one ray down against map colliders; thin floor overlays such as Saffron's paving win). They're
played Presence-Footsteps style: varied takes, jitter, heavier when running and landing, a wet layer on mud in rain.
They're louder than before, and they get the room's reverb (ACOUSTICS.md). The rain no longer loops audibly
(WEATHER.md).

## Gun sounds (2026-12-13)

Owner: shots got lost under the rain, and every gun should sound different. `audio/Sfx.ts`:
- **A voice per gun** (`GUN_VOICES`, keyed by weapon id). Each is built from layers: a crack (band noise), a body
  (low noise), a thump (falling tone), an optional tail (the shot ringing off the surroundings) and an optional
  metallic ring. Families stay recognisable: the KV-47 is deep, the R4 tighter, the BX rings, the Longbow rolls on,
  the Sparrow snaps, the Breacher is heavier than the Auto-12, the Buzz-5 is papery, the Hornet thin, the G-18 high,
  and the Hand Cannon and Sixer boom (the Sixer rings). Suppressed shots are pitched from the gun's own crack.
  New guns fall back to their class's voice (`CLASS_VOICE`).
- **Gunfire runs ×1.7 louder** through its own bus, with a limiter on the master output so heavy fire doesn't clip.
  The rain is ~30 % quieter.
- `sfx.shot(weaponId, suppressed)` / `sfx.shotAt(x, y, z, dist, weaponId, suppressed)` replace the class-based
  ShotKind calls.

## Trackpad aim toggle (2026-12-12)
- **Z toggles aim** (owner: Mac players on trackpads can't hold right-click). `Game.aimToggle`: guns only, cleared on
  weapon switch, death or pause; RMB hold still works and either one aims. Start-screen controls and README list it.

## Protocol cheat sheet
| Dir | Message | Payload |
|---|---|---|
| C→S | `in` | `[seq, buttons, yaw, pitch, renderTick]` every tick; buttons bits 12–13 = slot, bit 14 = flashlight on |
| S→C | `mods` | `{ suppressed, grip, optic, rail }` per slot, applied right away (spawn grace; optic always) |
| C→S | `ping` | client time |
| S→C | `welcome` | `{ id, tick, roomName, spawn }` |
| S→C | `roster` | `[{ id, name, color, team, kills, deaths, assists }]` |
| S→C | `snap` (30 Hz) | `[tick, [[id, x, y, z, yaw, pitch, flags, speed], …]]` flags: CROUCHED, GROUNDED, SLIDING, SPRINTING, ADS, DEAD, PROTECTED, slot (bits 7–8), SUPPRESSED (512) |
| S→C | `ack` (30 Hz, owner) | `[lastSeq, BodyState, hp, mag]` |
| S→C | `shot` | `[shooterId, ox, oy, oz, ex, ey, ez, nx, ny, nz]` (visual) |
| S→C | `hit` / `dmg` | `[victimId, dmg, head, killed]` / `[attackerId, dmg, ax, az, hpAfter]` |
| S→C | `death` / `spawn` | `{ killer, victim, weapon, head, assist, x, y, z }` / `{ x, y, z, yaw, protectedFor }` |
| C→S | `team` / `restart` | no payload (switch team / host restarts the match) |
| S→C | `match` | `{ phase, scores: [o, t], remaining (s), timeLimit, killLimit, hostId, winner?, awards? }` |
| S→C | `notice` | string toast (team switch refused, match restarted) |
| C→S / S→C | `loadout` | `[primaryId, secondaryId]`; S→C only when applied immediately |
| C→S | `attach` | `[AttachmentSet, AttachmentSet]` attachments for [primary, secondary] |
| C→S / S→C | `tune` (dev only) | C→S `{ path, value }` or `{ reset: true }`; S→C full override map `{ path: value }` |

## Key files
| Area | Files |
|---|---|
| Shared | `movement.ts`, `combat.ts`, `protocol.ts`, `physics/PlayerBody.ts`, `physics/world.ts`, `weapons/{defs,rng,WeaponState}.ts`, `maps/arena.ts` |
| Server | `apps/server/src/rooms/MatchRoom.ts` (all room logic), `apps/server/src/index.ts` |
| Client loop | `game/Game.ts` (sessions, tick, camera/killcam, net handlers, onDeath), `game/Player.ts` (reconcile), `game/Weapon.ts` |
| Visual weapons | `game/WeaponCatalog.ts`, `render/WeaponModels.ts`, `render/Viewmodel.ts`, `ui/Hotbar.ts` (dev) |
| Net | `net/Net.ts` (Lobby, NetSession + handlers), `net/RemotePlayers.ts`, `render/Avatar.ts` |
| UI | `ui/Hud.ts`, `main.ts` (menus/lobby), `index.html`, `style.css` |
| Effects | `render/Effects.ts` (tracers, decals, puffs, cube burst) |
| Assets | `assets-src/`, `scripts/chunkify-weapons.mjs` (`npm run assets:weapons`), `apps/client/public/models/weapons/quaternius/` |

## Testing tips (Windows + T3 Code preview)
- The preview tabs are hidden: `requestAnimationFrame` **never fires** and screenshots fail.
  - Real-time netcode tests: `window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 16)`, then `blockops.start()`.
  - Deterministic single-tab tests: stub rAF to a no-op and call `blockops.frame(t)` with synthetic time.
  - To see frames, call `canvas.toDataURL()` right after a frame and POST it to a scratchpad Node receiver (`shotserver.mjs` on :5199).
    DOM UI (HUD, death card, scope, hotbar) is **not** in the canvas, so read DOM state instead.
- In tests: `menu.hidden = true; game.setPaused(false); game.input.locked = true;`. Inputs: `game.input.keys`,
  `game.input.pressed` (edge keys: `Space`, `Digit1`, `Digit3`, `KeyQ`, `KeyR`, `KeyV`), `game.input.fire`, `game.input.ads`.
  Inputs can be cleared by pointer-lock/blur events between tool calls, so re-set them in each call.
- **Two-tab combat test:** tab A **Create**, tab B **Join** by code (teams auto-balance). Walk both to the open **west lane
  (x ≈ −17)**: Alice at z ≈ 11, Bob at z ≈ −18, about 30 m with a clear line of sight. Aim with
  `yaw = atan2(−dx, −dz)`, `pitch = atan2(dy, dist)` toward `remotes.positionOf(id)` (+1.0 chest / +1.55 head).
  To capture the victim's death screen, **hook `net.onDeath` in the victim tab before firing** (tool calls are too slow to poll).
- Background dev servers die at their time limit, but **Vite/tsx children can survive as orphans** or die silently.
  Check `Get-NetTCPConnection -LocalPort 5174,2568` (dev) and stop the stale PIDs before restarting. If the lobby says "offline",
  the server process is gone.
- **Short matches for testing:** add `?matchsecs=20` to the URL of the tab that **creates** the room (10–3600 s). The bot helper
  used for the two-tab test (walkTo / aimAt / shoot, real-time rAF stub) is in the session scratchpad as `driver.js`; it's short
  enough to retype: hold `KeyW` with `player.yaw = atan2(-dx, -dz)` every 50 ms.
- Bash heredocs with long inline Python sometimes fail on quotes on this machine. Write the patch to a scratchpad `.py` file and run that instead.
- Extra players in a test room may be the owner playing live, so don't disturb them.

## Known issues and tech debt

- **Ctrl+W closed the tab (fixed 2026-12-13).** Browsers keep Ctrl+W/T/N and ignore `preventDefault`. Clicking into the game
  now also goes fullscreen and calls the Keyboard Lock API (`Input.takeKeyboard`, Chrome/Edge), which is the only way a
  page receives those keys. Escape is not locked, so it still frees the mouse. **Order matters:** pointer lock is requested
  first and synchronously, because `requestFullscreen()` uses up Chrome's click permission (doing fullscreen first paused
  the game on match start and made Resume only go fullscreen). If the switch drops the lock, it is retaken without
  flashing the pause menu. Elsewhere (Firefox/Safari, or if fullscreen
  is refused), a "Leave site?" prompt during a match is the safety net (`beforeunload` in `main.ts`, skipped on Vite reloads).
- Every `?dev` hotbar rifle/sniper/shotgun/SMG fires the KV-47 profile (pistols fire the Service). Remote avatars show the
  loadout weapon for their slot, not the dev-hotbar model.
- Movement speed by held weapon (WEAPONS.md: knife ×1.1, pistol ×1.05, rifle ×0.95) isn't implemented yet; it needs the
  held slot in the shared movement step (M4).
- Client ammo isn't reconciled from the `ack` `mag` (prediction usually matches; it can drift if the server drops backlog inputs).
- While dead, the client still replays neutral inputs on reconcile (harmless; respawn snaps the position).
- Lag compensation is not yet tested under real latency (D). 8–16 player performance not measured.
- Practice mode has no health/death (dummies only). Melee has no swing animation yet (it reuses the shot kick).
- Client bundle ~5 MB (1.9 MB gzip), mostly Rapier's inlined WASM → M5. `npm audit` low/moderate warnings → M5.
- Not yet verified by the owner: **60 fps on the M4 Air**, a real LAN session.
- No first-person arms yet. Pistol ADS sits slightly below the sight line by design.
- Licence: MIT (owner, 2026-12-12), `LICENSE` at the repo root; third-party assets keep their own licences (README, CREDITS.md).
