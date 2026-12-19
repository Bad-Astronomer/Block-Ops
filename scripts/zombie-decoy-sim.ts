/**
 * Zombies: the barrage's decoys (owner, 2026-12-19: they walk, slowly, never reach a barricade, and the shells get
 * them all). Offline, the server's own ZombieTest: a wave, then the dev clear (the barrage coming, the decoys out).
 * Tracks the decoys: did they move, how close they got to a barricade, and are they all dead once it's landed.
 *   npx tsx scripts/zombie-decoy-sim.ts
 */
import { MUDLINE, MUDLINE_ZOMBIES, ZState, createMapWorld, initPhysics } from '@blockops/shared';
import { ZombieTest, type ZPlayer } from '../apps/server/src/rooms/ZombieTest.ts';

await initPhysics();
const DT = 1 / 30;
const world = createMapWorld(MUDLINE);
const me = {
  id: 1, name: 'A', alive: true, body: { feet: { x: 0, y: -2, z: 38.5 }, move: { crouched: false } },
  loadoutIds: ['karambit', 'pistol'], yaw: 0, pitch: 0, zUse: false, zUsePrev: false, zUseTap: false,
  zDowned: false, zBleed: 0, zDownT: 0, zRevive: 0, zReviver: 0, zSelfRevived: false,
} as unknown as ZPlayer;
const noop = () => {};
const z = new ZombieTest(world, MUDLINE, {
  targets: () => [{ id: 1, x: me.body.feet.x, y: me.body.feet.y, z: me.body.feet.z }],
  hurt: noop, broadcast: noop, sendTo: noop, humans: () => [me], giveWeapon: noop, refillAmmo: noop, ammoFull: () => true,
  resupply: noop, revive: noop, bleedOut: noop, respawnDead: noop, endGame: noop, takePrimary: () => null, givePrimary: () => null,
  heldWeapon: () => null, restart: noop, placeAt: noop, notice: noop, kitOf: () => null, setKit: noop, resume: noop,
} as never);
const zz = z as unknown as { horde: import('@blockops/shared').Horde; decoys: Set<number> };
z.cheatWave(3);
for (let k = 0; k < 2 / DT; k++) z.tick(DT);
const h = zz.horde;
for (let i = 0; i < h.cap; i++) if (h.state[i] !== ZState.Free && h.state[i] !== ZState.Dead) h.remove(i);
z.devClear(0);
for (let k = 0; k < 0.5 / DT; k++) z.tick(DT); // (the wave ends: the barrage comes, the decoys climb out)
const start = new Map<number, [number, number]>();
for (const i of zz.decoys) start.set(i, [h.x[i]!, h.z[i]!]);
let closest = Infinity, moved = 0;
for (let k = 0; k < 13 / DT; k++) {
  z.tick(DT);
  for (const i of start.keys()) {
    if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead || !zz.decoys.has(i)) continue; // (dead, or the slot's someone else's now)
    for (const b of MUDLINE_ZOMBIES.breaches) closest = Math.min(closest, Math.hypot(h.x[i]! - b.x, h.z[i]! - b.z));
    const [x0, z0] = start.get(i)!;
    const mv = Math.hypot(h.x[i]! - x0, h.z[i]! - z0);
    if (process.env.V && mv > moved + 5) console.log(`  slot ${i} at ${k * DT}s: ${x0.toFixed(1)},${z0.toFixed(1)} -> ${h.x[i]!.toFixed(1)},${h.y[i]!.toFixed(1)},${h.z[i]!.toFixed(1)} state ${h.state[i]}`);
    moved = Math.max(moved, mv);
  }
}
let alive = 0;
for (const i of start.keys()) if (h.state[i] !== ZState.Free && h.state[i] !== ZState.Dead && zz.decoys.has(i)) alive++;
const ok = start.size > 0 && moved > 1 && closest > 8 && alive === 0;
console.log(`${ok ? 'PASS' : 'FAIL'}: ${start.size} decoys; the furthest walked ${moved.toFixed(1)} m; the closest to a barricade ${closest.toFixed(1)} m; alive after the barrage ${alive}`);
process.exit(ok ? 0 : 1);
