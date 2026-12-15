# Game modes & match flow (living document)

Owner decisions from 2026-12-12. Matches are sized for an **office break: about 15 minutes**.

## Room settings screen (when creating a room)

**Layout (owner, 2026-12-13):** CREATE ROOM (and PRACTICE) open a map picker: one thumbnail card per map *and time of
day* (Saffron ☀, Saffron ☾, Mudline ☾; sun/moon icons, never "Day"/"Night" text). The rules below sit behind a
**Room settings** button (gear) with a one-line summary; practice hides it. The last pick is remembered in the browser.
Saffron ☀ is the default pick and the scene behind the main menu on boot. Arena was removed from play (owner, 2026-12-13).
Cards come from `MAPS × timesOf()` (`ui/MapPicker.ts`); thumbnails are `public/maps/thumbs/<map>-<time>.jpg`, shot in
`/mapview.html` with `mapview.markers(false)` and `mapview.shot(640, 400)`.

| Setting | Options | Default |
|---|---|---|
| Room name | text | "<name>'s room" |
| Mode | Team Deathmatch _(later: Free-for-all, Zombies)_ | TDM |
| Map | card picker: Saffron ☀ · Saffron ☾ · Mudline ☾ ([MAP_MUDLINE](MAP_MUDLINE.md)) · Mudline ☾🌧 ([WEATHER](WEATHER.md)) | Saffron ☀ |
| Max players | 4 / 6 / 8 / 12 / 16 | 8 |
| Time limit | 5 / 10 / **15** / 20 / 30 min | **15 min** |
| Kill limit (team kills) | 25 / 50 / **75** / 100 / 150 | **75** |
| Friendly fire | off (fixed for now) | off |

**The match ends when either limit is reached, whichever comes first.** The host can change settings between matches from the
Esc menu. Possible later additions: a weapon-ban list and a respawn-delay setting.
Host tuning via the F4 panel applies silently. **No "custom rules" badge** (owner decision: it's a casual game).

## Team Deathmatch (first mode)

- Two teams: **Orange** and **Teal** (confirmed for now). New players are auto-balanced onto the smaller team. You can switch team from the Esc menu
  any time, even if it makes the teams uneven (owner 2026-12-15: no restriction).
- +1 team score per kill. Suicides (own grenade, falling off) cost nothing but give no point.
- **Scoreboard (Tab):** per team, sorted by score. Columns: name, kills, deaths, assists, ping.
- **End of match:** about 10 s results screen (winning team, top fragger, best K/D, most headshots), then the next match starts
  automatically on the same settings. Players stay in the room.

## Free-for-all (later)

Same flow with no teams. Kill limit per player (default 20).

## Zombies (planned, separate milestone) → design draft: [ZOMBIES](ZOMBIES.md)

Co-op PvE for the whole room:
- Waves of blocky zombies (server-side AI: simple chase plus melee; stronger and faster types in later waves).
- Earn points per hit and kill. Spend them on weapons and ammo from wall-buys, and to open doors or areas.
- Downed players can be revived by teammates. The game ends when everyone is down. Score = waves survived.
- Needs: server-side NPC simulation (AI tick, pathfinding on the block grid), a horde-scale rendering budget
  (instanced zombies, plenty of headroom under 60 fps on the M4 Air), and a zombies map with chokepoints.
- **Mudline** (the dark trench map, [MAP_MUDLINE](MAP_MUDLINE.md)) is laid out with Zombies in mind: trench chokepoints,
  dugouts and a bunker to barricade, tunnels and the forest edge to spawn from, a central crater for bosses.
