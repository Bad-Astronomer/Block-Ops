/**
 * Zombies: checkpoints (owner, 2026-12-19). A private cheats room on the dev server, one player:
 *   /points, /checkpoint south: wave 5 over, the generator to start, back in the south (no gas); /checkpoint north
 *   with the Twins: wave 10 over, the second generator, in the north's side room, the Twins and points kept;
 *   then more points and a KV-47 (after the checkpoint), /kill: the line falls, the results offer The South;
 *   'zresume' (the host): back to it with the checkpoint's points and kit (Twins, no KV-47), the break's clock running;
 *   again: the results count the retry.
 *   npx tsx scripts/zombie-checkpoint-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { NORTH_RESPAWN } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'checkpoint test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies', hosted: true, cheats: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let pts = 0, hud: number[] = [], loadout: string[] = [], fin = -1, fog: number[] = [], phase = '', spawn: { x: number; y: number; z: number } | null = null;
let zres: { extracted: boolean; wave: number; checkpoint?: string; retries?: number } | null = null;
room.onMessage('zpts', (m: number[]) => { pts = m[0]!; });
room.onMessage('zhud', (m: number[]) => { hud = m; });
room.onMessage('loadout', (l: string[]) => { loadout = l; });
room.onMessage('spawn', (s: { x: number; y: number; z: number; loadout: string[] }) => { spawn = s; loadout = s.loadout; });
room.onMessage('zfin', (m: number[]) => { fin = m[0]!; });
room.onMessage('zfog', (m: number[]) => { fog = m; });
room.onMessage('match', (m: { phase: string; zres?: typeof zres }) => { phase = m.phase; if (m.zres) zres = m.zres; });
room.onMessage('cmdres', (m: unknown) => console.log('  cmdres', JSON.stringify(m)));
room.onMessage('*', () => {});
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); if (!ok) fails++; };
const cmd = async (c: string, ms = 1200) => { room.send('cmd', c); await sleep(ms); };
const inSideRoom = () => !!spawn && NORTH_RESPAWN.some((r) => Math.hypot(r.p[0] - spawn!.x, r.p[2] - spawn!.z) < 0.6);
const fall = async () => {
  zres = null;
  await cmd('/kill', 500);
  for (let i = 0; i < 150 && phase !== 'results'; i++) await sleep(100);
};

await sleep(1500);
await cmd('/points 4000');
spawn = null;
await cmd('/checkpoint south', 2000);
check(hud[0] === 5 && hud[1] === 0 && hud[5] === 1, `south: wave 5 over, START THE GENERATOR (${hud.slice(0, 6).join(',')})`);
check(fog[0] === 0 && fin === 0, `south: no gas yet (fog ${fog.join(',')}), no finale (${fin})`);
check(!!spawn && spawn.z > 30, `south: back in the Home Trench (${spawn ? `${spawn.x.toFixed(1)}, ${spawn.z.toFixed(1)}` : 'no spawn'})`);
await cmd('/points 1000');
await fall();
check(zres?.checkpoint === 'The South', `south: the line fell, the results offer The South (${JSON.stringify(zres)})`);
room.send('zresume');
for (let i = 0; i < 50 && phase !== 'playing'; i++) await sleep(100);
await sleep(1000);
check(hud[0] === 5 && hud[5] === 1, `south: resumed at the generator (${hud.slice(0, 6).join(',')})`);

await cmd('/give twins');
const savedPts = pts;
spawn = null;
await cmd('/checkpoint north', 2000);
check(hud[0] === 10 && fin === 1, `north: wave 10 over, the second generator (wave ${hud[0]}, stage ${fin})`);
check(inSideRoom(), `north: in the side room by the north door (${spawn ? `${spawn.x.toFixed(1)}, ${spawn.z.toFixed(1)}` : 'no spawn'})`);
check(loadout[1] === 'twins' && pts === savedPts, `north: the Twins and the points kept (${loadout.join(',')}, ${pts} / ${savedPts})`);

await cmd('/points 3000');
await cmd('/give kv47');
console.log(`  after the checkpoint: ${pts} points, ${loadout.join(',')}`);
await fall();
check(phase === 'results' && !!zres && !zres.extracted && zres.checkpoint === 'The North', `the line fell: the results offer The North (${JSON.stringify(zres)})`);

spawn = null;
room.send('zresume');
for (let i = 0; i < 50 && phase !== 'playing'; i++) await sleep(100);
await sleep(1200);
check(phase === 'playing' && hud[0] === 10 && fin === 1, `resumed: the second generator again (${phase}, wave ${hud[0]}, stage ${fin})`);
check(pts === savedPts, `resumed: the checkpoint's points (${pts}, saved ${savedPts})`);
check(loadout[0] !== 'kv47' && loadout[1] === 'twins', `resumed: the checkpoint's kit, not what came after (${loadout.join(',')})`);
check(inSideRoom(), 'resumed: in the side room');

await fall();
check(zres?.checkpoint === 'The North' && (zres?.retries ?? 0) >= 2, `again: the results count the retries (${JSON.stringify(zres)})`);
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
