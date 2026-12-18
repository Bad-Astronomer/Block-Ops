/**
 * Zombies: the finale's horde once air support is here (owner, 2026-12-18): the door gun thins them, then a steady
 * churn keeps them coming (FIN_CHURN). '/finale boss', the Major left alive; counts the dead about over time.
 *   npx tsx scripts/zombie-finale-churn-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput, readZSnap } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'finale churn test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 30, killLimit: 75, maxHp: 0, mode: 'zombies', hosted: true, cheats: true });
let live = 0, heliAt = 0, rounds = 0;
room.onMessage('*', () => {});
room.onMessage('zheli', (m: number[]) => { if (m[0] === 0 && !heliAt) { heliAt = Date.now(); log('air support is here'); } if (m[0] === 1) rounds++; });
room.onMessage('zsnap', (b: Uint8Array) => {
  let n = 0;
  if (readZSnap(new Uint8Array(b), (r) => { if (r.state !== 0 && r.state !== 7) n++; })) live = n;
});
let seq = 0;
setInterval(() => { seq++; room.send('in', encodeInput(seq, { forward: 0, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw: 0 }, false, 0, { fire: false, reload: false, toggleMode: false, slot: 1, renderTick: 0, use: false })); }, 1000 / 60);
const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
let fails = 0;
const check = (ok: boolean, what: string) => { log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); if (!ok) fails++; };

await wait(1.5);
room.send('cmd', '/god');
room.send('cmd', '/finale boss');
await wait(1);
room.send('zfinale', 'med'); // (down in the bunker: the horde spreads out round it, where the door gun can reach them)
for (let i = 0; i < 90 && !heliAt; i++) await wait(1);
check(heliAt > 0, 'air support came');
const seen: number[] = [];
for (let k = 0; k < 9; k++) { await wait(5); seen.push(live); log(`${(Date.now() - heliAt) / 1000 | 0} s after: ${live} alive, ${rounds} door-gun rounds`); }
const late = seen.slice(-4);
check(Math.min(...late) >= 15, `a steady churn 25-45 s after it came (${late.join(', ')} alive)`);
log(fails ? `${fails} FAILED` : 'ALL PASS');
await room.leave();
process.exit(0);
