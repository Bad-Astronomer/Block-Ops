# Spectating

Owner decisions, 2026-12-17.

- **Every game can be watched**: matchmade and hosted, TDM and Zombies. HOST A GAME has **Spectators: Allowed / Off**
  (on by default). With it off, nobody can watch, and a full game stays full.
- **At most 4 watching** (`MAX_WATCHERS`), on top of the player slots. Watchers don't take a slot, don't count for bot
  fill, and are on neither team.
- **Ways in.**
  - The room list: **WATCH** beside each hosted game.
  - A code or link to a full game seats you as a watcher ("The game is full, so you're watching").
  - In a game: Esc → **SPECTATE**, next to SWITCH TEAM.
- **Back to playing**: Esc → **JOIN GAME** when there's a free slot. In TDM you join the smaller team and spawn at once.
  In Zombies you're in from the next wave, like the dead, so watching is never a way back from bleeding out.
- **The camera**: third person, over the right shoulder like a bodycam, looking where they look. Left / right click
  watches the next / previous player. No free camera for now.
  - Spectators: anyone playing, both teams.
  - Zombies, dead until the next wave: the death card for 2.5 s, then your squad. ("BACK IN THE NEXT WAVE".)
  - TDM's dead keep the killcam: they're back in 3 s.
- **Alone and watching** (owner, 2026-12-17): playing and watching both count as someone being in the room, so the
  bots keep every slot and play on while the host watches; the room stays open.
- **Ghosting** (a watcher calling out positions) is accepted for now; the host switch is the answer.
- Everyone sees "Name is watching" in the event log. The Tab board lists watchers under the teams. They get no awards.

## How it works

- **Server** (`MatchRoom.ts`): a watcher is a player with `spec` set: never alive, never respawned, out of snapshots,
  team counts, Zombies' squad (`humans()`) and the awards. `maxClients` is player slots + 4; `onAuth` checks the split.
  `'spec'` toggles watching; `'watch' id` says who they follow, so Zombies sends them the zombies near that player.
- **Room list**: metadata `maxPlayers` / `watchers` / `noWatch`; `roomPlayers()` counts players without watchers.
- **Client** (`Game.ts` → spectating): `RemotePlayers.viewOf` gives the target's pose for this exact frame, so the
  camera never trails their body. The camera is pulled in where the map is in the way. Numbers in `SPEC_CAM`.

## Test

`npx tsx scripts/spectator-test.ts` against the dev server (private rooms only).

## Later

First-person view through their eyes (their gun on screen, their health and ammo), a free camera, watchers' chat
only to watchers.
