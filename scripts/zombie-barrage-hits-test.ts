/**
 * Zombies: the barrage's shells land on the dead up top (owner, 2026-12-16), on a dev server. One scripted player
 * stays in the Home Trench; in wave 1, once the dead are out, dev zclear 3 ends the wave leaving three up top. Logs
 * every blast after the warning, the zombies' deaths (times from the warning), and when the break clock starts.
 *   npx tsx scripts/zombie-barrage-hits-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'barrage hits test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies' });
let warnAt = 0, wave = 0;
const since = () => (warnAt ? ((Date.now() - warnAt) / 1000).toFixed(2) : '-');
room.onMessage('zbar', (m: number[]) => { if (m[0]) { warnAt = Date.now(); log(`BARRAGE warning: ${m[0]} s`); } });
let hudKey = '';
room.onMessage('zhud', (m: number[]) => {
  wave = m[0]!;
  const k = m[1] ? 'wave' : m[5] === 2 ? 'break: barrage on, clock held' : `break: ${m[2]} s left`;
  if (k !== hudKey && (warnAt || m[1])) { hudKey = k; log(`hud ${k}`); }
});
let shells = 0;
room.onMessage('zshell', (m: number[]) => {
  if (!warnAt || m[0] !== 1) return;
  shells++;
  log(`  +${since()} s  shell lands at ${m[1]}, ${m[3]}`);
});
room.onMessage('zev', (m: number[]) => { if (warnAt && m[0] === 9) log(`  +${since()} s  a zombie dies`); });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
for (const t of ['welcome', 'ack', 'snap', 'shot', 'hit', 'dmg', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zsnap', 'zrev', 'zdl', 'spawn', 'death', 'zover', 'zdown', 'zammo', 'zcrate', 'zgun', 'zair', 'znades', 'zgas', 'zpts', 'loadout', 'zexp', 'zstate', 'zfog']) room.onMessage(t, () => {});
let seq = 0;
setInterval(() => {
  seq++;
  room.send('in', encodeInput(seq, { forward: 0, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw: 0 }, false, 0, { fire: false, reload: false, toggleMode: false, slot: 1, renderTick: 0, use: false }));
}, 1000 / 60);
const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
for (let i = 0; i < 60 && wave < 1; i++) await wait(0.5);
await wait(14); // the first surges climb out
log('zclear, leaving 3 up top');
room.send('zclear', 3);
await wait(13);
log(`${shells} shells landed after the warning`);
await room.leave();
process.exit(0);
