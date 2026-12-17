/**
 * Zombies: what each north machine gun can see (owner, 2026-12-17: a clear view from the guns). From the gunner's eye,
 * rays to points across no-man's-land in the gun's swing (MG.arc, 35 m) at a zombie's chest and head height, against
 * the map (bullets go through the wire in Zombies); prints the share seen and the colliders in the way.
 *   npx tsx scripts/zombie-mg-view.ts
 */
import { MUDLINE, MG_POSTS, MG, RAPIER, initPhysics, createMapWorld, addZombieMapPieces, PLAYER_MOVE_FILTER, throughMapWire, groundHeight } from '@blockops/shared';
await initPhysics();
const world = createMapWorld(MUDLINE);
addZombieMapPieces(world);
world.step();
const pass = throughMapWire(world);
for (const [i, post] of MG_POSTS.entries()) {
  const eye = { x: post.seat[0], y: post.seat[1] + 1.62, z: post.seat[2] };
  let n = 0, chest = 0, head = 0;
  const blockers = new Map<string, number>();
  for (let x = -24; x <= 24; x += 1) for (let z = -19; z <= 7; z += 1) {
    const dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz);
    if (d > 35 || Math.abs(Math.atan2(dx, dz)) > MG.arc) continue;
    const g = groundHeight(x, z);
    if (g < -0.5) continue; // a trench or crater
    n++;
    for (const [h, which] of [[1.1, 'c'], [1.6, 'h']] as const) {
      const t = { x, y: g + h, z };
      const v = { x: t.x - eye.x, y: t.y - eye.y, z: t.z - eye.z }, l = Math.hypot(v.x, v.y, v.z);
      const hit = world.castRay(new RAPIER.Ray(eye, { x: v.x / l, y: v.y / l, z: v.z / l }), l - 0.3, true, undefined, PLAYER_MOVE_FILTER, undefined, undefined, pass);
      if (!hit) { if (which === 'c') chest++; else head++; }
      else if (which === 'c') { const c = hit.collider.translation(); const k = `(${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)})`; blockers.set(k, (blockers.get(k) ?? 0) + 1); }
    }
  }
  console.log(`gun ${i} at x ${post.p[0]}: ${n} spots, chest seen ${(100 * chest / n).toFixed(0)}%, head seen ${(100 * head / n).toFixed(0)}%; chest blocked by ${[...blockers].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, c]) => `${k} x${c}`).join(', ')}`);
}
