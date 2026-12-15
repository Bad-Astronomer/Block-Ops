/**
 * Map tidiness check: props and sandbags that float, sink into the ground, or stand in / against a wall.
 *   npx tsx scripts/map-audit.ts [map=mudline]
 * Props: the ground under each prop's base (visible blocks only, so a prop's own hidden collider doesn't count), and
 * how close the nearest wall is around it at knee height. Sandbags: the ground (the dug grid only) under their middle
 * and corners. Prints only what looks wrong.
 */
import { MAPS, RAPIER, createMapWorld, initPhysics } from '@blockops/shared';

await initPhysics();
const id = process.argv[2] ?? 'mudline';
const map = MAPS.find((m) => m.id === id)?.def;
if (!map) throw new Error('no map ' + id);

const visible = createMapWorld({ ...map, blocks: map.blocks.filter((b) => !b.hidden) });
const ground = createMapWorld({ ...map, blocks: map.blocks.filter((b) => b.surface === 'mud' || b.surface === 'concrete') });
visible.step();
ground.step();
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
function down(w: RAPIER.World, x: number, y: number, z: number): number {
  ray.origin = { x, y: y + 0.4, z };
  ray.dir = { x: 0, y: -1, z: 0 };
  const h = w.castRay(ray, 6, true);
  return h ? y + 0.4 - h.timeOfImpact : -Infinity;
}
function side(w: RAPIER.World, x: number, y: number, z: number): number {
  let best = Infinity;
  for (let a = 0; a < 8; a++) {
    const t = (a / 8) * Math.PI * 2;
    ray.origin = { x, y, z };
    ray.dir = { x: Math.sin(t), y: 0, z: Math.cos(t) };
    const h = w.castRay(ray, 2, true);
    if (h) best = Math.min(best, h.timeOfImpact);
  }
  return best;
}

let n = 0;
for (const p of map.props) {
  const [x, y, z] = p.p;
  const g = down(visible, x, y, z);
  const s = (p.scale ?? 1);
  const issues: string[] = [];
  if (g < y - 0.08) issues.push(`floats ${(y - g).toFixed(2)} m`);
  if (g > y + 0.15) issues.push(`sunk ${(g - y).toFixed(2)} m`);
  const wall = side(visible, x, y + 0.25, z);
  const r = 0.12 * s; // rough half-size of a Kenney prop at this scale
  if (wall < r) issues.push(`in a wall (${wall.toFixed(2)} m)`);
  if (issues.length) { n++; console.log(`prop ${p.model} @ ${x}, ${y}, ${z} (x${s}): ${issues.join(', ')}`); }
}
for (const b of map.blocks) {
  if (b.surface !== 'sandbag') continue;
  const y0 = b.p[1] - b.s[1] / 2;
  const pts = [[0, 0], [-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]].map(([fx, fz]) => [b.p[0] + fx! * b.s[0], b.p[2] + fz! * b.s[2]] as const);
  const gaps = pts.map(([x, z]) => y0 - down(ground, x, y0, z));
  const over = gaps.filter((d) => d > 0.1).length;
  if (over >= 2) { n++; console.log(`sandbags @ ${b.p.map((v) => v.toFixed(2)).join(', ')} size ${b.s.map((v) => v.toFixed(2)).join(' x ')}: ${over}/5 points over a drop (up to ${Math.max(...gaps).toFixed(2)} m)`); }
}
console.log(n ? `${n} things to look at` : 'nothing floating, sunk or in a wall');
