/**
 * Zombies campaign part 1 on a dev server (owner, 2026-12-15): hold-to-buy, exit gates, the "in the open" warning.
 * One scripted player in a private Zombies room (infinite health, dev points):
 *   - opens the middle comm trench and its front gate (holds);
 *   - taps E at the Breacher on the front line (nothing), then holds E (bought);
 *   - buys exit 2 during the break (hold: wire cut, gate set, shut), can't open it till the wave, then opens, closes and
 *     opens it again with taps;
 *   - walks up through it during a wave (warning on), and back down (off).
 *   npx tsx scripts/zombie-part1-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput, type AckMsg, type WelcomeMsg } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'part 1 test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies' });
let pos = { x: 0, y: 0, z: 0 };
let goal: { x: number; z: number } | null = null;
let yaw = 0, pitch = 0, seq = 0, slot = 1;
/** E is held until this time (ms): clock time, not frames (Windows timers run the loop slower than 60 Hz). */
let useUntil = 0;
let lastState = '';
let exitsOpen = 0;
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; log(`spawned with ${w.spawn.loadout.join(' + ')}`); });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
let lastSpend = 0;
room.onMessage('zpts', (m: number[]) => { if (m[1]! < 0) lastSpend = -m[1]!; if (m[1]) log(`points ${m[0]} (${m[1]! > 0 ? '+' : ''}${m[1]})`); });
room.onMessage('loadout', (m: string[]) => log(`loadout ${m.join(' + ')}`));
room.onMessage('zexp', (m: number[]) => log(`IN THE OPEN warning: ${m[0] ? 'ON' : 'off'}`));
room.onMessage('zstate', (m: number[]) => {
  exitsOpen = m[m.length - 2] ?? 0;
  const k = `mask ${m[0]}, exits open mask ${m[m.length - 2]}, power ${m[m.length - 1]}`;
  if (k !== lastState) { lastState = k; log(`zstate: ${k}`); }
});
let lastWave = -1, fighting = false, barrageUntil = 0;
room.onMessage('zbar', (m: number[]) => { if ((m[0] ?? 0) > 0) { barrageUntil = Date.now() + m[0]! * 1000; log(`barrage in ${m[0]} s`); } });
room.onMessage('zhud', (m: number[]) => {
  if (m[0] !== lastWave || !!m[1] !== fighting) { lastWave = m[0]!; fighting = !!m[1]; log(`wave ${m[0]} (${m[1] ? 'fighting' : 'break'})`); }
});
for (const t of ['snap', 'shot', 'hit', 'dmg', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zsnap', 'zev', 'zrev', 'zdl', 'zshell', 'spawn', 'death', 'zover', 'zdown', 'zammo', 'zcrate', 'zgun', 'zair', 'znades', 'zgas', 'zboard', 'zfin', 'zfog', 'zmg']) room.onMessage(t, () => {});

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
await walk(0, 26);
// The Breacher on the front line's back wall (owner, 2026-12-18).
await walk(3.5, 25.4);
yaw = Math.PI; pitch = -0.35;
await wait(0.3);
await tapE('Breacher (should do nothing)');
await holdE('Breacher (should buy)');
pitch = 0;
await walk(0, 26);
await walk(-9, 26.2);
await walk(-9, 24.7);
// A gate can be set between waves, and goes in shut; it only opens during a wave (owner, 2026-12-16 / 2026-12-17).
const check = (what: string, ok: boolean) => log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
// The break after wave 1 (the first one is too short to get here): clear the wave.
for (let i = 0; i < 80 && !fighting; i++) await wait(0.5);
room.send('zclear', 0);
for (let i = 0; i < 80 && fighting; i++) await wait(0.5);
await wait(0.5);
while (Date.now() < barrageUntil + 1500) await wait(0.25); // (the exits work till the barrage lands, then shut)
lastSpend = 0;
await holdE('exit 2: cut the wire, set a gate (in the break)');
check('the gate was set in the break (1,000 spent)', !fighting && lastSpend === 1000);
check('it went in shut', exitsOpen === 0);
await tapE('exit 2: try to open it in the break');
check('still shut in the break', exitsOpen === 0);
room.send('zready');
for (let i = 0; i < 80 && !fighting; i++) await wait(0.5);
await tapE('exit 2: open it (wave on)');
check('open in the wave', exitsOpen !== 0);
await walk(-8.4, 25.3); // a step back on the floor (clear of the west crate's reach): the open gate swings back into the trench
await tapE('exit 2: close it (a tap, from the floor)');
check('shut again', exitsOpen === 0);
await tapE('exit 2: open it again');
await walk(-9, 24.7);
// Up through the gate and back down.
await walk(-9, 21.5);
await walk(-9, 17);
log(`up top at y ${pos.y.toFixed(1)}`);
await wait(1.5);
await walk(-9, 21.5);
await walk(-9, 25.5);
log(`back down at y ${pos.y.toFixed(1)}`);
await wait(1);
log('done');
await room.leave();
process.exit(0);
