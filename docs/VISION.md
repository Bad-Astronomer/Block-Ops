# BlockOps — Vision

> A fast, blocky, browser-based FPS that you and your mates can jump into from a link.
> Self-hosted rooms. No installs. No accounts (at first). Just fun.

## The pitch

Open a URL, pick a name, create or join a room, and you're fragging friends within 30 seconds.
Krunker's instant-play accessibility, with a bit of the gunfeel and
team-play you get from CS, Valorant and BattleBit. It's all wrapped in a clean, readable blocky art style
that runs smoothly on a thin-and-light laptop.

## Pillars (in priority order)

1. **Runs at a locked 60 fps on a MacBook Air M4 (16 GB).** This is THE requirement.
   Every feature, effect and asset has to fit inside this budget. See [PERFORMANCE.md](PERFORMANCE.md).
2. **Feels great to move and shoot, and is easy to pick up.** Simple, readable movement: walk, sprint,
   jump, crouch, sprint-slide. **No bunny-hopping or air-strafe tech** (see ADR-0003). Responsive input and
   crisp hit feedback. Feel beats fidelity.
3. **Zero friction to play together.** Browser link, rooms/lobbies, a server we host on a cheap VPS.
4. **Readable, charming blocky look.** Krunker-style blocks first; low-poly as fallback. Clear
   silhouettes > detail. Built with minimal 3D-modelling skill (procedural + CC0 packs + Blender baking).
5. **Hackable.** Small TypeScript monorepo, documented decisions, easy to add maps, guns and modes.

Detailed design lives in [`design/`](design/): [WEAPONS](design/WEAPONS.md), [COMBAT_FEEL](design/COMBAT_FEEL.md),
[GAME_MODES](design/GAME_MODES.md), [ASSETS](design/ASSETS.md).

## Inspirations — what we take from each

| Game | Take |
|---|---|
| Krunker | Browser instant-play, blocky style, short TTK fun. *Not* its movement tech |
| CS 1.6 / CZ / CS:GO | Spray patterns and recoil control, economy later, map flow |
| Valorant | Clean readability, first-shot accuracy, recoil that recovers |
| TF2 / Paladins | Distinct classes/loadouts (later), playful tone |
| BattleBit | Larger-player chaos, squads, low-poly look that still feels "real" |
| Unturned | Blocky charm, sandbox vibe |

## Non-goals (for now)

- Realistic AAA graphics.
- Public matchmaking, ranked play, monetisation or anti-cheat beyond server authority.
- Competitive-grade tuning. Fun for casual players comes first.
- Mobile/touch controls.
- Native desktop builds.

## Audience

The project owner and their **office crowd taking a relaxing break** (≈ 2–16 players per room, ~15-minute
matches). Mostly not competitive FPS players. **When in doubt, choose forgiving, readable and low-stress:**
regenerating health, no friendly fire, no flashbangs, simple movement. Desktop browsers.
Chrome/Edge are preferred because they give raw mouse input. Safari and Firefox should still work.

## Naming

"BlockOps" is a working title. Keep the name easy to rename: package scope `@blockops/*`,
with the display name defined in one place (`index.html` title and menu).
