/**
 * Where can the dead get down into the trenches? (owner, 2026-12-16: only through barricades.) Floods the Zombies nav
 * grid from no-man's-land with every blocker shut, not using the breach drops, and lists each edge that takes a
 * zombie from the surface down into a trench, a sap, a tunnel or the bunker: those are ways in that skip a barricade.
 * Clustered by place.
 *   npx tsx scripts/zombie-entries.ts
 */
import { MUDLINE, MUDLINE_ZOMBIES, BREACH, initPhysics, zombieNavFor } from '@blockops/shared';

await initPhysics();
const nav = zombieNavFor(MUDLINE);
const { gates, breaches } = MUDLINE_ZOMBIES;

function inBox(k: number, b: readonly number[]) {
  const x = nav.px[k]!, y = nav.py[k]!, z = nav.pz[k]!;
  return x > b[0]! - 0.3 && x < b[3]! + 0.3 && z > b[2]! - 0.3 && z < b[5]! + 0.3 && y > b[1]! - 0.5 && y < b[4]! + 0.5;
}
const closed = new Uint8Array(nav.count);
for (let k = 0; k < nav.count; k++) for (const g of gates) if (inBox(k, g.box)) closed[k] = 1;
const nearBreach = (k: number) => breaches.some((br) => Math.abs(nav.px[k]! - br.x) < BREACH.width / 2 + 0.4 && Math.abs(nav.pz[k]! - br.z) < 2);

const surface = (k: number) => nav.py[k]! > -1.1;
// The horde's own rule (Horde.defineBreaches): every drop of a metre or more from ground level is shut.
const shutDrop = (k: number, m: number) => nav.py[k]! >= -0.7 && nav.py[k]! <= 0.7 && nav.py[m]! <= nav.py[k]! - 1.0;
const start = nav.nodeAt(6, 10, 0, 0.6, 0.6);
const seen = new Uint8Array(nav.count);
const q = [start];
seen[start] = 1;
const entries: [number, number][] = [];
while (q.length) {
  const k = q.pop()!;
  for (let e = nav.edgeStart[k]!; e < nav.edgeStart[k + 1]!; e++) {
    const m = nav.edgeTo[e]!;
    if (seen[m] || closed[m]) continue;
    if (surface(k) && !surface(m)) {
      if (nearBreach(k) || shutDrop(k, m)) continue; // a breach (the planks hold them), or a drop the horde never takes
      entries.push([k, m]);
      continue; // don't follow: list where they get in, not everything past it
    }
    seen[m] = 1;
    q.push(m);
  }
}
// Cluster entries within 2 m.
const groups: { x: number; z: number; y: number; n: number }[] = [];
for (const [, m] of entries) {
  const x = nav.px[m]!, z = nav.pz[m]!, y = nav.py[m]!;
  const g = groups.find((p) => Math.hypot(p.x - x, p.z - z) < 2.5);
  if (g) { g.x = (g.x * g.n + x) / (g.n + 1); g.z = (g.z * g.n + z) / (g.n + 1); g.n++; } else groups.push({ x, z, y, n: 1 });
}
console.log(`${entries.length} ways down that skip a barricade, in ${groups.length} places:`);
for (const g of groups.sort((a, b) => b.z - a.z)) console.log(`  (${g.x.toFixed(1)}, ${g.y.toFixed(1)}, ${g.z.toFixed(1)})  ${g.n} edges`);
if (process.argv.includes('-v')) for (const [k, m] of entries) console.log(`    (${nav.px[k]!.toFixed(2)}, ${nav.py[k]!.toFixed(2)}, ${nav.pz[k]!.toFixed(2)}) -> (${nav.px[m]!.toFixed(2)}, ${nav.py[m]!.toFixed(2)}, ${nav.pz[m]!.toFixed(2)}) ${nav.howBetween(k, m)}`);
