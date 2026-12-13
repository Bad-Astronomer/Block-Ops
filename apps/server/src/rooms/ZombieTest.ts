import {
  Horde,
  PLAYER_MOVE_FILTER,
  RAPIER,
  ZEvent,
  ZOMBIE_STATS,
  ZState,
  navFor,
  zombieKindIndex,
  type MapDef,
  type Vec3,
} from '@blockops/shared';

/**
 * Zombies **test mode** (dev server only, TRD-006): the shared horde engine running for real in a room — waves on
 * Mudline, zombies hunt the players with the flow field, players shoot them through the normal server hitscan. A
 * playable slice of Z1 without the economy (points, gates, barricades, down / revive come with Z1 proper).
 *
 * Network:
 *   'zsnap' [tick, ...per zombie: slot, kind, seed, x·100, y·100, z·100, yaw·1000, state, speed·10]   20 Hz
 *   'zev'   [type, slot, ...]  1 swipe · 3 lunge · 9 death (head 0/1, fall dir ±1) · 10 blood (x, y, z, head)
 * The seed makes every client build the same zombie (skin, injuries, headgear).
 */

export interface ZombieHost {
  /** Standing players the horde hunts (alive), in a stable order for this tick. */
  targets(): { id: number; x: number; y: number; z: number }[];
  /** A zombie's swipe landed on player `id`. */
  hurt(id: number, amount: number, fromX: number, fromZ: number): void;
  broadcast(type: string, msg: unknown): void;
  notice(text: string): void;
}

const ALIVE_CAP = 24;
const INTERMISSION = 10;
/** Recycle a zombie that hasn't gained 2 m on its route in this long (stuck, wandering a tunnel…) (s). */
const STUCK_AFTER = 25;
/** …or is this far from every player (m). */
const TOO_FAR = 55;
/** Kinds by wave: [kind, weight, from wave]. The Major comes alone at wave 10 (and every 10th). */
const MIX: [string, number, number][] = [
  ['shambler', 10, 1], ['sprinter', 2, 3], ['crawler', 2, 4], ['lunger', 2, 4], ['gasser', 1.5, 6], ['sapper', 1.5, 8], ['brute', 1, 9],
];
const SCALE: Record<string, number> = { brute: 1.38, gasser: 1.08, major: 1.15 };
const SWIPE_DAMAGE: Record<string, number> = { brute: 60, major: 70 };

export class ZombieTest {
  readonly horde: Horde;
  private seeds: Int32Array;
  private deadT: Float32Array;
  private seedSeq = 1;
  wave = 0;
  private toSpawn = 0;
  private spawnT = 0;
  private interT = 3;
  /** The wave ends (break starts) when this few are left; they keep hunting and roll into the next wave. */
  private leftover = 0;
  private bestDist: Float32Array;
  private sinceProgress: Float32Array;
  private checkT = 0;
  private bossDue = false;
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
  private tgt: { id: number; x: number; y: number; z: number }[] = [];
  kills = 0;

  constructor(private world: RAPIER.World, map: MapDef, private host: ZombieHost) {
    const nav = navFor(map, world);
    this.horde = new Horde(nav, 128, (ax, ay, az, bx, by, bz) => this.los(ax, ay, az, bx, by, bz));
    this.seeds = new Int32Array(this.horde.cap);
    this.deadT = new Float32Array(this.horde.cap);
    this.bestDist = new Float32Array(this.horde.cap);
    this.sinceProgress = new Float32Array(this.horde.cap);
  }

  private los(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz) || 1;
    const r = this.ray;
    r.origin.x = ax; r.origin.y = ay; r.origin.z = az;
    r.dir.x = dx / l; r.dir.y = dy / l; r.dir.z = dz / l;
    return !this.world.castRay(r, l, true, undefined, PLAYER_MOVE_FILTER);
  }

  /** New game: clear the horde, back to wave 0. */
  reset() {
    for (let i = 0; i < this.horde.cap; i++) this.horde.remove(i);
    this.wave = 0;
    this.horde.wave = 1;
    this.leftover = 0;
    this.toSpawn = 0;
    this.interT = 3;
    this.kills = 0;
  }

  tick(dt: number) {
    const h = this.horde;
    // Targets: standing players.
    this.tgt = this.host.targets();
    h.targets.length = 0;
    for (const t of this.tgt) h.targets.push({ x: t.x, y: t.y, z: t.z, alive: true });

    // Waves: the break starts once the wave is spawned and only a handful are left (owner: nobody should have to hunt
    // the last straggler); those keep coming and roll into the next wave.
    if (this.toSpawn === 0 && h.alive <= this.leftover) {
      this.interT -= dt;
      if (this.interT <= 0 && this.tgt.length) {
        this.wave++;
        const players = Math.max(1, this.tgt.length);
        this.toSpawn = Math.round((6 + 4 * this.wave) * (0.5 + 0.25 * players));
        this.bossDue = this.wave % 10 === 0;
        this.leftover = Math.max(2, Math.min(5, Math.round(this.toSpawn * 0.15)));
        h.wave = this.wave;
        this.interT = INTERMISSION;
        this.host.notice(this.bossDue ? `Wave ${this.wave} — The Major` : `Wave ${this.wave}`);
      }
    }
    this.spawnT -= dt;
    if (this.toSpawn > 0 && this.spawnT <= 0 && h.alive < ALIVE_CAP && this.tgt.length) {
      this.spawnT = 0.45;
      const kind = this.bossDue ? 'major' : this.pickKind();
      if (this.spawnOne(kind)) {
        this.toSpawn--;
        this.bossDue = false;
      }
    }

    h.step(dt);
    for (let e = 0; e < h.evCount; e++) {
      const i = h.evId[e]!, type = h.evType[e];
      if (type === ZEvent.Swipe) this.host.broadcast('zev', [1, i]);
      else if (type === ZEvent.Lunge) this.host.broadcast('zev', [3, i]);
      else if (type === ZEvent.Hit) {
        const t = this.tgt[h.evArg[e]!];
        const kind = ZOMBIE_STATS[h.kind[i]!]!.id;
        if (t) this.host.hurt(t.id, SWIPE_DAMAGE[kind] ?? 35, h.x[i]!, h.z[i]!);
      }
    }
    this.recycle(dt);
    // Free dead slots once the death animation has played on clients.
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] !== ZState.Dead) continue;
      this.deadT[i]! += dt;
      if (this.deadT[i]! > 7) h.remove(i);
    }
  }

  /**
   * Once a second: a zombie that can't reach anyone, is far from everyone, or hasn't gained ground on its route in
   * STUCK_AFTER seconds is removed and a fresh one of the same kind climbs out nearer the players.
   */
  private recycle(dt: number) {
    const h = this.horde;
    this.checkT -= dt;
    const step = this.checkT <= 0;
    if (step) this.checkT = 1;
    for (let i = 0; i < h.cap; i++) {
      const st = h.state[i];
      if (st !== ZState.Chase) continue;
      const node = h.node[i]!;
      const d = node >= 0 ? h.flow.dist[node]! : Infinity;
      if (d < this.bestDist[i]! - 2) { this.bestDist[i] = d; this.sinceProgress[i] = 0; }
      else this.sinceProgress[i]! += dt;
      if (!step || !this.tgt.length || h.flow.version === 0) continue;
      let near = Infinity;
      for (const t of this.tgt) near = Math.min(near, Math.hypot(t.x - h.x[i]!, t.z - h.z[i]!));
      if (near < 6) { this.sinceProgress[i] = 0; continue; } // in the fight: never recycled
      if (d === Infinity || near > TOO_FAR || this.sinceProgress[i]! > STUCK_AFTER) {
        const kind = ZOMBIE_STATS[h.kind[i]!]!.id;
        h.remove(i);
        if (!this.spawnOne(kind)) this.toSpawn++; // try again with the next spawn
      }
    }
  }

  private pickKind(): string {
    let total = 0;
    for (const [, w, from] of MIX) if (this.wave >= from) total += w;
    let r = Math.random() * total;
    for (const [k, w, from] of MIX) {
      if (this.wave < from) continue;
      if ((r -= w) <= 0) return k;
    }
    return 'shambler';
  }

  /** Somewhere 20–45 m from every player, on the walkable map; it climbs out of the mud. */
  private spawnOne(kind: string): boolean {
    const nav = this.horde.nav;
    for (let tries = 0; tries < 20; tries++) {
      const n = nav.randomRoamNode();
      if (n < 0) return false;
      const x = nav.px[n]!, y = nav.py[n]!, z = nav.pz[n]!;
      let near = Infinity;
      for (const t of this.tgt) near = Math.min(near, Math.hypot(t.x - x, t.z - z));
      if (near < 20 || near > 45) continue;
      const i = this.horde.spawn(zombieKindIndex(kind), x, y, z, kind !== 'major');
      if (i < 0) return false;
      this.seeds[i] = this.seedSeq++;
      this.deadT[i] = 0;
      this.bestDist[i] = Infinity;
      this.sinceProgress[i] = 0;
      return true;
    }
    return false;
  }

  /**
   * Nearest zombie a ray hits before `maxT` (rotated boxes: head, body; scaled per kind; a crawler lies flat).
   * `pad` widens the boxes (knife swings).
   */
  rayHit(o: Vec3, d: Vec3, maxT: number, pad = 0): { i: number; t: number; head: boolean } | null {
    const h = this.horde;
    let best: { i: number; t: number; head: boolean } | null = null;
    for (let i = 0; i < h.cap; i++) {
      const st = h.state[i];
      if (st === ZState.Free || st === ZState.Dead) continue;
      const kind = ZOMBIE_STATS[h.kind[i]!]!.id;
      const s = SCALE[kind] ?? 1;
      // Into the zombie's frame (feet at 0, facing −Z), unscaled.
      const c = Math.cos(-h.yaw[i]!), sn = Math.sin(-h.yaw[i]!);
      const rx = o.x - h.x[i]!, ry = o.y - h.y[i]!, rz = o.z - h.z[i]!;
      const lx = (rx * c + rz * sn) / s, ly = ry / s, lz = (-rx * sn + rz * c) / s;
      const dx = d.x * c + d.z * sn, dy = d.y, dz = -d.x * sn + d.z * c;
      if (Math.hypot(lx, lz) - 4 > maxT / s) continue; // far away: skip the box math
      const p = pad / s;
      const [head, body] = BOXES[kind] ?? BOXES.default!;
      const th = rayBox(lx, ly, lz, dx, dy, dz, head, p);
      const tb = rayBox(lx, ly, lz, dx, dy, dz, body, p);
      const tl = th !== null && (tb === null || th <= tb) ? th : tb;
      if (tl === null) continue;
      const tw = tl * s;
      if (tw < maxT && (!best || tw < best.t)) best = { i, t: tw, head: tl === th };
    }
    return best;
  }

  /** Damage a zombie. Returns true if it died. `fromYaw` = the shooter's yaw (which way it falls). */
  damage(i: number, amount: number, head: boolean, fromYaw: number, at: Vec3): boolean {
    const h = this.horde;
    if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead) return false;
    h.hp[i]! -= amount;
    this.host.broadcast('zev', [10, i, round(at.x), round(at.y), round(at.z), head ? 1 : 0]);
    if (h.hp[i]! > 0) return false;
    h.kill(i);
    this.deadT[i] = 0;
    this.kills++;
    const dir = Math.cos(h.yaw[i]! - fromYaw) > 0 ? 1 : -1;
    this.host.broadcast('zev', [9, i, head ? 1 : 0, dir]);
    return true;
  }

  /** Frag / fire: every zombie within `r` of the point takes damage falling off to 0 at the edge. */
  blast(x: number, y: number, z: number, r: number, dmg: number, fromYaw: number) {
    const h = this.horde;
    for (let i = 0; i < h.cap; i++) {
      if (h.state[i] === ZState.Free || h.state[i] === ZState.Dead) continue;
      const d = Math.hypot(h.x[i]! - x, (h.y[i]! - y) * 0.7, h.z[i]! - z);
      if (d < r) this.damage(i, dmg * (1 - d / r), false, fromYaw, { x: h.x[i]!, y: h.y[i]! + 1, z: h.z[i]! });
    }
  }

  /** The snapshot (20 Hz). */
  snapshot(tick: number): number[] {
    const h = this.horde;
    const out: number[] = [tick];
    for (let i = 0; i < h.cap; i++) {
      const st = h.state[i]!;
      if (st === ZState.Free) continue;
      out.push(i, h.kind[i]!, this.seeds[i]!, Math.round(h.x[i]! * 100), Math.round(h.y[i]! * 100), Math.round(h.z[i]! * 100), Math.round(h.yaw[i]! * 1000), st, Math.round(h.speed[i]! * 10));
    }
    return out;
  }
}

type Box = [[number, number, number], [number, number, number]];
/** [head, body] boxes in the zombie's local frame (unscaled). */
const BOXES: Record<string, [Box, Box]> = {
  default: [[[-0.25, 1.32, -0.5], [0.25, 1.8, 0.05]], [[-0.32, 0, -0.35], [0.32, 1.35, 0.3]]],
  crawler: [[[-0.25, 0.1, -1.75], [0.25, 0.6, -1.2]], [[-0.35, 0, -1.25], [0.35, 0.5, 0.5]]],
  major: [[[-0.36, 2.3, -1.35], [0.36, 3.0, -0.5]], [[-1.0, 0, -0.7], [1.0, 3.2, 0.65]]],
};

function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, b: Box, pad: number): number | null {
  let t0 = 0, t1 = 1e9;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  for (let k = 0; k < 3; k++) {
    const mn = b[0][k]! - pad, mx = b[1][k]! + pad;
    if (Math.abs(d[k]!) < 1e-9) {
      if (o[k]! < mn || o[k]! > mx) return null;
      continue;
    }
    let a = (mn - o[k]!) / d[k]!, c = (mx - o[k]!) / d[k]!;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return null;
  }
  return t0;
}

const round = (v: number) => Math.round(v * 100) / 100;
