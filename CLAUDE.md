# BlockOps — notes for AI assistants

- Read `docs/VISION.md` and `docs/ROADMAP.md` first. Each milestone's scope is in `docs/trd/`.
- **60 fps on a MacBook Air M4 is the hard requirement.** Check every change against `docs/PERFORMANCE.md` budgets.
- Code both client and server must agree on (movement, constants, maps, later physics setup) goes in
  `packages/shared` with no three.js or DOM imports.
- Units are metres, +Y up, yaw 0 = −Z. Don't allocate in per-frame/per-tick code.
- Record significant decisions as ADRs in `docs/adr/`. Update the roadmap checkboxes and TRD results when finishing work.
- Verify with `npm run typecheck`. `window.blockops` exposes the Game instance for console and scripted testing.
