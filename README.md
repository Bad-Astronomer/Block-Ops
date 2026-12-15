<h1 align="center">BlockOps</h1>

<p align="center"><b>A blocky multiplayer FPS that runs in your browser. Made for the office break.</b></p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" />
  <img alt="three.js" src="https://img.shields.io/badge/three.js-r187-000000?logo=threedotjs&logoColor=white" />
  <img alt="Rapier" src="https://img.shields.io/badge/physics-Rapier%20(WASM)-ef7f3c" />
  <img alt="Colyseus" src="https://img.shields.io/badge/netcode-Colyseus%200.18-6b4fbb" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white" />
  <img alt="Target" src="https://img.shields.io/badge/target-60%20fps%20on%20MacBook%20Air%20M4-2ea043" />
  <img alt="Status" src="https://img.shields.io/badge/status-TDM%20%2B%20Zombies%20(beta)-c0392b" />
</p>

<p align="center">
  <img src="docs/media/tablet-play.jpg" alt="The BlockOps main menu: a tablet with PLAY, LOADOUT, CHARACTER, SETTINGS and HOW TO PLAY tabs, showing the Team Deathmatch and Zombies modes" width="100%" />
</p>

**BlockOps** is a Krunker-style shooter you host yourself. Open the page, pick a mode and you're playing in seconds,
with friends, colleagues or bots. No installs, no accounts.

It's built for a **casual crowd on a short break**: simple movement, guns that feel like Counter-Strike 1.6, matches
of about 15 minutes, and one hard technical rule: **a locked 60 fps on a MacBook Air M4.**

---

## 📱 One tablet for everything

The whole game runs through a single in-game tablet. On the menu it's where you pick a mode, a map, your guns and your
look. In a match, `Esc` brings it back up with the live scoreboard, and `B` opens your loadout.

<table>
  <tr>
    <td width="50%"><img src="docs/media/tablet-maps.jpg" alt="PLAY tab: map picker with Saffron by day and by lamplight, Mudline, Mudline in a thunderstorm, plus Host a Game and Find Match" /></td>
    <td width="50%"><img src="docs/media/tablet-loadout.jpg" alt="LOADOUT tab: KV-47 primary, Service pistol, Karambit knife, frag, flashbang and smoke grenades, kevlar and helmet" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>PLAY:</b> pick a map (day, night or storm), find a match or host your own</sub></td>
    <td align="center"><sub><b>LOADOUT:</b> primary, pistol, knife and two grenade types</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/tablet-modify.jpg" alt="Gun customization: the KV-47 with a holo sight, suppressor, vertical grip and red laser, with stat bars" /></td>
    <td><img src="docs/media/tablet-character.jpg" alt="CHARACTER tab: a blocky operator on a pedestal next to outfit cards and a skin upload slot" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>MODIFY:</b> sights, suppressors, grips, lasers and flashlights, with the trade-offs on the stat bars</sub></td>
    <td align="center"><sub><b>CHARACTER:</b> built-in outfits, or upload any 64×64 Minecraft-format skin</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/media/tablet-match.jpg" alt="The in-match tablet over the game: Team Deathmatch scoreboard 16 to 18 on Saffron, with Resume, Switch team, Restart match and the room code" width="100%" />
  <br /><sub><b>MATCH:</b> the scoreboard, team switching and the room code to share, right over the game</sub>
</p>

## 🎮 Modes

### Team Deathmatch

Two teams, first to the kill limit wins. **Find Match** drops you into the busiest game (topped up with bots so
there's always a fight), or **Host a Game** to set the rules yourself (players, health, time, kill limit, bot skill)
and share the 5-letter code.

<table>
  <tr>
    <td width="50%"><img src="docs/media/game-saffron.jpg" alt="First person on Saffron: a KV-47 with a holo sight looking down the bazaar at players under the awnings" /></td>
    <td width="50%"><img src="docs/media/game-killcam.jpg" alt="Killcam: the killer highlighted in red with a card showing their name, weapon, health and distance" /></td>
  </tr>
  <tr>
    <td align="center"><sub>The bazaar on Saffron</sub></td>
    <td align="center"><sub>The killcam shows who got you and how</sub></td>
  </tr>
</table>

### Zombies <sup>BETA</sup>

Co-op wave survival in the trenches of Mudline, at night. Hold the line with your squad: earn points, buy guns off the
trench walls, nail planks back over the breaches, open the gates and pick each other up when you go down. Every wave
brings more of them, and new kinds: Sprinters, Lungers, Crawlers, Gassers, Brutes, Sappers and the Major.

<table>
  <tr>
    <td width="50%"><img src="docs/media/game-zombies-wave.jpg" alt="Mudline at night: WAVE I, THEY'RE COMING over barbed wire and a trench in the rain" /></td>
    <td width="50%"><img src="docs/media/zombies-lineup.jpg" alt="Every zombie type lined up in a flashlight beam in no-man's-land, with the Major towering on the right" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Wave one, in the rain</sub></td>
    <td align="center"><sub>The horde (from the Zombie Lab dev page)</sub></td>
  </tr>
</table>

Design: [docs/design/ZOMBIES.md](docs/design/ZOMBIES.md).

### Practice

An offline range on any map with straw dummies (some of them strafe), to try every gun and attachment on your own.

## 🗺️ Maps

| Map | What it is |
|---|---|
| **Saffron** (day / lamplight) | A three-lane market town, mirrored so both teams get the same ground: a sunken canal for long fights, a cloth-roofed bazaar in the middle, two-floor workshops for close range. |
| **Mudline** (night / thunderstorm) | Pitch-dark WW1 trenches with saps, a cratered no-man's-land, a ruined farmhouse and tunnels down to a collapsed bunker. Bring a flashlight. In the storm, lightning lights up the whole field. Also the Zombies map. Design: [MAP_MUDLINE.md](docs/design/MAP_MUDLINE.md) |

Both maps have baked lighting and baked acoustics (reverb and muffling that follow the walls and tunnels).

## ✨ What's in it

| | |
|---|---|
| 🔫 **Arsenal** | 15 guns (rifles, snipers, shotguns, SMGs, pistols, the Sixer revolver), 2 knives, frag / flashbang / smoke / molotov grenades. Real **Counter-Strike 1.6 / CZ numbers**: damage, armor, range falloff, KickBack recoil and spread ([CS16_REFERENCE.md](docs/design/CS16_REFERENCE.md)) |
| 🔧 **Attachments** | Optics with a lens shader (1× and 2×, custom reticles), suppressors, grips, lasers and flashlights that everyone else sees |
| 🧍 **Characters** | Blocky Minecraft-format skins with first- and third-person animation (reloads, bolts, pumps, knife, sprint, slide) |
| 🤖 **Bots** | Server-side bots modelled on the CS 1.6 bot, Easy / Normal / Hard. They fill empty slots and step aside when people join |
| ⚡ **Netcode** | Authoritative 60 Hz server, client-side prediction and reconciliation, lag-compensated hits (tested at 150 ms) |
| 💀 **Combat feel** | Hitmarkers, kill feed with weapon silhouettes, streaks, killcam card, skin-coloured cube-burst deaths, positional audio |
| 🏃 **Simple movement** | Walk, sprint, jump, crouch and sprint-slide. No bunny-hopping, on purpose |
| 🌧️ **Weather & light** | Day, lamplit night and thunderstorms with rain and lightning; flashlights light up baked maps |
| 📈 **Built for 60 fps** | Merged map meshes, instanced effects, adaptive resolution, tiered preloading behind the loading screen, F3 perf overlay |

---

## 🚀 Quick start

```bash
# Node 22+ (24 recommended)
npm install
npm run dev          # game server on :2568 + client on http://localhost:5174
npm run playtest     # build, then serve it: game server :2567 + client http://localhost:5173
npm run tunnel       # public https URL for :5173 (Cloudflare quick tunnel) so friends can join
```

Open **http://localhost:5174** in **Chrome** (it supports raw mouse input), then pick a mode on the PLAY tab.
Share the room code, or the **COPY INVITE** link from the match tablet.

**Playing on your LAN:** the ports are fixed (dev: **5174** client, **2568** server; playtest build: **5173** / **2567**)
and listen on every network interface. On start the server prints `LAN: play at http://<your-PC-ip>:<client port>`.
Open that on any other machine on the same network. Allow Node through the firewall when asked.

| Move | | Fight | | Game | |
|---|---|---|---|---|---|
| `WASD` | move | `LMB` | fire | `Tab` | scoreboard |
| `Space` | jump | `RMB` / `Z` | aim (`Z` toggles, handy on a trackpad) | `B` | loadout |
| `Shift` | sprint | `R` | reload | `/` | chat |
| `C` / `Ctrl` | crouch, slide while sprinting | `1` `2` `3` | primary, pistol, knife | `Esc` | match menu |
| | | `4` `5` | grenades (hold to cook) | `F3` | performance stats |
| | | `Q` | last weapon | | |
| | | `V` | fire mode | **Zombies** | |
| | | `T` | laser or flashlight | `E` | buy, repair, revive, open |
| | | | | `F` | ready up |
| | | | | `G` | throw your main gun to a friend |

<details>
<summary>All scripts and dev pages</summary>

| Script | What it does |
|---|---|
| `npm run dev` | Game server (tsx watch) + client (Vite) together |
| `npm run dev:client` / `dev:server` | One side only |
| `npm run build` / `preview` | Production client build / serve it |
| `npm run start:server` | Run the game server without watch |
| `npm run typecheck` | Typecheck all workspaces |
| `npm run assets:weapons` | Re-bake the chunky weapon GLBs from `assets-src/` |
| `npm run assets:attachments` | Re-bake the attachment models |
| `npm run bake:maps` | Re-bake map lighting (after changing a map) |
| `npm run bake:sound` | Re-bake map acoustics (after changing a map's geometry) |

| Dev page | What it is |
|---|---|
| `/armory.html` | Every weapon model in game lighting |
| `/mapview.html` | Fly around a map, or press `F` to walk it |
| `/characters.html` | Character and skin viewer |
| `/zombies.html` | Zombie Lab: spawn any zombie type, parades, horde stress tests |
| `/zsounds.html` | Zombie Sound Lab |

The dev server also has an `F4` / `` ` `` tuning panel.

</details>

---

## 🏗️ How it works

```mermaid
flowchart LR
  subgraph Browser["Browser (Vite + TypeScript)"]
    R["three.js renderer<br/>merged map · instanced FX"]
    P["Prediction<br/>shared PlayerBody + Rapier"]
    I["Interpolation<br/>remote players −100 ms"]
  end
  subgraph Server["Node · Colyseus 0.18"]
    L["LobbyRoom<br/>live room list"]
    M["MatchRoom<br/>authoritative 60 Hz sim<br/>bots · horde"]
  end
  S[("@blockops/shared<br/>movement · physics · protocol · maps · weapons · zombies")]
  P -- "inputs 60 Hz<br/>[seq, buttons, yaw, pitch]" --> M
  M -- "snapshots 30 Hz" --> I
  M -- "ack + full state 30 Hz" --> P
  L <-. "room list" .-> Browser
  S --- P
  S --- M
```

- **One physics codebase.** `PlayerBody` (movement math, Rapier character controller, step-up) lives in
  `packages/shared` and runs identically in the browser and on the server.
- **Players don't collide with each other**, so each player's sim is independent. The server consumes each client's
  inputs in order and the client predicts exactly. When an ack arrives, the client rewinds, replays unacked inputs and
  fades out any error.
- **Bots and the horde run on the server.** Bots use an automatic nav grid per map; the horde uses a shared flow field
  (250 zombies alive at 60 fps on the M4 Air).
- **Rendering budget:** the map is a handful of merged meshes with baked lightmaps, effects are `InstancedMesh`es,
  weapons are baked to one draw call each, and resolution adapts to frame time. See
  [ADR-0004](docs/adr/0004-netcode-model.md) and [ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
apps/client       browser game: render/, game/, net/, ui/ (the tablet), input/, audio/, tools/ (dev pages)
apps/server       Colyseus server: LobbyRoom + MatchRoom, bots/
packages/shared   movement, physics, protocol, maps, weapons, zombies: used by both sides
assets-src/       untouched source models
scripts/          asset pipeline, light / sound baking, bot and horde test scripts
docs/             vision, roadmap, design docs, TRDs, ADRs, performance & art guides
```

---

## 🗺️ Roadmap

| | Milestone | Highlights |
|---|---|---|
| ✅ | **M1 Single-player sandbox** | Movement, rifle, targets, perf tooling |
| ✅ | **M2 Online rooms** | Lobby, codes, prediction / reconciliation |
| ✅ | **M3 Combat core** | Health, lag-compensated hits, deaths, killcam, respawn, kill feed, TDM match flow |
| ✅ | **M4 Arsenal I** | CS 1.6 arsenal, loadout tablet, grenades, attachments on every gun |
| ✅ | **Characters** | Minecraft-format skins, first- and third-person animation |
| ✅ | **Bots** | TDM fill bots, Easy / Normal / Hard |
| 🚧 | **M7 Zombies** | Playable beta: waves, points, wall-buys, gates, revives, special zombies, airdrops. Next: the whole line, generator, the win |
| 💤 | **M5 Deploy** | VPS / office LAN hosting with Docker + Caddy |
| 💤 | **M8 Content & polish** | More maps, recorded sound, post-processing |

Details: [ROADMAP.md](docs/ROADMAP.md) · what's next: [NEXT.md](docs/NEXT.md) · design decisions: [docs/design/](docs/design/) ·
specs: [docs/trd/](docs/trd/) · decision records: [docs/adr/](docs/adr/) · [PERFORMANCE.md](docs/PERFORMANCE.md)

---

## 🙏 Attributions

All third-party assets are CC0. Full list with sources: **[CREDITS.md](CREDITS.md)**.

| Asset | Author | Used for |
|---|---|---|
| [Ultimate Guns Pack](https://quaternius.com/packs/ultimategun.html) | [Quaternius](https://quaternius.com) | Weapon models and suppressors (made "chunkier" by our own pipeline) |
| [Gun Attachments](https://poly.pizza/l/IdFEbWDKa8) | [Pichuliru](https://poly.pizza/u/Pichuliru) | Sights, lasers, flashlights, grips |
| Pirate, Survival and Graveyard Kits, [Impact Sounds](https://kenney.nl/assets/impact-sounds) | [Kenney](https://kenney.nl) | Map props, footsteps |
| Zombie voice recordings | Darsycho, Stendhal, artisticdude, saturn91, ianzazz, Ogrebane (OpenGameArt) | Zombie voices, processed at runtime |

Everything else is made in this repo: the maps, pixel textures, sky, characters and default skins, zombies, effects,
the tablet UI, and the rest of the sound (synthesised live with WebAudio).

**Libraries:** [three.js](https://threejs.org) (MIT) · [Rapier](https://rapier.rs) (Apache-2.0) ·
[Colyseus](https://colyseus.io) (MIT) · [Vite](https://vite.dev) (MIT) · [TypeScript](https://www.typescriptlang.org) (Apache-2.0) ·
[tsx](https://tsx.is) (MIT) · [concurrently](https://github.com/open-cli-tools/concurrently) (MIT).
Weapon numbers come from [ReGameDLL_CS](https://github.com/rehlds/ReGameDLL_CS) and the Half-Life SDK (values only, no code).

**Inspiration:** Krunker, Counter-Strike 1.6 / Condition Zero / CS:GO, Valorant, Team Fortress 2, Paladins, BattleBit
Remastered and Unturned. BlockOps is an independent hobby project and isn't affiliated with or endorsed by any of them.
"BlockOps" is a working title. Weapon names are original placeholders; real guns are only design references.

**Built with:** designed and directed by [@Bad-Astronomer](https://github.com/Bad-Astronomer), with code written alongside
[Claude Code](https://claude.com/claude-code).

## 📄 License

BlockOps' own code and assets are released under the [MIT License](LICENSE). Third-party assets and libraries keep their
own licences (see [CREDITS.md](CREDITS.md)).
