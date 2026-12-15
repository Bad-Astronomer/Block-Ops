/**
 * Special zombies in the shared horde sim (no server): a Brute should wind up, charge and ram a player standing in
 * the open; a Sapper far away should dig in, travel underground (unhittable) and come up next to the player.
 *   npx tsx scripts/zombie-special-test.ts
 */
import { Horde, MUDLINE, ZEvent, ZState, initPhysics, zombieKindIndex, zombieNavFor } from '@blockops/shared';

await initPhysics();

const nav = zombieNavFor(MUDLINE);
const names: Record<number, string> = { [ZEvent.Charge]: 'CHARGE wind-up', [ZEvent.Ram]: 'RAM', [ZEvent.Burrow]: 'BURROW', [ZEvent.Emerge]: 'EMERGE', [ZEvent.Swipe]: 'swipe', [ZEvent.Hit]: 'hit' };
function run(kind: string, from: [number, number, number], player: [number, number, number], secs: number) {
  const h = new Horde(nav, 16);
  h.targets.push({ x: player[0], y: player[1], z: player[2], alive: true });
  const i = h.spawn(zombieKindIndex(kind), ...from, false);
  console.log(`\n${kind} at (${h.x[i]!.toFixed(1)}, ${h.y[i]!.toFixed(1)}, ${h.z[i]!.toFixed(1)}), player at (${player.join(', ')})`);
  const seen = new Set<number>();
  let underT = 0, maxSpeed = 0;
  for (let t = 0; t < secs; t += 1 / 60) {
    h.step(1 / 60);
    if (h.underground(i)) underT += 1 / 60;
    if (h.state[i] === ZState.Charge) maxSpeed = Math.max(maxSpeed, h.speed[i]!);
    for (let e = 0; e < h.evCount; e++) {
      if (h.evId[e] !== i) continue;
      const ty = h.evType[e]!;
      if (names[ty] && !(ty === ZEvent.Swipe && seen.has(ty))) {
        const d = Math.hypot(h.x[i]! - player[0], h.z[i]! - player[2]);
        console.log(`  ${t.toFixed(2)}s ${names[ty]}  (${d.toFixed(1)} m from the player)`);
      }
      seen.add(ty);
    }
  }
  if (kind === 'brute') console.log(`  top charge speed ${maxSpeed.toFixed(1)} m/s`);
  if (kind === 'sapper') console.log(`  underground for ${underT.toFixed(1)} s`);
  return seen;
}
// Open no-man's-land, on the surface.
const b = run('brute', [-3, 0, -19], [-3, 0, -8], 6);
const s = run('sapper', [-10, 0, -20], [8, 0, 14], 12);
const ok = b.has(ZEvent.Charge) && b.has(ZEvent.Ram) && s.has(ZEvent.Burrow) && s.has(ZEvent.Emerge);
console.log(ok ? '\nPASS' : '\nFAIL');
process.exit(ok ? 0 : 1);
