import * as THREE from 'three';
import { ZOMBIE_STATS, ZState, readZSnap, type ZRec } from '@blockops/shared';
import { Zombie, type ZombieKind } from '../render/zombies/Zombie.ts';
import { Major } from '../render/zombies/Major.ts';
import type { Effects } from '../render/Effects.ts';
import { enableFlashlights, pointLights } from '../render/Flashlights.ts';

/**
 * Zombies test mode, client side (TRD-006): draws the server's horde from 'zsnap' (20 Hz) and plays its 'zev' events
 * (swipes, lunges, deaths with head-offs, blood). Positions are smoothed toward the latest snapshot. Each zombie is
 * built from the server's seed, so everyone sees the same skin, injuries and headgear.
 */
interface View {
  slot: number;
  seed: number;
  kind: string;
  z: Zombie | null;
  boss: Major | null;
  root: THREE.Group;
  x: number; y: number; zz: number; yaw: number;
  tx: number; ty: number; tz: number; tyaw: number;
  speed: number;
  state: number;
  seen: number;
  dead: boolean;
}

const BLOOD = [0x4a0c0c, 0x6e1010, 0x2a0606];
/** Share of ordinary (head-on) deaths that still burst into blocks (owner: far rarer than before; head pops always do). */
const BODY_BURST = 0.08;
const UP = new THREE.Vector3(0, 1, 0);

/** Spread the server's small sequential seeds over the whole RNG range (so skins etc. vary). */
function hashSeed(n: number): number {
  let x = Math.imul(n | 0, 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  return (x % 2147483646) + 1;
}

export class ZombiesClient {
  readonly group = enableFlashlights(new THREE.Group(), { deep: true });
  private views = new Map<number, View>();
  private snapN = 0;
  private tmp = new THREE.Vector3();
  private lantern = new THREE.Vector3();

  constructor(private effects: Effects) {}

  /** 'zsnap' (binary, shared zombies/snap.ts): this snap's zombies; only a full list says who's gone. */
  onSnap(m: Uint8Array) {
    if (!(m instanceof Uint8Array) || m.byteLength < 1) return;
    const n = ++this.snapN;
    const full = readZSnap(m, this.onRec);
    if (full) for (const v of this.views.values()) if (v.seen !== n) this.drop(v);
  }

  private onRec = (r: ZRec) => {
    let v = this.views.get(r.slot);
    if (v && v.seed !== r.seed) { this.drop(v); v = undefined; }
    if (!v) v = this.make(r.slot, r.kind, r.seed, r.x, r.y, r.z, r.yaw, r.state);
    v.tx = r.x; v.ty = r.y; v.tz = r.z; v.tyaw = r.yaw;
    v.state = r.state;
    v.speed = r.speed;
    v.seen = this.snapN;
    if (v.state === ZState.Dead && !v.dead) this.kill(v, false, 1); // missed the event: fall anyway
  };

  private make(slot: number, kindIdx: number, seed: number, x: number, y: number, z: number, yaw: number, state: number): View {
    const kind = ZOMBIE_STATS[kindIdx]?.id ?? 'shambler';
    const v: View = { slot, seed, kind, z: null, boss: null, root: new THREE.Group(), x, y, zz: z, yaw, tx: x, ty: y, tz: z, tyaw: yaw, speed: 0, state, seen: 0, dead: false };
    if (kind === 'major') {
      v.boss = new Major(hashSeed(seed));
      v.root = v.boss.root;
      v.boss.act('roar');
    } else {
      v.z = new Zombie(kind as ZombieKind, hashSeed(seed));
      v.root = v.z.root;
      if (state === ZState.Rise) v.z.act('rise');
    }
    v.root.position.set(x, y, z);
    v.root.rotation.y = yaw;
    this.group.add(v.root);
    this.views.set(slot, v);
    return v;
  }

  private drop(v: View) {
    this.group.remove(v.root);
    v.z?.material.dispose();
    v.boss?.material.dispose();
    this.views.delete(v.slot);
  }

  private kill(v: View, head: boolean, dir: number) {
    if (v.dead) return;
    v.dead = true;
    const at = this.tmp.set(v.x, v.y, v.zz);
    if (v.z) {
      v.z.die(head, dir);
      const pal = [...BLOOD, ...v.z.palette.slice(0, 3)];
      if (head) {
        this.effects.cubeBurst(at, pal, 0.7);
        this.effects.cubeBurst(at.setY(v.y + 1.25 * v.root.scale.x), [0x6e1010, 0x4a0c0c, 0x6e1010, 0x2a0606, 0x6e1010, 0x4a0c0c], 0.5);
      } else if (Math.random() < BODY_BURST) this.effects.cubeBurst(at, pal, 0.4);
      // Otherwise they just tumble and lie there (owner): you can't be sure it's dead.
    } else if (v.boss) {
      v.boss.die();
      this.effects.cubeBurst(at, [...BLOOD, 0x33342b, 0x3f3833, 0x6e1010], 2);
    }
  }

  /** 'zev': [type, slot, ...] — 1 swipe, 3 lunge, 9 death (head, dir), 10 blood (x, y, z, head). */
  onEvent(e: number[]) {
    if (!Array.isArray(e)) return;
    const [type, slot] = e as [number, number];
    const v = this.views.get(slot);
    if (type === 10) {
      const at = this.tmp.set(e[2]!, e[3]!, e[4]!);
      this.effects.impact(at, UP, 0x4a0c0c, false);
      this.effects.impact(at, UP, 0x6e1010, false);
      if (v?.z && !v.dead && (e[5] === 1 || Math.random() < 0.3)) v.z.act('stagger', Math.random() < 0.5 ? 1 : -1);
      return;
    }
    if (!v || v.dead) return;
    if (type === 1) {
      if (v.z) v.z.act('swipe');
      else v.boss?.act(Math.random() < 0.55 ? 'slam' : 'swing');
    } else if (type === 3) v.z?.act('lunge');
    else if (type === 9) this.kill(v, e[2] === 1, e[3] ?? 1);
  }

  /** Per frame: smooth toward the snapshot, animate (distance LOD), the boss's lantern light. */
  update(dt: number, cam: THREE.Vector3) {
    const k = 1 - Math.exp(-dt * 14);
    for (const v of this.views.values()) {
      if (!v.dead) {
        if (Math.hypot(v.tx - v.x, v.tz - v.zz) > 4) { v.x = v.tx; v.y = v.ty; v.zz = v.tz; }
        v.x += (v.tx - v.x) * k;
        v.y += (v.ty - v.y) * k;
        v.zz += (v.tz - v.zz) * k;
        const dy = Math.atan2(Math.sin(v.tyaw - v.yaw), Math.cos(v.tyaw - v.yaw));
        v.yaw += dy * k;
      }
      v.root.position.set(v.x, v.y, v.zz);
      v.root.rotation.y = v.yaw;
      const dist = Math.hypot(v.x - cam.x, v.zz - cam.z);
      if (v.z) {
        v.z.speed = v.dead ? 0 : v.speed;
        v.z.airborne = v.state === ZState.Air;
        v.z.tearing = v.state === ZState.Climb;
        v.z.update(dt, dist, 46);
      } else if (v.boss) {
        v.boss.speed = v.dead ? 0 : v.speed;
        v.boss.update(dt);
        if (!v.boss.dead) {
          v.boss.lanternWorld(this.lantern);
          pointLights.steady(`major${v.slot}`, this.lantern.x, this.lantern.y, this.lantern.z, 0xffb060, 2.2, 8);
        }
        if (v.boss.slamImpact) {
          const club = this.tmp.set(v.x - Math.sin(v.yaw) * 2.2 + Math.cos(v.yaw), v.y, v.zz - Math.cos(v.yaw) * 2.2 - Math.sin(v.yaw));
          this.effects.burst(club, 'smoke');
          this.effects.cubeBurst(club, [0x3a3026, 0x2c241d, 0x4a3c2f, 0x3a3026, 0x2c241d, 0x4a3c2f], 0.8);
        }
      }
    }
  }

  clear() {
    for (const v of [...this.views.values()]) this.drop(v);
  }
}
