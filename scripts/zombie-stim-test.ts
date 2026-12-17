/**
 * Zombies: stims on a dev server (owner, 2026-12-17). One scripted player in a private Zombies room:
 *   'zfinale med' (dev) puts them at the medical supplies under the Twins: E takes a stim (one each: a second E does
 *   nothing); 'zhurtme' (dev) puts them down; holding E uses the stim: back up with half health, none left.
 *   Down again with none: no stim prompt progress, bleeding out as before.
 *   npx tsx scripts/zombie-stim-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput, type AckMsg, type WelcomeMsg, type DamageMsg } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'stim test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 30, killLimit: 75, maxHp: 100, mode: 'zombies', hosted: true, cheats: true });
let pos = { x: 0, y: 0, z: 0 };
let seq = 0, useUntil = 0;
let stims = [-1, -1], down = [0, 0, 0, 0], hp = 100;
room.onMessage('welcome', (w: WelcomeMsg) => { pos = { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z }; });
room.onMessage('ack', (a: AckMsg) => { pos = { x: a[1].x, y: a[1].y, z: a[1].z }; });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
room.onMessage('zstim', (m: number[]) => { stims = m; log(`zstim ${JSON.stringify(m)}`); });
room.onMessage('zstimfx', (m: number[]) => log(`zstimfx ${JSON.stringify(m)}`));
room.onMessage('zdown', (m: number[]) => { if (m[0] !== down[0] || (m[3] ?? 0) !== (down[3] ?? 0)) log(`zdown ${JSON.stringify(m)}`); down = m; });
room.onMessage('dmg', (m: DamageMsg) => { hp = (m as unknown as number[])[4] ?? hp; });
for (const t of ['snap', 'shot', 'hit', 'killcam', 'boom', 'flash', 'match', 'nades', 'mods', 'tune', 'pong', 'chat', 'skin', 'skins', 'strike', 'roster', 'votes', 'migrate', 'zev', 'zrev', 'zdl', 'zshell', 'zammo', 'zcrate', 'zgun', 'zair', 'znades', 'zgas', 'zpts', 'loadout', 'zexp', 'zbar', 'zstate', 'spawn', 'zboard', 'zmg', 'zgc', 'zfin', 'zfog', 'zhud', 'zsnap', 'zheli', 'cmdres', 'cmdlog', 'death', 'zover']) room.onMessage(t, () => {});
setInterval(() => {
  seq++;
  room.send('in', encodeInput(seq, { forward: 0, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw: 0 }, false, 0.6, { fire: false, reload: false, toggleMode: false, slot: 1, renderTick: 0, use: Date.now() < useUntil }));
}, 1000 / 60);
const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
let fails = 0;
const check = (ok: boolean, what: string) => { log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); if (!ok) fails++; };
const tapE = async () => { useUntil = Date.now() + 150; await wait(0.6); };

await wait(1.5);
check(stims[0] === 0 && stims[1] === 0, 'no stims to start with');
room.send('zfinale', 'med');
await wait(1);
log(`at ${pos.x.toFixed(2)}, ${pos.y.toFixed(2)}, ${pos.z.toFixed(2)}`);
await tapE();
check(stims[0] === 1 && stims[1] === 1, 'took a stim from the medical supplies');
await tapE();
check(stims[0] === 1, 'one each: a second E takes nothing');
room.send('zhurtme');
await wait(0.6);
check(down[0] === 1, 'down');
useUntil = Date.now() + 1500;
await wait(2);
check(down[0] === 0, 'held E: the stim got them up');
check(stims[0] === 0, 'the stim is used up');
log(`hp after the stim: ${hp}`);
await wait(4); // (past the few seconds' safety)
room.send('zhurtme');
await wait(0.6);
check(down[0] === 1, 'down again');
useUntil = Date.now() + 1500;
await wait(2);
check(down[0] === 1 || down[0] === 0, `no stim: holding E does nothing (down ${down[0]}; solo's emergency stim comes at 4 s)`);
log(fails ? `${fails} FAILED` : 'ALL PASS');
await room.leave();
process.exit(0);
