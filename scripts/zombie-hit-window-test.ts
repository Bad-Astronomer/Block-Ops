/**
 * The dead's melee hurt window (MatchRoom ZOMBIE_HIT_WINDOW, owner 2026-12-17: a crowd catching you was an instant
 * death). A 100 hp player caught by N Shamblers (35 a swipe, one every ~1.2 s each, out of step): how long until
 * they're down, with and without the window. Plus the rules: a bigger hit inside the window adds only its difference.
 *   npx tsx scripts/zombie-hit-window-test.ts
 */
import { TICK_RATE } from '@blockops/shared';
import { meleeHitShare } from '../apps/server/src/rooms/MatchRoom.ts';

let ok = true;
const check = (what: string, got: number, want: number) => {
  const pass = got === want;
  if (!pass) ok = false;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}: ${got}${pass ? '' : ` (want ${want})`}`);
};

// The rules.
const v = { zHitUntil: 0, zHitBig: 0 };
check('first swipe counts in full', meleeHitShare(v, 100, 35), 35);
check('a second swipe in the same tick', meleeHitShare(v, 100, 35), 0);
check('another 0.5 s later (inside)', meleeHitShare(v, 130, 35), 0);
check('a Brute (60) inside: only the difference', meleeHitShare(v, 140, 60), 25);
check('a Shambler after the Brute, still inside', meleeHitShare(v, 141, 35), 0);
check('after the window: counts in full again', meleeHitShare(v, 100 + Math.round(0.75 * TICK_RATE), 35), 35);

// Time to go down, surrounded.
function downAfter(n: number, windowOn: boolean, seed: number): number {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const next = Array.from({ length: n }, () => Math.round(rnd() * 1.2 * TICK_RATE)); // out of step
  const p = { zHitUntil: 0, zHitBig: 0 };
  let hp = 100;
  for (let tick = 0; tick < 60 * TICK_RATE; tick++) {
    for (let k = 0; k < n; k++) {
      if (tick < next[k]!) continue;
      next[k] = tick + Math.round((1.1 + rnd() * 0.25) * TICK_RATE);
      hp -= windowOn ? meleeHitShare(p, tick, 35) : 35;
      if (hp <= 0) return tick / TICK_RATE;
    }
  }
  return Infinity;
}
console.log('\nsurrounded by N Shamblers, 100 hp: seconds until down (average of 200 runs), without -> with the window');
for (const n of [1, 3, 5, 8, 12]) {
  let a = 0, b = 0;
  for (let r = 1; r <= 200; r++) { a += downAfter(n, false, r * 7919); b += downAfter(n, true, r * 7919); }
  console.log(`  ${String(n).padStart(2)}: ${(a / 200).toFixed(2)} s -> ${(b / 200).toFixed(2)} s`);
}
console.log(ok ? '\nPASS' : '\nFAIL');
process.exit(ok ? 0 : 1);
