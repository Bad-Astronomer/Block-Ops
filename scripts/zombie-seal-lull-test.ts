/**
 * Zombies: the seal's clear-out and lull (owner, 2026-12-17). Like zombie-crossing-test (go), then watches the dead:
 * every one dies when the south door seals, none come for SEAL_LULL (30) s, then the north's hordes start.
 *   npx tsx scripts/zombie-seal-lull-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput, readZSnap, type AckMsg, type WelcomeMsg } from '@blockops/shared';

const mode = 'go';
const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'crossing test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies' });
let pos = { x: 0, y: 0, z: 0 };
let goal: { x: number; z: number } | null = null;
let yaw = 0, pitch = 0, seq = 0, slot = 1;
/** E is held until this time (ms): clock time, not frames (Windows timers run the loop slower than 60 Hz). */
let useUntil = 0;
let lastState = '', sealed = false;
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
room.onMessage('death', () => log('DIED'));
room.onMessage('zover', () => log('the line fell'));
room.onMessage('spawn', (m: { x?: number; z?: number; p?: number[] }) => log(`spawned ${JSON.stringify(m).slice(0, 80)}`));
let fogLog = 0, dmgLog = 0;
let sealedAt = 0;
/** Live zombies by slot (from full snaps). */
let live = 0;
let prev = new Map<number, string>();
room.onMessage('zsnap', (b: Uint8Array) => {
  let n = 0;
  const cur = new Map<number, string>();
  if (readZSnap(new Uint8Array(b), (r) => { cur.set(r.slot, `st${r.state} ${r.x.toFixed(0)},${r.y.toFixed(1)},${r.z.toFixed(0)}`); if (r.state !== 0 && r.state !== 7) n++; })) {
    live = n;
    if (sealed) for (const [k, v] of prev) { const c = cur.get(k); if (!c || (c.startsWith('st7') && !v.startsWith('st7'))) log(`slot ${k} ${v} -> ${c ?? 'gone'}`); }
    prev = cur;
  }
});
room.onMessage('zfog', (m: number[]) => {
  if (m[0] === 2 && !sealed) { sealed = true; sealedAt = Date.now(); log('SEALED, ' + live + ' dead alive just before'); }
  if (m[0] !== 1 || Date.now() - fogLog > 6000) { fogLog = Date.now(); log(`zfog ${JSON.stringify(m)} (player at z ${pos.z.toFixed(1)})`); }
});
room.onMessage('dmg', (m: number[]) => { if (Date.now() - dmgLog > 3000) { dmgLog = Date.now(); log(`hurt, hp ${m[4]}`); } });
room.onMessage('zstate', (m: number[]) => {
  const k = `mask ${m[0]}, power ${m[m.length - 1]}`;
  if (k !== lastState) { lastState = k; log(`zstate: ${k}`); }
});
let lastHud = '';
room.onMessage('zhud', (m: number[]) => {
  const k = `wave ${m[0]} ${m[1] ? 'fighting' : 'break'}${m[5] ? ', START THE GENERATOR' : ''}`;
  if (k !== lastHud) { lastHud = k; log(k); }
});
for (const t of ['snap', 'shot', 'hit', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zev', 'zrev', 'zdl', 'zshell', 'zdown', 'zammo', 'zcrate', 'zgun', 'zair', 'znades', 'zgas', 'zpts', 'loadout', 'zexp', 'zbar']) room.onMessage(t, () => {});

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
  room.send('in', encodeInput(seq, { forward, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw }, false, pitch, { fire: false, reload: false, toggleMode: false, slot, renderTick: 0, use: u }));
}, 1000 / 60);

const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
async function walk(x: number, z: number, max = 15) {
  goal = { x, z };
  for (let t = 0; t < max * 10 && goal; t++) await wait(0.1);
  if (goal) log(`didn't reach ${x}, ${z} (at ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)})`);
  goal = null;
}
async function holdE(label: string, s = 0.8) { log(`hold E ${s}s: ${label}`); useUntil = Date.now() + s * 1000; await wait(s + 0.4); }

await wait(1.5);
room.send('zgive', 8000);
room.send('zpower');
await wait(0.3);
await walk(0, 36.4);
await holdE('middle comm gate');
await walk(0, 29.3);
await holdE('middle front gate');
await walk(0, 27);
await walk(0, 22.3);
await holdE('tunnel barricade');
await walk(0, 19.5);
await walk(0, 12);
await walk(0.3, 9.4);
await walk(2.2, 9.2);
await holdE('the generator', 3.5);
if (mode === 'stay') {
  await walk(0.3, 9.4);
  await walk(0, 16);
  log('staying in the south tunnel');
  for (let i = 0; i < 200 && !sealed; i++) await wait(0.5);
  await wait(2);
  log('done');
  await room.leave();
  process.exit(0);
}
await walk(0.3, 9.2);
await walk(0, 7.5);
await walk(0, 3);
await walk(-5, 2); // round the west end of the rubble ramp in the middle of the bunker
await walk(-5, -3);
await walk(0, -5.2);
await walk(0, -12);
log(`north at ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}`);
for (let i = 0; i < 100 && !sealed; i++) await wait(0.2);
let fail = 0, firstBack = -1;
for (let t = 0; t < 50; t += 1) {
  await wait(1);
  const since = (Date.now() - sealedAt) / 1000;
  if (t % 3 === 0) log(`${since.toFixed(0)} s after the seal: ${live} alive`);
  if (since > 3 && since < 29 && live > 0) { fail++; log('FAIL: dead alive in the lull'); }
  if (since >= 30 && live > 0 && firstBack < 0) firstBack = since;
}
log(firstBack > 0 ? `PASS: the north's dead from ${firstBack.toFixed(0)} s after the seal` : 'FAIL: none came after the lull');
log(fail ? 'FAIL' : 'lull PASS');
await room.leave();
process.exit(0);
