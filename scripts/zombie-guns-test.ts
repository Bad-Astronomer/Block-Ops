/**
 * Zombies gun throwing + ammo crates on a dev server (after the 5-player playtest): two scripted players in a private
 * Zombies room. A buys the Breacher and throws it at B (B should catch it), B throws it off into the trench (it should
 * land), A walks over and takes it with E. Then A opens the way to the front line, empties a magazine and fills up at
 * an ammo crate twice (first free, then paid). Also prints the pistol's spare ammo (−1 = endless).
 *   npx tsx scripts/zombie-guns-test.ts [port=2568]
 */
import { Client, type Room } from '@colyseus/sdk';
import { encodeInput, type AckMsg, type WelcomeMsg } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (who: string, s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${who}: ${s}`);
const QUIET = ['snap', 'shot', 'hit', 'dmg', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zsnap', 'zev', 'zrev', 'zhud', 'zstate', 'zdl', 'zshell', 'spawn', 'death', 'zover', 'zdown'];

interface Bot {
  name: string;
  room: Room;
  pos: { x: number; y: number; z: number };
  goal: { x: number; z: number } | null;
  yaw: number;
  pitch: number;
  use: number;
  fire: boolean;
  reload: boolean;
  slot: number;
  seq: number;
  lastGun?: { x: number; z: number };
}

async function join(name: string, roomId?: string): Promise<Bot> {
  const client = new Client(`http://localhost:${port}`);
  const room = roomId
    ? await client.joinById(roomId, { playerName: name })
    : await client.create('match', { roomName: 'guns test', maxPlayers: 4, map: 'mudline', playerName: name, timeLimit: 15, killLimit: 75, maxHp: 100, mode: 'zombies' });
  const b: Bot = { name, room, pos: { x: 0, y: 0, z: 0 }, goal: null, yaw: 0, pitch: 0, use: 0, fire: false, reload: false, slot: 1, seq: 0 };
  room.onMessage('welcome', (w: WelcomeMsg) => { b.pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; log(name, `spawned with ${w.spawn.loadout.join(' + ')}`); });
  room.onMessage('ack', (a: AckMsg) => { b.pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
  room.onMessage('notice', (t: string) => log(name, `notice "${t}"`));
  room.onMessage('zpts', (m: number[]) => { if (m[1]) log(name, `points ${m[0]} (${m[1]! > 0 ? '+' : ''}${m[1]})`); });
  room.onMessage('zammo', (m: number[]) => log(name, `ammo spare ${m[0]} / ${m[1]}${m.length > 2 ? `, mags ${m[2]} / ${m[3]}` : ''}`));
  room.onMessage('loadout', (m: string[]) => log(name, `loadout ${m.join(' + ')}`));
  room.onMessage('zcrate', (m: number[]) => log(name, `free crate refill: ${m[0] ? 'yes' : 'used'}`));
  room.onMessage('zgun', (m: unknown[]) => {
    if (name === 'A') log('all', `zgun ${JSON.stringify(m)}`);
    if (m[0] === 1) b.lastGun = { x: m[3] as number, z: m[5] as number };
  });
  for (const t of QUIET) room.onMessage(t, () => {});
  setInterval(() => {
    let forward = 0;
    if (b.goal) {
      const dx = b.goal.x - b.pos.x, dz = b.goal.z - b.pos.z;
      b.yaw = Math.atan2(-dx, -dz);
      if (Math.hypot(dx, dz) > 0.35) forward = 1;
      else b.goal = null;
    }
    const use = b.use > 0;
    if (b.use > 0) b.use--;
    b.seq++;
    room.send('in', encodeInput(b.seq, { forward, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw: b.yaw }, false, b.pitch, { fire: b.fire && b.seq % 4 < 2, reload: b.reload, toggleMode: false, slot: b.slot, renderTick: 0, use }));
  }, 1000 / 60);
  return b;
}

const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
async function walk(b: Bot, x: number, z: number, max = 12) {
  b.goal = { x, z };
  for (let t = 0; t < max * 10 && b.goal; t++) await wait(0.1);
  if (b.goal) log(b.name, `didn't reach ${x}, ${z} (at ${b.pos.x.toFixed(1)}, ${b.pos.z.toFixed(1)})`);
  b.goal = null;
}
async function pressE(b: Bot, label: string) {
  log(b.name, `E at ${label}`);
  // (Held about a second: buying, opening and the crate all need a hold since 2026-12-15.)
  b.use = 60;
  await wait(1.3);
}
const face = (b: Bot, x: number, z: number) => { b.yaw = Math.atan2(-(x - b.pos.x), -(z - b.pos.z)); };

const A = await join('A');
const B = await join('B', A.room.roomId);
await wait(1.5);
A.room.send('zgive', 6000);
// Front line first (before the first wave arrives): middle gate, front gate.
await walk(A, 0, 36.6);
await pressE(A, 'middle gate');
await walk(A, 0, 28.3);
await pressE(A, 'front gate');
await walk(A, 0, 26.0);
// The Breacher hangs on the front line's back wall (owner, 2026-12-18): E only buys it while you look at it (round 8).
await walk(A, 3.5, 25.4);
A.yaw = 0; // facing the parapet, away from it
await pressE(A, 'Breacher, facing away (should do nothing)');
A.yaw = Math.PI;
A.pitch = -0.35;
await wait(0.3);
await pressE(A, 'Breacher, looking at it');
A.pitch = 0;
A.slot = 0;
// The middle crate.
await walk(A, -2.6, 25.9);
await pressE(A, 'crate with a full gun');
log('A', 'emptying a magazine');
A.fire = true;
await wait(3);
A.fire = false;
A.reload = true;
await wait(0.2);
A.reload = false;
await wait(3);
await pressE(A, 'crate (should be free)');
A.fire = true;
await wait(1.2);
A.fire = false;
A.reload = true;
await wait(0.2);
A.reload = false;
await wait(3);
await pressE(A, 'crate (should cost)');
A.fire = true;
await wait(1.2);
A.fire = false;
A.reload = true;
await wait(0.2);
A.reload = false;
await wait(3);
await pressE(A, 'crate (should cost 500)');
// B comes up the middle comm trench; A throws at B's chest.
await walk(B, 0, 36.6);
await walk(B, 0, 31);
face(A, B.pos.x, B.pos.z);
A.pitch = -0.05;
await wait(0.2);
log('A', 'throws at B');
A.room.send('zthrow');
await wait(1.5);
// B throws it back along the comm trench at the floor, away from A.
face(B, 0, 34);
B.pitch = -0.4;
await wait(0.2);
log('B', 'throws it at the floor');
B.room.send('zthrow');
await wait(1.5);
// A (empty hands) walks onto it: should take it by walking over. Then A drops it again by throwing at the floor, and B
// takes it with E from a step away.
if (A.lastGun) { log('A', `walking onto the gun at ${A.lastGun.x}, ${A.lastGun.z}`); await walk(A, A.lastGun.x, A.lastGun.z); }
await wait(0.5);
A.pitch = -1.2;
face(A, A.pos.x, A.pos.z - 1);
await wait(0.2);
log('A', 'throws at the floor');
A.room.send('zthrow');
await wait(1.2);
if (A.lastGun) { await walk(B, A.lastGun.x, A.lastGun.z + 1.0); await pressE(B, 'gun on the floor'); }
await wait(0.5);
log('-', 'done');
await A.room.leave();
await B.room.leave();
process.exit(0);
