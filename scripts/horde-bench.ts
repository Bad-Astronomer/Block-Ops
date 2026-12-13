/**
 * Horde engine check (TRD-006 Z0/Z1): can zombies reach a player anywhere on Mudline, and what does a big horde cost?
 *   npx tsx scripts/horde-bench.ts
 */
import { MUDLINE, PLAYER_MOVE_FILTER, RAPIER, ZState, ZOMBIE_STATS, createMapWorld, initPhysics, navFor, Horde, zombieKindIndex } from '@blockops/shared';

await initPhysics();
const world = createMapWorld(MUDLINE);
const nav = navFor(MUDLINE, world);
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
const los = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz);
  ray.origin.x = ax; ray.origin.y = ay; ray.origin.z = az;
  ray.dir.x = dx / l; ray.dir.y = dy / l; ray.dir.z = dz / l;
  return !world.castRay(ray, l, true, undefined, PLAYER_MOVE_FILTER);
};
const DT = 1 / 60;

function scenario(name: string, player: [number, number, number], spawns: [number, number, number][], kinds: string[], secs: number) {
  const h = new Horde(nav, 256, los);
  h.targets = [{ x: player[0], y: player[1], z: player[2], alive: true }];
  const ids = spawns.map((p, i) => h.spawn(zombieKindIndex(kinds[i % kinds.length]!), ...p, false));
  let reachedAt: number[] = ids.map(() => -1);
  let hits = 0, worst = 0, total = 0, n = 0;
  for (let t = 0; t < secs; t += DT) {
    h.step(DT);
    worst = Math.max(worst, h.stepMs); total += h.stepMs; n++;
    for (let e = 0; e < h.evCount; e++) if (h.evType[e] === 2) hits++;
    ids.forEach((i, k) => {
      if (i < 0 || reachedAt[k]! >= 0) return;
      if (Math.hypot(h.x[i]! - player[0], h.z[i]! - player[2]) < ZOMBIE_STATS[h.kind[i]!]!.reach + 0.3 && player[1] - h.y[i]! > -1.3 && player[1] - h.y[i]! < 2.4) reachedAt[k] = t; // incl. clawing up
    });
  }
  const got = reachedAt.filter((t) => t >= 0);
  const stuck = ids.map((i, k) => (reachedAt[k]! < 0 && i >= 0 ? `${ZOMBIE_STATS[h.kind[i]!]!.id}@(${h.x[i]!.toFixed(1)},${h.y[i]!.toFixed(1)},${h.z[i]!.toFixed(1)}) st${h.state[i]}` : '')).filter(Boolean);
  console.log(`${name}: ${got.length}/${ids.filter((i) => i >= 0).length} reached you (median ${(got.sort((a, b) => a - b)[Math.floor(got.length / 2)] ?? NaN).toFixed(1)} s), ${hits} hits; step avg ${(total / n).toFixed(3)} ms, worst ${worst.toFixed(2)} ms${stuck.length ? `\n   not there yet: ${stuck.slice(0, 6).join(' ')}` : ''}`);
  void ZState;
}

// 1. You on the ground above the front line; they start down in the spawn trench and have to find the way up and out.
scenario('trench → top', [0, 0, 19], [[-10, -2, 38], [0, -2, 38], [10, -2, 39], [-5, -2, 40], [5, -2, 38], [12, -2, 37]], ['shambler', 'sprinter', 'crawler', 'lunger', 'brute', 'sapper'], 60);
// 2. You down in the spawn trench; they start out in no-man's-land.
scenario('top → trench', [0, -2, 38], [[-8, 0, 8], [8, 0, 6], [0, 0, 0], [-20, 0, 5], [20, 0, 4], [0, 0, 12]], ['shambler', 'sprinter', 'crawler', 'lunger', 'brute', 'sapper'], 60);
// 3. The owner's case: you a few metres from a trench, zombies right across it. They must go round (or down and out
//    the exits), not bunch up on the far edge trying to walk straight at you.
scenario('across a trench', [-6, 0, -20], [[-6, 0, -30], [-4, 0, -30.5], [-8, 0, -30], [-5, 0, -31], [-7, 0, -31], [-3, 0, -30]], ['shambler', 'sprinter', 'shambler', 'lunger', 'shambler', 'brute'], 45);
// 4. A front-line bridge (x = −15): they should cross on it, not walk round.
scenario('over a bridge', [-15, 0, -19], [[-15, 0, -30], [-14, 0, -31], [-16, 0, -30.5], [-13.5, 0, -30], [-16.5, 0, -31]], ['shambler', 'sprinter', 'shambler', 'lunger', 'brute'], 30);
// 5. The owner's case: standing on a brick wall top / chimney (not walkable on the grid). They must still come and claw.
{
  const top = MUDLINE.blocks
    .filter((b) => b.surface === 'brick' && !b.noCollide && b.p[1] + b.s[1] / 2 > 1.2 && b.p[1] + b.s[1] / 2 < 2.4 && b.s[0] * b.s[2] > 0.3)
    .sort((a, b) => b.s[0] * b.s[2] - a.s[0] * a.s[2])[0]!;
  const spot: [number, number, number] = [top.p[0], top.p[1] + top.s[1] / 2, top.p[2]];
  console.log(`   (brick wall top at ${spot.map((v) => v.toFixed(1)).join(', ')}, ${top.s[0].toFixed(1)} x ${top.s[2].toFixed(1)} m; they can only claw up at you)`);
  scenario('on a brick wall', spot, [[spot[0] + 12, 0, spot[2] + 4], [spot[0] - 8, 0, spot[2] - 8], [spot[0] + 6, 0, spot[2] - 12], [spot[0] - 4, 0, spot[2] + 12]], ['shambler', 'sprinter', 'shambler', 'brute'], 40);
}
// 6. Cost: 200 zombies all over the map chasing two players.
{
  const h = new Horde(nav, 256, los);
  h.targets = [{ x: 0, y: 0, z: 10, alive: true }, { x: -20, y: -2, z: 38, alive: true }];
  for (let k = 0; k < 200; k++) {
    const n = nav.randomRoamNode();
    h.spawn(k % 7, nav.px[n]!, nav.py[n]!, nav.pz[n]!, false);
  }
  let worst = 0, total = 0, n = 0;
  for (let t = 0; t < 20; t += DT) { h.step(DT); worst = Math.max(worst, h.stepMs); total += h.stepMs; n++; }
  console.log(`200 zombies: step avg ${(total / n).toFixed(3)} ms, worst ${worst.toFixed(2)} ms (sim at 60 Hz, includes the flow field)`);
}
