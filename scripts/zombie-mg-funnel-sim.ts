/**
 * Zombies: do the dead come at a machine gun inside its swing (owner, 2026-12-19: the wire funnelled them into a single
 * file at the edge of the gun's reach, up into your face)? Offline: the server's own ZombieTest on Mudline with a
 * stand-in host, one player sat on each gun in turn (not firing, god mode), a north wave. Every zombie within
 * `NEAR` m of the gun is sampled: how much of that time it's outside the gun's swing (MG.arc of its line), and the
 * longest any one zombie stays close and outside it. Fails if either is too much.
 *   npx tsx scripts/zombie-mg-funnel-sim.ts [wave=8] [seconds=150]
 */
import { MUDLINE, MUDLINE_ZOMBIES, MG, MG_POSTS, RAPIER, ZState, createMapWorld, initPhysics } from '@blockops/shared';
import { ZombieTest, type ZPlayer } from '../apps/server/src/rooms/ZombieTest.ts';

const [waveArg = '8', secsArg = '150'] = process.argv.slice(2);
await initPhysics();
const NEAR = 12, DT = 1 / 30;
const BREACHES = MUDLINE_ZOMBIES.breaches.filter((b) => b.z < -20);
const ARC = process.env.ARC ? (Number(process.env.ARC) * Math.PI) / 180 : MG.arc;
let fails = 0;
for (let gi = 0; gi < MG_POSTS.length; gi++) {
  const G = MG_POSTS[gi]!;
  const world = createMapWorld(MUDLINE);
  const me: ZPlayer = {
    id: 1, name: 'A', alive: true, body: { feet: { x: G.seat[0], y: G.seat[1], z: G.seat[2] }, move: { crouched: false } } as never,
    loadoutIds: ['karambit', 'pistol'], yaw: G.yaw, pitch: 0, zUse: false, zUsePrev: false, zUseTap: false,
    zDowned: false, zBleed: 0, zDownT: 0, zRevive: 0, zReviver: 0, zSelfRevived: false,
  } as ZPlayer;
  const noop = () => {};
  const z: ZombieTest = new ZombieTest(world, MUDLINE, {
    targets: () => [{ id: 1, x: me.body.feet.x, y: me.body.feet.y, z: me.body.feet.z }],
    hurt: noop, broadcast: noop, sendTo: noop, humans: () => [me], giveWeapon: noop, refillAmmo: noop, ammoFull: () => true,
    resupply: noop, revive: noop, bleedOut: noop, respawnDead: noop, endGame: noop, takePrimary: () => null, givePrimary: () => null,
    heldWeapon: () => null, restart: noop, placeAt: noop, notice: noop,
    kitOf: () => ({ ids: ['karambit', 'pistol'], mags: [], reserve: [], board: [0, 0, 0, 0] }), setKit: noop,
    resume: () => { z.restoreCheckpoint(false); },
  } as never);
  z.cheatCheckpoint('north');
  const zz = z as unknown as { mgs: { ok: boolean; gunner: number }[]; horde: import('@blockops/shared').Horde; fin: number };
  zz.fin = 0; // (a plain north wave, not the finale's)
  z.cheatWave(Number(waveArg));
  // (Trying blockers: BLOCK="x0,z0,x1,z1;..." for the east gun, mirrored for the west.)
  for (const b of (process.env.BLOCK ?? '').split(';').filter(Boolean)) {
    const [x0, z0, x1, z1] = b.split(',').map(Number) as [number, number, number, number];
    for (const m of [1, -1]) zz.horde.setBlocked([Math.min(x0 * m, x1 * m), -1, z0, Math.max(x0 * m, x1 * m), 1, z1], true);
  }
  zz.mgs[gi]!.ok = true;
  zz.mgs[gi]!.gunner = 1;
  const h = zz.horde;
  const outT = new Map<number, number>();
  let inSec = 0, outSec = 0, worst = 0, reached = 0;
  const steps = Math.round(Number(secsArg) / DT);
  const cells = new Map<string, number>();
  const occ = new Map<string, number>();
  let shotT = 0, killed = 0;
  const los = (z as unknown as { los(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean }).los.bind(z);
  for (let s = 0; s < steps; s++) {
    z.tick(DT);
    // The gunner: ~10 rounds a second, each at the nearest zombie inside the swing it can see within 60 m.
    shotT += DT;
    while (shotT >= 0.1) {
      shotT -= 0.1;
      let best = -1, bd = Infinity;
      for (let i = 0; i < h.cap; i++) {
        if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead || h.state[i] === ZState.Rise) continue;
        const dx = h.x[i]! - G.seat[0], dz = h.z[i]! - G.seat[2], d = Math.hypot(dx, dz);
        if (d > 60 || Math.abs(Math.atan2(dx, dz)) > ARC) continue;
        if (!los(G.p[0], G.p[1], G.p[2], h.x[i]!, h.y[i]! + 1.2, h.z[i]!)) continue;
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0 && z.damage(best, MG.damage, false, 0, { x: h.x[best]!, y: h.y[best]! + 1, z: h.z[best]! })) killed++;
    }
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead) { outT.delete(i); continue; }
      if (h.y[i]! > -1.2) { const key = `${Math.floor(h.x[i]!)},${Math.floor(h.z[i]!)}`; occ.set(key, (occ.get(key) ?? 0) + DT); }
      const dx = h.x[i]! - G.seat[0], dz = h.z[i]! - G.seat[2];
      const d = Math.hypot(dx, dz);
      if (d > NEAR || h.y[i]! < -1.5) { outT.delete(i); continue; } // (far, or down in the trench: past the gun)
      if (d < 3) { reached += DT; outT.delete(i); continue; } // (at the gun: in your face)
      // (At a barricade: tearing at it, for the others to deal with: no gun covers its own line's corner.)
      if (BREACHES.some((b) => Math.hypot(h.x[i]! - b.x, h.z[i]! - b.z) < 4.5)) { outT.delete(i); continue; }
      // Angle off the gun's line (yaw π: it looks along +z).
      const off = Math.abs(Math.atan2(dx, dz));
      if (off <= ARC) { inSec += DT; outT.delete(i); continue; }
      outSec += DT;
      const key = `${Math.round(h.x[i]! / 2) * 2},${Math.round(h.z[i]! / 2) * 2}`;
      cells.set(key, (cells.get(key) ?? 0) + DT);
      const t = (outT.get(i) ?? 0) + DT;
      outT.set(i, t);
      worst = Math.max(worst, t);
    }
  }
  if (process.env.MAP) {
    // Where the dead walked (all of them, up top), 1 m cells, x −32…32 (left→right), z −26 (top) … 4: . a few, o more,
    // O lots; # blocked for them; G the gun; B a barricade; x out of the gun's swing (only if busy).
    const nav = h.nav;
    const rows: string[] = [];
    for (let zc = -26; zc <= 4; zc++) {
      let row = '';
      for (let xc = -32; xc <= 32; xc++) {
        const v = occ.get(`${xc},${zc}`) ?? 0;
        const k = nav.nodeAt(xc + 0.5, zc + 0.5, 0, 1.2, 1.2);
        const blocked = k < 0 || (h as unknown as { blockedNodes: Uint8Array | null }).blockedNodes?.[k];
        const gun = Math.abs(xc + 0.5 - G.seat[0]) < 0.8 && Math.abs(zc + 0.5 - G.seat[2]) < 0.8;
        const brc = BREACHES.some((b) => Math.abs(xc + 0.5 - b.x) < 1 && Math.abs(zc + 0.5 - b.z) < 0.8);
        const off = Math.abs(Math.atan2(xc + 0.5 - G.seat[0], zc + 0.5 - G.seat[2])) > ARC && Math.hypot(xc + 0.5 - G.seat[0], zc + 0.5 - G.seat[2]) < NEAR;
        row += gun ? 'G' : brc ? 'B' : v > 40 ? (off ? 'X' : 'O') : v > 8 ? (off ? 'x' : 'o') : v > 0.5 ? '.' : blocked ? '#' : ' ';
      }
      rows.push(`${String(zc).padStart(4)} ${row}`);
    }
    console.log(rows.join(String.fromCharCode(10)));
  }
  const share = outSec / Math.max(1e-6, inSec + outSec);
  // (Owner, 2026-12-19: no single file out of the swing at all: no zombie more than 1.5 s close and outside it, none
  // reaching the gun from the side. The share is shown but noisy: crowds cross briefly at the barricades.)
  const ok = worst < 1.5 && reached < 1;
  if (!ok) fails++;
  console.log(`  killed ${killed}; where they were, close and outside the swing (x,z: s): ${[...cells].sort((p, q) => q[1] - p[1]).slice(0, 8).map(([k, v]) => `${k}: ${v.toFixed(0)}`).join('  ')}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}: gun ${gi} (x ${G.seat[0]}): ${(share * 100).toFixed(0)}% of the zombie-time within ${NEAR} m is outside its swing; the longest one zombie spent close and outside it: ${worst.toFixed(1)} s; zombie-seconds right at the gun (< 3 m): ${reached.toFixed(0)}`);
}
process.exit(fails ? 1 : 0);
