/**
 * Zombies Z1 end-to-end on the dev server (TRD-006): a scripted player in a private Zombies room walks to the Service
 * wall-buy and presses E (ammo, 250), walks to the middle gate and presses E (not enough points), then stands still:
 * it should go down, get back up once (solo self-revive), go down again, bleed out, see the line fall and a new game.
 *   npx tsx scripts/zombie-z1-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput, type AckMsg, type DeathMsg, type WelcomeMsg } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'z1 test', maxPlayers: 4, map: 'mudline', playerName: 'Tester', timeLimit: 15, killLimit: 75, maxHp: 100, mode: 'zombies' });
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
let pos = { x: 0, y: 0, z: 0 };
let alive = true;
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; log(`joined, spawned at ${pos.x.toFixed(1)}, ${pos.z.toFixed(1)} with ${w.spawn.loadout.join(' + ')}`); });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice: "${t}"`));
room.onMessage('zpts', (m: number[]) => { if (m[1]) log(`points ${m[0]} (${m[1]! > 0 ? '+' : ''}${m[1]})`); });
room.onMessage('zammo', (m: number[]) => log(`ammo: spare ${m[0]} / ${m[1]}`));
room.onMessage('zstate', (m: number[]) => log(`gates open mask ${m[0]}`));
let lastDown = -1;
room.onMessage('zdown', (m: number[]) => { if (m[0] !== lastDown) { lastDown = m[0]!; log(m[0] ? `DOWN (bleeding out in ${m[1]})` : 'back up'); } });
room.onMessage('zdl', (m: number[]) => log(`downed list: [${m.join(', ')}]`));
room.onMessage('zover', (m: number[]) => log(`THE LINE FELL at wave ${m[0]}, ${m[1]} kills`));
let lastWave = -1;
room.onMessage('zhud', (m: number[]) => { if (m[0] !== lastWave) { lastWave = m[0]!; log(`wave ${m[0]} (${m[1] ? 'fighting' : 'break'})`); } });
room.onMessage('death', (m: DeathMsg) => { log(`death: ${m.weapon}`); alive = false; });
room.onMessage('spawn', () => { alive = true; log('respawned'); });
for (const t of ['snap', 'shot', 'hit', 'dmg', 'killcam', 'boom', 'flash', 'match', 'loadout', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zsnap', 'zev', 'zrev']) room.onMessage(t, () => {});

// Walk to a point, then press E once.
let seq = 0;
const goals: { x: number; z: number; label: string }[] = [
  { x: -7, z: 40.2, label: 'Service wall-buy' },
  { x: 0, z: 36.6, label: 'middle gate' },
];
let pressed = 0;
setInterval(() => {
  const g = goals[0];
  let forward = 0, yaw = 0, use = false;
  if (g && alive) {
    const dx = g.x - pos.x, dz = g.z - pos.z;
    yaw = Math.atan2(-dx, -dz);
    if (Math.hypot(dx, dz) > 0.5) forward = 1;
    else {
      use = pressed < 3; // hold E for 3 ticks
      pressed++;
      if (pressed === 1) log(`pressing E at the ${g.label}`);
      if (pressed > 10) { goals.shift(); pressed = 0; }
    }
  }
  seq++;
  room.send('in', encodeInput(seq, { forward, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw }, false, 0, { fire: false, reload: false, toggleMode: false, slot: 1, renderTick: 0, use }));
}, 1000 / 60);

await new Promise((r) => setTimeout(r, 150_000));
log('done');
await room.leave();
process.exit(0);
