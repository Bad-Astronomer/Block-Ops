/**
 * Can sprinters run a player down? (Owner: by the later waves they must keep up with a knife sprint.)
 * The "player" runs a real walkable route across no-man's-land (A* + smoothing) at knife-sprint speed; three sprinters
 * start 8 m behind. Prints the gaps after the run per wave.
 *   npx tsx scripts/horde-chase.ts
 */
import { Horde, MUDLINE, createMapWorld, initPhysics, navFor, zombieKindIndex, KNIFE_SPRINT } from '@blockops/shared';

await initPhysics();
const nav = navFor(MUDLINE, createMapWorld(MUDLINE));
const routes: [[number, number, number], [number, number, number], string][] = [
  [[-10, 0, -4], [25, 0, -2], 'north NML west → east'],
  [[-12, 0, 6], [24, 0, 4], 'south NML west → east'],
  [[-20, 0, -10], [20, 0, 10], 'diagonal across'],
];
for (const [a, b, label] of routes) for (const wave of [1, 5, 8, 10]) {
  const path = nav.smooth(nav.findPath(nav.nearest(...a), nav.nearest(...b))!);
  const h = new Horde(nav, 16, null);
  h.wave = wave;
  const tg = { x: path[0]!.x, y: path[0]!.y, z: path[0]!.z, alive: true };
  h.targets = [tg];
  const dx = path[1]!.x - path[0]!.x, dz = path[1]!.z - path[0]!.z, l = Math.hypot(dx, dz);
  const ids = [-0.8, 0, 0.8].map((o) => h.spawn(zombieKindIndex('sprinter'), tg.x - (dx / l) * 8 - (dz / l) * o, tg.y, tg.z - (dz / l) * 8 + (dx / l) * o, false));
  for (let t = 0; t < 0.6; t += 1 / 60) h.step(1 / 60);
  let leg = 1, caught = -1, t = 0;
  for (; t < 6 && leg < path.length; t += 1 / 60) {
    let move = KNIFE_SPRINT / 60;
    while (move > 0 && leg < path.length) {
      const p = path[leg]!, ex = p.x - tg.x, ez = p.z - tg.z, d = Math.hypot(ex, ez);
      if (d <= move) { tg.x = p.x; tg.z = p.z; tg.y = p.y; move -= d; leg++; }
      else { tg.x += (ex / d) * move; tg.z += (ez / d) * move; move = 0; }
    }
    h.step(1 / 60);
    for (const i of ids) if (caught < 0 && Math.hypot(h.x[i]! - tg.x, h.z[i]! - tg.z) < 1.6) caught = t;
  }
  const gaps = ids.map((i) => Math.hypot(h.x[i]! - tg.x, h.z[i]! - tg.z).toFixed(1));
  console.log(`${label.padEnd(24)} wave ${String(wave).padStart(2)}: ${t.toFixed(1)} s of sprinting → gaps ${gaps.join(', ')} m${caught >= 0 ? ` — caught at ${caught.toFixed(1)} s` : ''}`);
}
