/**
 * Zombies: the finale on a dev server (owner, 2026-12-17). One scripted player in a private Zombies room:
 *   'zfinale' (dev): wave 10 over, the south sealed, everyone in the north spawn trench;
 *   starts the second generator (hold E), cranks the field telephone (hold E): the gas clears, the quiet lasts until everyone's up top;
 *   the Major and his horde climb out; the helicopter comes and its door gun fires; 'zclear' (dev) kills the lot;
 *   'zfinale heli' (dev) puts the player at the landing spot: it lands, EXTRACTED.
 *   npx tsx scripts/zombie-finale-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput, readZSnap, MUDLINE_ZOMBIES, type AckMsg, type WelcomeMsg } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'finale test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 30, killLimit: 75, maxHp: 0, mode: 'zombies', hosted: true, cheats: true });
let pos = { x: 0, y: 0, z: 0 };
let goal: { x: number; z: number } | null = null;
let yaw = 0, seq = 0;
let useUntil = 0;
let fin = 0, fog = -1, rounds = 0, live = 0, major = 0, heliMsgs = 0, won: number[] | null = null, heliStage = -1;
let heliAt = '';
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
room.onMessage('death', () => log('DIED'));
room.onMessage('zover', () => log('the line fell'));
room.onMessage('cmdres', (m: unknown) => log('cmdres ' + JSON.stringify(m)));
room.onMessage('cmdlog', () => {});
room.onMessage('zfin', (m: number[]) => { if (m[0] !== fin) log(`zfin stage ${m[0]}`); fin = m[0]!; });
room.onMessage('zfog', (m: number[]) => { if (m[0] !== fog) log(`zfog ${JSON.stringify(m)}`); fog = m[0]!; });
room.onMessage('zwin', (m: number[]) => { won = m; log(`zwin ${JSON.stringify(m)}`); });
room.onMessage('zheli', (m: number[]) => {
  if (m[0] === 1) rounds++;
  else if (m[0] === 0) {
    heliMsgs++;
    heliAt = `${m[1]}, ${m[2]}, ${m[3]}`;
    if (m[8] !== heliStage) { heliStage = m[8]!; log(`heli stage ${heliStage} at ${heliAt}`); }
  }
});
room.onMessage('zsnap', (b: Uint8Array) => {
  let n = 0, mj = 0;
  if (readZSnap(new Uint8Array(b), (r) => { if (r.state !== 0 && r.state !== 7) { n++; if (r.kind === 7) mj++; } })) { live = n; major = mj; }
});
let lastHud = '';
// The bunker's north door: shut behind the squad once they're all out north, open again with the telephone.
const northDoor = MUDLINE_ZOMBIES.gates.findIndex((g) => g.id === 'bunker-north');
const collapse = MUDLINE_ZOMBIES.gates.findIndex((g) => g.id === 'collapse');
let northOpen = true, collapseOpen = false;
room.onMessage('zstate', (m: number[]) => { northOpen = !!(m[0]! & (1 << northDoor)); collapseOpen = !!(m[0]! & (1 << collapse)); });
let hudLeft = 0;
room.onMessage('zhud', (m: number[]) => {
  hudLeft = m[2] ?? 0;
  const k = `wave ${m[0]} phase ${m[1]} obj ${m[5]}`;
  if (k !== lastHud) { lastHud = k; log(`${k} (left ${m[2]})`); }
});
for (const t of ['snap', 'shot', 'hit', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zev', 'zrev', 'zdl', 'zshell', 'zdown', 'zammo', 'zcrate', 'zgun', 'zair', 'znades', 'zgas', 'zpts', 'loadout', 'zexp', 'zbar', 'spawn', 'dmg', 'zboard', 'zmg', 'zgc']) room.onMessage(t, () => {});

setInterval(() => {
  let forward = 0;
  if (goal) {
    const dx = goal.x - pos.x, dz = goal.z - pos.z;
    yaw = Math.atan2(-dx, -dz);
    if (Math.hypot(dx, dz) > 0.3) forward = 1;
    else goal = null;
  }
  seq++;
  room.send('in', encodeInput(seq, { forward, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw }, false, 0, { fire: false, reload: false, toggleMode: false, slot: 1, renderTick: 0, use: Date.now() < useUntil }));
}, 1000 / 60);

const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
async function walk(x: number, z: number, max = 15) {
  goal = { x, z };
  for (let t = 0; t < max * 10 && goal; t++) await wait(0.1);
  if (goal) log(`didn't reach ${x}, ${z} (at ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)})`);
  goal = null;
}
async function holdE(label: string, s: number) { log(`hold E ${s}s: ${label}`); useUntil = Date.now() + s * 1000; await wait(s + 0.5); }
let fails = 0;
const check = (ok: boolean, what: string) => { log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); if (!ok) fails++; };

await wait(1.5);
room.send('cmd', '/god');
room.send('zfinale');
await wait(1.5);
log(`at ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}`);
check(fin === 1, 'the second generator is ready');
check(!northOpen, "everyone's out north: the bunker's north door is shut");
// (In the command dugout since 2026-12-18: its panel faces the doorway.)
await walk(-3.15, -40.2);
await walk(-3.15, -41.3);
await holdE('the second generator', 5.6);
check(fin === 2, 'the generator runs: the telephone has power');
await walk(-1.5, -40.6);
await walk(0, -40.6);
await walk(-0.5, -41.7);
await holdE('the field telephone', 5.6);
check(fin === 3, 'got through on the telephone: the quiet');
check(fog === 3, 'the gas clears');
check(northOpen, "the bunker's north door opens again (the way to the collapse)");
await wait(3);
check(live === 0, `the quiet is quiet (${live} alive)`);
await wait(6);
check(fin === 3 && hudLeft === 0, `still in the dugout: no clock, the Major waits for us (stage ${fin}, ${hudLeft} s)`);
// Everyone through into the bunker: the north door shuts behind them, the collapse stays open (owner, 2026-12-19).
room.send('zfinale', 'med');
await wait(1);
check(!northOpen && collapseOpen, `through into the bunker: the north door shuts behind us, the collapse still open (north ${northOpen}, collapse ${collapseOpen})`);
// Everyone up top: it cuts to 3, 2, 1 (owner, 2026-12-18).
room.send('zfinale', 'heli');
for (let i = 0; i < 50 && fin === 3; i++) await wait(1);
check(fin === 4, `the Major comes (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
check(!northOpen && !collapseOpen, 'everyone up top: the bunker is shut behind them (north door and the collapse)');
await wait(1.5);
check(hudLeft > 30, `the clock to air support runs (${hudLeft} s)`);
room.send('zfinale', 'med'); // (back down in the bunker: up there the god-mode player has the whole horde round him)
await wait(6); // (his entrance: the crater stirs first)
check(major === 1, `the Major is up (${major})`);
log(`${live} dead alive 4 s in`);
for (let i = 0; i < 45 && !heliMsgs; i++) await wait(1);
check(heliMsgs > 0, `the helicopter came (${heliAt})`);
// (Up by the crater the horde crowds round you, and it only shoots at those 10-30 m out: give it a while.)
for (let i = 0; i < 28 && !rounds; i++) await wait(1);
log(`${live} alive; door gun rounds so far: ${rounds}; heli at ${heliAt}`);
check(rounds > 0, 'the door gun fired');
room.send('zclear');
await wait(2);
check(fin === 5, 'the Major is dead: extraction');
room.send('zfinale', 'heli');
for (let i = 0; i < 60 && !won; i++) await wait(1);
check(!!won, 'EXTRACTED');
log(fails ? `${fails} FAILED` : 'ALL PASS');
await room.leave();
process.exit(0);
