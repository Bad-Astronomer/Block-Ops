import { PLAYER_MOVE_FILTER, RAPIER } from '@blockops/shared';

/**
 * Zombies: guns you can throw (owner, after the 5-player playtest: instead of sharing points, buy a gun and hand it
 * over). G throws the gun in your first slot where you're looking. In the air it's a thrown thing; if it reaches a
 * teammate it goes straight into their hands (so in a crowd you pick who gets it by throwing at them, no "give" button
 * to hit by mistake while reviving). Otherwise it lands and lies there like a dropped item, slowly turning: E picks it
 * up (swapping out the gun you had), or walking over it does if your hands are empty. The ammo goes with it.
 *
 *   'zgun' [0, id, weapon, x, y, z, vx, vy, vz]   thrown (the client flies it the same way until it hears more)
 *   'zgun' [1, id, weapon, x, y, z]               lying on the ground (also sent to someone joining)
 *   'zgun' [2, id]                                gone (picked up, caught, cleared)
 */
export interface GunItem { weapon: string; mag: number; reserve: number }

interface Drop extends GunItem {
  id: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  flying: boolean;
  /** Seconds since thrown / dropped. */
  age: number;
  /** Who threw it (they can't catch their own for a moment), −1 = nobody. */
  by: number;
}

export const GUN_GRAVITY = 20;
const THROW_SPEED = 10;
const THROW_UP = 2.5;
/** Caught: within this far (m) of someone's middle, sideways, and between their feet and head. */
const CATCH_R = 0.6;
/** Pick up with E within this far (m); walk over it with empty hands within WALK_R. */
export const PICKUP_R = 1.6;
const WALK_R = 0.9;
/** At most this many guns lying around; the oldest goes. Each lies there this long (s). */
const MAX = 20;
const LIFE = 300;

export interface Catcher { id: number; x: number; y: number; z: number; emptyHands: boolean }

export class GunDrops {
  private list: Drop[] = [];
  private seq = 1;
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

  constructor(
    private world: RAPIER.World,
    private send: (type: string, msg: unknown) => void,
    /** Give `item` to player `id` (their old first-slot gun comes back, to be dropped at their feet), or null. */
    private give: (id: number, item: GunItem) => GunItem | null,
  ) {}

  /** Thrown from the eye at (x, y, z), looking along (yaw, pitch) (yaw 0 = −Z). */
  throw(item: GunItem, by: number, x: number, y: number, z: number, yaw: number, pitch: number) {
    const c = Math.cos(pitch);
    const dx = -Math.sin(yaw) * c, dy = Math.sin(pitch), dz = -Math.cos(yaw) * c;
    this.add({ ...item, id: this.seq++, x: x + dx * 0.4, y: y + dy * 0.4 - 0.1, z: z + dz * 0.4, vx: dx * THROW_SPEED, vy: dy * THROW_SPEED + THROW_UP, vz: dz * THROW_SPEED, flying: true, age: 0, by });
  }

  /** Put down at someone's feet (the gun they had when they took another). */
  drop(item: GunItem, x: number, y: number, z: number) {
    this.add({ ...item, id: this.seq++, x, y, z, vx: 0, vy: 0, vz: 0, flying: false, age: 0, by: -1 });
  }

  private add(d: Drop) {
    if (this.list.length >= MAX) this.remove(this.list[0]!);
    this.list.push(d);
    this.send('zgun', d.flying ? [0, d.id, d.weapon, r(d.x), r(d.y), r(d.z), r(d.vx), r(d.vy), r(d.vz)] : [1, d.id, d.weapon, r(d.x), r(d.y), r(d.z)]);
  }

  private remove(d: Drop) {
    const i = this.list.indexOf(d);
    if (i >= 0) this.list.splice(i, 1);
    this.send('zgun', [2, d.id]);
  }

  /** What's lying on the ground, for someone who just joined. */
  welcome(sendTo: (msg: unknown) => void) {
    for (const d of this.list) if (!d.flying) sendTo([1, d.id, d.weapon, r(d.x), r(d.y), r(d.z)]);
  }

  clear() {
    while (this.list.length) this.remove(this.list[0]!);
  }

  /** The gun lying nearest (x, y, z) within E reach, or null. */
  nearest(x: number, y: number, z: number): Drop | null {
    let best: Drop | null = null, bestD = PICKUP_R;
    for (const d of this.list) {
      if (d.flying || Math.abs(d.y - y) > 1.2) continue;
      const dist = Math.hypot(d.x - x, d.z - z);
      if (dist < bestD) { bestD = dist; best = d; }
    }
    return best;
  }

  /** Pick it up (E): into their hands; the gun they had is put down where this one lay. */
  pickUp(d: Drop, id: number) {
    this.remove(d);
    const old = this.give(id, d);
    if (old) this.drop(old, d.x, d.y, d.z);
  }

  tick(dt: number, players: readonly Catcher[]) {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const d = this.list[k];
      if (!d) continue;
      d.age += dt;
      if (!d.flying) {
        if (d.age > LIFE) { this.remove(d); continue; }
        // Walk over it with empty hands: it's yours.
        for (const p of players) {
          if (p.id === d.by && d.age < 2) continue; // not straight back into the hands that threw it (E still works)
          if (p.emptyHands && Math.hypot(p.x - d.x, p.z - d.z) < WALK_R && Math.abs(p.y - d.y) < 1) {
            this.pickUp(d, p.id);
            break;
          }
        }
        continue;
      }
      // In the air: does it reach someone?
      let caught: Catcher | null = null;
      for (const p of players) {
        if (p.id === d.by && d.age < 0.6) continue;
        if (d.y < p.y - 0.1 || d.y > p.y + 1.9) continue;
        if (Math.hypot(p.x - d.x, p.z - d.z) < CATCH_R) { caught = p; break; }
      }
      if (caught) {
        this.remove(d);
        const old = this.give(caught.id, d);
        if (old) this.drop(old, caught.x, caught.y, caught.z);
        continue;
      }
      // Fly, and stop at the first thing in the way.
      d.vy -= GUN_GRAVITY * dt;
      const mx = d.vx * dt, my = d.vy * dt, mz = d.vz * dt;
      const len = Math.hypot(mx, my, mz);
      if (len > 1e-5) {
        const ray = this.ray;
        ray.origin.x = d.x; ray.origin.y = d.y; ray.origin.z = d.z;
        ray.dir.x = mx / len; ray.dir.y = my / len; ray.dir.z = mz / len;
        const hit = this.world.castRayAndGetNormal(ray, len + 0.05, true, undefined, PLAYER_MOVE_FILTER);
        if (hit) {
          const t = Math.max(0, hit.timeOfImpact - 0.05);
          d.x += ray.dir.x * t; d.y += ray.dir.y * t; d.z += ray.dir.z * t;
          if (hit.normal.y > 0.6) { this.land(d); continue; }
          // A wall: drop straight down from here.
          d.vx = hit.normal.x * 0.8; d.vz = hit.normal.z * 0.8;
          d.vy = Math.min(d.vy, 0);
          continue;
        }
        d.x += mx; d.y += my; d.z += mz;
      }
      if (d.y < -30 || d.age > 6) this.land(d);
    }
  }

  /** Comes to rest: settle onto the ground below and tell everyone where it lies. */
  private land(d: Drop) {
    const ray = this.ray;
    ray.origin.x = d.x; ray.origin.y = d.y + 0.3; ray.origin.z = d.z;
    ray.dir.x = 0; ray.dir.y = -1; ray.dir.z = 0;
    const hit = this.world.castRay(ray, 20, true, undefined, PLAYER_MOVE_FILTER);
    if (hit) d.y = d.y + 0.3 - hit.timeOfImpact;
    d.flying = false;
    d.age = 0;
    this.send('zgun', [1, d.id, d.weapon, r(d.x), r(d.y), r(d.z)]);
  }
}

const r = (v: number) => Math.round(v * 100) / 100;
