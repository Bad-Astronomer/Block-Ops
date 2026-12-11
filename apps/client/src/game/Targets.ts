import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { TargetDef } from '@blockops/shared';
import type { Physics } from './Physics.ts';

/**
 * Blocky training dummies with separate head/body hitboxes. Rendered as two
 * InstancedMeshes (all bodies = 1 draw call, all heads = 1 draw call).
 */
const BODY = { w: 0.7, h: 1.35, d: 0.4 };
const HEAD = { s: 0.42 };
const MAX_HP = 100;
const RESPAWN = 2.5;

interface Target {
  def: TargetDef;
  hp: number;
  dead: number; // seconds until respawn, 0 = alive
  flash: number;
  t: number;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  fall: number; // 0..1 knock-down animation
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
}

export class Targets {
  readonly group = new THREE.Group();
  private list: Target[] = [];
  private bodies: THREE.InstancedMesh;
  private heads: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private c = new THREE.Color();

  constructor(physics: Physics, defs: TargetDef[]) {
    const bodyGeo = new THREE.BoxGeometry(BODY.w, BODY.h, BODY.d).translate(0, BODY.h / 2, 0);
    const headGeo = new THREE.BoxGeometry(HEAD.s, HEAD.s, HEAD.s).translate(0, BODY.h + HEAD.s / 2 + 0.02, 0);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.bodies = new THREE.InstancedMesh(bodyGeo, mat, defs.length);
    this.heads = new THREE.InstancedMesh(headGeo, mat, defs.length);
    for (const im of [this.bodies, this.heads]) {
      im.castShadow = true;
      im.receiveShadow = true;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      this.group.add(im);
    }

    defs.forEach((def, id) => {
      const pos = new THREE.Vector3(...def.p);
      const body = physics.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z),
      );
      const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(def.yaw));
      body.setRotation(yawQ, true);
      const bodyCol = physics.world.createCollider(
        RAPIER.ColliderDesc.cuboid(BODY.w / 2, BODY.h / 2, BODY.d / 2).setTranslation(0, BODY.h / 2, 0),
        body,
      );
      const headCol = physics.world.createCollider(
        RAPIER.ColliderDesc.cuboid(HEAD.s / 2, HEAD.s / 2, HEAD.s / 2).setTranslation(0, BODY.h + HEAD.s / 2 + 0.02, 0),
        body,
      );
      physics.tags.set(bodyCol.handle, { kind: 'target', id, part: 'body' });
      physics.tags.set(headCol.handle, { kind: 'target', id, part: 'head' });
      this.list.push({ def, hp: MAX_HP, dead: 0, flash: 0, t: id * 1.3, pos, prevPos: pos.clone(), fall: 0, body, colliders: [bodyCol, headCol] });
    });
  }

  /** Apply damage. Returns true if this hit killed the target. */
  damage(id: number, amount: number): boolean {
    const t = this.list[id];
    if (!t || t.dead > 0) return false;
    t.hp -= amount;
    t.flash = 0.08;
    if (t.hp <= 0) {
      t.dead = RESPAWN;
      for (const c of t.colliders) c.setEnabled(false);
      return true;
    }
    return false;
  }

  tick(dt: number) {
    for (const t of this.list) {
      t.prevPos.copy(t.pos);
      t.flash = Math.max(0, t.flash - dt);
      if (t.dead > 0) {
        t.dead -= dt;
        t.fall = Math.min(1, t.fall + dt * 5);
        if (t.dead <= 0) {
          t.dead = 0;
          t.hp = MAX_HP;
          t.fall = 0;
          for (const c of t.colliders) c.setEnabled(true);
        }
        continue;
      }
      const s = t.def.strafe;
      if (s) {
        t.t += dt;
        const yaw = THREE.MathUtils.degToRad(t.def.yaw);
        const off = Math.sin((t.t * s.speed) / s.range) * s.range;
        t.pos.set(t.def.p[0] + Math.cos(yaw) * off, t.def.p[1], t.def.p[2] - Math.sin(yaw) * off);
        t.body.setNextKinematicTranslation(t.pos);
      }
    }
  }

  render(alpha: number) {
    this.list.forEach((t, i) => {
      this.v.lerpVectors(t.prevPos, t.pos, alpha);
      const fall = t.fall * t.fall;
      this.e.set(-fall * Math.PI * 0.5, THREE.MathUtils.degToRad(t.def.yaw), 0, 'YXZ');
      this.q.setFromEuler(this.e);
      const sc = t.dead > 0 && t.dead < 0.3 ? t.dead / 0.3 : 1;
      this.one.setScalar(Math.max(sc, 0.001));
      this.m.compose(this.v, this.q, this.one);
      this.bodies.setMatrixAt(i, this.m);
      this.heads.setMatrixAt(i, this.m);
      const hpk = t.hp / MAX_HP;
      if (t.flash > 0) this.c.setRGB(1, 1, 1);
      else this.c.setHex(0xe8553e).lerp(this.c.clone().setHex(0x5a6b7d), 1 - hpk);
      this.bodies.setColorAt(i, this.c);
      if (t.flash > 0) this.c.setRGB(1, 1, 1);
      else this.c.setHex(0xf3c79a);
      this.heads.setColorAt(i, this.c);
    });
    for (const im of [this.bodies, this.heads]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
}
