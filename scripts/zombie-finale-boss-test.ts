/**
 * Zombies: the finale's boss fight on a dev server (owner, 2026-12-18), via the cheat '/finale boss':
 *   the Major's entrance (the crater stirs, he climbs out, he screams: 'zmajor' 0, 1, 2) with nothing else about, and the
 *   horde only after it (FINALE.entrance.hordeAfter); his finale health; the dead around him are few and mostly Shamblers and crawlers;
 *   the Major killed early ('zclear', dev) before the helicopter's here: it comes from close by and lands quickly;
 *   standing at it: EXTRACTED at once.
 *   npx tsx scripts/zombie-finale-boss-test.ts [port=2568]
 */
import { Client } from '@colyseus/sdk';
import { encodeInput, readZSnap, ZOMBIE_STATS, FINALE } from '@blockops/shared';

const [port = '2568'] = process.argv.slice(2);
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`);
const client = new Client(`http://localhost:${port}`);
const room = await client.create('match', { roomName: 'finale boss test', maxPlayers: 4, map: 'mudline', playerName: 'A', timeLimit: 30, killLimit: 75, maxHp: 0, mode: 'zombies', hosted: true, cheats: true });
let fin = 0, won = false, heliStage = -1, landedAt = 0, live = 0, peak = 0;
const kinds = new Map<string, number>();
const seen = new Set<number>();
room.onMessage('*', () => {});
// The end: the results phase with the Zombies stats (MatchMsg.zres).
let results: { zres?: { extracted: boolean; wave: number; kills: number; rows: number[][] } } | null = null;
room.onMessage('match', (m: { phase: string; zres?: { extracted: boolean; wave: number; kills: number; rows: number[][] } }) => { if (m.phase === 'results' && !results) { results = m; log(`results: ${JSON.stringify(m.zres)}`); } });
// The 'you're in the open, the guns will find you' warning: never in the finale's fight (the shelling's stopped).
let exposedWarned = 0;
room.onMessage('zexp', (m: number[]) => { if (m[0] === 1) exposedWarned++; });
// The Major's ripple slams (zev 16 he raises the club at someone keeping their distance, 17 the ripple goes out).
let slams = 0, ripples = 0;
const rippleAt: number[][] = [];
// The second phase: the change ('zmajor' 3), then combo cuts (18), catching breath (19), the lunge (20) and its landing (21).
const p2: Record<number, number> = {};
let changed = false;
room.onMessage('zev', (m: number[]) => { if (m[0] === 16) slams++; if (m[0] === 17) { ripples++; rippleAt.push(m.slice(2)); } if (m[0]! >= 18 && m[0]! <= 24) p2[m[0]!] = (p2[m[0]!] ?? 0) + 1; });
let heliDrop: number[] | null = null;
room.onMessage('zair', (m: number[]) => { if (m[0] === 5) { heliDrop = m; log(`the helicopter drops its ammo crate ${JSON.stringify(m)}`); } });
room.onMessage('zmajor', (m: number[]) => { if (m[0] === 3) { changed = true; log('the Major changes to the machete'); } });
room.onMessage('notice', (t: string) => log(`notice "${t}"`));
room.onMessage('cmdres', (m: unknown) => log(`cmdres ${JSON.stringify(m)}`));
room.onMessage('zfin', (m: number[]) => { if (m[0] !== fin) log(`zfin stage ${m[0]}`); fin = m[0]!; });
room.onMessage('zwin', () => { won = true; log('EXTRACTED'); });
const entrance: number[] = [];
const entranceAt: number[] = [];
room.onMessage('zmajor', (m: number[]) => { entrance.push(m[0]!); entranceAt.push(Date.now()); log(`zmajor ${JSON.stringify(m)} (${live} alive)`); });
let sendOff = 0, liveAtWin = -1;
room.onMessage('zheli', (m: number[]) => {
  if (m[0] === 1 && won) sendOff++;
  if (m[0] === 0 && m[8] !== heliStage) { heliStage = m[8]!; log(`heli stage ${heliStage} at ${m[1]}, ${m[2]}, ${m[3]}`); if (heliStage === 2) landedAt = Date.now(); }
});
room.onMessage('zsnap', (b: Uint8Array) => {
  let n = 0;
  if (readZSnap(new Uint8Array(b), (r) => {
    if (r.state === 0 || r.state === 7) return;
    n++;
    const key = r.slot * 100000 + r.seed;
    if (!seen.has(key)) { seen.add(key); const k = ZOMBIE_STATS[r.kind]!.id; kinds.set(k, (kinds.get(k) ?? 0) + 1); }
  })) { live = n; peak = Math.max(peak, n); }
});
let seq = 0;
setInterval(() => { seq++; room.send('in', encodeInput(seq, { forward: 0, right: 0, jump: false, crouch: false, sprint: false, ads: false, yaw: 0 }, false, 0, { fire: false, reload: false, toggleMode: false, slot: 1, renderTick: 0, use: false })); }, 1000 / 60);
const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
let fails = 0;
const check = (ok: boolean, what: string) => { log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); if (!ok) fails++; };

await wait(1.5);
room.send('cmd', '/god');
room.send('cmd', '/finale boss');
for (let i = 0; i < 20 && fin !== 4; i++) await wait(0.5);
check(fin === 4, 'the boss stage within seconds');
const bossAt = Date.now();
const e = FINALE.entrance;
await wait(e.stir + e.rise + 1);
check(entrance.join() === '0,1,2', `his entrance in order: stir, climb, scream (${entrance.join()})`);
check(live <= 1, `nobody else about during his entrance (${live} alive)`);
const firstHorde = e.stir + e.rise + e.scream + e.hordeAfter;
await wait(firstHorde - (Date.now() - bossAt) / 1000 - 1.5);
// (Him, and the few his slam calls up out of the mud: MAJOR.n.)
check(live <= 6, `still just him and the few he calls up ${((Date.now() - bossAt) / 1000).toFixed(1)} s in (${live} alive)`);
await wait(20);
log(`20 s in: ${live} alive (peak ${peak}); seen so far: ${JSON.stringify(Object.fromEntries(kinds))}`);
const total = [...kinds.values()].reduce((a, b) => a + b, 0);
const basic = (kinds.get('shambler') ?? 0) + (kinds.get('crawler') ?? 0) + (kinds.get('major') ?? 0);
check(peak <= 50, `few at once (peak ${peak})`);
check(exposedWarned === 0, `up top in the fight: no shelling warning (${exposedWarned})`);
check(slams > 0 && ripples >= slams, `he slams at us from a distance, and it ripples (${slams} slams, ${ripples} ripples, first at ${JSON.stringify(rippleAt[0])})`);
check(basic / Math.max(1, total) > 0.75, `mostly Shamblers and crawlers (${basic} of ${total})`);
room.send('zfinale', 'p2');
for (let i = 0; i < 20 && !changed; i++) await wait(0.25);
check(changed, 'at half his health: the second phase');
await wait(25);
check((p2[20] ?? 0) > 0 && (p2[21] ?? 0) > 0, `he lunges at us and lands cutting (${p2[20] ?? 0} lunges, ${p2[21] ?? 0} landings)`);
check((p2[18] ?? 0) >= 2 && (p2[19] ?? 0) > 0, `the three-cut combo and catching his breath (${p2[18] ?? 0} cuts, ${p2[19] ?? 0} breathers)`);
check((p2[22] ?? 0) > 0, `he spins, machete out (${p2[22] ?? 0} spins)`);
check(!!heliDrop && heliDrop[4]! > heliDrop[2]! + 2, `the helicopter drops one ammo crate in the second phase, from up high (${JSON.stringify(heliDrop)})`);
log(`phase two's moves: ${JSON.stringify(p2)} (20 leap, 23 dash / vault tells, 24 dash landings)`);
const killedAt = Date.now();
room.send('zclear');
for (let i = 0; i < 60 && fin !== 5; i++) await wait(0.25);
check(fin === 5, 'the Major dead: extraction');
for (let i = 0; i < 80 && !landedAt; i++) await wait(0.25);
check(landedAt > 0, `the helicopter landed ${((landedAt - killedAt) / 1000).toFixed(1)} s after the Major died`);
room.send('zfinale', 'heli');
for (let i = 0; i < 20 && !won; i++) await wait(0.25);
check(won, 'aboard: EXTRACTED at once');
liveAtWin = live;
await wait(FINALE.sendOff.hold + 0.5);
check(sendOff > 0 && live <= Math.max(2, liveAtWin * 0.3), `the send-off: the door gun clears the field before it lifts (${sendOff} rounds, ${liveAtWin} → ${live} alive)`);
for (let i = 0; i < 60 && !results; i++) await wait(0.25);
const zr = results?.zres;
check(!!zr && zr.extracted && zr.rows.length === 1 && zr.rows[0]!.length === 7, `then the results tablet, with everyone's stats (${JSON.stringify(zr?.rows)})`);
log(fails ? `${fails} FAILED` : 'ALL PASS');
await room.leave();
process.exit(0);
