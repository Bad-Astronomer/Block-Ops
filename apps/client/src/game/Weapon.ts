import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Physics } from './Physics.ts';

/** Weapon stats — will move to packages/shared once the server validates shots. */
export const RIFLE = {
  name: 'BLK-7 RIFLE',
  rpm: 650,
  magSize: 30,
  reloadTime: 1.7,
  damage: 26,
  headMul: 2.2,
  range: 250,
  /** Spread values in radians. */
  spread: { base: 0.004, move: 0.028, air: 0.07, adsMul: 0.25, crouchMul: 0.7, perShot: 0.0035, maxBloom: 0.03, bloomDecay: 0.09 },
  recoil: { pitch: 0.011, yawJitter: 0.0045, recover: 0.22 },
  adsFov: 0.72,
} as const;

export interface ShotResult {
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  end: THREE.Vector3;
  normal: THREE.Vector3 | null;
  targetId: number | null;
  head: boolean;
  killed: boolean;
}

export interface WeaponContext {
  eye: THREE.Vector3;
  yaw: number;
  pitch: number;
  speed: number;
  grounded: boolean;
  crouched: boolean;
  exclude: RAPIER.Collider;
}

export class Weapon {
  mag: number = RIFLE.magSize;
  reloading = 0;
  private cooldown = 0;
  private bloom = 0;
  /** Recoil accumulated into the view that will auto-recover. */
  private recoilDebt = 0;
  ads = 0; // 0..1 blend
  shotsFired = 0;

  constructor(private readonly physics: Physics) {}

  get interval() {
    return 60 / RIFLE.rpm;
  }

  currentSpread(ctx: Pick<WeaponContext, 'speed' | 'grounded' | 'crouched'>): number {
    const s = RIFLE.spread;
    let spread = s.base + this.bloom;
    spread += Math.min(1, ctx.speed / 7) * s.move;
    if (!ctx.grounded) spread += s.air;
    if (ctx.crouched && ctx.grounded) spread *= s.crouchMul;
    spread *= 1 - this.ads * (1 - s.adsMul);
    return spread;
  }

  startReload(): boolean {
    if (this.reloading > 0 || this.mag === RIFLE.magSize) return false;
    this.reloading = RIFLE.reloadTime;
    return true;
  }

  /**
   * One sim tick. Returns shots fired this tick (0..n) and the view kick to apply.
   * `onHit` resolves damage so Weapon stays agnostic of what it hit.
   */
  tick(
    dt: number,
    trigger: boolean,
    wantAds: boolean,
    ctx: WeaponContext,
    onHit: (targetId: number, head: boolean) => boolean,
  ): { shots: ShotResult[]; kickPitch: number; kickYaw: number; reloaded: boolean; dry: boolean } {
    const out = { shots: [] as ShotResult[], kickPitch: 0, kickYaw: 0, reloaded: false, dry: false };
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.bloom = Math.max(0, this.bloom - RIFLE.spread.bloomDecay * dt);
    this.ads += ((wantAds && this.reloading <= 0 ? 1 : 0) - this.ads) * Math.min(1, dt * 14);

    // Recoil recovery (pull the view back down when not firing).
    if (!trigger && this.recoilDebt > 0) {
      const r = Math.min(this.recoilDebt, RIFLE.recoil.recover * dt);
      this.recoilDebt -= r;
      out.kickPitch -= r;
    }
    if (!trigger) this.shotsFired = 0;

    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) {
        this.reloading = 0;
        this.mag = RIFLE.magSize;
        out.reloaded = true;
      }
      return out;
    }

    if (trigger && this.cooldown <= 0) {
      if (this.mag <= 0) {
        out.dry = true;
        this.cooldown = 0.25;
        return out;
      }
      this.mag--;
      this.cooldown += this.interval;
      const shot = this.fire(ctx, onHit);
      out.shots.push(shot);
      this.shotsFired++;
      this.bloom = Math.min(RIFLE.spread.maxBloom, this.bloom + RIFLE.spread.perShot);
      const kick = RIFLE.recoil.pitch * (this.shotsFired < 4 ? 0.7 : 1) * (1 - this.ads * 0.35);
      out.kickPitch += kick;
      out.kickYaw += (Math.random() - 0.5) * 2 * RIFLE.recoil.yawJitter;
      this.recoilDebt = Math.min(0.12, this.recoilDebt + kick);
      if (this.mag === 0) this.startReload();
    }
    return out;
  }

  private fire(ctx: WeaponContext, onHit: (id: number, head: boolean) => boolean): ShotResult {
    const spread = this.shotsFired === 0 && ctx.speed < 0.5 && ctx.grounded ? RIFLE.spread.base * (1 - this.ads) : this.currentSpread(ctx);
    // Random direction in a cone around the view direction.
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * spread;
    const dir = new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, -1)
      .normalize()
      .applyEuler(new THREE.Euler(ctx.pitch, ctx.yaw, 0, 'YXZ'));

    const origin = ctx.eye.clone();
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.physics.world.castRayAndGetNormal(ray, RIFLE.range, true, undefined, undefined, ctx.exclude);
    const result: ShotResult = { origin, dir, end: origin.clone().addScaledVector(dir, RIFLE.range), normal: null, targetId: null, head: false, killed: false };
    if (hit) {
      result.end.copy(origin).addScaledVector(dir, hit.timeOfImpact);
      result.normal = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
      const tag = this.physics.tags.get(hit.collider.handle);
      if (tag?.kind === 'target') {
        result.targetId = tag.id;
        result.head = tag.part === 'head';
        result.killed = onHit(tag.id, result.head);
      }
    }
    return result;
  }
}
