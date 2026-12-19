/**
 * Zombies: can one player hold a barricade with E (owner, 2026-12-19: a crowd, or a Brute, has to beat them; solo a
 * little gentler)? Offline: the server's own ZombieTest, one player holding E at the Home Trench's west barricade, a
 * second (when there are two) standing elsewhere; N Shamblers (or a Brute) put just outside it. Reports how long until
 * the planks are all gone (or that they held for the whole time).
 *   npx tsx scripts/zombie-barricade-sim.ts
 */
import { MUDLINE, MUDLINE_ZOMBIES, ZState, createMapWorld, initPhysics, zombieKindIndex } from '@blockops/shared';
import { ZombieTest, type ZPlayer } from '../apps/server/src/rooms/ZombieTest.ts';

await initPhysics();
const br = MUDLINE_ZOMBIES.breaches[0]!;
const DT = 1 / 30, SECS = 25;
const mk = (id: number, x: number, y: number, z: number, yaw: number, use: boolean): ZPlayer => ({
  id, name: 'P' + id, alive: true, body: { feet: { x, y, z }, move: { crouched: false } } as never,
  loadoutIds: ['karambit', 'pistol'], yaw, pitch: 0, zUse: use, zUsePrev: use, zUseTap: false,
  zDowned: false, zBleed: 0, zDownT: 0, zRevive: 0, zReviver: 0, zSelfRevived: false,
} as ZPlayer);
const run = (players: number, kind: string, n: number) => {
  const world = createMapWorld(MUDLINE);
  const ps = [mk(1, br.x, -2, br.z - br.ground * 1, br.ground < 0 ? 0 : Math.PI, true)];
  if (players > 1) ps.push(mk(2, br.x + 12, -2, br.z - br.ground * 1.5, 0, false));
  if (players > 2) ps.push(mk(3, br.x - 8, -2, br.z - br.ground * 1.5, 0, false));
  const noop = () => {};
  const z = new ZombieTest(world, MUDLINE, {
    targets: () => ps.map((p) => ({ id: p.id, x: p.body.feet.x, y: p.body.feet.y, z: p.body.feet.z })),
    hurt: noop, broadcast: noop, sendTo: noop, humans: () => ps, giveWeapon: noop, refillAmmo: noop, ammoFull: () => true,
    resupply: noop, revive: noop, bleedOut: noop, respawnDead: noop, endGame: noop, takePrimary: () => null, givePrimary: () => null,
    heldWeapon: () => null, restart: noop, placeAt: noop, notice: noop, kitOf: () => null, setKit: noop, resume: noop,
  } as never);
  const zz = z as unknown as { breakT: number; horde: import('@blockops/shared').Horde };
  zz.breakT = 9999;
  const h = zz.horde;
  for (let k = 0; k < n; k++) h.spawn(zombieKindIndex(kind), br.x + (Math.random() - 0.5) * 3, 0, br.z + br.ground * (2 + Math.random() * 3), false);
  let broke = -1, tears = 0, minP = 5, prev = 5;
  const zt = z as unknown as { tearers: Map<number, Map<number, number>> };
  let crowdMax = 0;
  for (let s = 0; s < SECS / DT; s++) {
    z.tick(DT);
    const p = h.planks[0] ?? 5;
    if (p < prev) tears += prev - p;
    prev = p;
    minP = Math.min(minP, p);
    crowdMax = Math.max(crowdMax, zt.tearers.get(0)?.size ?? 0);
    if ((h.planks[0] ?? 5) === 0 && broke < 0) broke = s * DT;
  }
  void ZState;
  if (process.env.V) console.log(`   planks torn ${tears}, lowest ${minP}, most tearing at once ${crowdMax}`);
  return broke;
};
for (const players of [1, 2]) {
  for (const n of [1, 3, 6, 10]) {
    const t = run(players, 'shambler', n);
    console.log(`${players} player${players > 1 ? 's' : ''}, ${String(n).padStart(2)} Shamblers: ${t < 0 ? `held for ${SECS} s` : `broken through in ${t.toFixed(1)} s`}`);
  }
  const t = run(players, 'brute', 1);
  console.log(`${players} player${players > 1 ? 's' : ''},  a Brute: ${t < 0 ? `held for ${SECS} s` : `broken through in ${t.toFixed(1)} s`}`);
}
process.exit(0);
