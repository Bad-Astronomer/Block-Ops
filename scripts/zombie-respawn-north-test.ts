/**
 * Zombies: the dead come back on the north side in the side room off the tunnel by the bunker's north door (owner,
 * 2026-12-18), keeping the Twins. A private cheats room on the dev server: /checkpoint finale (the south sealed), /give twins,
 * /kill (a second player stays up), then /wave 9 (the next wave brings the dead back): the spawn must be in the side room, the loadout with Twins.
 *   npx tsx scripts/zombie-respawn-north-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { NORTH_RESPAWN } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'respawn north test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 15, killLimit: 75, maxHp: 0, mode: 'zombies', hosted: true, cheats: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let spawn: { x: number; y: number; z: number; loadout: string[] } | null = null;
let loadout: string[] = [];
room.onMessage('spawn', (s: { x: number; y: number; z: number; loadout: string[] }) => { spawn = s; });
room.onMessage('loadout', (l: string[]) => { loadout = l; });
room.onMessage('cmdres', (m: unknown) => console.log('cmdres', JSON.stringify(m)));
for (const t of ['welcome', 'ack', 'notice', 'chat', 'zsnap', 'zhud', 'zstate', 'zfin', 'zpts', 'zcrate', 'zmg', 'zfog']) room.onMessage(t, () => {});
room.onMessage('*', () => {});
// A second player who stays up (with everyone dead the line falls).
const room2 = await client.joinById(room.roomId, { playerName: 'B' });
room2.onMessage('*', () => {});
await sleep(1500);
const cmd = (c: string) => room.send('cmd', c);
cmd('/checkpoint finale'); await sleep(1500);
cmd('/give twins'); await sleep(800);
console.log('loadout after /give', loadout.join(','));
cmd('/kill'); await sleep(1500);
spawn = null;
cmd('/wave 9'); await sleep(2500);
let fail = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const s = spawn as { x: number; y: number; z: number; loadout: string[] } | null;
ok(!!s, 'came back with the next wave');
if (s) {
  ok(NORTH_RESPAWN.some((r) => Math.hypot(r.p[0] - s.x, r.p[2] - s.z) < 0.3), `in the side room by the north door (${s.x}, ${s.y}, ${s.z})`);
  ok(s.loadout[1] === 'twins', `kept the Twins (${s.loadout.join(',')})`);
}
await room.leave();
await room2.leave();
process.exit(fail ? 1 : 0);
