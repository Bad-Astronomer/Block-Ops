# BlockOps — notes for AI assistants

- **Start with `docs/NEXT.md`** (handoff: current state, next steps, testing tips). Then `docs/VISION.md` and `docs/ROADMAP.md`. Each milestone's scope is in `docs/trd/`.
- Gameplay and feel decisions belong to the owner and are recorded in `docs/design/` (WEAPONS, COMBAT_FEEL,
  GAME_MODES, ASSETS). Follow them; propose changes rather than silently deviating.
- Audience: a casual office crowd on a break. Prefer forgiving, readable, low-stress options.
- **60 fps on a MacBook Air M4 is the hard requirement.** Check every change against `docs/PERFORMANCE.md` budgets.
- Code both client and server must agree on (movement, constants, maps, later physics setup) goes in
  `packages/shared` with no three.js or DOM imports.
- Units are metres, +Y up, yaw 0 = −Z. Don't allocate in per-frame/per-tick code.
- Record significant decisions as ADRs in `docs/adr/`. Update the roadmap checkboxes and TRD results when finishing work.
- Verify with `npm run typecheck`. `window.blockops` exposes the Game instance for console and scripted testing.
- **Releases:** every build pushed to the playtest server is a release. Bump the version in all four `package.json`
  files, move Unreleased in `CHANGELOG.md` into a new version, then tag and push (steps at the top of `CHANGELOG.md`).
  v1.5 is reserved for Zombies leaving beta.
