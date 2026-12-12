import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  KV47,
  LOADOUT,
  aimDir,
  createWeaponState,
  currentSpread,
  shotRng,
  tickWeapon,
  type GunDef,
  type MeleeDef,
  type WeaponInput,
  type WeaponState,
} from '@blockops/shared';
import type { Physics } from './Physics.ts';

/** @deprecated kept for existing imports — the KV-47 definition lives in @blockops/shared. */
export const RIFLE = KV47;

export interface ShotResult {
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  end: THREE.Vector3;
  normal: THREE.Vector3 | null;
  /** Practice dummy hit (offline). */
  targetId: number | null;
  /** Remote player hit (online, predicted — the server confirms damage). */
  playerId: number | null;
  head: boolean;
  killed: boolean;
  melee: boolean;
}

export interface WeaponContext {
  eye: THREE.Vector3;
  yaw: number;
  pitch: number;
  speed: number;
  grounded: boolean;
  crouched: boolean;
  exclude: RAPIER.Collider;
  playerId: number;
  seq: number;
}

/** Ray test against remote players (rendered positions) → nearest hit. */
export type RemoteHitTest = (o: THREE.Vector3, d: THREE.Vector3, maxT: number, pad: number) => { id: number; t: number; head: boolean } | null;

/**
 * Client weapon: the shared deterministic WeaponState (identical to the server's) plus
 * local presentation — raycasts for instant feedback, recoil recovery, practice dummies.
 */
export class Weapon {
  st: WeaponState = createWeaponState(LOADOUT);
  /** Recoil accumulated into the view that auto-recovers once you stop firing. */
  private recoilDebt = 0;

  constructor(private readonly physics: Physics) {}

  get def(): GunDef | MeleeDef {
    return LOADOUT[this.st.slot]!;
  }
  get gun(): GunDef | null {
    const d = this.def;
    return d.kind === 'gun' ? d : null;
  }
  get ads() {
    return this.st.ads;
  }
  get mag() {
    return this.st.mags[this.st.slot] ?? 0;
  }
  get mode() {
    return this.st.modes[this.st.slot] ?? 'semi';
  }
  get reloading() {
    return this.st.reloading;
  }
  get slot() {
    return this.st.slot;
  }

  /** Authoritative ammo from the server ack (keeps the counter honest). */
  syncMag(mag: number) {
    if (this.st.reloading <= 0 && this.gun) this.st.mags[this.st.slot] = mag;
  }

  reset() {
    const slot = this.st.slot;
    this.st = createWeaponState(LOADOUT);
    this.st.slot = slot;
    this.recoilDebt = 0;
  }

  currentSpread(ctx: { speed: number; grounded: boolean; crouched: boolean }): number {
    const g = this.gun;
    return g ? currentSpread(g, this.st, ctx) : 0;
  }

  tick(
    dt: number,
    inp: WeaponInput,
    ctx: WeaponContext,
    onTargetHit: (targetId: number, head: boolean, damage: number) => boolean,
    remoteHit: RemoteHitTest | null,
  ) {
    const res = tickWeapon(LOADOUT, this.st, inp, { speed: ctx.speed, grounded: ctx.grounded, crouched: ctx.crouched }, dt, (k) => shotRng(ctx.playerId, ctx.seq, k));
    const out = { ...res, results: [] as ShotResult[], kickPitch: 0, kickYaw: 0 };

    // Recoil recovery (client-only feel): pull the view back down when not firing.
    if (!inp.fire && this.recoilDebt > 0) {
      const g = this.gun ?? KV47;
      const r = Math.min(this.recoilDebt, g.recoil.recover * dt);
      this.recoilDebt -= r;
      out.kickPitch -= r;
    }

    for (const s of res.shots) {
      const d = aimDir(ctx.yaw, ctx.pitch, s.spreadX, s.spreadY);
      const g = this.gun!;
      out.results.push(this.trace(ctx, new THREE.Vector3(d.x, d.y, d.z), g.range, 0, (head) => g.damage * (head ? g.headMul : 1), onTargetHit, remoteHit, false));
      out.kickPitch += s.kickPitch;
      out.kickYaw += s.kickYaw;
      this.recoilDebt = Math.min(0.15, this.recoilDebt + s.kickPitch);
    }
    if (res.swing) {
      const knife = this.def as MeleeDef;
      const spec = res.swing === 'stab' ? knife.stab : knife.slash;
      const d = aimDir(ctx.yaw, ctx.pitch);
      out.results.push(this.trace(ctx, new THREE.Vector3(d.x, d.y, d.z), spec.range, 0.15, () => spec.damage, onTargetHit, remoteHit, true));
    }
    return out;
  }

  private trace(
    ctx: WeaponContext,
    dir: THREE.Vector3,
    range: number,
    pad: number,
    damageFor: (head: boolean) => number,
    onTargetHit: (targetId: number, head: boolean, damage: number) => boolean,
    remoteHit: RemoteHitTest | null,
    melee: boolean,
  ): ShotResult {
    const origin = ctx.eye.clone();
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.physics.world.castRayAndGetNormal(ray, range, true, undefined, undefined, ctx.exclude);
    const r: ShotResult = { origin, dir, end: origin.clone().addScaledVector(dir, range), normal: null, targetId: null, playerId: null, head: false, killed: false, melee };
    let mapT = range;
    if (hit) {
      mapT = hit.timeOfImpact;
      r.end.copy(origin).addScaledVector(dir, mapT);
      r.normal = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
      const tag = this.physics.tags.get(hit.collider.handle);
      if (tag?.kind === 'target') {
        r.targetId = tag.id;
        r.head = tag.part === 'head';
        r.killed = onTargetHit(tag.id, r.head, damageFor(r.head));
      }
    }
    if (remoteHit && r.targetId === null) {
      const p = remoteHit(origin, dir, mapT, pad);
      if (p) {
        r.playerId = p.id;
        r.head = p.head;
        r.end.copy(origin).addScaledVector(dir, p.t);
        r.normal = null;
      }
    }
    if (melee && r.targetId === null && r.playerId === null) r.normal = null; // knife whiffs leave no bullet hole
    return r;
  }
}
