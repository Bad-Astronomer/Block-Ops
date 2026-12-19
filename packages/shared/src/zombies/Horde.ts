import { FlowField } from '../nav/FlowField.ts';
import { NAV_DROP, NAV_JUMP, NAV_WALK, type NavGrid } from '../nav/NavGrid.ts';

/**
 * The horde simulation (TRD-006 §4.3, ADR-0009): every zombie of a room, shared by the server (authority, Z1) and the
 * client's Zombie Lab. Built for numbers:
 *
 * - **Struct of arrays.** All state lives in typed arrays indexed by slot; the per-tick loop allocates nothing.
 * - **One flow field for everyone** (FlowField.ts): an incremental Dijkstra from the players, a budget of nodes per tick.
 *   A zombie never searches a path; it looks up its next node.
 * - **Grid-walking.** Zombies move freely in x/z but only onto nav nodes linked to the one they stand on, so they can't
 *   walk through walls, fall off a ledge by accident, or get stuck on a step. Ledges are taken on purpose: they
 *   **climb** at jump edges and **drop** at drop edges, exactly where the field says to.
 * - **Direct charge.** On the same level and in sight (a cheap ray, checked a few times a second per zombie), they run
 *   straight at you instead of following the grid.
 * - **Crowding.** A spatial hash (1 m cells) pushes neighbours apart, so a horde spreads round you instead of stacking.
 *
 * Rendering / networking read the arrays (position, yaw, state, speed) and the event queue (swipes, hits, lunges).
 */

export const enum ZState {
  Free = 0,
  Rise = 1,
  Chase = 2,
  Attack = 3,
  Coil = 4,
  Air = 5,
  Climb = 6,
  Dead = 7,
  /** Brute: running flat out in a straight line (after a wind-up in Coil). */
  Charge = 8,
  /** Sapper: digging in (timer > 0), then moving underground (hidden, can't be hit) to come up next to someone. */
  Burrow = 9,
}

export const enum ZEvent {
  Swipe = 1,
  /** The swipe landed: `arg` = target index. */
  Hit = 2,
  Lunge = 3,
  Landed = 4,
  /** Tearing a plank off a boarded breach: `arg` = breach index. */
  Tear = 5,
  /** A Brute winds up to charge (`arg` = target). */
  Charge = 6,
  /** The charge hit someone (`arg` = target). */
  Ram = 7,
  /** A Sapper digs in. */
  Burrow = 8,
  /** …and comes up out of the ground. */
  Emerge = 9,
}

export interface ZombieKindStats {
  id: string;
  /** Ground speed range (m/s); each zombie rolls its own. */
  speed: [number, number];
  /** Melee reach (m) and the wind-up before the hit lands (s), cooldown after (s). */
  reach: number;
  wind: number;
  cooldown: number;
  /** Turn rate (rad/s). */
  turn: number;
  /** Personal space radius (m). */
  radius: number;
  /** Leaps at you from 2.8–6 m. */
  lunge?: boolean;
  /** Brute (ZOMBIES.md): charges in a straight line from 5–14 m; sidestep it. */
  charge?: boolean;
  /** Sapper (ZOMBIES.md): digs in and comes up next to a player. */
  burrow?: boolean;
  /** Seconds to climb a jump edge (1 m ledge). */
  climb: number;
  hp: number;
}

/** Kinds in index order (the network will send the index). Speeds are TRD-006 §6 starting points. */
export const ZOMBIE_STATS: ZombieKindStats[] = [
  { id: 'shambler', speed: [1.1, 1.8], reach: 1.5, wind: 0.33, cooldown: 0.9, turn: 3.2, radius: 0.38, climb: 0.7, hp: 45 },
  { id: 'sprinter', speed: [6.2, 7.4], reach: 1.5, wind: 0.28, cooldown: 0.8, turn: 7, radius: 0.36, climb: 0.45, hp: 35 },
  { id: 'lunger', speed: [2.8, 3.6], reach: 1.5, wind: 0.3, cooldown: 0.9, turn: 6, radius: 0.36, lunge: true, climb: 0.5, hp: 40 },
  { id: 'crawler', speed: [1.3, 1.8], reach: 1.3, wind: 0.35, cooldown: 1, turn: 2.6, radius: 0.36, climb: 0.9, hp: 30 },
  { id: 'gasser', speed: [1.3, 1.8], reach: 1.5, wind: 0.4, cooldown: 1.1, turn: 2.8, radius: 0.48, climb: 0.8, hp: 50 },
  { id: 'brute', speed: [1.9, 2.3], reach: 2.1, wind: 0.45, cooldown: 1.5, turn: 2.2, radius: 0.6, charge: true, climb: 0.9, hp: 450 },
  { id: 'sapper', speed: [2.4, 2.9], reach: 1.5, wind: 0.33, cooldown: 0.9, turn: 4, radius: 0.38, burrow: true, climb: 0.5, hp: 45 },
  { id: 'major', speed: [1.3, 1.3], reach: 4.2, wind: 0.9, cooldown: 3.2, turn: 1.6, radius: 1.3, climb: 1.2, hp: 2600 },
];
export const zombieKindIndex = (id: string) => ZOMBIE_STATS.findIndex((k) => k.id === id);

export interface HordeTarget {
  x: number;
  y: number;
  z: number;
  alive: boolean;
  /** Only for the zombies sent at it (`focus`): not in the flow field, nobody's nearest (a machine gun's nest). */
  focusOnly?: boolean;
}

/** Line of sight between two points (map only). Supplied by the host (Rapier ray); optional. */
export type LosFn = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean;

export const HORDE_GRAVITY = 22;
/**
 * Committed to a barricade (owner, 2026-12-19: opening a door or getting on and off a gun turned the whole crowd round,
 * back and forth): once a zombie's way goes through a barricade within `r` m of it, it sees that one through (tears
 * it, drops in) even if a shorter way opens up, unless it can walk straight at someone, or after `max` s.
 */
const COMMIT = { r: 10, max: 25 } as const;
/**
 * Doors (exit gates, owner 2026-12-19: opening and shutting one swung the whole horde round, back and forth): never part
 * of the shared flow field, open or shut. An open one is only a way in for the dead within `r` m of it, and only if
 * it's their shortest way to whoever they're after (their own path through it, `nodePath`).
 */
const DOOR = { r: 8 } as const;
const GRAVITY = HORDE_GRAVITY;
const RISE_TIME = 1.6;
const COIL_TIME = 0.38;
/**
 * Brute charge (owner, ZOMBIES.md: "charges in a straight line; sidestep the charge, then shoot its back"): a roaring
 * wind-up (s), then flat out (m/s) for up to CHARGE_TIME s along the line it locked at the end of the wind-up. Hitting a
 * wall stops it (stunned for CHARGE_STUN s: the moment to shoot its back). Every [min, max] s at most.
 */
export const BRUTE_CHARGE = { wind: 0.8, speed: 8.5, time: 1.6, stun: 1.4, range: [5, 14], every: [7, 10] } as const;
/**
 * Sapper (ZOMBIES.md: "digs underground and comes up next to a player"): digs in for `dig` s when 9–45 m from someone,
 * moves underground at `speed` m/s (hidden, can't be shot) and comes up `near` m from them, at most every [min, max] s.
 */
export const SAPPER_BURROW = { dig: 1.1, speed: 7, near: 2.4, maxTime: 7, range: [9, 45], every: [12, 17] } as const;
/** Nodes expanded per tick by the flow-field build (≈ 0.3–0.6 ms). */
const FLOW_BUDGET = 5000;
/** Rebuild the field at least this often (s), and sooner when a player moves to another node. */
const FLOW_EVERY = 0.35;
/** How far ahead along the field a zombie aims (nodes of 0.5 m). */
const LOOKAHEAD = 4;
const HASH_CELL = 1;
/** Ledges up to this high (m) are taken in stride (crater rims, kerbs); only real ledges get the clamber / drop. */
const HOP = 0.75;
/** Walkable nodes within this distance of a player seed the flow field (m). */
const SEED_R = 3;
/** Extra route cost (m) through a boarded breach: the horde prefers an open one if it's not far out of the way. */
const BOARDED_COST = 8;
/** The seed flood starts from nodes this close to a player (m); less than a gate's thickness plus a step back. */
const START_R = 0.9;
/** Zombies claw at a player up to this far above them (no perching on walls and crates out of reach). */
const REACH_UP = 2.4;
const EVENTS = 512;

export class Horde {
  readonly cap: number;
  // ---- per-zombie state (struct of arrays)
  readonly kind: Uint8Array;
  readonly state: Uint8Array;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly yaw: Float32Array;
  /** Horizontal speed over the last tick (animation). */
  readonly speed: Float32Array;
  readonly hp: Float32Array;
  readonly node: Int32Array;
  private vx: Float32Array;
  /** A drop's landing node (−1 = free flight: a lunge). */
  private dropTo: Int32Array;
  private vy: Float32Array;
  private vz: Float32Array;
  private baseSpeed: Float32Array;
  private timer: Float32Array;
  private cool: Float32Array;
  private lungeCd: Float32Array;
  /** Its attacks' cooldown, times this (pace(): the Major's second phase). */
  private coolMul: Float32Array;
  private target: Int8Array;
  private sight: Uint8Array;
  private sightT: Float32Array;
  /** Climb: start / end points. */
  private cx: Float32Array;
  private cy: Float32Array;
  private cz: Float32Array;
  private ex: Float32Array;
  private ey: Float32Array;
  private ez: Float32Array;
  private stuckT: Float32Array;
  private lastX: Float32Array;
  private lastZ: Float32Array;
  private jx: Float32Array;
  private jz: Float32Array;
  private jitterT: Float32Array;

  // ---- events (ring)
  readonly evType = new Uint8Array(EVENTS);
  readonly evId = new Int32Array(EVENTS);
  readonly evArg = new Int32Array(EVENTS);
  evCount = 0;

  readonly flow: FlowField;
  targets: HordeTarget[] = [];
  private goals: Int32Array;
  private lastGoals: Int32Array;
  private flowT = 0;
  private free: number[] = [];
  // spatial hash
  private hx0: number;
  private hz0: number;
  private hnx: number;
  private hnz: number;
  private head: Int32Array;
  private nextInCell: Int32Array;
  private seed = 12345;
  /** Last step's cost (ms) and the flow build's progress, for the dev overlay. */
  stepMs = 0;
  /** Current wave (1-based): sets zombie speeds (`waveSpeed`). The lab leaves it at 1. */
  wave = 1;
  alive = 0;

  constructor(readonly nav: NavGrid, cap = 256, readonly los: LosFn | null = null) {
    this.cap = cap;
    const f32 = () => new Float32Array(cap);
    this.kind = new Uint8Array(cap);
    this.state = new Uint8Array(cap);
    this.x = f32(); this.y = f32(); this.z = f32(); this.yaw = f32(); this.speed = f32(); this.hp = f32();
    this.node = new Int32Array(cap).fill(-1);
    this.vx = f32(); this.vy = f32(); this.vz = f32();
    this.dropTo = new Int32Array(cap).fill(-1);
    this.baseSpeed = f32(); this.timer = f32(); this.cool = f32(); this.lungeCd = f32(); this.coolMul = f32();
    this.target = new Int8Array(cap);
    this.sight = new Uint8Array(cap);
    this.sightT = f32();
    this.cx = f32(); this.cy = f32(); this.cz = f32(); this.ex = f32(); this.ey = f32(); this.ez = f32();
    this.stuckT = f32(); this.lastX = f32(); this.lastZ = f32(); this.jx = f32(); this.jz = f32(); this.jitterT = f32();
    this.hold = new Uint8Array(cap);
    this.focus = new Int16Array(cap).fill(-1);
    this.lurch = new Uint8Array(cap);
    this.commitA = new Int32Array(cap).fill(-1);
    this.commitM = new Int32Array(cap);
    this.commitB = new Int16Array(cap);
    this.commitT = new Float32Array(cap);
    for (let i = cap - 1; i >= 0; i--) this.free.push(i);
    this.flow = new FlowField(nav);
    this.goals = new Int32Array(8).fill(-1);
    this.lastGoals = new Int32Array(8).fill(-2);
    this.hx0 = nav.x0;
    this.hz0 = nav.z0;
    this.hnx = Math.ceil((nav.nx * 0.5) / HASH_CELL) + 1;
    this.hnz = Math.ceil((nav.nz * 0.5) / HASH_CELL) + 1;
    this.head = new Int32Array(this.hnx * this.hnz);
    this.nextInCell = new Int32Array(cap);
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /**
   * Holding its ground (owner, 2026-12-17: the barrage's dead climb out, then stand there twitching until the shells
   * come): after rising it doesn't walk, only turns to face the nearest of you.
   */
  readonly hold: Uint8Array;
  /**
   * Who zombie i goes for: an index into `targets` set by the host each tick (the Major's threat table), or −1 for the
   * nearest (everyone else). Out of sight it walks a path of its own to them (focusPath), not the shared flow field.
   */
  readonly focus: Int16Array;
  /** No way to anyone: walk straight at them anyway (the barrage's decoys; set by the host), not stand and sway. */
  readonly lurch: Uint8Array;
  private focusPaths = new Map<number, { nodes: number[]; t: number; goal: number }>();
  /** The barricade a zombie's committed to (COMMIT): the lip node, the node it drops to, the breach; −1: none. */
  private commitA: Int32Array;
  private commitM: Int32Array;
  private commitB: Int16Array;
  private commitT: Float32Array;
  private breachPts: readonly { x: number; z: number }[] = [];
  /** The doors (setDoor): where each is, and whether it's open; their nodes. */
  private doors = new Map<string, { x: number; z: number; open: boolean }>();
  private doorNode: Uint8Array | null = null;

  /** Zombie i moves `speedMul` times as fast and attacks again `coolMul` times as soon (the Major's second phase). */
  pace(i: number, speedMul: number, coolMul: number) {
    this.baseSpeed[i]! *= speedMul;
    this.coolMul[i] = coolMul;
  }

  /** Throw zombie i through the air (a scripted leap: the Major's lunge); it lands as a Lunger does (ZEvent.Landed). */
  leap(i: number, vx: number, vy: number, vz: number) {
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.dropTo[i] = -1;
    this.state[i] = ZState.Air;
  }

  /** Hold zombie i where it is for `secs` (as if climbing out: it only turns to face someone): the Major's entrance. */
  stand(i: number, secs: number) {
    this.state[i] = ZState.Rise;
    this.timer[i] = secs;
  }

  /** Add a zombie standing at (x, y, z) (snapped to the grid). Returns its slot, or −1 (full / no floor there). */
  spawn(kindIdx: number, x: number, y: number, z: number, rise = true, hold = false): number {
    const k = this.nav.nearest(x, y, z);
    if (k < 0 || !this.free.length) return -1;
    const i = this.free.pop()!;
    const st = ZOMBIE_STATS[kindIdx]!;
    this.kind[i] = kindIdx;
    this.state[i] = rise ? ZState.Rise : ZState.Chase;
    this.timer[i] = rise ? RISE_TIME : 0;
    this.hold[i] = hold ? 1 : 0;
    this.focus[i] = -1;
    this.lurch[i] = 0;
    this.focusPaths.delete(i);
    this.commitA[i] = -1;
    this.x[i] = this.nav.px[k]!; this.y[i] = this.nav.py[k]!; this.z[i] = this.nav.pz[k]!;
    this.node[i] = k;
    this.hp[i] = st.hp;
    this.baseSpeed[i] = st.speed[0] + (st.speed[1] - st.speed[0]) * this.rnd();
    this.cool[i] = 0.5;
    this.coolMul[i] = 1;
    this.lungeCd[i] = 1 + this.rnd() * 2;
    this.speed[i] = 0;
    this.sightT[i] = this.rnd() * 0.25;
    this.stuckT[i] = 0;
    this.lastX[i] = this.x[i]!;
    this.lastZ[i] = this.z[i]!;
    this.jitterT[i] = 0;
    this.alive++;
    return i;
  }

  /** Mark dead (stays in its slot for the death animation until `remove`). */
  kill(i: number) {
    if (this.state[i] === ZState.Free || this.state[i] === ZState.Dead) return;
    this.state[i] = ZState.Dead;
    this.alive--;
  }

  /** Free a slot. */
  remove(i: number) {
    if (this.state[i] === ZState.Free) return;
    if (this.state[i] !== ZState.Dead) this.alive--;
    this.state[i] = ZState.Free;
    this.node[i] = -1;
    this.free.push(i);
  }

  private emit(type: ZEvent, id: number, arg = 0) {
    if (this.evCount >= EVENTS) return;
    this.evType[this.evCount] = type;
    this.evId[this.evCount] = id;
    this.evArg[this.evCount] = arg;
    this.evCount++;
  }

  /** Advance the horde by dt (call at the sim rate). Clears and refills the event queue. */
  step(dt: number) {
    const t0 = performance.now();
    this.evCount = 0;
    this.updateFlow(dt);
    this.rebuildHash();
    for (let i = 0; i < this.cap; i++) {
      const s = this.state[i]!;
      if (s === ZState.Free || s === ZState.Dead) continue;
      this.tickOne(i, dt);
    }
    this.stepMs = performance.now() - t0;
  }

  // ---- flow field --------------------------------------------------------------------------------------------------

  private seedNode = new Int32Array(4096);
  private seedCost = new Float32Array(4096);
  private seedQ = new Int32Array(4096);
  private seedStamp: Uint32Array | null = null;
  private seedGen = 0;

  /**
   * Seed the field from every walkable node within SEED_R of each player, starting at its distance to them. A player
   * standing somewhere the grid can't reach (a wall top, a crate, a chimney) still pulls the horde to the closest ground
   * below — the field is never empty because of where someone stands.
   */
  private updateFlow(dt: number) {
    const nav = this.nav;
    let changed = false;
    let n = 0;
    for (let g = 0; g < this.goals.length; g++) {
      const tg = this.targets[g];
      let bestK = -1, bestC = Infinity;
      if (tg && tg.alive && !tg.focusOnly) {
        // Pass 1: walkable nodes on their own level. Pass 2 (only if they're perched somewhere unwalkable — a wall top,
        // a chimney, a crate): the ground anywhere below within reach, so the horde gathers underneath and claws up.
        // Never both: a player on open ground must not pull zombies into a tunnel or trench beneath them.
        const main = nav.roam.length ? nav.comp[nav.roam[0]!]! : -1;
        // Pass 0 walks outward along the grid from where they stand (never through a closed gate or a wall), so only
        // places you can actually walk to them from count as next to them. It starts from the nodes right under them
        // (within START_R: they may be standing on a sandbag edge between nodes), too close to reach across a gate. Only
        // if there are none that close (a plank, a parapet) does it start from anything on their level within SEED_R.
        const stamp = (this.seedStamp ??= new Uint32Array(nav.count));
        const gen = ++this.seedGen;
        let qh = 0, qt = 0;
        for (let sr = START_R; qt === 0 && sr <= SEED_R; sr += SEED_R - START_R) {
          const R = Math.ceil(sr / 0.5);
          const cx = nav.cellX(tg.x), cz = nav.cellZ(tg.z);
          for (let iz = cz - R; iz <= cz + R; iz++) for (let ix = cx - R; ix <= cx + R; ix++) {
            if (ix < 0 || iz < 0 || ix >= nav.nx || iz >= nav.nz) continue;
            const col = iz * nav.nx + ix;
            for (let k = nav.colStart[col]!, e = k + nav.colCount[col]!; k < e; k++) {
              const dy = nav.py[k]! - tg.y;
              if (dy > 0.6 || dy < -0.6 || nav.comp[k] !== main || this.blockedNodes?.[k]) continue;
              if (Math.hypot(nav.px[k]! - tg.x, nav.pz[k]! - tg.z) > sr || qt >= this.seedQ.length) continue;
              stamp[k] = gen;
              this.seedQ[qt++] = k;
            }
          }
        }
        {
          while (qh < qt) {
            const k = this.seedQ[qh++]!;
            const dh = Math.hypot(nav.px[k]! - tg.x, nav.pz[k]! - tg.z);
            const c = dh + Math.max(0, tg.y - nav.py[k]! - 0.6);
            if (n < this.seedNode.length) { this.seedNode[n] = k; this.seedCost[n] = c; n++; }
            if (c < bestC) { bestC = c; bestK = k; }
            for (let e = nav.edgeStart[k]!; e < nav.edgeStart[k + 1]!; e++) {
              const m = nav.edgeTo[e]!;
              if (stamp[m] === gen || this.blockedNodes?.[m] || qt >= this.seedQ.length) continue;
              const dy = nav.py[m]! - tg.y;
              if (dy > 0.6 || dy < -0.6 || Math.hypot(nav.px[m]! - tg.x, nav.pz[m]! - tg.z) > SEED_R) continue;
              stamp[m] = gen;
              this.seedQ[qt++] = m;
            }
          }
        }
        for (let pass = 1; pass < 2 && bestK < 0; pass++) {
          const n0 = n;
          const rad = pass ? SEED_R + 1.5 : SEED_R;
          const R = Math.ceil(rad / 0.5);
          const cx = nav.cellX(tg.x), cz = nav.cellZ(tg.z);
          for (let iz = cz - R; iz <= cz + R; iz++) for (let ix = cx - R; ix <= cx + R; ix++) {
            if (ix < 0 || iz < 0 || ix >= nav.nx || iz >= nav.nz) continue;
            const col = iz * nav.nx + ix;
            for (let k = nav.colStart[col]!, e = k + nav.colCount[col]!; k < e; k++) {
              const dy = nav.py[k]! - tg.y;
              if (dy > 0.6 || (pass === 0 ? dy < -0.6 : dy < -8)) continue;
              if (pass === 1 && nav.comp[k] !== main) continue;
              const dh = Math.hypot(nav.px[k]! - tg.x, nav.pz[k]! - tg.z);
              if (dh > rad) continue;
              const c = dh + Math.max(0, -dy - 0.6);
              if (n < this.seedNode.length) { this.seedNode[n] = k; this.seedCost[n] = c; n++; }
              if (c < bestC && (pass === 1 || nav.comp[k] === main)) { bestC = c; bestK = k; }
            }
          }
          // Their level is an island nothing walks to (a wall top): drop those seeds and try the ground below.
          if (bestK < 0) n = n0;
        }
        if (bestK < 0) {
          // Nothing walkable anywhere near: the nearest node at all.
          bestK = nav.nearest(tg.x, tg.y, tg.z);
          if (bestK >= 0 && n < this.seedNode.length) { this.seedNode[n] = bestK; this.seedCost[n] = 0; n++; }
        }
      }
      this.goals[g] = bestK;
      if (bestK !== this.lastGoals[g]) changed = true;
    }
    this.flowT -= dt;
    if (!this.flow.busy && (changed || this.flowT <= 0)) {
      this.lastGoals.set(this.goals);
      this.flow.begin(this.seedNode, this.seedCost, n);
      this.flowT = FLOW_EVERY;
    }
    this.flow.step(FLOW_BUDGET);
  }

  // ---- crowding ----------------------------------------------------------------------------------------------------

  private cellOf(x: number, z: number): number {
    const cx = Math.max(0, Math.min(this.hnx - 1, Math.floor((x - this.hx0) / HASH_CELL)));
    const cz = Math.max(0, Math.min(this.hnz - 1, Math.floor((z - this.hz0) / HASH_CELL)));
    return cz * this.hnx + cx;
  }

  private rebuildHash() {
    this.head.fill(-1);
    for (let i = 0; i < this.cap; i++) {
      const s = this.state[i]!;
      if (s === ZState.Free || s === ZState.Dead) continue;
      const c = this.cellOf(this.x[i]!, this.z[i]!);
      this.nextInCell[i] = this.head[c]!;
      this.head[c] = i;
    }
  }

  /** Push-apart vector from neighbours (into sepX / sepZ). */
  private sepX = 0;
  private sepZ = 0;
  private separation(i: number) {
    this.sepX = this.sepZ = 0;
    const x = this.x[i]!, z = this.z[i]!, y = this.y[i]!;
    const r = ZOMBIE_STATS[this.kind[i]!]!.radius;
    const cx = Math.floor((x - this.hx0) / HASH_CELL), cz = Math.floor((z - this.hz0) / HASH_CELL);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const gx = cx + dx, gz = cz + dz;
      if (gx < 0 || gz < 0 || gx >= this.hnx || gz >= this.hnz) continue;
      for (let j = this.head[gz * this.hnx + gx]!; j >= 0; j = this.nextInCell[j]!) {
        if (j === i || Math.abs(this.y[j]! - y) > 1.2) continue;
        const ox = x - this.x[j]!, oz = z - this.z[j]!;
        const d2 = ox * ox + oz * oz;
        const min = r + ZOMBIE_STATS[this.kind[j]!]!.radius;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.01;
        const push = (min - d) / min;
        this.sepX += (ox / d) * push;
        this.sepZ += (oz / d) * push;
      }
    }
  }

  // ---- one zombie --------------------------------------------------------------------------------------------------

  private nearestTarget(i: number): number {
    let best = -1, bestD = Infinity;
    for (let t = 0; t < this.targets.length; t++) {
      const tg = this.targets[t]!;
      if (!tg.alive || tg.focusOnly) continue;
      const d = Math.hypot(tg.x - this.x[i]!, (tg.y - this.y[i]!) * 2, tg.z - this.z[i]!);
      if (d < bestD) { bestD = d; best = t; }
    }
    return best;
  }

  private tickOne(i: number, dt: number) {
    const st = ZOMBIE_STATS[this.kind[i]!]!;
    const nav = this.nav;
    const px = this.x[i]!, pz = this.z[i]!;
    this.cool[i]! -= dt;
    this.lungeCd[i]! -= dt;
    this.timer[i]! -= dt;
    const f = this.focus[i]!;
    const t = f >= 0 && this.targets[f]?.alive ? f : this.nearestTarget(i);
    this.target[i] = t;
    const tg = t >= 0 ? this.targets[t]! : null;

    switch (this.state[i]) {
      case ZState.Rise:
        if (this.timer[i]! <= 0) this.state[i] = ZState.Chase;
        this.speed[i] = 0;
        if (tg) this.face(i, tg.x - px, tg.z - pz, st.turn * 0.5, dt);
        return;
      case ZState.Attack:
        if (tg) this.face(i, tg.x - px, tg.z - pz, st.turn, dt);
        this.speed[i] = 0;
        if (this.timer[i]! <= 0) {
          if (tg && Math.hypot(tg.x - px, tg.z - pz) < st.reach + 0.5 && tg.y - this.y[i]! > -1.6 && tg.y - this.y[i]! < REACH_UP + 0.3) this.emit(ZEvent.Hit, i, t);
          this.state[i] = ZState.Chase;
          this.cool[i] = st.cooldown * this.coolMul[i]!;
        }
        return;
      case ZState.Coil:
        this.speed[i] = 0;
        if (tg) this.face(i, tg.x - px, tg.z - pz, st.charge ? st.turn * 1.5 : st.turn, dt);
        if (this.timer[i]! <= 0 && st.charge) {
          // Locked in: run the way it's facing now.
          this.state[i] = ZState.Charge;
          this.timer[i] = BRUTE_CHARGE.time;
          return;
        }
        if (this.timer[i]! <= 0) {
          // Leap: low and fast, straight at where they are.
          const yaw = this.yaw[i]!;
          this.vx[i] = -Math.sin(yaw) * 9.5;
          this.vz[i] = -Math.cos(yaw) * 9.5;
          this.vy[i] = 4.6;
          this.dropTo[i] = -1;
          this.state[i] = ZState.Air;
        }
        return;
      case ZState.Air:
        this.tickAir(i, dt, st);
        return;
      case ZState.Charge:
        this.tickCharge(i, dt, st);
        return;
      case ZState.Burrow:
        this.tickBurrow(i, dt, tg);
        return;
      case ZState.Climb: {
        // Clamber up a ledge: across, with the height eased in front-loaded.
        const k = 1 - Math.max(0, this.timer[i]!) / st.climb;
        const e = k < 0.6 ? (k / 0.6) * (k / 0.6) * (3 - 2 * (k / 0.6)) : 1;
        const h = Math.min(1, k * 1.25);
        this.x[i] = this.cx[i]! + (this.ex[i]! - this.cx[i]!) * h;
        this.z[i] = this.cz[i]! + (this.ez[i]! - this.cz[i]!) * h;
        this.y[i] = this.cy[i]! + (this.ey[i]! - this.cy[i]!) * e;
        this.speed[i] = 0.8;
        if (this.timer[i]! <= 0) {
          this.state[i] = ZState.Chase;
          this.node[i] = nav.nodeAt(this.x[i]!, this.z[i]!, this.y[i]!, 0.5, 0.5);
          if (this.node[i]! < 0) this.node[i] = nav.nearest(this.x[i]!, this.y[i]!, this.z[i]!);
        }
        return;
      }
    }

    // ---- Chase
    if (!tg || this.hold[i]) {
      this.speed[i] = 0;
      if (tg) this.face(i, tg.x - px, tg.z - pz, st.turn * 0.4, dt);
      return;
    }
    const dxT = tg.x - px, dzT = tg.z - pz;
    const dT = Math.hypot(dxT, dzT);
    const dyT = tg.y - this.y[i]!;
    // Melee.
    if (dT < st.reach && dyT > -1.3 && dyT < REACH_UP && (!this.los || this.los(px, this.y[i]! + 1.2, pz, tg.x, tg.y + 1.2, tg.z))) {
      this.face(i, dxT, dzT, st.turn, dt);
      if (this.cool[i]! <= 0) {
        this.state[i] = ZState.Attack;
        this.timer[i] = st.wind;
        this.emit(ZEvent.Swipe, i, t);
      }
      this.speed[i] = 0;
      return;
    }
    // Sight check a few times a second (staggered by the random start).
    this.sightT[i]! -= dt;
    if (this.sightT[i]! <= 0) {
      this.sightT[i] = 0.25;
      // Charge straight only if the straight line is really walkable: seeing you across a trench isn't enough.
      // (1) the field's walking distance isn't a detour, (2) floor all along the line, (3) nothing in the way.
      const cur0 = this.node[i]!;
      const walk = cur0 >= 0 ? this.flow.dist[cur0]! : Infinity;
      this.sight[i] =
        dT < 14 && Math.abs(dyT) < 0.7 && walk < dT * 1.35 + 1.5 && this.walkable(px, this.y[i]!, pz, tg.x, tg.z) &&
        (!this.los || this.los(px, this.y[i]! + 1.2, pz, tg.x, tg.y + 1.2, tg.z)) ? 1 : 0;
    }
    // Brute: charge from mid range when in sight and roughly lined up (it turns the rest of the way while winding up).
    if (st.charge && this.sight[i] && dT > BRUTE_CHARGE.range[0] && dT < BRUTE_CHARGE.range[1] && this.lungeCd[i]! <= 0) {
      const want = Math.atan2(-dxT, -dzT);
      if (Math.abs(wrap(want - this.yaw[i]!)) < 0.7) {
        this.state[i] = ZState.Coil;
        this.timer[i] = BRUTE_CHARGE.wind;
        this.lungeCd[i] = BRUTE_CHARGE.every[0] + this.rnd() * (BRUTE_CHARGE.every[1] - BRUTE_CHARGE.every[0]);
        this.emit(ZEvent.Charge, i, t);
        this.speed[i] = 0;
        return;
      }
    }
    // Sapper: far from them → dig in.
    if (st.burrow && dT > SAPPER_BURROW.range[0] && dT < SAPPER_BURROW.range[1] && this.lungeCd[i]! <= 0) {
      this.state[i] = ZState.Burrow;
      this.timer[i] = SAPPER_BURROW.dig;
      this.stuckT[i] = 0;
      this.lungeCd[i] = SAPPER_BURROW.every[0] + this.rnd() * (SAPPER_BURROW.every[1] - SAPPER_BURROW.every[0]);
      this.emit(ZEvent.Burrow, i, t);
      this.speed[i] = 0;
      return;
    }
    // Lunge from mid range when in sight and lined up.
    if (st.lunge && this.sight[i] && dT > 2.8 && dT < 6 && this.lungeCd[i]! <= 0) {
      const want = Math.atan2(-dxT, -dzT);
      if (Math.abs(wrap(want - this.yaw[i]!)) < 0.4) {
        this.state[i] = ZState.Coil;
        this.timer[i] = COIL_TIME;
        this.lungeCd[i] = 3.5 + this.rnd() * 2;
        this.emit(ZEvent.Lunge, i, t);
        this.speed[i] = 0;
        return;
      }
    }

    // Where to go: straight at them if in sight on our level, else along the flow field (or, going for someone in
    // particular, a path of its own to them).
    let gx = tg.x, gz = tg.z;
    const cur = this.node[i]!;
    if (!this.sight[i] && cur >= 0) {
      // Committed to a barricade (COMMIT): straight there, whatever the field says now.
      let fp: number[] | null = null;
      if (this.commitA[i]! >= 0) {
        const a = this.commitA[i]!, b = this.commitB[i]!;
        this.commitT[i]! += dt;
        if (this.commitT[i]! > COMMIT.max) this.commitA[i] = -1;
        else if (cur === a) {
          const m = this.commitM[i]!;
          if (this.planks[b]! > 0) this.tear(i, b, m, st, dt, t);
          else { this.commitA[i] = -1; this.startDrop(i, m); }
          return;
        } else {
          fp = this.nodePath(i, cur, a, dt);
          if (!fp) this.commitA[i] = -1;
        }
      }
      if (!fp && f === t && f >= 0) fp = this.focusPath(i, cur, tg, dt);
      // An open door close by (DOOR): its own way in through it, if that's shorter than the field's way.
      if (!fp && this.doors.size && this.nearOpenDoor(px, pz)) {
        const p = this.focusPath(i, cur, tg, dt);
        if (p && p.some((k) => this.doorNode![k]) && p.length * 0.5 < this.flow.dist[cur]!) fp = p;
      }
      const nextOf = fp ? (n: number) => { const k = fp.indexOf(n); return k >= 0 && k + 1 < fp.length ? fp[k + 1]! : -1; } : (n: number) => this.flow.next(n);
      let n = cur;
      let steps = 0;
      for (; steps < LOOKAHEAD; steps++) {
        const m = nextOf(n);
        if (m < 0) break;
        const how = this.flow.how(n, m);
        if (how !== NAV_WALK && Math.abs(nav.py[m]! - nav.py[n]!) > HOP) {
          // A barricade on the way, close by: committed to it (COMMIT).
          if (how === NAV_DROP && this.commitA[i]! < 0 && this.breachOf) {
            const b = this.breachOf[this.flow.edgeIndex(n, m)] ?? -1;
            const bp = b >= 0 ? this.breachPts[b] : undefined;
            if (bp && Math.hypot(bp.x - px, bp.z - pz) < COMMIT.r) {
              this.commitA[i] = n; this.commitM[i] = m; this.commitB[i] = b; this.commitT[i] = 0;
            }
          }
          if (n === cur) {
            // The edge starts here: take the ledge now (a boarded breach: tear at the planks instead).
            if (how === NAV_JUMP) this.startClimb(i, m, st);
            else if (how === NAV_DROP) {
              const b = this.breachOf ? this.breachOf[this.flow.edgeIndex(cur, m)] ?? -1 : -1;
              if (b >= 0 && this.planks[b]! > 0) this.tear(i, b, m, st, dt, t);
              else this.startDrop(i, m);
            }
            return;
          }
          break;
        }
        n = m;
      }
      if (n === cur && steps === 0 && !fp && this.flow.dist[cur] === Infinity && !this.lurch[i]) {
        // No way to them (closed area): stand and sway.
        this.speed[i] = 0;
        return;
      }
      if (this.lurch[i] && this.flow.dist[cur] === Infinity) { gx = tg.x; gz = tg.z; } // (straight at them, as far as the ground goes)
      else { gx = nav.px[n]!; gz = nav.pz[n]!; }
    }
    // Stuck watch: physically barely moved in 1.5 s while chasing → a short random shove. (Not 'the route isn't getting
    // shorter': that is also true while chasing someone sprinting away, and shoving then made zombies lose ground.)
    if ((this.stuckT[i]! += dt) > 1.5) {
      const moved = Math.hypot(px - this.lastX[i]!, pz - this.lastZ[i]!);
      this.lastX[i] = px;
      this.lastZ[i] = pz;
      this.stuckT[i] = 0;
      if (moved < 0.4) {
        const a = this.rnd() * Math.PI * 2;
        this.jx[i] = Math.sin(a);
        this.jz[i] = Math.cos(a);
        this.jitterT[i] = 0.5;
      }
    }

    let mx = gx - px, mz = gz - pz;
    const ml = Math.hypot(mx, mz) || 1;
    mx /= ml; mz /= ml;
    if (this.jitterT[i]! > 0) { this.jitterT[i]! -= dt; mx = this.jx[i]!; mz = this.jz[i]!; }
    this.face(i, mx, mz, st.turn, dt);
    // Move along the facing (zombies lurch where they look), plus a shove from the crowd.
    const fx = -Math.sin(this.yaw[i]!), fz = -Math.cos(this.yaw[i]!);
    const align = Math.max(0, fx * mx + fz * mz);
    const sp = this.speedOf(i) * (0.35 + 0.65 * align);
    this.separation(i);
    const vx = fx * sp + this.sepX * 2.2, vz = fz * sp + this.sepZ * 2.2;
    this.moveOnGrid(i, px + vx * dt, pz + vz * dt);
    this.speed[i] = Math.hypot(this.x[i]! - px, this.z[i]! - pz) / dt;
  }

  /**
   * A path of zombie i's own to `tg` (its focus), recomputed a couple of times a second or when it's left it; null when
   * there's none that avoids shut gates (then the shared flow field it is).
   */
  private focusPath(i: number, cur: number, tg: HordeTarget, dt: number): number[] | null {
    let b = this.nav.nodeAt(tg.x, tg.z, tg.y, 0.6, 1.5);
    if (b < 0) b = this.nav.nearest(tg.x, tg.y, tg.z);
    return this.nodePath(i, cur, b, dt);
  }

  /** A path of zombie i's own from `cur` to node `goal` (cached, recomputed a couple of times a second or off it). */
  private nodePath(i: number, cur: number, goal: number, dt: number): number[] | null {
    let e = this.focusPaths.get(i);
    if (e) e.t -= dt;
    if (!e || e.t <= 0 || e.goal !== goal || (e.nodes.length && !e.nodes.includes(cur))) {
      const nav = this.nav;
      const p = nav.findPath(cur, goal, 20000);
      const ok = !!p && !p.some((k) => this.blockedNodes?.[k]);
      e = { nodes: ok ? p! : [], t: 0.6, goal };
      this.focusPaths.set(i, e);
    }
    return e.nodes.length > 1 ? e.nodes : null;
  }

  /** Floor all the way from (ax, az) to (bx, bz) at about height y, changing by no more than a step between samples. */
  private walkable(ax: number, y: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.ceil(d / 0.4);
    let h = y;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const node = this.nav.nodeAt(ax + (bx - ax) * t, az + (bz - az) * t, h, 0.5, 0.5);
      if (node < 0 || this.blockedNodes?.[node]) return false;
      h = this.nav.py[node]!;
    }
    return true;
  }

  // ---- breaches (owner, round 4): the only places the dead drop into a trench --------------------------------------

  /** Per forward edge: the breach it crosses, or −1. */
  private breachOf: Int16Array | null = null;
  /** Planks left on each breach (0 = open). */
  planks = new Int8Array(0);

  /**
   * Breaches: points on trench lips (within `r` m). Every drop from ground level into a trench closes except those
   * at a breach, so the horde has to come in at the breaches; boarded ones cost more to route through, and a zombie
   * that gets to one tears planks off (ZEvent.Tear) until it's open, then drops in.
   */
  defineBreaches(points: readonly { x: number; z: number }[], planks: number, r = 1.1) {
    const nav = this.nav;
    this.breachOf = new Int16Array(nav.edgeTo.length).fill(-1);
    this.breachPts = points;
    this.planks = new Int8Array(points.length).fill(planks);
    for (let k = 0; k < nav.count; k++) {
      const y = nav.py[k]!;
      if (y < -0.7 || y > 0.7) continue;
      for (let e = nav.edgeStart[k]!; e < nav.edgeStart[k + 1]!; e++) {
        const m = nav.edgeTo[e]!;
        if (nav.py[m]! > y - 1.0) continue; // not a drop into a trench
        const b = points.findIndex((p) => Math.abs(nav.px[k]! - p.x) <= r && Math.abs(nav.pz[k]! - p.z) <= r);
        if (b < 0) this.flow.setEdge(e, true);
        else {
          this.breachOf[e] = b;
          this.flow.setEdge(e, false, planks > 0 ? BOARDED_COST : 0);
        }
      }
    }
    this.flowT = 0;
  }

  /**
   * Nodes a burrowing Sapper may come up at (open to the sky; the server sets it). Null = anywhere. Owner, 2026-12-15:
   * the dead never come up underground (in a tunnel, the bunker, a dugout).
   */
  emergeOk: Uint8Array | null = null;

  /**
   * Every breach shut to the horde for now (the barrage's warning, owner 2026-12-16: the dead left up top can't get in
   * while it comes), or back to normal (boarded ones dearer, open ones free).
   */
  lockBreaches(on: boolean) {
    if (!this.breachOf || this.breachesLocked === on) return;
    this.breachesLocked = on;
    for (let e = 0; e < this.breachOf.length; e++) {
      const b = this.breachOf[e]!;
      if (b >= 0) this.flow.setEdge(e, on, this.planks[b]! > 0 ? BOARDED_COST : 0);
    }
    this.flowT = 0;
  }
  private breachesLocked = false;

  /** A breach's planks changed (torn off, repaired). */
  setPlanks(b: number, n: number) {
    if (!this.breachOf || b < 0 || b >= this.planks.length) return;
    const was = this.planks[b]! > 0;
    this.planks[b] = n;
    if (was === n > 0 || this.breachesLocked) return;
    for (let e = 0; e < this.breachOf.length; e++) if (this.breachOf[e] === b) this.flow.setEdge(e, false, n > 0 ? BOARDED_COST : 0);
    this.flowT = 0;
  }

  /** Nodes no zombie may enter (inside a closed gate), and the same as an infinite cost in the flow field. */
  private blockedNodes: Uint8Array | null = null;

  /**
   * Block or free every nav node inside a box [x0, y0, z0, x1, y1, z1] (a gate closing / opening). The flow field
   * routes round blocked nodes and no zombie steps onto one.
   */
  setBlocked(box: readonly number[], on: boolean) {
    const nav = this.nav;
    this.blockedNodes ??= new Uint8Array(nav.count);
    const [x0, y0, z0, x1, y1, z1] = box as [number, number, number, number, number, number];
    for (let k = 0; k < nav.count; k++) {
      const x = nav.px[k]!, y = nav.py[k]!, z = nav.pz[k]!;
      if (x < x0 - 0.3 || x > x1 + 0.3 || z < z0 - 0.3 || z > z1 + 0.3 || y < y0 - 0.5 || y > y1 + 0.5) continue;
      this.blockedNodes[k] = on ? 1 : 0;
      this.flow.penalty[k] = on ? Infinity : 0;
    }
    this.flowT = 0; // rebuild the field now
  }

  /**
   * A door (an exit gate) in box [x0, y0, z0, x1, y1, z1], open or shut (DOOR): shut, nobody steps on it; open, the dead
   * close by may go through it; either way it's left out of the flow field, so opening and shutting it doesn't turn the
   * horde round.
   */
  setDoor(box: readonly number[], open: boolean) {
    const nav = this.nav;
    this.blockedNodes ??= new Uint8Array(nav.count);
    this.doorNode ??= new Uint8Array(nav.count);
    const [x0, y0, z0, x1, y1, z1] = box as [number, number, number, number, number, number];
    for (let k = 0; k < nav.count; k++) {
      const x = nav.px[k]!, y = nav.py[k]!, z = nav.pz[k]!;
      if (x < x0 - 0.3 || x > x1 + 0.3 || z < z0 - 0.3 || z > z1 + 0.3 || y < y0 - 0.5 || y > y1 + 0.5) continue;
      this.blockedNodes[k] = open ? 0 : 1;
      this.flow.penalty[k] = Infinity;
      this.doorNode[k] = 1;
    }
    this.doors.set(box.join(','), { x: (x0 + x1) / 2, z: (z0 + z1) / 2, open });
    this.flowT = 0;
  }

  /** Zombie i at (x, z): an open door within DOOR.r, so it might take its own way in through it. */
  private nearOpenDoor(x: number, z: number): boolean {
    for (const d of this.doors.values()) if (d.open && Math.hypot(d.x - x, d.z - z) < DOOR.r) return true;
    return false;
  }

  /** This zombie's ground speed at the current wave. */
  speedOf(i: number): number {
    return waveSpeed(ZOMBIE_STATS[this.kind[i]!]!.id, this.baseSpeed[i]!, this.wave);
  }

  private face(i: number, dx: number, dz: number, turn: number, dt: number) {
    if (dx * dx + dz * dz < 1e-6) return;
    const want = Math.atan2(-dx, -dz);
    const d = wrap(want - this.yaw[i]!);
    this.yaw[i] = wrap(this.yaw[i]! + Math.max(-turn * dt, Math.min(turn * dt, d)));
  }

  /**
   * Move to (nx, nz) if that stays on the walkable grid: the node there must be the current node or a neighbour it's
   * linked to by a walking edge (so no passing through thin walls or stepping off ledges). Otherwise slide on one axis.
   */
  private moveOnGrid(i: number, nx: number, nz: number) {
    if (this.tryMove(i, nx, nz)) return;
    if (this.tryMove(i, nx, this.z[i]!)) return;
    this.tryMove(i, this.x[i]!, nz);
  }

  private tryMove(i: number, nx: number, nz: number): boolean {
    const nav = this.nav;
    const cur = this.node[i]!;
    const y = this.y[i]!;
    // Same tolerance as the route uses for taking ledges in stride (HOP): the two must agree or a zombie freezes at a
    // ledge the route says to step up.
    const k = nav.nodeAt(nx, nz, y, HOP, HOP);
    if (k < 0 || this.blockedNodes?.[k]) return false;
    if (k !== cur && cur >= 0) {
      let linked = false;
      for (let e = nav.edgeStart[cur]!; e < nav.edgeStart[cur + 1]!; e++) {
        if (nav.edgeTo[e] === k && (nav.edgeHow[e] === NAV_WALK || Math.abs(nav.py[k]! - nav.py[cur]!) <= HOP)) { linked = true; break; }
      }
      if (!linked) return false;
    }
    this.x[i] = nx;
    this.z[i] = nz;
    this.node[i] = k;
    this.y[i] = y + (nav.py[k]! - y) * 0.35; // steps and slopes eased in
    return true;
  }

  /** At a boarded breach: face in, and rip a plank off every so often. */
  private tear(i: number, b: number, m: number, st: ZombieKindStats, dt: number, t: number) {
    const nav = this.nav;
    this.face(i, nav.px[m]! - this.x[i]!, nav.pz[m]! - this.z[i]!, st.turn, dt);
    this.speed[i] = 0;
    if (this.cool[i]! > 0) return;
    this.cool[i] = st.cooldown * 1.6;
    this.emit(ZEvent.Swipe, i, t);
    this.emit(ZEvent.Tear, i, b);
  }

  private startClimb(i: number, m: number, st: ZombieKindStats) {
    const nav = this.nav;
    this.state[i] = ZState.Climb;
    this.timer[i] = st.climb;
    this.cx[i] = this.x[i]!; this.cy[i] = this.y[i]!; this.cz[i] = this.z[i]!;
    this.ex[i] = nav.px[m]!; this.ey[i] = nav.py[m]!; this.ez[i] = nav.pz[m]!;
    this.face(i, nav.px[m]! - this.x[i]!, nav.pz[m]! - this.z[i]!, 99, 1);
  }

  private startDrop(i: number, m: number) {
    const nav = this.nav;
    this.commitA[i] = -1; // (in: whatever barricade it was set on, it's through)
    const dx = nav.px[m]! - this.x[i]!, dz = nav.pz[m]! - this.z[i]!;
    const d = Math.hypot(dx, dz) || 1;
    const sp = Math.max(2.5, this.speedOf(i));
    this.vx[i] = (dx / d) * sp;
    this.vz[i] = (dz / d) * sp;
    this.vy[i] = 1.2;
    this.dropTo[i] = m;
    this.state[i] = ZState.Air;
    this.face(i, dx, dz, 99, 1);
  }

  /** Underground right now (a Sapper on the move): hidden from bullets and blasts. */
  underground(i: number): boolean {
    return this.state[i] === ZState.Burrow && this.timer[i]! <= 0;
  }

  /** Brute charge: straight ahead, flat out; a wall ends it in a stun, a player in the way gets rammed. */
  private tickCharge(i: number, dt: number, st: ZombieKindStats) {
    const px = this.x[i]!, pz = this.z[i]!;
    const fx = -Math.sin(this.yaw[i]!), fz = -Math.cos(this.yaw[i]!);
    const step = BRUTE_CHARGE.speed * dt;
    this.moveOnGrid(i, px + fx * step, pz + fz * step);
    const moved = Math.hypot(this.x[i]! - px, this.z[i]! - pz);
    this.speed[i] = moved / dt;
    for (let t = 0; t < this.targets.length; t++) {
      const tg = this.targets[t]!;
      if (!tg.alive || Math.abs(tg.y - this.y[i]!) > 1.6) continue;
      if (Math.hypot(tg.x - this.x[i]!, tg.z - this.z[i]!) < st.radius + 0.75) {
        this.emit(ZEvent.Ram, i, t);
        this.state[i] = ZState.Chase;
        this.cool[i] = st.cooldown;
        return;
      }
    }
    if (moved < step * 0.35) {
      // Into a wall: stunned for a moment (standing, like rising: no swing at the end of it).
      this.state[i] = ZState.Rise;
      this.timer[i] = BRUTE_CHARGE.stun;
      this.speed[i] = 0;
      return;
    }
    if (this.timer[i]! <= 0) {
      this.state[i] = ZState.Chase;
      this.cool[i] = 0.4;
    }
  }

  /** Sapper: dig in (timer), then go straight for them under the ground and come up beside them. */
  private tickBurrow(i: number, dt: number, tg: HordeTarget | null) {
    if (this.timer[i]! > 0) {
      this.speed[i] = 0;
      return;
    }
    this.stuckT[i]! += dt;
    const px = this.x[i]!, pz = this.z[i]!;
    if (!tg) return this.emerge(i, px, this.y[i]!, pz);
    const dx = tg.x - px, dz = tg.z - pz, d = Math.hypot(dx, dz) || 1;
    if (d < SAPPER_BURROW.near + 0.6 || this.stuckT[i]! > SAPPER_BURROW.maxTime) return this.emerge(i, tg.x, tg.y, tg.z);
    const step = Math.min(d, SAPPER_BURROW.speed * dt);
    this.x[i] = px + (dx / d) * step;
    this.z[i] = pz + (dz / d) * step;
    this.yaw[i] = Math.atan2(-dx, -dz);
    this.speed[i] = SAPPER_BURROW.speed;
  }

  /** Come up out of the ground near (x, y, z): a free spot a couple of metres away on their level, else the nearest. */
  private emerge(i: number, x: number, y: number, z: number) {
    const nav = this.nav;
    let k = -1;
    const a0 = this.rnd() * Math.PI * 2;
    const ok = this.emergeOk;
    for (let n = 0; n < 8 && k < 0; n++) {
      const a = a0 + (n * Math.PI) / 4;
      const c = nav.nodeAt(x + Math.sin(a) * SAPPER_BURROW.near, z + Math.cos(a) * SAPPER_BURROW.near, y, 0.6, 0.6);
      if (c >= 0 && !this.blockedNodes?.[c] && (!ok || ok[c])) k = c;
    }
    if (k < 0 && ok) {
      // Under a roof there (they're in a tunnel or a dugout): come up at the nearest open spot instead.
      let best = 12 * 12;
      for (let c = 0; c < nav.count; c++) {
        if (!ok[c] || this.blockedNodes?.[c]) continue;
        const d = (nav.px[c]! - x) ** 2 + (nav.pz[c]! - z) ** 2 + ((nav.py[c]! - y) * 2) ** 2;
        if (d < best) { best = d; k = c; }
      }
    }
    if (k < 0 && !ok) k = nav.nearest(x, y, z);
    if (k < 0) k = this.node[i]!;
    this.x[i] = nav.px[k]!; this.y[i] = nav.py[k]!; this.z[i] = nav.pz[k]!;
    this.node[i] = k;
    this.yaw[i] = Math.atan2(-(x - this.x[i]!), -(z - this.z[i]!));
    this.state[i] = ZState.Rise;
    this.timer[i] = RISE_TIME * 0.45;
    this.speed[i] = 0;
    this.emit(ZEvent.Emerge, i);
  }

  /** Ballistic (drops and lunges): fly, stop at walls, land on the first floor under us. */
  private tickAir(i: number, dt: number, _st: ZombieKindStats) {
    const nav = this.nav;
    const px = this.x[i]!, pz = this.z[i]!;
    this.vy[i]! -= GRAVITY * dt;
    const ny = this.y[i]! + this.vy[i]! * dt;
    const to = this.dropTo[i]!;
    if (to >= 0) {
      // A drop off a ledge: straight to the node it was aimed at (over a lip the wall-side cell has no node, so the
      // free-flight wall test below would stop it short).
      const tx = nav.px[to]!, ty = nav.py[to]!, tz = nav.pz[to]!;
      const dx = tx - px, dz = tz - pz, d = Math.hypot(dx, dz);
      const step = Math.hypot(this.vx[i]!, this.vz[i]!) * dt;
      const there = d <= step + 1e-3;
      this.x[i] = there ? tx : px + (dx / d) * step;
      this.z[i] = there ? tz : pz + (dz / d) * step;
      this.speed[i] = there ? 0 : step / dt;
      if (there && ny <= ty && this.vy[i]! <= 0) {
        this.y[i] = ty;
        this.node[i] = to;
        this.dropTo[i] = -1;
        this.state[i] = ZState.Chase;
        this.cool[i] = Math.max(this.cool[i]!, 0.25);
        this.emit(ZEvent.Landed, i);
      } else this.y[i] = Math.max(ty, ny);
      return;
    }
    let nx = px + this.vx[i]! * dt, nz = pz + this.vz[i]! * dt;
    // Walls: no node at about this height (or above) → stop going sideways.
    if (nav.nodeAt(nx, nz, Math.max(ny, this.y[i]!), 0.6, 40) < 0) {
      nx = px; nz = pz;
      this.vx[i] = 0; this.vz[i] = 0;
    }
    const floorK = nav.nodeAt(nx, nz, this.y[i]! + 0.3, 0.6, 40);
    const floor = floorK >= 0 ? nav.py[floorK]! : -Infinity;
    this.x[i] = nx; this.z[i] = nz;
    this.speed[i] = Math.hypot(this.vx[i]!, this.vz[i]!);
    if (ny <= floor && this.vy[i]! <= 0) {
      this.y[i] = floor;
      this.node[i] = floorK;
      this.state[i] = ZState.Chase;
      this.cool[i] = Math.max(this.cool[i]!, 0.25);
      this.emit(ZEvent.Landed, i);
    } else this.y[i] = ny;
    if (this.y[i]! < -40) this.kill(i);
  }
}

const wrap = (a: number) => {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/** A knife-out player's sprint (m/s): MOVE.sprintSpeed × the knife's speed (250 / 250). Late-wave sprinters beat it. */
export const KNIFE_SPRINT = 8.45;

/**
 * Speed by wave (owner, 2026-12-13): everyone but the sprinters gets +7.5 % a wave (capped at +75 %, The Major +40 %), so
 * shamblers shuffle early and jog late. Sprinters keep their speed to wave 3, then ramp so that from wave 8 every one of
 * them runs 9.0–9.6 m/s — faster than a player sprinting with the knife (KNIFE_SPRINT), with room for weaving.
 */
export function waveSpeed(kind: string, base: number, wave: number): number {
  const w = Math.max(1, wave);
  if (kind === 'sprinter') {
    const t = Math.min(1, Math.max(0, (w - 3) / 5));
    // 9.0 … 9.6 for bases 6.2 … 7.4: their top speed has to beat yours by a margin, since weaving round craters,
    // rubble and wire costs a running zombie ~10 % (measured on Mudline).
    const late = KNIFE_SPRINT + 0.55 + Math.max(0, base - 6.2) * 0.5;
    return base + (late - base) * t;
  }
  return base * Math.min(kind === 'major' ? 1.4 : 1.75, 1 + 0.075 * (w - 1));
}
