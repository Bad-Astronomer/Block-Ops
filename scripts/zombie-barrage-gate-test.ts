/**
 * Zombies: the exit gates and the end-of-wave barrage (owner, 2026-12-17: a gate shut at the whistle left whoever was
 * up top no way back in). One scripted player in a private Zombies room (dev points, /god):
 *   - cuts the middle-west exit (exit-2) on the south front line and goes up top through it;
 *   - shuts it behind them from outside, then clears the wave (dev zclear): the barrage warning;
 *   - the gate must stay shut (no forcing it open: that lets the dead in), open to a tap of E while the shells come,
 *     let them back down into the trench, and shut once the barrage has landed (owner, 2026-12-17);
 *   - the dead that climb out for the barrage do it once and hold their ground (they used to be pulled out and climb
 *     out again and again before it landed).
 *   npx tsx scripts/zombie-barrage-gate-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { MUDLINE_ZOMBIES, encodeInput, exitGates, readZSnap, type AckMsg, type WelcomeMsg } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'barrage gate test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies', hosted: true, cheats: true });
let pos = { x: 0, y: 0, z: 0 };
let goal: { x: number; z: number } | null = null;
let yaw = 0, pitch = 0, seq = 0;
let useUntil = 0;
const spends: number[] = [];
let exitsOpen = 0, fighting = false, barrage = false, died = false;
const EXIT = exitGates(MUDLINE_ZOMBIES).findIndex((gi) => MUDLINE_ZOMBIES.gates[gi]!.id === 'exit-2');
const open = () => !!(exitsOpen & (1 << EXIT));
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
room.onMessage('death', () => { died = true; log('DIED'); });
room.onMessage('zpts', (m: number[]) => { if ((m[1] ?? 0) < 0) spends.push(-(m[1] ?? 0)); });
room.onMessage('zstate', (m: number[]) => { const was = open(); exitsOpen = m[m.length - 2] ?? 0; if (open() !== was) log(`exit-2 ${open() ? 'open' : 'shut'}`); });
room.onMessage('zhud', (m: number[]) => { fighting = m[1] === 1; });
room.onMessage('zbar', (m: number[]) => { barrage = (m[0] ?? 0) > 0; if (barrage) barrageAt = Date.now(); log(`barrage ${m[0]}`); });
// Zombies by slot + seed: when each was first seen (a recycled one comes back as a new seed).
let barrageAt = 0;
const seenAt = new Map<number, number>();
const lastPos = new Map<number, { x: number; z: number; t: number }>();
room.onMessage('zsnap', (b: Uint8Array) => readZSnap(b, (r) => {
  const k = r.slot * 65536 + r.seed;
  if (!seenAt.has(k)) seenAt.set(k, Date.now());
  lastPos.set(k, { x: r.x, z: r.z, t: Date.now() });
}));
for (const t of ['snap', 'shot', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zsnap', 'zev', 'zrev', 'zdl', 'zshell', 'zdown', 'zcrate', 'zgun', 'zair', 'znades', 'zgas', 'zexp', 'zboard', 'zgc', 'zmgs', 'zmg', 'dmg', 'spawn', 'zfog', 'zover', 'cmdlog', 'cmdres', 'hit', 'loadout', 'zammo', 'pings']) room.onMessage(t, () => {});

setInterval(() => {
  let forward = 0;
  if (goal) {
    const dx = goal.x - pos.x, dz = goal.z - pos.z;
    yaw = Math.atan2(-dx, -dz);
    if (Math.hypot(dx, dz) > 0.35) forward = 1;
    else goal = null;
  }
  seq++;
  room.send('in', encodeInput(seq, { forward, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw }, false, pitch, { fire: false, reload: false, toggleMode: false, slot: 1, renderTick: 0, use: Date.now() < useUntil }));
}, 1000 / 60);

const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
async function walk(x: number, z: number, max = 15) {
  goal = { x, z };
  for (let t = 0; t < max * 10 && goal; t++) await wait(0.1);
  if (goal) log(`didn't reach ${x}, ${z} (at ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)})`);
  goal = null;
}
async function holdE(label: string, s = 0.8) { log(`hold E ${s}s: ${label}`); useUntil = Date.now() + s * 1000; await wait(s + 0.4); }
const check = (what: string, ok: boolean) => log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);

await wait(3);
room.send('cmd', '/god');
room.send('zgive', 30000);
await wait(0.3);
await walk(0, 36.4);
await holdE('middle comm gate');
await walk(0, 29.3);
await holdE('middle front gate');
await walk(0, 27);
// (No cutting an exit between waves: wait for wave 1.)
for (let i = 0; i < 120 && !fighting; i++) await wait(0.5);
log(`wave on: ${fighting}`);
await walk(-5.2, 25.2); // (round the ammo box at x −6.6)
await walk(-9, 25.6);
await walk(-9, 24.2); // (up the stairs to the wire)
yaw = 0; pitch = 0;
await wait(0.2);
await holdE('cut exit-2 and set its gate');
check('the exit costs 1,000 and goes in shut', spends[spends.length - 1] === 1000 && !open());
await holdE('open it', 0.15);
await wait(0.3);
check('a tap opens it', open());
// Up the stairs and out.
await walk(-9, 24.6);
await walk(-9, 20.2);
check(`up top (feet ${pos.y.toFixed(1)})`, pos.y > -0.6);
// Shut it behind you from outside.
yaw = Math.PI; pitch = -0.3;
await wait(0.2);
await holdE('shut the gate behind me', 0.15);
await wait(0.3);
check('the gate is shut, I am outside', !open());
// The wave has to be on for the barrage.
for (let i = 0; i < 120 && !fighting; i++) await wait(0.5);
log(`wave on: ${fighting}`);
room.send('zclear', 0);
for (let i = 0; i < 20 && !barrage; i++) await wait(0.1);
await wait(0.3);
check('the barrage is coming', barrage);
check('the gate stays shut (nothing forces it open)', !open());
await holdE('open it to get back in', 0.15);
await wait(0.3);
check('it opens while the shells come', open());
// The barrage's dead: snapshot their places now (they've climbed out), to see they stay put.
await wait(2.5);
const held = new Map([...lastPos].filter(([k]) => (seenAt.get(k) ?? 0) >= barrageAt - 200).map(([k, p]) => [k, { ...p }]));
// Back down the stairs into the trench.
await walk(-9, 24.6);
await walk(-9, 26.5);
check(`back down in the trench (feet ${pos.y.toFixed(1)})`, pos.y < -1.5);
// The shells land (8 s from the warning) and the gate shuts.
for (let i = 0; i < 140 && open(); i++) await wait(0.1);
check('the gate shut once it landed', !open());
// Nothing new climbed out after the first couple of seconds of the warning (no pulling out and climbing out again).
const late = [...seenAt].filter(([, t]) => t > barrageAt + 2500 && t < barrageAt + 8000).length;
let moved = 0;
for (const [k, p] of held) { const q = lastPos.get(k); if (q && q.t < barrageAt + 8000 && Math.hypot(q.x - p.x, q.z - p.z) > 1.5) moved++; }
log(`barrage dead: ${held.size} climbed out; ${late} new ones later in the warning; ${moved} walked off more than 1.5 m`);
check('the barrage dead climb out once (none later)', held.size > 0 && late === 0);
check('and hold their ground', moved === 0);
check('still alive', !died);
log('done');
await room.leave();
process.exit(0);
