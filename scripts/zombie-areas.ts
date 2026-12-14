/**
 * Zombies play-area check (TRD-006): which places can a player reach from the Home Trench with a given set of gates
 * open? Floods the nav grid (it holds what a player can walk, step, jump and drop) without entering closed gates.
 * Prints a line per open set so leaks show up: a place marked reachable that the unlock order says shouldn't be.
 *   npx tsx scripts/zombie-areas.ts
 */
import { MUDLINE, MUDLINE_ZOMBIES, createMapWorld, initPhysics, navFor } from '@blockops/shared';

await initPhysics();
const nav = navFor(MUDLINE, createMapWorld(MUDLINE));
const gates = MUDLINE_ZOMBIES.gates;

const PLACES: [string, number, number, number][] = [
  ['west comm', -13, -2, 31],
  ['mid comm', 0, -2, 31],
  ['east comm', 13, -2, 31],
  ['front line', -6, -2, 24],
  ['west sap', -27, -2, 18],
  ['east sap', 27, -2, 18],
  ['tunnel', 0, -4, 12],
  ['no-man\'s-land', 6, 0, 10],
  ['north side', 0, -2, -38],
];
const placeNode = PLACES.map(([, x, y, z]) => nav.nodeAt(x, z, y, 0.6, 0.6));

function inBox(k: number, b: readonly number[]) {
  const x = nav.px[k]!, y = nav.py[k]!, z = nav.pz[k]!;
  return x > b[0]! - 0.3 && x < b[3]! + 0.3 && z > b[2]! - 0.3 && z < b[5]! + 0.3 && y > b[1]! - 0.5 && y < b[4]! + 0.5;
}

function reach(open: Set<string>): string[] {
  const closed = new Uint8Array(nav.count);
  for (let k = 0; k < nav.count; k++) for (const g of gates) if (!open.has(g.id) && inBox(k, g.box)) closed[k] = 1;
  const seen = new Uint8Array(nav.count);
  const start = nav.nodeAt(0, 38.5, -2, 0.6, 0.6);
  const q = [start];
  seen[start] = 1;
  while (q.length) {
    const k = q.pop()!;
    for (let e = nav.edgeStart[k]!; e < nav.edgeStart[k + 1]!; e++) {
      const m = nav.edgeTo[e]!;
      if (seen[m] || closed[m]) continue;
      seen[m] = 1;
      q.push(m);
    }
  }
  return PLACES.filter((_, i) => placeNode[i]! >= 0 && seen[placeNode[i]!]).map((p) => p[0]);
}

const missing = PLACES.filter((_, i) => placeNode[i]! < 0).map((p) => p[0]);
if (missing.length) console.log('no nav node at:', missing.join(', '));
const sets: string[][] = [
  [],
  ["west"],
  ["west", "west-front"],
  ["west", "west-front", "exit-1"],
  ["west", "west-front", "sap-west"],
  ["west", "west-front", "sap-west", "cross-west"],
  ["west", "west-front", "tunnel"],
  ["west", "west-front", "tunnel", "bunker"],
  ["middle", "middle-front", "sap-east", "nest-east"],
];
for (const s of sets) for (const id of s) if (!gates.some((g) => g.id === id)) throw new Error("no gate " + id);
for (const s of sets) console.log(`open: ${(s.join(" + ") || "nothing").padEnd(44)} reach: ${reach(new Set(s)).join(", ") || "(home trench only)"}`);
