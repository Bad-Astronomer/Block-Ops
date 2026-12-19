/**
 * Zombies: the dead come back in the peace after a wave (owner, 2026-12-19), PEACE_RESPAWN s after the barrage is over,
 * not with the next wave. Two players in a private cheats room on the dev server: /wave 1, A /kill, zclear ends the
 * wave: A must be back about warn + spread + 3 s later, while it's still the break.
 *   npx tsx scripts/zombie-peace-respawn-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';

const [port = '2568'] = process.argv.slice(2);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'peace respawn test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies', hosted: true, cheats: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let spawnAt = 0, phase = -1, wave = 0, left = 0, yes = 0, all = 0;
room.onMessage('spawn', () => { spawnAt = Date.now(); });
room.onMessage('zhud', (m: number[]) => { wave = m[0]!; phase = m[1]!; left = m[2]!; yes = m[3]!; all = m[4]!; });
room.onMessage('*', () => {});
const room2 = await client.joinById(room.roomId, { playerName: 'B' });
room2.onMessage('*', () => {});
await sleep(1500);
room.send('cmd', '/wave 1'); await sleep(1500);
room.send('cmd', '/kill'); await sleep(1500);
spawnAt = 0;
const t0 = Date.now();
room.send('zclear');
await sleep(500);
room.send('zready'); // (dead: doesn't count)
room2.send('zready');
await sleep(10000); // (the barrage is over; A is still dead for a moment)
const voteDead = `${yes}/${all}`, leftDead = left;
for (let i = 0; i < 300 && !spawnAt; i++) await sleep(100);
const s = spawnAt ? (spawnAt - t0) / 1000 : -1;
const ok = spawnAt > 0 && s > 10 && s < 16 && phase === 0 && wave === 1;
console.log(`${ok ? 'PASS' : 'FAIL'}: back ${s.toFixed(1)} s after the wave ended, in the break (wave ${wave}, phase ${phase})`);
console.log(`${voteDead === '1/2' && leftDead > 5 ? 'PASS' : 'FAIL'}: while A's dead the vote is ${voteDead} (A counts, can't vote) and the break runs on (${leftDead} s)`);
await sleep(500);
room.send('zready');
await sleep(1200);
const ok2 = yes === 2 && all === 2 && left <= 3;
console.log(`${ok2 ? 'PASS' : 'FAIL'}: back, A votes: ${yes}/${all}, the next wave in ${left} s`);
process.exit(ok && ok2 && voteDead === '1/2' ? 0 : 1);
