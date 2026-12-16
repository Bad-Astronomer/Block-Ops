/**
 * Zombies: the generator and the bunker's iron door on a dev server (owner, 2026-12-16).
 * One scripted player in a private Zombies room (infinite health, dev points):
 *   - opens the middle comm trench, its front gate and the tunnel barricade, walks to the generator;
 *   - holds E on it while it is dead (nothing), makes it ready (dev zpower), a short hold (nothing), a full hold;
 *   - walks through the iron door into the bunker.
 *   npx tsx scripts/zombie-generator-test.ts [port=2568]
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
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; log(`spawned with ${w.spawn.loadout.join(' + ')}`); });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
room.onMessage('zpts', (m: number[]) => { if (m[1]) log(`points ${m[0]} (${m[1]! > 0 ? '+' : ''}${m[1]})`); });
room.onMessage('loadout', (m: string[]) => log(`loadout ${m.join(' + ')}`));
room.onMessage('zexp', (m: number[]) => log(`IN THE OPEN warning: ${m[0] ? 'ON' : 'off'}`));
room.onMessage('zstate', (m: number[]) => {
  const k = `mask ${m[0]}, exits open mask ${m[m.length - 2]}, power ${m[m.length - 1]}`;
  if (k !== lastState) { lastState = k; log(`zstate: ${k}`); }
});
let lastWave = -1;
room.onMessage('zhud', (m: number[]) => { if (m[0] !== lastWave) { lastWave = m[0]!; log(`wave ${m[0]} (${m[1] ? 'fighting' : 'break'})`); } });
for (const t of ['snap', 'shot', 'hit', 'dmg', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zsnap', 'zev', 'zrev', 'zdl', 'zshell', 'spawn', 'death', 'zover', 'zdown', 'zammo', 'zcrate', 'zgun', 'zair', 'znades', 'zgas']) room.onMessage(t, () => {});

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
// Down the middle comm trench to the front line, through the tunnel barricade, to the generator.
await walk(0, 36.4);
await holdE('middle comm gate');
await walk(0, 29.3);
await holdE('middle front gate');
await walk(0, 22.3);
await holdE('tunnel barricade');
await walk(0, 19.5);
await walk(0, 12);
await walk(0.3, 9.4);
await walk(2.2, 9.2);
await holdE('generator before wave 5 (should do nothing)', 3.5);
room.send('zpower');
await wait(0.5);
await holdE('generator, 2.5 s hold (should not start)', 2.5);
await holdE('generator, full hold', 3.5);
await walk(0.3, 9.2);
await walk(0, 7.5);
await walk(0, 3);
log(`in the bunker? at ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}`);
log('done');
await room.leave();
process.exit(0);
