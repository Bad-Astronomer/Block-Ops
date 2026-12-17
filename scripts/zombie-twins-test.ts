/**
 * Zombies: the Twins' wall-buy (owner, 2026-12-16) on a dev server. One scripted player in a private Zombies room with
 * /god (dev points; dev zpower readies the generator): opens the way to the generator, starts it, goes into the bunker,
 * looks at the Twins on its north wall by the iron door and holds E (2,500), checks they're in slot 2, then fires them
 * up the north tunnel and reports the damage per hit on the dead (about 17 a body shot, about 67 on the head).
 *   npx tsx scripts/zombie-twins-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput, type AckMsg, type WelcomeMsg } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'twins test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies', hosted: true, cheats: true });
let pos = { x: 0, y: 0, z: 0 };
let goal: { x: number; z: number } | null = null;
let yaw = 0, pitch = 0, seq = 0, slot = 1, fire = false;
let useUntil = 0;
const spends: number[] = [];
let loadout: string[] = [];
const hits: { dmg: number; head: number; kill: number }[] = [];
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
room.onMessage('zpts', (m: number[]) => { if ((m[1] ?? 0) < 0) { spends.push(-(m[1] ?? 0)); log(`spent ${-(m[1] ?? 0)}`); } });
room.onMessage('loadout', (ids: string[]) => { loadout = ids; log(`loadout ${ids.join(', ')}`); });
room.onMessage('hit', (m: number[]) => hits.push({ dmg: m[1] ?? 0, head: m[2] ?? 0, kill: m[3] ?? 0 }));
room.onMessage('cmdres', (m: unknown) => log('cmdres ' + JSON.stringify(m)));
room.onMessage('zammo', (m: number[]) => log(`zammo ${JSON.stringify(m)}`));
for (const t of ['snap', 'shot', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zsnap', 'zev', 'zrev', 'zdl', 'zshell', 'zdown', 'zcrate', 'zgun', 'zair', 'znades', 'zgas', 'zexp', 'zbar', 'zstate', 'zboard', 'zgc', 'zmgs', 'zmg', 'dmg', 'spawn', 'zfog', 'zhud', 'death', 'zover', 'cmdlog']) room.onMessage(t, () => {});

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
const check = (what: string, ok: boolean) => log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);

await wait(3);
room.send('cmd', '/god');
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
// Up to the Twins on the north wall (x −3.2, gun 1.1 m up), facing it.
await walk(-3.2, -4.9);
yaw = 0; // facing −z, the wall
pitch = Math.atan2(-2.9 - (pos.y + 1.62), 1.0);
await wait(0.3);
await holdE('buy the Twins', 0.9);
check('the Twins cost 2,500', spends[spends.length - 1] === 2500);
check('the Twins are in slot 2', loadout[1] === 'twins');
// Owned: endless ammo, so holding E on the wall again buys nothing (owner, 2026-12-17: it offered a refill).
const n0 = spends.length;
await holdE('hold E on the Twins again', 0.9);
check('nothing to buy once they are yours', spends.length === n0);
// Out of the north door and up the tunnel, firing ahead (the wave's dead come down it).
slot = 1;
await walk(0, -5.2);
await walk(0, -12);
yaw = 0; pitch = 0;
const h0 = hits.length;
for (let t = 0; t < 70 && hits.length - h0 < 25; t += 1) { fire = true; await wait(0.7); fire = false; await wait(0.3); }
const mine = hits.slice(h0);
const body = mine.filter((h) => !h.head).map((h) => h.dmg), head = mine.filter((h) => h.head).map((h) => h.dmg);
log(`hits ${mine.length}: body ${[...new Set(body)].sort((a, b) => b - a).slice(0, 8).join(' ')}; head ${[...new Set(head)].sort((a, b) => b - a).slice(0, 6).join(' ')}`);
check('a body shot does about 17 or less (30 × 0.56, less with range)', body.length > 0 && Math.max(...body) <= 17);
log('done');
await room.leave();
process.exit(0);
