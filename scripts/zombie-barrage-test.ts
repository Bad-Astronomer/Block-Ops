/**
 * Zombies: the end-of-wave barrage and the generator objective on a dev server (owner, 2026-12-16).
 * One scripted player in a private Zombies room (dev points; dev zclear ends a wave, zpower readies the generator):
 *   - in wave 1 exit 2 is cut (it goes in shut) and tapped open; up top, the wave is cleared (barrage warning);
 *   "down" (default): back down in the trench before it lands: alive, the gate shut after it and staying shut in the
 *     break; the generator made ready holds the break; the tunnel, the generator started: the next wave in 10 s.
 *   "up": stays up top: killed by the barrage (and, alone, the line falls).
 *   npx tsx scripts/zombie-barrage-test.ts [down|up] [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput, type AckMsg, type WelcomeMsg } from '@blockops/shared';

const [mode = 'down', port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'barrage test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies' });
let pos = { x: 0, y: 0, z: 0 };
let goal: { x: number; z: number } | null = null;
let yaw = 0, pitch = 0, seq = 0, slot = 1;
/** E is held until this time (ms): clock time, not frames (Windows timers run the loop slower than 60 Hz). */
let useUntil = 0;
let lastState = '';
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
room.onMessage('zexp', (m: number[]) => log(`IN THE OPEN warning: ${m[0] ? 'ON' : 'off'}`));
room.onMessage('zbar', (m: number[]) => log(`BARRAGE warning: ${m[0]} s`));
room.onMessage('death', () => log('DIED'));
room.onMessage('zover', () => log('the line fell'));
room.onMessage('zstate', (m: number[]) => {
  const k = `exits open mask ${m[m.length - 2]}, power ${m[m.length - 1]}`;
  if (k !== lastState) { lastState = k; log(`zstate: ${k}`); }
});
let lastWave = -1, lastHud = '', breakLeft = 0;
room.onMessage('zhud', (m: number[]) => {
  lastWave = m[0]!;
  breakLeft = m[2]!;
  const k = `wave ${m[0]} ${m[1] ? 'fighting' : 'break'}${m[5] ? ', START THE GENERATOR' : ''}`;
  if (k !== lastHud) { lastHud = k; log(k); }
});
for (const t of ['snap', 'shot', 'hit', 'dmg', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zsnap', 'zev', 'zrev', 'zdl', 'zshell', 'spawn', 'zdown', 'zammo', 'zcrate', 'zgun', 'zair', 'znades', 'zgas', 'zpts', 'loadout']) room.onMessage(t, () => {});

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
async function tapE(label: string) { log(`tap E: ${label}`); useUntil = Date.now() + 60; await wait(0.6); }
async function holdE(label: string, s = 0.8) { log(`hold E ${s}s: ${label}`); useUntil = Date.now() + s * 1000; await wait(s + 0.4); }

await wait(1.5);
room.send('zgive', 8000);
await wait(0.3);
await walk(0, 36.4);
await holdE('middle comm gate');
await walk(0, 29.3);
await holdE('middle front gate');
await walk(0, 27);
await walk(-9, 26.2);
await walk(-9, 24.7);
for (let i = 0; i < 40 && lastWave < 1; i++) await wait(0.5);
await holdE('exit 2 in the wave (cut: it goes in shut)');
await tapE('exit 2: open it');
await walk(-9, 21.5);
await walk(-9, 17);
log(`up top at y ${pos.y.toFixed(1)}`);
room.send('zclear');
await wait(1.5);
if (mode === 'up') {
  log('staying up top');
  await wait(9);
  log('done');
  process.exit(0);
}
await walk(-9, 21.5);
await walk(-9, 25.6);
log(`back down at y ${pos.y.toFixed(1)}`);
await wait(8);
await tapE('exit 2 in the break (should stay shut)');
room.send('zpower');
await wait(1);
const held = breakLeft;
await wait(5);
log(`break clock ${held} s, 5 s later ${breakLeft} s (should be the same)`);
await walk(-9, 26.2);
await walk(0, 27);
await walk(0, 22.3);
await holdE('tunnel barricade');
await walk(0, 19.5);
await walk(0, 12);
await walk(0.3, 9.4);
await walk(2.2, 9.2);
await holdE('the generator', 3.5);
log(`break clock now ${breakLeft} s`);
for (let i = 0; i < 30 && lastWave < 2; i++) await wait(0.5);
log('done');
await room.leave();
process.exit(0);
