import RAPIER from '@dimforge/rapier3d-compat';
import { FLASH_BLIND, GRENADES, GRENADE_PHYS, type GrenadeDef, type GrenadeType } from '../weapons/grenades.ts';
import { PLAYER_MOVE_FILTER } from './world.ts';

/**
 * Grenade flight (shared: the server is the authority; the thrower's client runs the same code for an instant local
 * copy, and the aim arc uses `predictArc`). A small ball swept against the map only (players don't stop grenades),
 * reflected on every hit: normal speed × restitution, tangential × friction. Comes to rest on a floor when slow.
 */
export interface LiveGrenade {
  id: number;
  type: GrenadeType;
  /** Index into GRENADES (network type id). */
  typeIdx: number;
  owner: number;
  team: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Seconds since the throw. */
  age: number;
  /** Seconds until a timed fuse goes off (frag / flash), else the max flight time left. */
  fuseLeft: number;
  resting: boolean;
  /** Touched a floor this step (molotovs break on floors). */
  hitFloor: boolean;
  /** Set once it went off; removed by the sim afterwards. */
  done: boolean;
}

export type DetonateReason = 'fuse' | 'rest' | 'floor';

const ROT = { x: 0, y: 0, z: 0, w: 1 };

/** Throw start: just in front of the eye, aimed along the view tipped up by `loft`, plus part of the player's velocity. */
export function throwStart(
  def: GrenadeDef,
  eye: { x: number; y: number; z: number },
  yaw: number,
  pitch: number,
  vel: { x: number; y: number; z: number },
  out: { x: number; y: number; z: number; vx: number; vy: number; vz: number },
) {
  // View direction (same as aimDir with no spread; inlined: no allocation, the aim arc calls this every frame).
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const lp = Math.min(1.45, pitch + def.loft);
  const clp = Math.cos(lp), slp = Math.sin(lp);
  out.x = eye.x - cp * sy * 0.3;
  out.y = eye.y + sp * 0.3 - 0.08;
  out.z = eye.z - cp * cy * 0.3;
  const k = GRENADE_PHYS.inherit;
  out.vx = -clp * sy * def.throwSpeed + vel.x * k;
  out.vy = slp * def.throwSpeed + vel.y * k;
  out.vz = -clp * cy * def.throwSpeed + vel.z * k;
}

export class GrenadeSim {
  readonly list: LiveGrenade[] = [];
  private nextId = 1;
  private shape: RAPIER.Ball;
  private pos = { x: 0, y: 0, z: 0 };
  private dir = { x: 0, y: 0, z: 0 };

  constructor(private world: RAPIER.World) {
    this.shape = new RAPIER.Ball(GRENADE_PHYS.radius);
  }

  /** A thrown grenade. `cooked` = seconds already off the fuse (cookable types). */
  spawn(def: GrenadeDef, owner: number, team: number, start: { x: number; y: number; z: number; vx: number; vy: number; vz: number }, cooked = 0, id?: number): LiveGrenade {
    const g: LiveGrenade = {
      id: id ?? this.nextId++, type: def.id, typeIdx: GRENADES.indexOf(def), owner, team,
      x: start.x, y: start.y, z: start.z, vx: start.vx, vy: start.vy, vz: start.vz,
      age: 0, fuseLeft: def.cook ? Math.max(0, def.fuse - cooked) : def.fuse, resting: false, hitFloor: false, done: false,
    };
    this.list.push(g);
    return g;
  }

  remove(id: number) {
    const i = this.list.findIndex((g) => g.id === id);
    if (i >= 0) this.list.splice(i, 1);
  }

  clear() {
    this.list.length = 0;
  }

  /** Advance every grenade; `onDetonate` fires once per grenade when it goes off (then it is removed). */
  step(dt: number, onDetonate: (g: LiveGrenade, reason: DetonateReason) => void) {
    for (let i = 0; i < this.list.length; i++) {
      const g = this.list[i]!;
      g.age += dt;
      g.fuseLeft -= dt;
      g.hitFloor = false;
      if (!g.resting) this.move(g, dt);
      let reason: DetonateReason | null = null;
      if (g.type === 'molotov' && g.hitFloor) reason = 'floor';
      else if (g.type === 'smoke' && g.resting) reason = 'rest';
      else if (g.fuseLeft <= 0) reason = 'fuse';
      if (reason) {
        g.done = true;
        onDetonate(g, reason);
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i]!.done) this.list.splice(i, 1);
  }

  private move(g: LiveGrenade, dt: number) {
    const P = GRENADE_PHYS;
    g.vy -= P.gravity * dt;
    const drag = Math.max(0, 1 - P.drag * dt);
    g.vx *= drag; g.vy *= drag; g.vz *= drag;
    let left = dt;
    for (let iter = 0; iter < 4 && left > 1e-5; iter++) {
      const speed = Math.hypot(g.vx, g.vy, g.vz);
      if (speed < 1e-4) break;
      const dist = speed * left;
      this.pos.x = g.x; this.pos.y = g.y; this.pos.z = g.z;
      this.dir.x = g.vx / speed; this.dir.y = g.vy / speed; this.dir.z = g.vz / speed;
      const hit = this.world.castShape(this.pos, ROT, this.dir, this.shape, 0.002, dist, true, undefined, PLAYER_MOVE_FILTER);
      if (!hit) {
        g.x += g.vx * left; g.y += g.vy * left; g.z += g.vz * left;
        break;
      }
      const t = Math.max(0, hit.time_of_impact);
      g.x += this.dir.x * t; g.y += this.dir.y * t; g.z += this.dir.z * t;
      left -= t / speed;
      const n = hit.normal1;
      const vn = g.vx * n.x + g.vy * n.y + g.vz * n.z;
      if (vn < 0) {
        // Reflect: split into normal and tangential parts.
        const nx = n.x * vn, ny = n.y * vn, nz = n.z * vn;
        const tx = g.vx - nx, ty = g.vy - ny, tz = g.vz - nz;
        g.vx = tx * P.friction - nx * P.restitution;
        g.vy = ty * P.friction - ny * P.restitution;
        g.vz = tz * P.friction - nz * P.restitution;
      }
      // Nudge off the surface so the next cast doesn't start in contact.
      g.x += n.x * 0.003; g.y += n.y * 0.003; g.z += n.z * 0.003;
      if (n.y > 0.7) {
        g.hitFloor = true;
        if (Math.hypot(g.vx, g.vy, g.vz) < P.restSpeed) {
          g.vx = g.vy = g.vz = 0;
          g.resting = true;
          break;
        }
      }
    }
  }
}

let flashRayStore: RAPIER.Ray | null = null;

/**
 * How long a flashbang at (fx, fy, fz) blinds someone whose eye is at (ex, ey, ez) looking along yaw / pitch, in seconds
 * (0 = not at all). Needs a clear line (map) and no smoke in between; scaled by how directly they look at it and how
 * far it is. Server and practice use the same numbers.
 */
export function flashBlind(
  world: RAPIER.World,
  areas: readonly GrenadeArea[],
  fx: number, fy: number, fz: number,
  ex: number, ey: number, ez: number,
  yaw: number, pitch: number,
): number {
  const dx = fx - ex, dy = fy - ey, dz = fz - ez;
  const d = Math.hypot(dx, dy, dz);
  if (d > FLASH_BLIND.range) return 0;
  let facing = 1;
  if (d > 0.5) {
    const ray = (flashRayStore ??= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }));
    ray.origin.x = ex; ray.origin.y = ey; ray.origin.z = ez;
    ray.dir.x = dx / d; ray.dir.y = dy / d; ray.dir.z = dz / d;
    if (world.castRay(ray, d - 0.15, true, undefined, PLAYER_MOVE_FILTER)) return 0; // behind a wall
    if (smokeBlocks(areas, ex, ey, ez, fx, fy, fz)) return 0; // smoke hides it
    // How directly they look at it: full within ~53° of the view centre, fading to a flicker behind them.
    const cp = Math.cos(pitch);
    const dot = (-cp * Math.sin(yaw) * dx + Math.sin(pitch) * dy - cp * Math.cos(yaw) * dz) / d;
    facing = dot >= 0.6 ? 1 : dot >= -0.2 ? FLASH_BLIND.behind + (1 - FLASH_BLIND.behind) * ((dot + 0.2) / 0.8) : FLASH_BLIND.behind;
  }
  const dist = d <= FLASH_BLIND.fullRange ? 1 : Math.max(0, 1 - (d - FLASH_BLIND.fullRange) / (FLASH_BLIND.range - FLASH_BLIND.fullRange));
  const t = FLASH_BLIND.maxBlind * facing * (0.3 + 0.7 * dist);
  return d > FLASH_BLIND.range || t < FLASH_BLIND.minBlind ? 0 : t;
}

/** Body heights (m above the feet) a blast can reach: chest, head, feet (standing / crouched). */
const STAND_POINTS = [0.9, 1.6, 0.25];
const CROUCH_POINTS = [0.6, 1.0, 0.25];
let blastRayStore: RAPIER.Ray | null = null;

/**
 * Frag blast on one body (server and practice), as a share of the room's health: 1 (a kill) within `def.killRadius`,
 * then falling linearly to 0 at `def.radius`, measured to the best point of the body (chest / head / feet) that the blast
 * can see (map rays, so walls block it). The team rule (thrower + enemies) is the caller's.
 */
export function blastShare(world: RAPIER.World, def: GrenadeDef, cx: number, cy: number, cz: number, fx: number, fy: number, fz: number, crouched: boolean): number {
  const R = def.radius ?? 0, K = Math.min(def.killRadius ?? 0, R - 0.01);
  if (R <= 0) return 0;
  const ray = (blastRayStore ??= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }));
  const oy = cy + 0.1; // a resting grenade sits on the floor: look from just above it
  let best = 0;
  for (const h of crouched ? CROUCH_POINTS : STAND_POINTS) {
    const dx = fx - cx, dy = fy + h - oy, dz = fz - cz;
    const d = Math.hypot(dx, dy, dz);
    const dmg = d <= K ? 1 : 1 - (d - K) / (R - K);
    if (d >= R || dmg <= best) continue;
    if (d > 0.05) {
      ray.origin.x = cx; ray.origin.y = oy; ray.origin.z = cz;
      ray.dir.x = dx / d; ray.dir.y = dy / d; ray.dir.z = dz / d;
      if (world.castRay(ray, d - 0.05, true, undefined, PLAYER_MOVE_FILTER)) continue; // wall in the way
    }
    best = dmg;
  }
  return best;
}

/**
 * The aim arc (no bounces, owner): sample the flight from `start` until it first touches the map or `maxT` runs out.
 * Writes xyz triples into `out` (up to out.length / 3 points, every `stepT` s); returns the point count. The last
 * point is the landing spot when `landed.hit` is set (with the surface normal).
 */
export function predictArc(
  world: RAPIER.World,
  start: { x: number; y: number; z: number; vx: number; vy: number; vz: number },
  out: Float32Array,
  stepT: number,
  maxT: number,
  landed: { hit: boolean; nx: number; ny: number; nz: number },
): number {
  const P = GRENADE_PHYS;
  let x = start.x, y = start.y, z = start.z, vx = start.vx, vy = start.vy, vz = start.vz;
  const max = Math.floor(out.length / 3);
  let n = 0;
  out[0] = x; out[1] = y; out[2] = z;
  n = 1;
  landed.hit = false;
  const ray = getArcRay();
  for (let t = 0; t < maxT && n < max; t += stepT) {
    vy -= P.gravity * stepT;
    const drag = Math.max(0, 1 - P.drag * stepT);
    vx *= drag; vy *= drag; vz *= drag;
    const dx = vx * stepT, dy = vy * stepT, dz = vz * stepT;
    const len = Math.hypot(dx, dy, dz);
    ray.origin.x = x; ray.origin.y = y; ray.origin.z = z;
    ray.dir.x = dx / len; ray.dir.y = dy / len; ray.dir.z = dz / len;
    const hit = world.castRayAndGetNormal(ray, len + P.radius, true, undefined, PLAYER_MOVE_FILTER);
    if (hit) {
      const d = Math.max(0, hit.timeOfImpact - P.radius);
      x += ray.dir.x * d; y += ray.dir.y * d; z += ray.dir.z * d;
      out[n * 3] = x; out[n * 3 + 1] = y; out[n * 3 + 2] = z;
      landed.hit = true;
      landed.nx = hit.normal.x; landed.ny = hit.normal.y; landed.nz = hit.normal.z;
      return n + 1;
    }
    x += dx; y += dy; z += dz;
    out[n * 3] = x; out[n * 3 + 1] = y; out[n * 3 + 2] = z;
    n++;
  }
  return n;
}
let arcRayStore: RAPIER.Ray | null = null;
/** Created on first use (Rapier must be initialised first). */
const getArcRay = () => (arcRayStore ??= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }));

/**
 * What smokes and molotovs leave behind (server authority; practice runs it locally; online clients draw the server's
 * list from snapshots). Smoke: a cloud that grows over SMOKE_GROW s, blocks vision (name tags too) and puts out any fire
 * it covers. Fire: a patch on the floor below where the molotov broke (none if there's no floor within 6 m, or if it
 * lands in smoke), ticking damage every FIRE_TICK s to whoever stands in it.
 */
export interface GrenadeArea {
  id: number;
  kind: 'smoke' | 'fire';
  typeIdx: number;
  owner: number;
  team: number;
  x: number; y: number; z: number;
  radius: number;
  height: number;
  age: number;
  duration: number;
  /** Fire: seconds of damage ticks owed (FIRE_TICK steps). */
  tickAcc: number;
  /** Fire only: put out by smoke (ends early). */
  out: boolean;
}

export const SMOKE_GROW = 1.2;
export const FIRE_TICK = 0.25;
/** Fire spreads out from where the molotov broke: from FIRE_START of its radius to all of it over FIRE_SPREAD s. */
export const FIRE_SPREAD = 0.5;
export const FIRE_START = 0.3;

/** How far a fire has spread right now (m). */
export function fireRadius(a: GrenadeArea): number {
  return a.radius * Math.min(1, FIRE_START + (1 - FIRE_START) * (a.age / FIRE_SPREAD));
}

export class AreaSim {
  readonly list: GrenadeArea[] = [];
  private nextId = 1;
  private ray: RAPIER.Ray | null = null;

  constructor(private world: RAPIER.World) {}

  /** A smoke / molotov went off at (x, y, z). Returns the new area, or null (no floor / fizzled in smoke). */
  add(def: GrenadeDef, owner: number, team: number, x: number, y: number, z: number, id?: number): GrenadeArea | null {
    const a = def.area;
    if (!a) return null;
    // Both sit on the floor under the pop / break point (a smoke that popped in the air settles; fire needs a floor).
    const r = (this.ray ??= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
    r.origin.x = x; r.origin.y = y + 0.2; r.origin.z = z;
    r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
    const hit = this.world.castRay(r, 6, true, undefined, PLAYER_MOVE_FILTER);
    if (!hit && a.kind === 'fire') return null;
    const gy = hit ? y + 0.2 - hit.timeOfImpact : y;
    if (a.kind === 'fire' && this.smokeAt(x, gy, z, a.radius * 0.5)) return null; // smoke snuffs it out
    const area: GrenadeArea = {
      id: id ?? this.nextId++, kind: a.kind, typeIdx: GRENADES.indexOf(def), owner, team, x, y: gy, z,
      radius: a.radius, height: a.height, age: 0, duration: a.duration, tickAcc: 0, out: false,
    };
    this.list.push(area);
    return area;
  }

  /**
   * Does this fire burn a body standing here? Inside its current spread, at floor height, and nothing solid between the
   * fire's middle and them (fire doesn't burn through walls).
   */
  burns(a: GrenadeArea, fx: number, fy: number, fz: number): boolean {
    if (!inFire(a, fx, fy, fz)) return false;
    return !this.wallBetween(a.x, a.y + 0.4, a.z, fx, fy + 0.4, fz);
  }

  /** Map geometry on the line between two points (map only)? */
  wallBetween(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return false;
    const r = (this.ray ??= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
    r.origin.x = ax; r.origin.y = ay; r.origin.z = az;
    r.dir.x = dx / len; r.dir.y = dy / len; r.dir.z = dz / len;
    return this.world.castRay(r, len - 0.05, true, undefined, PLAYER_MOVE_FILTER) !== null;
  }

  /** Smoke cloud covering this point (with `pad` m of overlap)? */
  smokeAt(x: number, y: number, z: number, pad = 0): GrenadeArea | null {
    for (const s of this.list) {
      if (s.kind !== 'smoke') continue;
      const r = s.radius * Math.min(1, s.age / SMOKE_GROW + 0.3) + pad;
      if (Math.hypot(x - s.x, z - s.z) < r && y > s.y - 1 && y < s.y + s.height) return s;
    }
    return null;
  }

  /** Advance: age, smoke puts out fires, fire damage ticks (`onFireTick(area, damage)`), expire. */
  step(dt: number, onFireTick: (a: GrenadeArea, damage: number, dps: number) => void) {
    for (const a of this.list) {
      a.age += dt;
      if (a.kind !== 'fire' || a.out) continue;
      if (this.smokeAt(a.x, a.y + 0.5, a.z, a.radius * 0.5)) {
        a.out = true;
        continue;
      }
      a.tickAcc += dt;
      const dps = GRENADES[a.typeIdx]?.area?.dps ?? 0;
      while (a.tickAcc >= FIRE_TICK) {
        a.tickAcc -= FIRE_TICK;
        onFireTick(a, dps * FIRE_TICK, dps);
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i]!;
      if (a.age >= a.duration || a.out) this.list.splice(i, 1);
    }
  }

  clear() {
    this.list.length = 0;
  }
}

/** Is a body (feet position) inside this fire's current spread, at floor height? (Walls: see AreaSim.burns.) */
export function inFire(a: GrenadeArea, fx: number, fy: number, fz: number): boolean {
  return a.kind === 'fire' && Math.hypot(fx - a.x, fz - a.z) < fireRadius(a) && fy > a.y - 0.6 && fy < a.y + a.height;
}

/**
 * Does any smoke cloud block the segment from → to (vision / name tags)? Clouds are vertical capsules: a circle of
 * the cloud's current radius from its floor to its height. Fully grown clouds only block their inner 85%.
 */
export function smokeBlocks(areas: readonly GrenadeArea[], ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  for (const s of areas) {
    if (s.kind !== 'smoke') continue;
    const grow = Math.min(1, s.age / SMOKE_GROW);
    const fade = Math.min(1, (s.duration - s.age) / 1.5);
    const r = s.radius * 0.85 * Math.min(grow, fade);
    if (r < 0.3) continue;
    // Closest approach of the segment to the cloud's vertical axis (2D), then check the height there.
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    let t = len2 > 1e-6 ? ((s.x - ax) * dx + (s.z - az) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + dx * t - s.x, pz = az + dz * t - s.z;
    const d2 = px * px + pz * pz;
    if (d2 > r * r) continue;
    // Height along the part of the segment inside the circle: test at the closest point (good enough for tags).
    const y = ay + (by - ay) * t;
    if (y > s.y - 0.5 && y < s.y + s.height) return true;
  }
  return false;
}
