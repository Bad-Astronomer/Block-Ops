/**
 * Zombies: the north (campaign part 3, owner 2026-12-16; the guns moved to the front line and the dead only from the
 * south, owner 2026-12-17) on a dev server. One scripted player in a private Zombies room (dev points; dev zpower
 * readies the generator in the first break):
 *   - opens the way to the generator (the tunnel barricade costs 2,000), starts it, goes through the bunker north;
 *   - the south is sealed: the ammo crate moves north (a north spot, free again);
 *   - repairs the middle machine gun on the north front line (750) from the trench floor behind it, gets on it (up on
 *     its platform), holds the trigger out over no-man's-land until it locks up too hot, waits for it to cool, gets off;
 *   - opens the middle north comm trench (1,500), the door on to the spawn trench (6,000) and the west comm trench
 *     (2,500: dearer each time);
 *   - back on the gun for 40 s; every zombie seen after the seal must have shown up south of the north wire (Gassers
 *     out of the gas).
 *   npx tsx scripts/zombie-north-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { MG_POSTS, MUDLINE_ZOMBIES, NORTH_SPAWN, ZOMBIE_STATS, mgStep, encodeInput, readZSnap, type AckMsg, type WelcomeMsg } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'north test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies', hosted: true, cheats: true });
let pos = { x: 0, y: 0, z: 0 };
let goal: { x: number; z: number } | null = null;
let yaw = 0, pitch = 0, seq = 0, slot = 1, fire = false, myId = 0;
let useUntil = 0;
/** Inputs sent (the server runs one tick of yours per input: Windows timers send fewer than 60 a second). */
let sent = 0;
const rate = () => sent / ((Date.now() - t0) / 1000);
let sealed = false, sealedAt = 0;
const spends: number[] = [];
let points = 0;
let mg: number[] = [];
let hits = 0, kills = 0, crate = -1;
// Where each zombie was first seen (slot + seed), after the seal plus a moment (the ones already about are culled then).
const GASSER = ZOMBIE_STATS.findIndex((s) => s.id === 'gasser');
const firstSeen = new Map<number, { x: number; z: number; gasser: boolean }>();
/** The latest place of each zombie (for aiming the gun at the nearest). */
const live = new Map<number, { x: number; y: number; z: number; t: number; vx: number; vz: number }>();
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; myId = w.id; });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
room.onMessage('death', () => log('DIED'));
room.onMessage('chat', () => {});
room.onMessage('cmdres', (m: unknown) => log('cmdres ' + JSON.stringify(m)));
room.onMessage('zover', () => log('the line fell'));
room.onMessage('zfog', (m: number[]) => { if (m[0] === 2 && !sealed) { sealed = true; sealedAt = Date.now(); log('south sealed'); } });
room.onMessage('zpts', (m: number[]) => { points = m[0] ?? 0; if ((m[1] ?? 0) < 0) { spends.push(-(m[1] ?? 0)); log(`spent ${-(m[1] ?? 0)} (${points} left)`); } });
room.onMessage('zcrate', (m: number[]) => { crate = m[1] ?? -1; log(`zcrate free ${m[0]} spot ${crate}${MUDLINE_ZOMBIES.ammoCrates[crate]?.north ? ' (north)' : ' (south)'}`); });
room.onMessage('zmg', (m: number[]) => { mg = m; });
room.onMessage('hit', (m: number[]) => { hits++; if (m[3]) kills++; });
room.onMessage('zsnap', (b: Uint8Array) => {
  if (!sealed || Date.now() - sealedAt < 1500) return;
  readZSnap(b, (r) => {
    const key = r.slot * 65536 + r.seed;
    const was = live.get(key), now = Date.now(), dt = was ? (now - was.t) / 1000 : 0;
    live.set(key, { x: r.x, y: r.y, z: r.z, t: now, vx: dt > 0.02 ? (r.x - was!.x) / dt : was?.vx ?? 0, vz: dt > 0.02 ? (r.z - was!.z) / dt : was?.vz ?? 0 });
    if (!firstSeen.has(key)) firstSeen.set(key, { x: r.x, z: r.z, gasser: r.kind === GASSER });
  });
});
let lastHud = '';
room.onMessage('zhud', (m: number[]) => {
  const k = `wave ${m[0]} ${m[1] ? 'fighting' : 'break'}${m[5] === 1 ? ', START THE GENERATOR' : ''}`;
  if (k !== lastHud) { lastHud = k; log(k); }
});
for (const t of ['snap', 'shot', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zev', 'zrev', 'zdl', 'zshell', 'zdown', 'zammo', 'zgun', 'zair', 'znades', 'zgas', 'loadout', 'zexp', 'zbar', 'zstate', 'zboard', 'zgc', 'zmgs', 'dmg', 'spawn']) room.onMessage(t, () => {});

setInterval(() => {
  let forward = 0;
  if (goal) {
    const dx = goal.x - pos.x, dz = goal.z - pos.z;
    yaw = Math.atan2(-dx, -dz);
    if (Math.hypot(dx, dz) > 0.35) forward = 1;
    else goal = null;
  }
  const u = Date.now() < useUntil;
  seq++;
  sent++;
  room.send('in', encodeInput(seq, { forward, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw }, false, pitch, { fire, reload: false, toggleMode: false, slot, renderTick: 0, use: u }));
}, 1000 / 60);

const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
async function walk(x: number, z: number, max = 15) {
  goal = { x, z };
  for (let t = 0; t < max * 10 && goal; t++) await wait(0.1);
  if (goal) log(`didn't reach ${x}, ${z} (at ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)})`);
  goal = null;
}
async function holdE(label: string, s = 0.8) { log(`hold E ${s}s: ${label}`); useUntil = Date.now() + s * 1000; await wait(s + 0.4); }
const gun = (i: number) => ({ ok: mg[1 + i * 6], gunner: mg[2 + i * 6], heat: mg[3 + i * 6], over: mg[4 + i * 6] });
const check = (what: string, ok: boolean) => log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
// The middle gun: on the trench floor behind its step.
const G = MG_POSTS[1]!;
const behindGun = { x: G.seat[0], z: G.platform[2] - 1.2 }; // (on the trench floor, 1.2 m behind its stand: no step to climb since 2026-12-18)

await wait(3);
room.send('cmd', '/god'); // (so the wave can't end the game mid-test)
room.send('zgive', 30000);
room.send('zpower');
await wait(0.3);
await walk(0, 36.4);
await holdE('middle comm gate');
await walk(0, 29.3);
await holdE('middle front gate');
await walk(0, 27);
await walk(0, 22.3);
await holdE('tunnel barricade');
check('the tunnel barricade costs 2,000', spends[spends.length - 1] === 2000);
await walk(0, 19.5);
await walk(0, 12);
await walk(0.3, 9.4);
await walk(2.2, 9.2);
await holdE('the generator', 3.5);
await walk(0.3, 9.2);
await walk(0, 7.5);
await walk(0, 3);
await walk(-5, 2);
await walk(-5, -3);
await walk(0, -5.2);
await walk(0, -12);
for (let i = 0; i < 40 && !sealed; i++) await wait(0.5);
await wait(0.5);
check('the crate moved north', !!MUDLINE_ZOMBIES.ammoCrates[crate]?.north);
check('the guns can be fixed now', mg[0] === 1);
// Up the north tunnel to the front line, then behind the middle gun.
await walk(0, -19.5);
await walk(0, -23.5);
await walk(0, -26.5);
await walk(behindGun.x, -26.5);
await walk(behindGun.x, behindGun.z);
log(`behind the gun: ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}`);
check('gun 1 broken at first', gun(1).ok === 0);
yaw = Math.PI; // facing out, over the parapet
pitch = 0;
await wait(0.2);
await holdE('repair the machine gun', 1.8);
check('repair cost 750', spends[spends.length - 1] === 750);
check('gun 1 working', gun(1).ok === 1);
await holdE('get on it (tap)', 0.15);
await wait(0.3);
check('on the gun', gun(1).gunner === myId && myId > 0);
check(`on its stand (feet ${pos.y.toFixed(2)})`, Math.abs(pos.y - G.seat[1]) < 0.1 && Math.hypot(pos.x - G.seat[0], pos.z - G.seat[2]) < 0.2);
yaw = Math.PI; pitch = -0.04;
const h0 = hits;
fire = true;
let overAt = -1;
const fireStart = Date.now();
for (let i = 0; i < 80; i++) {
  await wait(0.1);
  if (gun(1).over && overAt < 0) { overAt = (Date.now() - fireStart) / 1000; log(`too hot after ${overAt.toFixed(1)} s (heat ${gun(1).heat})`); }
  if (overAt >= 0) break;
}
// (Windows timers send fewer than 60 inputs a second, and the gun runs on inputs: the exact count is checked below.)
log(`inputs at about ${rate().toFixed(0)} a second`);
check('it locks up too hot', overAt > 0);
{
  const st = { heat: 0, over: false, cd: 0, idle: 9 };
  let rounds = 0, ticks = 0;
  while (!st.over && ticks < 1000) { rounds += mgStep(st, true, 1 / 60); ticks++; }
  let cool = 0;
  while (st.over && cool < 1000) { mgStep(st, false, 1 / 60); cool++; }
  log(`at 60 inputs a second: too hot after ${rounds} rounds, ${(ticks / 60).toFixed(2)} s; unlocks ${(cool / 60).toFixed(2)} s later`);
  check('45 rounds, 4.5 s of firing, to lock up', rounds === 45 && Math.abs(ticks / 60 - 4.4) < 0.15);
}
fire = false;
let coolAt = -1;
const coolStart = Date.now();
for (let i = 0; i < 60; i++) {
  await wait(0.1);
  if (!gun(1).over) { coolAt = (Date.now() - coolStart) / 1000; break; }
}
check(`cools down and unlocks (${coolAt.toFixed(1)} s)`, coolAt > 1.5 && coolAt < 3.5);
log(`hit markers while firing: ${hits - h0}, kills ${kills}`);
// Pushing on the stick does nothing while on it.
const before = { ...pos };
goal = { x: behindGun.x, z: -28 };
await wait(1);
goal = null;
check('stays put while on the gun', Math.hypot(pos.x - before.x, pos.z - before.z) < 0.2);
await holdE('get off (tap)', 0.15);
await wait(0.3);
check('off the gun', gun(1).gunner === 0);
check(`back down on the trench floor behind it (feet ${pos.x.toFixed(1)}, ${pos.y.toFixed(2)}, ${pos.z.toFixed(1)})`, Math.abs(pos.y - G.off[1]) < 0.15 && Math.hypot(pos.x - G.off[0], pos.z - G.off[2]) < 0.3);
// Walk up to where the gunner stands (no jumping: the crate step and the fire step are each under the step-up height).
await walk(G.seat[0], G.step[2] - 0.4);
await walk(G.seat[0], G.seat[2] - 0.05);
check(`walked up onto the gunner's spot without a jump (feet ${pos.y.toFixed(2)})`, Math.abs(pos.y - G.seat[1]) < 0.12);
await walk(G.seat[0], G.step[2] - 0.6);
// Down off the platform and the doors: the middle comm trench, the spawn trench, the west comm trench.
await walk(behindGun.x, -26.5);
await walk(0, -26.5);
await walk(0, -27.6);
await holdE('the middle north comm trench door');
check('first north door costs 1,500', spends[spends.length - 1] === 1500);
await walk(0, -30);
await walk(0, -34.9);
await holdE('the door on to the north spawn trench');
check('spawn trench door costs 6,000', spends[spends.length - 1] === 6000);
await walk(0, -30);
await walk(0, -26.5);
await walk(-13, -26.5);
await walk(-13, -27.6);
await holdE('the west north comm trench door');
check('second north door costs 2,500', spends[spends.length - 1] === 2500);
// Back on the middle gun: bursts out over no-man's-land while the wave comes in.
await walk(-13, -26.5);
await walk(behindGun.x, -26.5);
await walk(behindGun.x, behindGun.z);
yaw = Math.PI; pitch = 0;
await wait(0.2);
await holdE('back on the gun', 0.15);
await wait(0.3);
check('on the gun again', gun(1).gunner === myId);
const h1 = hits, k1 = kills;
const eye = { x: G.seat[0], y: G.seat[1] + 1.62, z: G.seat[2] };
for (let t = 0; t < 40; t += 2) {
  // Bursts at the nearest of the dead out in front (a zombie's chest is about 1.1 m up).
  for (let k = 0; k < 14; k++) {
    let best: { x: number; y: number; z: number } | null = null, bd = Infinity;
    for (const z of live.values()) {
      // Up top, in front, inside the gun's swing (MG.arc, 62° each side).
      if (Date.now() - z.t > 600 || z.z < eye.z + 1 || z.y < -0.5 || Math.abs(Math.atan2(z.x - eye.x, z.z - eye.z)) > 1.0) continue;
      const d = Math.hypot(z.x - eye.x, z.z - eye.z);
      if (d < bd) { bd = d; best = z; }
    }
    if (best) {
      // Lead it: where it is by now (the snap's age) and a little after (the next input).
      const ahead = (Date.now() - (best as { t: number }).t) / 1000 + 0.06;
      const b = best as { x: number; z: number; vx: number; vz: number };
      yaw = Math.atan2(-(b.x + b.vx * ahead - eye.x), -(b.z + b.vz * ahead - eye.z));
      pitch = Math.atan2(best.y + 1.1 - eye.y, bd);
    }
    fire = !!best;
    if (k === 0 && t % 8 === 0) {
      const ahead = [...live.values()].filter((z) => Date.now() - z.t < 600 && z.z > eye.z + 1);
      log(`  ${ahead.length} of the dead out front; nearest ${best ? `${bd.toFixed(1)} m at (${best.x.toFixed(1)}, ${best.y.toFixed(1)}, ${best.z.toFixed(1)}), aim yaw ${yaw.toFixed(2)} pitch ${pitch.toFixed(2)}` : 'none'}; gun ${JSON.stringify(gun(1))}`);
    }
    await wait(0.1);
  }
  fire = false; await wait(0.6);
}
log(`40 s on the gun: ${hits - h1} hit markers, ${kills - k1} kills`);
check('the gun hits the dead', hits - h1 > 0);
// Where the dead came from.
const seen = [...firstSeen.values()];
const north = seen.filter((s) => s.z < -20);
const gassers = seen.filter((s) => s.gasser);
log(`zombies seen after the seal: ${seen.length}; first seen north of z −20: ${north.length}${north.length ? ' ' + north.slice(0, 5).map((s) => `(${s.x.toFixed(0)}, ${s.z.toFixed(0)})`).join(' ') : ''}; gassers ${gassers.length} at z ${gassers.map((g) => g.z.toFixed(0)).join(' ')}`);
check('the dead all came from the south (none first seen behind the wire)', seen.length > 0 && north.length === 0);
check('gassers came out of the gas', gassers.every((g) => g.z > NORTH_SPAWN.gas[0] - 4));
log('done');
await room.leave();
process.exit(0);
