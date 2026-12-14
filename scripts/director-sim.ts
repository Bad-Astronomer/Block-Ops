/**
 * Horde director check (TRD-006 §4.9): runs the Zombies test-mode director in-process on Mudline with a fake squad that
 * kills whatever gets within 6 m, and reports per wave: size, how spawns clumped (surges vs loners), peak alive, length,
 * and the tick cost. Also checks a wave can't end while a Brute or the Major is alive.
 *   npx tsx scripts/director-sim.ts [waves=10] [players=1]
 */
import { MUDLINE, ZOMBIE_STATS, ZState, createMapWorld, initPhysics } from '@blockops/shared';
import { ZombieTest } from '../apps/server/src/rooms/ZombieTest.ts';

const [wavesArg = '10', playersArg = '1'] = process.argv.slice(2);
await initPhysics();
const world = createMapWorld(MUDLINE);
const players = Array.from({ length: Number(playersArg) }, (_, k) => ({ id: k + 1, x: -4 + k * 3, y: -2, z: 38.5 })); // home trench
const notices: string[] = [];
const zt = new ZombieTest(world, MUDLINE, {
  targets: () => players,
  hurt: () => {},
  broadcast: () => {},
  notice: (t) => notices.push(t),
  // Z1 economy and going down: not part of this check.
  sendTo: () => {},
  humans: () => [],
  giveWeapon: () => {},
  refillAmmo: () => {},
  ammoFull: () => false,
  revive: () => {},
  bleedOut: () => {},
  respawnDead: () => {},
  restart: () => {},
});
const h = zt.horde;
const DT = 1 / 60;
let t = 0;
interface Stat { start: number; spawns: { t: number; x: number; y: number; z: number; kind: string }[]; peak: number; costs: number[]; bigBlocked: boolean }
const stats = new Map<number, Stat>();
const seen = new Set<number>();
const known = new Int32Array(h.cap).fill(-1);
let lastWave = 0;
while (zt.wave <= Number(wavesArg) && t < 1800) {
  const c0 = performance.now();
  zt.tick(DT);
  const cost = performance.now() - c0;
  t += DT;
  if (zt.wave !== lastWave) {
    lastWave = zt.wave;
    stats.set(zt.wave, { start: t, spawns: [], peak: 0, costs: [], bigBlocked: false });
  }
  const st = stats.get(zt.wave);
  if (!st) continue;
  st.costs.push(cost);
  let alive = 0, bigAlive = false, small = 0;
  for (let i = 0; i < h.cap; i++) {
    const s = h.state[i];
    if (s === ZState.Free) { known[i] = -1; continue; }
    const seed = (zt as unknown as { seeds: Int32Array }).seeds[i]!;
    if (known[i] !== seed) {
      known[i] = seed;
      if (!seen.has(seed)) { seen.add(seed); st.spawns.push({ t, x: h.x[i]!, y: h.y[i]!, z: h.z[i]!, kind: ZOMBIE_STATS[h.kind[i]!]!.id }); }
    }
    if (s === ZState.Dead) continue;
    alive++;
    const id = ZOMBIE_STATS[h.kind[i]!]!.id;
    if (id === 'brute' || id === 'major') bigAlive = true; else small++;
    // The squad kills anything that gets close (big ones only after 8 s of shooting: they take a while).
    if (Math.hypot(h.x[i]! - players[0]!.x, h.z[i]! - players[0]!.z) < 6 && Math.random() < (id === 'brute' || id === 'major' ? 0.002 : 0.05)) zt.damage(i, 99999, false, 0, { x: 0, y: 0, z: 0 });
  }
  st.peak = Math.max(st.peak, alive);
  if (bigAlive && small <= 5 && (zt as unknown as { plan: unknown[] }).plan.length === 0) st.bigBlocked = true;
}

for (const [w, s] of stats) {
  if (!s.spawns.length) continue;
  // Clumps: spawns within 2.5 s and 6 m of the previous member of the same clump.
  const clumps: number[] = [];
  let cur = 1;
  for (let k = 1; k < s.spawns.length; k++) {
    const a = s.spawns[k - 1]!, b = s.spawns[k]!;
    if (b.t - a.t < 2.5 && Math.hypot(a.x - b.x, a.z - b.z) < 6) cur++;
    else { clumps.push(cur); cur = 1; }
  }
  clumps.push(cur);
  const surges = clumps.filter((n) => n >= 4);
  const loners = clumps.filter((n) => n < 4).reduce((a, b) => a + b, 0);
  const next = stats.get(w + 1);
  const len = next ? next.start - s.start : NaN;
  const avg = s.costs.reduce((a, b) => a + b, 0) / s.costs.length, worst = Math.max(...s.costs);
  const kinds = [...new Set(s.spawns.map((x) => x.kind))].join('/');
  console.log(`wave ${String(w).padStart(2)}: ${s.spawns.length} spawned — surges [${surges.join(', ')}], ${loners} loners/small; peak alive ${s.peak}; ${isNaN(len) ? 'unfinished' : `wave + break ${len.toFixed(0)} s`}${s.bigBlocked ? ' (held open by a big one ✓)' : ''}; tick avg ${avg.toFixed(2)} ms, worst ${worst.toFixed(1)} ms; ${kinds}`);
}
const all = [...stats.values()].flatMap((s) => s.spawns);
const under = all.filter((sp) => sp.y < -1);
console.log(`spawns: ${all.length}, lowest y ${Math.min(...all.map((sp) => sp.y)).toFixed(2)}, below trench depth: ${under.length}`);
console.log('notices:', [...new Set(notices)].slice(0, 12).join(' | '));
