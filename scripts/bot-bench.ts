/**
 * Bot nav benchmark: nav grid build time and A* + smoothing cost per map.
 *   npx tsx scripts/bot-bench.ts
 */
import { MAPS, createMapWorld, initPhysics } from '@blockops/shared';
import { navFor } from '../apps/server/src/bots/NavGrid.ts';

await initPhysics();
for (const { id, def } of MAPS) {
  const world = createMapWorld(def);
  const nav = navFor(def, world);
  let n = 0, fail = 0, worst = 0, total = 0, legs = 0;
  for (let i = 0; i < 300; i++) {
    const a = nav.randomRoamNode(), b = nav.randomRoamNode();
    const t0 = performance.now();
    const p = nav.findPath(a, b);
    const s = p ? nav.smooth(p) : null;
    const dt = performance.now() - t0;
    total += dt; worst = Math.max(worst, dt); n++;
    if (!s) fail++; else legs += s.length;
  }
  // Every spawn should reach every other spawn.
  let spawnFail = 0;
  for (const a of def.spawns) for (const b of def.spawns) {
    if (!nav.findPath(nav.nearest(...a.p), nav.nearest(...b.p))) spawnFail++;
  }
  console.log(`${id}: build ${nav.buildMs.toFixed(0)} ms, ${nav.count} nodes (${nav.roam.length} in main area); path+smooth avg ${(total / n).toFixed(2)} ms, worst ${worst.toFixed(2)} ms, ${fail} failed, ${(legs / Math.max(1, n - fail)).toFixed(1)} legs avg; spawn pairs unreachable: ${spawnFail}`);
}
