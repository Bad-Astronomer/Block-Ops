/**
 * Zombies: a machine gun's nest can be torn apart (owner, 2026-12-19). Offline, the server's own ZombieTest: a gunner
 * on the east gun (not firing), a few Shamblers put out in front of it. Their blows must land on the nest, not the
 * gunner, and it must go after NEST.hp of them (the gun broken, the gunner off it). Then again with the gunner
 * leaving after the first blow: the ones at it must finish it anyway.
 *   npx tsx scripts/zombie-nest-sim.ts
 */
import { MG_POSTS, MUDLINE, ZState, createMapWorld, initPhysics, zombieKindIndex } from '@blockops/shared';
import { ZombieTest, type ZPlayer } from '../apps/server/src/rooms/ZombieTest.ts';

await initPhysics();
const DT = 1 / 30, G = MG_POSTS[1]!;
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); if (!ok) fails++; };
for (const leave of [false, true]) {
  const world = createMapWorld(MUDLINE);
  const me = {
    id: 1, name: 'A', alive: true, body: { feet: { x: G.seat[0], y: G.seat[1], z: G.seat[2] }, move: { crouched: false } },
    loadoutIds: ['karambit', 'pistol'], yaw: G.yaw, pitch: 0, zUse: false, zUsePrev: false, zUseTap: false,
    zDowned: false, zBleed: 0, zDownT: 0, zRevive: 0, zReviver: 0, zSelfRevived: false,
  } as unknown as ZPlayer;
  let hurt = 0, nestEv = 0, broke = false;
  const noop = () => {};
  const z: ZombieTest = new ZombieTest(world, MUDLINE, {
    targets: () => [{ id: 1, x: me.body.feet.x, y: me.body.feet.y, z: me.body.feet.z }],
    hurt: () => { hurt++; }, broadcast: (type: string, m: unknown) => { if (type === 'zev' && (m as number[])[0] === 25) nestEv++; },
    sendTo: noop, humans: () => [me], giveWeapon: noop, refillAmmo: noop, ammoFull: () => true,
    resupply: noop, revive: noop, bleedOut: noop, respawnDead: noop, endGame: noop, takePrimary: () => null, givePrimary: () => null,
    heldWeapon: () => null, restart: noop, notice: (t: string) => { if (/torn apart/.test(t)) broke = true; },
    placeAt: (_id: number, x: number, y: number, zz: number) => { me.body.feet = { x, y, z: zz }; },
    kitOf: () => ({ ids: ['karambit', 'pistol'], mags: [], reserve: [], board: [0, 0, 0, 0] }), setKit: noop, resume: () => { z.restoreCheckpoint(false); },
  } as never);
  z.cheatCheckpoint('north');
  const zz = z as unknown as { mgs: { ok: boolean; gunner: number; nest: number }[]; horde: import('@blockops/shared').Horde; breakT: number; fin: number };
  zz.fin = 0;
  zz.breakT = 9999;
  zz.mgs[1]!.ok = true;
  zz.mgs[1]!.gunner = 1;
  const h = zz.horde;
  for (let k = 0; k < 4; k++) h.spawn(zombieKindIndex('shambler'), G.seat[0] + (k - 1.5) * 0.8, 0, -17 - k * 0.5, false);
  let leftAt = -1;
  for (let s = 0; s < 40 / DT && !broke; s++) {
    z.tick(DT);
    if (leave && nestEv > 0 && leftAt < 0) {
      // Off the gun, down the trench out of their reach.
      zz.mgs[1]!.gunner = 0;
      me.body.feet = { x: G.seat[0] - 8, y: -2, z: -26.5 };
      leftAt = s * DT;
    }
  }
  void ZState;
  const hurtBefore = hurt;
  check(broke && !zz.mgs[1]!.ok && zz.mgs[1]!.gunner === 0, `${leave ? 'gunner left after the first blow' : 'gunner stayed'}: the nest went after ${nestEv} blows, the gun broken, nobody on it`);
  if (!leave) check(hurtBefore === 0, `the blows landed on the nest, not the gunner (gunner hurt ${hurtBefore} times)`);
}
// Up at the nest but not on the gun (owner, 2026-12-19): nothing draws them to its lip.
{
  const world = createMapWorld(MUDLINE);
  const me = {
    id: 1, name: 'A', alive: true, body: { feet: { x: G.seat[0], y: G.seat[1], z: G.seat[2] }, move: { crouched: false } },
    loadoutIds: ['karambit', 'pistol'], yaw: G.yaw, pitch: 0, zUse: false, zUsePrev: false, zUseTap: false,
    zDowned: false, zBleed: 0, zDownT: 0, zRevive: 0, zReviver: 0, zSelfRevived: false,
  } as unknown as ZPlayer;
  const noop = () => {};
  const z: ZombieTest = new ZombieTest(world, MUDLINE, {
    targets: () => [{ id: 1, x: me.body.feet.x, y: me.body.feet.y, z: me.body.feet.z }],
    hurt: noop, broadcast: noop, sendTo: noop, humans: () => [me], giveWeapon: noop, refillAmmo: noop, ammoFull: () => true,
    resupply: noop, revive: noop, bleedOut: noop, respawnDead: noop, endGame: noop, takePrimary: () => null, givePrimary: () => null,
    heldWeapon: () => null, restart: noop, notice: noop, placeAt: noop,
    kitOf: () => ({ ids: ['karambit', 'pistol'], mags: [], reserve: [], board: [0, 0, 0, 0] }), setKit: noop, resume: () => { z.restoreCheckpoint(false); },
  } as never);
  z.cheatCheckpoint('north');
  const zz = z as unknown as { mgs: { ok: boolean; gunner: number }[]; horde: import('@blockops/shared').Horde; breakT: number; fin: number };
  zz.fin = 0;
  zz.breakT = 9999;
  zz.mgs[1]!.ok = true; // (working, nobody on it)
  const h = zz.horde;
  for (let k = 0; k < 6; k++) h.spawn(zombieKindIndex('shambler'), G.seat[0] + (k - 2.5) * 0.8, 0, -16 - k * 0.5, false);
  let nearT = 0;
  for (let s2 = 0; s2 < 20 / DT; s2++) {
    z.tick(DT);
    for (let i = 0; i < h.cap; i++) if (h.state[i] !== ZState.Free && h.state[i] !== ZState.Dead && h.y[i]! > -1.2 && Math.hypot(h.x[i]! - G.seat[0], h.z[i]! - G.seat[2]) < 3.5) nearT += DT;
  }
  check(nearT < 1 && zz.mgs[1]!.ok, `up at the nest, not on the gun: the dead don't come to its lip (${nearT.toFixed(1)} zombie-seconds there), the nest untouched`);
}
process.exit(fails ? 1 : 0);
