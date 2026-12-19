/**
 * Zombies: barbed wire along every trench lip (owner, round 4). Finds each edge where walkable ground meets a sheer
 * drop into a trench (nav grid: a neighbouring column with nothing at this level and floor well below), merges the
 * edges into straight runs, and writes them to packages/shared/src/zombies/mudlineWire.ts so the server and client
 * build the same wire. Stairs (gentle steps) and bridge decks get no wire across them; bridge sides get a collider
 * drawn as a wooden handrail (owner: no wire on the bridges).
 *   npx tsx scripts/gen-zombie-wire.ts
 */
import { writeFileSync } from 'node:fs';
import { MUDLINE, initPhysics, zombieNavFor } from '@blockops/shared';

await initPhysics();
const nav = zombieNavFor(MUDLINE); // with the Zombies fire steps
const CELL = 0.5;
/** Collider height above the ground (a player jumps 1.18 m plus a step-up; too tall to land on) and thickness. */
const H = 2.4, T = 0.3;
/** Runs reach this far past their last edge, so corners overlap and leave no gap to squeeze through. */
const END = 0.2;

function colNodes(ix: number, iz: number): number[] {
  if (ix < 0 || iz < 0 || ix >= nav.nx || iz >= nav.nz) return [];
  const c = iz * nav.nx + ix;
  const out: number[] = [];
  for (let k = nav.colStart[c]!, e = k + nav.colCount[c]!; k < e; k++) out.push(k);
  return out;
}

// Edges keyed by the boundary line they sit on: 'x' edges run along x (boundary at a fixed z), 'z' edges along z.
// side: +1 = the ground is on the + side of the boundary.
/** kind: 0 = wire, 1 = the drop is onto a fire step (drawn low, you look over it), 2 = a bridge side (a handrail). */
interface Edge { fixed: number; a: number; y: number; side: number; kind: number }
const xEdges: Edge[] = [], zEdges: Edge[] = [];
for (let iz = 0; iz < nav.nz; iz++) for (let ix = 0; ix < nav.nx; ix++) {
  for (const k of colNodes(ix, iz)) {
    const y = nav.py[k]!;
    if (y < -0.7 || y > 0.7) continue; // ground level (and low roofs / mounds), not trench floors, stairs or wall tops
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      // The next column over, or the one after if the next has no floor at all (a revetted wall face, where the
      // player capsule doesn't fit).
      let nb = colNodes(ix + dx, iz + dz);
      if (!nb.length) nb = colNodes(ix + 2 * dx, iz + 2 * dz);
      if (!nb.length) continue;
      const level = nb.some((m) => Math.abs(nav.py[m]! - y) <= 0.9);
      const low = nb.some((m) => nav.py[m]! < y - 1.0);
      if (level || !low) continue;
      const cx = nav.px[k]!, cz = nav.pz[k]!;
      const top = Math.max(...nb.map((m) => nav.py[m]!));
      // A bridge deck: there's floor well below this node in its own column (the trench it crosses).
      const own = colNodes(ix, iz);
      const bridge = own.some((m) => nav.py[m]! < y - 1.0);
      const kind = bridge ? 2 : top > y - 1.45 && top < y - 0.95 ? 1 : 0;
      if (dz) xEdges.push({ fixed: cz + dz * CELL / 2, a: cx - CELL / 2, y, side: -dz, kind });
      else zEdges.push({ fixed: cx + dx * CELL / 2, a: cz - CELL / 2, y, side: -dx, kind });
    }
  }
}

/** Merge edges on the same line, side and height into runs [start, end). */
function runs(edges: Edge[]) {
  const key = (e: Edge) => `${e.fixed.toFixed(2)}|${e.side}|${Math.round(e.y * 2)}|${e.kind}`;
  const groups = new Map<string, Edge[]>();
  for (const e of edges) {
    const g = groups.get(key(e)) ?? [];
    g.push(e);
    groups.set(key(e), g);
  }
  const out: { fixed: number; a0: number; a1: number; y: number; side: number; kind: number }[] = [];
  for (const g of groups.values()) {
    g.sort((p, q) => p.a - q.a);
    let cur = { fixed: g[0]!.fixed, a0: g[0]!.a, a1: g[0]!.a + CELL, y: g[0]!.y, side: g[0]!.side, kind: g[0]!.kind };
    for (let i = 1; i < g.length; i++) {
      const e = g[i]!;
      if (e.a <= cur.a1 + 0.01) { cur.a1 = Math.max(cur.a1, e.a + CELL); cur.y = Math.min(cur.y, e.y); }
      else { out.push(cur); cur = { fixed: e.fixed, a0: e.a, a1: e.a + CELL, y: e.y, side: e.side, kind: e.kind }; }
    }
    out.push(cur);
  }
  return out;
}

const boxes: number[] = [];
const r2 = (v: number) => Math.round(v * 100) / 100;
let length = 0;
const stepRuns: number[] = [], bridgeRuns: number[] = [];
/**
 * The collapse in the bunker's roof (owner, 2026-12-19: no rail round it, not even an invisible one: you and the Major
 * caught on it): nothing along its rim. Its cover (the 'collapse' gate) lies flush with the roof while it's shut, and
 * the dead never path into it (ZombieTest). [x0, z0, x1, z1].
 */
const NO_WIRE: [number, number, number, number][] = [[-4.6, -1.6, 4.6, 1.6]];
const skip = (ax: number, az: number, bx: number, bz: number) => NO_WIRE.some(([x0, z0, x1, z1]) => Math.min(ax, bx) >= x0 && Math.max(ax, bx) <= x1 && Math.min(az, bz) >= z0 && Math.max(az, bz) <= z1);
for (const r of runs(xEdges)) {
  // Boundary at z = fixed; the ground is on the `side` of it. The wire sits on the ground side, against the edge.
  const z0 = r.side > 0 ? r.fixed : r.fixed - T, z1 = z0 + T;
  if (skip(r.a0, z0, r.a1, z1)) continue;
  if (r.kind === 1) stepRuns.push(boxes.length / 6);
  if (r.kind === 2) bridgeRuns.push(boxes.length / 6);
  boxes.push(r2(r.a0 - END), r2(r.y), r2(z0), r2(r.a1 + END), r2(r.y + H), r2(z1));
  length += r.a1 - r.a0;
}
for (const r of runs(zEdges)) {
  const x0 = r.side > 0 ? r.fixed : r.fixed - T, x1 = x0 + T;
  if (skip(x0, r.a0, x1, r.a1)) continue;
  if (r.kind === 1) stepRuns.push(boxes.length / 6);
  if (r.kind === 2) bridgeRuns.push(boxes.length / 6);
  boxes.push(r2(x0), r2(r.y), r2(r.a0 - END), r2(x1), r2(r.y + H), r2(r.a1 + END));
  length += r.a1 - r.a0;
}

const out = `// Generated by scripts/gen-zombie-wire.ts from the Mudline nav grid. Do not edit by hand.
/** Zombies: barbed wire along every trench lip, as boxes [x0, y0, z0, x1, y1, z1, ...] (${boxes.length / 6} runs, ${Math.round(length)} m). */
export const MUDLINE_LIP_WIRE: readonly number[] = [
${boxes.map((v, i) => (i % 6 === 0 ? '  ' : '') + v + (i % 6 === 5 ? ',\n' : ', ')).join('')}];
/** Runs (index into MUDLINE_LIP_WIRE / 6) above a fire step: drawn as a low strand so you can see over from the step. */
export const MUDLINE_LIP_WIRE_LOW: readonly number[] = [${stepRuns.join(', ')}];
/** Runs along the sides of bridges: drawn as a wooden handrail instead of wire. */
export const MUDLINE_LIP_WIRE_BRIDGE: readonly number[] = [${bridgeRuns.join(', ')}];
`;
writeFileSync(new URL('../packages/shared/src/zombies/mudlineWire.ts', import.meta.url), out);
console.log(`${boxes.length / 6} wire runs, ${Math.round(length)} m (${stepRuns.length} over fire steps, ${bridgeRuns.length} bridge sides)`);
