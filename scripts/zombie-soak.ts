/**
 * Zombies test-mode soak (TRD-006): creates a private Zombies (test) room on the dev server, stands one idle player in
 * it and reports waves, zombie counts, how close they got and the damage taken.
 *   npx tsx scripts/zombie-soak.ts [seconds=60] [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { readZSnap, type DamageMsg, type DeathMsg, type WelcomeMsg } from '@blockops/shared';

const [secs = '60', port = '2568'] = process.argv.slice(2);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', {
  roomName: 'zombie soak test', maxPlayers: 4, map: 'mudline', playerName: 'Soak', timeLimit: 15, killLimit: 75, maxHp: 100, mode: 'zombies',
});
let me = { x: 0, y: 0, z: 0 };
const notices: string[] = [];
let snaps = 0, maxAlive = 0, nearest = Infinity, dmg = 0, hits = 0, deaths = 0, swipes = 0, lunges = 0, minDist = Infinity;
const kinds = new Map<number, number>();
room.onMessage('welcome', (w: WelcomeMsg) => (me = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }));
room.onMessage('spawn', (s: { x: number; y: number; z: number }) => (me = { x: s.x, y: s.y, z: s.z }));
room.onMessage('notice', (t: string) => notices.push(t));
let zbytes = 0;
room.onMessage('zsnap', (m: Uint8Array) => {
  snaps++;
  zbytes += m.byteLength;
  let alive = 0;
  let near = Infinity;
  const full = readZSnap(m, (r) => {
    if (r.state === 7) return; // dead
    alive++;
    kinds.set(r.kind, (kinds.get(r.kind) ?? 0) + 0);
    near = Math.min(near, Math.hypot(r.x - me.x, r.z - me.z));
  });
  if (full) {
    nearest = near;
    maxAlive = Math.max(maxAlive, alive);
  }
  minDist = Math.min(minDist, near);
});
room.onMessage('zev', (e: number[]) => { if (e[0] === 1) swipes++; if (e[0] === 3) lunges++; });
room.onMessage('dmg', (m: DamageMsg) => { dmg += m[1]; hits++; });
room.onMessage('death', (m: DeathMsg) => { if (m.weapon === 'zombie') deaths++; });
for (const t of ['ack', 'snap', 'shot', 'hit', 'killcam', 'boom', 'flash', 'match', 'loadout', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zhud', 'zpts', 'zstate', 'zammo', 'zdown', 'zrev', 'zdl', 'zover']) room.onMessage(t, () => {});

const t0 = Date.now();
const timer = setInterval(() => {
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s  waves: ${notices.join(', ') || '-'} | alive now ~${maxAlive} max | nearest ${nearest.toFixed(1)} m | hits taken ${hits} (${dmg} dmg), deaths ${deaths}, swipes ${swipes}, lunges ${lunges} | zsnap ${((zbytes * 8) / 1000 / ((Date.now() - t0) / 1000)).toFixed(0)} kbit/s`);
}, 10000);
await new Promise((r) => setTimeout(r, Number(secs) * 1000));
clearInterval(timer);
console.log(`room ${room.roomId}: ${snaps} snapshots, closest a zombie got ${minDist.toFixed(1)} m`);
await room.leave();
process.exit(0);
