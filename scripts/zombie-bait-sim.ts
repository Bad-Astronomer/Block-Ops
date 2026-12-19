/**
 * Zombies: can a solo player bait the dead off a barricade by opening a door (owner, 2026-12-19: open it and they
 * all turn for the new way, shut it and they turn back, wasting their time)? Offline: the server's own ZombieTest, a
 * player in the south front line near exit 2, a crowd put outside the west corner barricade. Once they're at it, exit
 * 2 opens for a few seconds and shuts again. Counts the dead at the barricade before, while it's open, and after.
 *   npx tsx scripts/zombie-bait-sim.ts
 */
import { MUDLINE, MUDLINE_ZOMBIES, createMapWorld, initPhysics, zombieKindIndex, ZState } from '@blockops/shared';
import { ZombieTest, type ZPlayer } from '../apps/server/src/rooms/ZombieTest.ts';

await initPhysics();
const br = MUDLINE_ZOMBIES.breaches.find((b) => b.x < -20 && b.z > 20 && b.z < 30)!;
const DT = 1 / 30;
const world = createMapWorld(MUDLINE);
const me = {
  id: 1, name: 'A', alive: true, body: { feet: { x: -10.5, y: -2, z: 26.4 }, move: { crouched: false } },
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
const zz = z as unknown as { breakT: number; phase: string; horde: import('@blockops/shared').Horde; exitIdx: number[]; exitBought: Uint8Array; exitOpen: Uint8Array; applyExit(e: number): void; layout: typeof MUDLINE_ZOMBIES };
zz.breakT = 9999;
const h = zz.horde;
h.planks[MUDLINE_ZOMBIES.breaches.indexOf(br)] = 127; // (it never gives: just where they go)
for (let k = 0; k < 10; k++) h.spawn(zombieKindIndex('shambler'), br.x + (Math.random() - 0.5) * 4, 0, br.z - br.ground * -1 * (3 + Math.random() * 4), false);
const e = zz.exitIdx.findIndex((gi) => zz.layout.gates[gi]!.id === 'exit-2');
const atBreach = () => { let n = 0; for (let i = 0; i < h.cap; i++) if (h.state[i] !== ZState.Free && h.state[i] !== ZState.Dead && Math.hypot(h.x[i]! - br.x, h.z[i]! - br.z) < 5) n++; return n; };
const run = (s: number) => { for (let k = 0; k < s / DT; k++) z.tick(DT); };
run(10);
const before = atBreach();
zz.exitBought[e] = 1; zz.exitOpen[e] = 1; zz.applyExit(e);
run(6);
const open = atBreach();
zz.exitOpen[e] = 0; zz.applyExit(e);
run(6);
const after = atBreach();
const ok = open >= before * 0.7;
console.log(`${ok ? 'PASS' : 'FAIL'}: at the barricade ${before} → with the door open 6 s: ${open} → shut again: ${after} (of 10)`);
process.exit(ok ? 0 : 1);
