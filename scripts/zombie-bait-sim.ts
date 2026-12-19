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

// The far ones (owner, 2026-12-19: away from the barricade, the door still swung them round): 20 out in no-man's-land
// 10–20 m off, the door opened for 6 s and shut again, against the same with it left shut: how far they got towards
// the barricade.
const farRun = (withDoor: boolean): number => {
  const w2 = createMapWorld(MUDLINE);
  const z2 = new ZombieTest(w2, MUDLINE, {
    targets: () => [{ id: 1, x: me.body.feet.x, y: me.body.feet.y, z: me.body.feet.z }],
    hurt: noop, broadcast: noop, sendTo: noop, humans: () => [me], giveWeapon: noop, refillAmmo: noop, ammoFull: () => true,
    resupply: noop, revive: noop, bleedOut: noop, respawnDead: noop, endGame: noop, takePrimary: () => null, givePrimary: () => null,
    heldWeapon: () => null, restart: noop, placeAt: noop, notice: noop, kitOf: () => null, setKit: noop, resume: noop,
  } as never);
  const y2 = z2 as unknown as typeof zz;
  y2.breakT = 9999;
  const h2 = y2.horde;
  h2.planks[MUDLINE_ZOMBIES.breaches.indexOf(br)] = 127;
  const slots: number[] = [];
  for (let k = 0; k < 20; k++) {
    const i = h2.spawn(zombieKindIndex('shambler'), -24 + (k % 5) * 4, 0, 6 + Math.floor(k / 5) * 3, false);
    if (i >= 0) slots.push(i);
  }
  const d = () => slots.reduce((sum, i) => sum + Math.hypot(h2.x[i]! - br.x, h2.z[i]! - br.z), 0);
  const step = (s: number) => { for (let k = 0; k < s / DT; k++) z2.tick(DT); };
  step(3);
  const d0 = d();
  const e2 = y2.exitIdx.findIndex((gi) => y2.layout.gates[gi]!.id === 'exit-2');
  if (withDoor) { y2.exitBought[e2] = 1; y2.exitOpen[e2] = 1; y2.applyExit(e2); }
  step(6);
  if (withDoor) { y2.exitOpen[e2] = 0; y2.applyExit(e2); }
  step(6);
  return (d0 - d()) / slots.length;
};
const shut = farRun(false), opened = farRun(true);
const ok2 = opened >= shut * 0.8;
console.log(`${ok2 ? 'PASS' : 'FAIL'}: the far ones got ${opened.toFixed(1)} m nearer the barricade with the door opened and shut, ${shut.toFixed(1)} m with it left shut`);
// …and an open door is still a way in for the ones right by it: 5 put a few metres out in front of exit 2.
const w3 = createMapWorld(MUDLINE);
const z3 = new ZombieTest(w3, MUDLINE, {
  targets: () => [{ id: 1, x: me.body.feet.x, y: me.body.feet.y, z: me.body.feet.z }],
  hurt: noop, broadcast: noop, sendTo: noop, humans: () => [me], giveWeapon: noop, refillAmmo: noop, ammoFull: () => true,
  resupply: noop, revive: noop, bleedOut: noop, respawnDead: noop, endGame: noop, takePrimary: () => null, givePrimary: () => null,
  heldWeapon: () => null, restart: noop, placeAt: noop, notice: noop, kitOf: () => null, setKit: noop, resume: noop,
} as never);
const y3 = z3 as unknown as typeof zz;
y3.breakT = 9999;
const h3 = y3.horde;
const e3 = y3.exitIdx.findIndex((gi) => y3.layout.gates[gi]!.id === 'exit-2');
const gb = y3.layout.gates[y3.exitIdx[e3]!]!.box;
y3.exitBought[e3] = 1; y3.exitOpen[e3] = 1; y3.applyExit(e3);
const near: number[] = [];
for (let k = 0; k < 5; k++) { const i = h3.spawn(zombieKindIndex('shambler'), (gb[0] + gb[3]) / 2 + (k - 2) * 1.2, 0, Math.min(gb[2], gb[5]) - 4 - (k % 2), false); if (i >= 0) near.push(i); }
for (let k = 0; k < 10 / DT; k++) z3.tick(DT);
const inside = near.filter((i) => h3.state[i] !== ZState.Free && h3.y[i]! < -1.2).length;
const ok3 = inside >= 3;
console.log(`${ok3 ? 'PASS' : 'FAIL'}: an open door is still a way in for the ones right by it: ${inside} of ${near.length} came down it`);
process.exit(ok && ok2 && ok3 ? 0 : 1);
