/**
 * Zombies play-area check (TRD-006): which places can a player reach with a given set of blockers open? Floods the
 * nav grid (it holds what a player can walk, step, jump and drop) without entering closed blockers and without
 * crossing the lip wire (players can't get over it; zombies can). Starts in the Home Trench, then on the surface, so
 * leaks show up both ways: walking round inside, and dropping in from above.
 *   npx tsx scripts/zombie-areas.ts
 */
import { MUDLINE, MUDLINE_LIP_WIRE, MUDLINE_ZOMBIES, initPhysics, zombieNavFor } from '@blockops/shared';

await initPhysics();
const nav = zombieNavFor(MUDLINE); // with the fire steps (and the breach drops, which the wire keeps players off)
const gates = MUDLINE_ZOMBIES.gates;

const PLACES: [string, number, number, number][] = [
  ['home trench', 0, -2, 38.5],
  ['west comm', -13, -2, 31],
  ['mid comm', 0, -2, 31],
  ['east comm', 13, -2, 31],
  ['front line', -6, -2, 25.5],
  ['west sap', -27, -2, 18],
  ['east sap', 27, -2, 18],
  ['tunnel', 0, -4, 12],
  ['bunker', 0, -4, 3],
  ['surface', 6, 0, 10],
  ['north front', -6, -2, -26.5],
  ['north mid comm', 0, -2, -31],
  ['north west comm', -13, -2, -31],
  ['north side', 0, -2, -38],
];
const placeNode = PLACES.map(([, x, y, z]) => nav.nodeAt(x, z, y, 0.6, 0.6));

function inBox(k: number, b: readonly number[]) {
  const x = nav.px[k]!, y = nav.py[k]!, z = nav.pz[k]!;
  return x > b[0]! - 0.3 && x < b[3]! + 0.3 && z > b[2]! - 0.3 && z < b[5]! + 0.3 && y > b[1]! - 0.5 && y < b[4]! + 0.5;
}

/** Does the move k → m cross a wire box (2D segment against the box grown by the capsule radius, at the right height)? */
const WIRE = MUDLINE_LIP_WIRE;
function crossesWire(k: number, m: number): boolean {
  const ax = nav.px[k]!, az = nav.pz[k]!, bx = nav.px[m]!, bz = nav.pz[m]!;
  const top = Math.max(nav.py[k]!, nav.py[m]!);
  for (let i = 0; i < WIRE.length; i += 6) {
    const x0 = WIRE[i]! - 0.3, y0 = WIRE[i + 1]!, z0 = WIRE[i + 2]! - 0.3, x1 = WIRE[i + 3]! + 0.3, y1 = WIRE[i + 4]!, z1 = WIRE[i + 5]! + 0.3;
    if (top < y0 - 0.5 || top > y1) continue;
    // Slab test of the segment against the box in xz.
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dz = bz - az;
    let ok = true;
    for (const [o, d, lo, hi] of [[ax, dx, x0, x1], [az, dz, z0, z1]] as const) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } continue; }
      let ta = (lo - o) / d, tb = (hi - o) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

function reach(open: Set<string>, from: [number, number, number]): string[] {
  const closed = new Uint8Array(nav.count);
  for (let k = 0; k < nav.count; k++) for (const g of gates) if (!open.has(g.id) && inBox(k, g.box)) closed[k] = 1;
  const seen = new Uint8Array(nav.count);
  const start = nav.nodeAt(from[0], from[2], from[1], 0.6, 0.6);
  const q = [start];
  seen[start] = 1;
  while (q.length) {
    const k = q.pop()!;
    for (let e = nav.edgeStart[k]!; e < nav.edgeStart[k + 1]!; e++) {
      const m = nav.edgeTo[e]!;
      if (seen[m] || closed[m] || crossesWire(k, m)) continue;
      seen[m] = 1;
      q.push(m);
    }
  }
  return PLACES.filter((_, i) => placeNode[i]! >= 0 && seen[placeNode[i]!]).map((p) => p[0]);
}

const missing = PLACES.filter((_, i) => placeNode[i]! < 0).map((p) => p[0]);
if (missing.length) console.log('no nav node at:', missing.join(', '));
const HOME: [number, number, number] = [0, -2, 38.5];
const SURFACE: [number, number, number] = [6, 0, 10];
const NORTH: [number, number, number] = [0, -4, -9];
const runs: [string, [number, number, number], string[]][] = [
  ['home', HOME, []],
  ['home', HOME, ['west']],
  ['home', HOME, ['west', 'west-front']],
  ['home', HOME, ['west', 'west-front', 'exit-2']],
  ['home', HOME, ['west', 'west-front', 'sap-west']],
  ['home', HOME, ['west', 'west-front', 'tunnel']],
  ['home', HOME, ['west', 'west-front', 'tunnel', 'bunker']],
  ['home', HOME, ['west', 'west-front', 'tunnel', 'bunker', 'bunker-north']], // the Crossing
  // The north (owner, 2026-12-16): from the bunker's north door, nothing bought; one comm trench; on to the spawn trench.
  ['north', NORTH, ['bunker-north']],
  ['north', NORTH, ['bunker-north', 'middle-front-north']],
  ['north', NORTH, ['bunker-north', 'middle-front-north', 'middle-north']],
  ['surface', SURFACE, []],
  ['surface', SURFACE, ['exit-2']],
  ['surface', SURFACE, ['bunker']],
  ['surface', SURFACE, ['nest-west']],
];
for (const [, , s] of runs) for (const id of s) if (!gates.some((g) => g.id === id)) throw new Error('no gate ' + id);
for (const [label, from, s] of runs) {
  console.log(`from ${label.padEnd(8)} open: ${(s.join(' + ') || 'nothing').padEnd(40)} reach: ${reach(new Set(s), from).join(', ')}`);
}
