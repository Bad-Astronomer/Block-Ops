/**
 * Can the dead walk on the surface from the north half of no-man's-land round to behind the north front line (the
 * strip between the lines, behind the north spawn trench)? Floods the nav grid's surface nodes only (y > −0.5) from
 * in front of the north wire, and prints the way it got there if it did (owner, 2026-12-17: NORTH_FLANKS shut it).
 *   npx tsx scripts/zombie-north-surface.ts
 */
import { MUDLINE, initPhysics, zombieNavFor } from '@blockops/shared';

await initPhysics();
const nav = zombieNavFor(MUDLINE);
const start = nav.nodeAt(0, -5, 0, 0.6, 0.6);
const from = new Int32Array(nav.count).fill(-1);
const seen = new Uint8Array(nav.count);
const q = [start];
seen[start] = 1;
for (let h = 0; h < q.length; h++) {
  const k = q[h]!;
  for (let e = nav.edgeStart[k]!; e < nav.edgeStart[k + 1]!; e++) {
    const m = nav.edgeTo[e]!;
    if (seen[m] || nav.py[m]! < -0.5) continue;
    seen[m] = 1;
    from[m] = k;
    q.push(m);
  }
}
let leaks = 0;
for (const [name, x, z] of [['between the lines', 5, -32], ['between the lines west', -20, -32], ['behind the spawn trench', 0, -43.5], ['north-west corner', -32, -40]] as const) {
  const k = nav.nodeAt(x, z, 0, 0.6, 0.6);
  const hit = k >= 0 && !!seen[k];
  if (hit) leaks++;
  console.log(`${name.padEnd(26)} node ${k}  ${hit ? 'REACHED' : 'not reached'}`);
  if (hit) {
    // The way, where it crosses z −30…−20 (the front line's band).
    const pts: string[] = [];
    for (let c = k; c >= 0; c = from[c]!) if (nav.pz[c]! > -30 && nav.pz[c]! < -20) pts.push(`(${nav.px[c]!.toFixed(1)}, ${nav.py[c]!.toFixed(1)}, ${nav.pz[c]!.toFixed(1)})`);
    console.log('   via ' + pts.filter((_, i) => i % 3 === 0).slice(0, 14).join(' '));
  }
}
console.log(leaks ? `FAIL  ${leaks} places behind the north front line reachable` : 'PASS  nothing behind the north front line reachable');
