import * as THREE from 'three';
import { PLAYER } from '@blockops/shared';
import { WEAPON_MATERIAL, loadWeaponModel } from '../WeaponModels.ts';
import { visualFor } from '../../game/WeaponCatalog.ts';
import { mountGrip, mountOptic, mountRail } from '../Optics.ts';
import { BONE, BONE_COUNT, characterLayout, type CharacterLayout } from './CharacterGeometry.ts';
import { solveLimb } from './Ik.ts';

/**
 * A blocky skinned character (docs/design/CHARACTERS.md, ADR-0007): other players and practice dummies.
 * One SkinnedMesh (1 draw call) wearing a 64 × 64 skin, posed procedurally every frame:
 * legs by IK to the feet, arms by IK onto the held weapon, torso lean / twist, head look.
 * Replaces the old flat-colour Avatar; same weapon / attachment API.
 */

/**
 * How each weapon class sits in the hands. Aim frame: origin at the chest, pitched with the view, −Z forward.
 * Guns keep their real proportions (catalog length × `scale`), so a pistol is smaller than an SMG is smaller than a
 * rifle; third person is a bit bigger than real because blocky arms are 22 cm thick and would swallow a real gun.
 * The gun is placed by its stock (`rear` = z of its back end) so every gun meets the shoulder the same way, and the
 * hands go to points measured from the stock as fractions of the gun's length.
 */
interface Hold {
  scale: number;
  /** Gun centreline x / y (aim frame) and z of its back end. */
  x: number;
  y: number;
  rear: number;
  /** Torso twist (rad, negative = left shoulder forward). */
  twist: number;
  /** Right hand (pistol grip) and left hand (handguard) as fractions of the length from the back end; null = one hand. */
  grip: number;
  support: number | null;
  /** How much the aim pitch tilts the weapon (knife: less). */
  pitchMul: number;
}
// Long guns: stock in the right shoulder pocket beside the head (x clears the 0.225 m half-head), sights at cheek level.
const LONG = { scale: 1.2, x: 0.25, y: 0.03, rear: 0.06, twist: -0.75, pitchMul: 1 };
const HOLD: Record<string, Hold> = {
  rifle: { ...LONG, grip: 0.3, support: 0.62 },
  sniper: { ...LONG, grip: 0.28, support: 0.55 },
  shotgun: { ...LONG, grip: 0.24, support: 0.58 },
  smg: { ...LONG, rear: 0.0, grip: 0.36, support: 0.68 },
  // Pistols: two hands at the grip, held out in front of the chest, below the eyes so the head stays visible.
  pistol: { scale: 1.5, x: 0.06, y: -0.06, rear: -0.36, twist: -0.15, grip: 0.3, support: 0.3, pitchMul: 1 },
  // Knife: one hand, low and forward, blade out.
  knife: { scale: 1.5, x: 0.3, y: -0.32, rear: -0.22, twist: -0.2, grip: 0.18, support: null, pitchMul: 0.5 },
};
/** Per-gun tweaks where a model's layout differs from its class (bullpup: grip and handguard sit further forward). */
const HOLD_GUN: Record<string, Partial<Hold>> = {
  bx: { grip: 0.5, support: 0.76 },
  hornet: { grip: 0.42, support: 0.72 },
  auto12: { grip: 0.28 },
  sixer: { grip: 0.22, support: 0.22 },
};
export const holdFor = (id: string, kind: string): Hold => ({ ...(HOLD[kind] ?? HOLD.rifle!), ...HOLD_GUN[id] });

/**
 * Where the hands go on a weapon model (model space: centred on its bounding box, barrel along −Z), shared by the
 * third-person character and the first-person arms so a gun is held at the same places in both.
 * `frac` = fraction of the length from the back end; `drop` = how far down toward the bottom of the model (0..1).
 */
export function handPoint(box: THREE.Box3, frac: number, drop: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(0, box.min.y * drop, box.max.z - frac * (box.max.z - box.min.z));
}
/** Pistols: the cupping left hand sits just left of and under the shooting hand (offsets scale with the gun). */
export function pistolSupport(box: THREE.Box3, grip: number, out: THREE.Vector3): THREE.Vector3 {
  const len = box.max.z - box.min.z;
  handPoint(box, grip, 0.75, out);
  out.x -= 0.2 * len;
  out.z += 0.05 * len;
  return out;
}
export type { Hold };

/** Chest height the weapon's pivot is measured from (body bone space, metres above the hips). */
const CHEST_Y = 0.6;

/** Crouch: hips low and back, torso leaning forward with the head kept over the feet (matches CHARACTER.crouch). */
const CROUCH = { hipY: 0.3, back: 0.3, lean: 0.6 };
const SLIDE = { hipY: 0.36, back: -0.05, lean: -0.4 };

const tmpM2 = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const joint = new THREE.Vector3();
const target = new THREE.Vector3();
const POLE_KNEE = new THREE.Vector3(0, 0, -1);
const poleElbowR = new THREE.Vector3(0.6, -1, 0.2);
const poleElbowL = new THREE.Vector3(-0.6, -1, 0.2);

export class Character {
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  private layout: CharacterLayout;
  private bones: THREE.Bone[] = [];
  private material: THREE.MeshLambertMaterial;
  /** Aim frame: follows the chest, pitched with the view; the held weapon hangs off it. */
  private aim = new THREE.Object3D();
  private gun: THREE.Mesh;
  private gunBox = new THREE.Box3(new THREE.Vector3(-0.05, -0.05, -0.3), new THREE.Vector3(0.05, 0.05, 0.3));
  private hold: Hold | null = null;
  /** undefined = nothing set yet, '' = empty hands. */
  private weaponId: string | undefined;
  private suppressor: THREE.Mesh | null = null;
  private suppressedOn = false;
  private opticId: string | null = null;
  private opticGroup: THREE.Group | null = null;
  private muzzle = new THREE.Vector3();
  private walkPhase = 0;
  private crouch = 0;
  private slide = 0;
  private air = 0;
  private idleT = Math.random() * 10;
  private flashT = 0;
  /** When set, the head looks at this pitch instead of following the aim (menu stage: gun low, eyes up). */
  headPitch: number | null = null;

  constructor(texture: THREE.Texture, slim = false) {
    this.layout = characterLayout(slim);
    this.material = new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.5 });
    this.mesh = new THREE.SkinnedMesh(this.layout.geometry, this.material);
    this.mesh.castShadow = true;
    this.buildSkeleton();
    this.gun = new THREE.Mesh(new THREE.BufferGeometry(), WEAPON_MATERIAL);
    this.gun.castShadow = true;
    this.gun.visible = false;
    this.aim.add(this.gun);
    this.bones[BONE.pelvis]!.add(this.aim);
    this.root.add(this.mesh);
  }

  private buildSkeleton() {
    const { bonePos, parent } = this.layout;
    for (let i = 0; i < BONE_COUNT; i++) {
      const b = new THREE.Bone();
      b.position.copy(bonePos[i]!);
      this.bones.push(b);
      if (parent[i]! >= 0) this.bones[parent[i]!]!.add(b);
    }
    this.mesh.add(this.bones[0]!);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
  }

  /** Change skin (texture) and arm width. */
  setSkin(texture: THREE.Texture, slim: boolean) {
    this.material.map = texture;
    if (slim !== this.layout.slim) {
      // Rebuild the skeleton for the other arm width (rare: only when a player changes skin).
      const aim = this.aim;
      this.bones[BONE.pelvis]!.remove(aim);
      this.mesh.remove(this.bones[0]!);
      this.bones = [];
      this.layout = characterLayout(slim);
      this.mesh.geometry = this.layout.geometry;
      this.buildSkeleton();
      this.bones[BONE.pelvis]!.add(aim);
    }
  }

  /** Brief white flash (practice dummies when hit). */
  flash(seconds = 0.08) {
    this.flashT = seconds;
  }

  setColor(_color: number) {
    // Kept for API compatibility: characters are coloured by their skin.
  }

  /** Show the model of the weapon this player holds (shared, cached geometry). null = empty hands. */
  setWeapon(id: string | null) {
    if ((id ?? '') === this.weaponId) return;
    this.weaponId = id ?? '';
    if (!id) {
      this.hold = null;
      this.gun.visible = false;
      return;
    }
    const visual = visualFor(id);
    const hold = holdFor(id, visual.kind);
    this.hold = hold;
    void loadWeaponModel(visual.file, visual.length * hold.scale).then((wm) => {
      if (this.weaponId !== id) return; // switched again while loading
      this.muzzle.copy(wm.muzzle);
      this.gunBox.copy(wm.box);
      this.applySuppressor();
      this.applyGrip();
      this.applyRail();
      this.applyOptic();
      this.gun.geometry = wm.geometry;
      this.gun.material = WEAPON_MATERIAL;
      // The aim frame pivots at the gun's back end (see update), so the model sits in front of it.
      this.gun.position.set(0, 0, -wm.box.max.z);
      this.gun.visible = true;
    });
  }

  /** The optic on this player's current gun (roster attachments), or null for iron sights. */
  setOptic(id: string | null) {
    if (id === this.opticId) return;
    this.opticId = id;
    this.applyOptic();
  }

  private applyOptic() {
    if (this.opticGroup) {
      this.gun.remove(this.opticGroup);
      this.opticGroup = null;
    }
    if (!this.hold || !this.weaponId) return;
    const v = visualFor(this.weaponId);
    const mount = v.mounts?.optic;
    if (!this.opticId || !mount) return;
    const hold = holdFor(this.weaponId, v.kind);
    const id = this.opticId, weapon = this.weaponId;
    void mountOptic(id, mount, hold.scale, false, v.attTheme).then((o) => {
      if (!o || this.opticId !== id || this.weaponId !== weapon || this.opticGroup) return;
      this.opticGroup = o.group;
      this.gun.add(o.group);
    });
  }

  private gripId: string | null = null;
  private gripGroup: THREE.Group | null = null;

  /** The foregrip on this player's current gun (roster attachments), or null. */
  setGrip(id: string | null) {
    if (id === this.gripId) return;
    this.gripId = id;
    this.applyGrip();
  }

  private applyGrip() {
    if (this.gripGroup) {
      this.gun.remove(this.gripGroup);
      this.gripGroup = null;
    }
    if (!this.hold || !this.weaponId) return;
    const v = visualFor(this.weaponId);
    const mount = v.mounts?.underbarrel;
    if (!this.gripId || !mount) return;
    const hold = holdFor(this.weaponId, v.kind);
    const id = this.gripId, weapon = this.weaponId;
    void mountGrip(id, mount, hold.scale, v.attTheme).then((g) => {
      if (!g || this.gripId !== id || this.weaponId !== weapon || this.gripGroup) return;
      this.gripGroup = g;
      this.gun.add(g);
    });
  }

  private railId: string | null = null;
  private railGroup: THREE.Group | null = null;
  private railEmitter: THREE.Vector3 | null = null;

  /** The laser / flashlight on this player's current gun (roster attachments), or null. */
  setRail(id: string | null) {
    if (id === this.railId) return;
    this.railId = id;
    this.applyRail();
  }

  private applyRail() {
    if (this.railGroup) {
      this.gun.remove(this.railGroup);
      this.railGroup = null;
      this.railEmitter = null;
    }
    if (!this.hold || !this.weaponId) return;
    const v = visualFor(this.weaponId);
    const mount = v.mounts?.rail;
    if (!this.railId || !mount) return;
    const hold = holdFor(this.weaponId, v.kind);
    const id = this.railId, weapon = this.weaponId;
    void mountRail(id, mount, hold.scale, v.attTheme).then((r) => {
      if (!r || this.railId !== id || this.weaponId !== weapon || this.railGroup) return;
      this.railGroup = r.group;
      this.railEmitter = r.emitter;
      this.gun.add(r.group);
    });
  }

  /** World direction the gun's barrel points (follows run / reload poses). */
  barrelDirWorld(out: THREE.Vector3): THREE.Vector3 {
    this.gun.updateWorldMatrix(true, false);
    return out.set(0, 0, -1).transformDirection(this.gun.matrixWorld);
  }

  /** World position of the rail emitter (beam / light origin); false without one. */
  railEmitterWorld(out: THREE.Vector3): boolean {
    if (!this.railEmitter) return false;
    this.gun.updateWorldMatrix(true, false);
    out.copy(this.railEmitter).applyMatrix4(this.gun.matrixWorld);
    return true;
  }

  /** Show/hide the suppressor on this player's gun (snapshot flag). */
  setSuppressed(on: boolean) {
    if (on === this.suppressedOn) return;
    this.suppressedOn = on;
    this.applySuppressor();
  }

  private applySuppressor() {
    if (this.suppressor) {
      this.gun.remove(this.suppressor);
      this.suppressor = null;
    }
    if (!this.hold || !this.weaponId) return;
    const v = visualFor(this.weaponId);
    if (!this.suppressedOn || !v.suppressor) return;
    const hold = holdFor(this.weaponId, v.kind);
    const len = v.suppressor.length * hold.scale;
    const id = this.weaponId;
    void loadWeaponModel(v.suppressor.file, len).then((sm) => {
      if (this.weaponId !== id || !this.suppressedOn || this.suppressor) return;
      this.suppressor = new THREE.Mesh(sm.geometry, WEAPON_MATERIAL);
      this.suppressor.position.set(this.muzzle.x, this.muzzle.y, this.muzzle.z - len / 2 + 0.006);
      this.gun.add(this.suppressor);
    });
  }

  /** Pose for this frame. */
  update(dt: number, pos: THREE.Vector3, yaw: number, pitch: number, speed: number, crouched: boolean, grounded: boolean, sliding: boolean) {
    this.root.position.copy(pos);
    this.root.rotation.y = yaw;
    const k = Math.min(1, dt * 14);
    this.crouch += ((crouched && !sliding ? 1 : 0) - this.crouch) * k;
    this.slide += ((sliding ? 1 : 0) - this.slide) * k;
    this.air += ((grounded || sliding ? 0 : 1) - this.air) * Math.min(1, dt * 10);
    this.idleT += dt;

    if (this.flashT > 0) {
      this.flashT -= dt;
      this.material.emissive.setScalar(this.flashT > 0 ? 0.6 : 0);
    }

    const b = this.bones;
    const pelvis = b[BONE.pelvis]!, body = b[BONE.body]!, head = b[BONE.head]!;
    const c = this.crouch, s = this.slide;
    const stand = 1 - c - s;

    // Hips and torso.
    const breathe = Math.sin(this.idleT * 1.6) * 0.006;
    pelvis.position.set(0, this.layout.bonePos[BONE.pelvis]!.y * stand + CROUCH.hipY * c + SLIDE.hipY * s + breathe * stand, CROUCH.back * c + SLIDE.back * s);
    const lean = CROUCH.lean * c + SLIDE.lean * s;
    const twist = this.hold ? this.hold.twist : 0;
    body.rotation.set(-lean, twist, 0, 'YXZ');

    // Legs: IK to the feet. Stride follows distance travelled.
    const moving = grounded && !sliding ? Math.min(1, speed / 6) : 0;
    this.walkPhase += dt * speed * 1.7;
    const stride = (0.28 - 0.1 * c) * moving;
    const lift = 0.12 * moving;
    for (const side of [1, -1] as const) {
      const ph = this.walkPhase + (side > 0 ? 0 : Math.PI);
      const hipBone = side > 0 ? BONE.legRU : BONE.legLU;
      const hx = this.layout.bonePos[hipBone]!.x;
      let fx = hx * (1 + c * 0.6), fy = 0, fz = 0;
      fz += -Math.sin(ph) * stride;
      fy += Math.max(0, Math.cos(ph)) * lift;
      fz += c * (side > 0 ? -0.06 : 0.1);
      fy += this.air * 0.2;
      fz += this.air * (side > 0 ? -0.1 : 0.12);
      if (s > 0) {
        fz = fz * (1 - s) + s * (side > 0 ? -0.55 : 0.12);
        fy = fy * (1 - s) + s * (side > 0 ? 0.08 : 0.02);
      }
      joint.copy(this.layout.bonePos[hipBone]!);
      target.set(fx - pelvis.position.x, fy - pelvis.position.y, fz - pelvis.position.z);
      solveLimb(joint, target, POLE_KNEE, this.layout.leg.upper, this.layout.leg.lower, b[hipBone]!, b[hipBone + 1]!);
    }

    // Aim frame: pivots at the weapon's back end (stock at the shoulder / pistol in the hands), which follows the
    // chest through crouch / slide lean, pitched with the view. Pelvis frame = only the player's yaw. Pivoting at the
    // stock keeps it at the cheek when looking up or down instead of swinging the gun through the head.
    body.updateMatrix();
    const hh = this.hold;
    this.aim.position.set(0, CHEST_Y + (hh?.y ?? 0), 0).applyQuaternion(body.quaternion);
    if (hh) {
      this.aim.position.x += hh.x;
      this.aim.position.z += hh.rear;
    }
    this.aim.rotation.set(pitch * (this.hold?.pitchMul ?? 1), 0, 0);
    this.aim.updateMatrix();

    // Head: looks along the view, undoing the torso's lean / twist.
    tmpQ.copy(body.quaternion).invert();
    head.quaternion.setFromEuler(tmpE.set(this.headPitch ?? pitch * 0.8, 0, 0)).premultiply(tmpQ);

    // Arms.
    const armR = BONE.armRU, armL = BONE.armLU;
    if (this.hold && this.gun.visible) {
      // Hand points on the gun (measured from its back end), moved from the aim frame into the body frame.
      tmpM2.copy(body.matrix).invert().multiply(this.aim.matrix);
      const g = this.gun.position, box = this.gunBox, h = this.hold;
      const pistol = h.support !== null && h.support === h.grip;
      handPoint(box, h.grip, 0.55, target).add(g).applyMatrix4(tmpM2);
      this.arm(armR, target, poleElbowR);
      if (h.support === null) this.restArm(armL, -1, moving);
      else if (pistol) {
        pistolSupport(box, h.grip, target).add(g).applyMatrix4(tmpM2);
        this.arm(armL, target, poleElbowL);
      } else {
        // Handguard: slide back toward the grip until the left arm can reach it (short blocky arms, long guns).
        const reach = this.layout.arm.upper + this.layout.arm.grip - 0.01;
        joint.copy(this.layout.bonePos[armL]!);
        let f = h.support;
        for (let i = 0; i < 8; i++) {
          handPoint(box, f, 0.35, target).add(g).applyMatrix4(tmpM2);
          if (target.distanceTo(joint) <= reach || f <= h.grip + 0.12) break;
          f -= (h.support - h.grip - 0.12) / 8;
        }
        this.arm(armL, target, poleElbowL);
      }
    } else {
      this.restArm(armR, 1, moving);
      this.restArm(armL, -1, moving);
    }
  }

  private arm(upper: number, hand: THREE.Vector3, pole: THREE.Vector3) {
    const a = this.layout.arm;
    joint.copy(this.layout.bonePos[upper]!);
    solveLimb(joint, hand, pole, a.upper, a.grip, this.bones[upper]!, this.bones[upper + 1]!);
  }

  /** Empty hand: hangs and swings against the legs. */
  private restArm(upper: number, side: 1 | -1, moving: number) {
    const swing = Math.sin(this.walkPhase + (side > 0 ? Math.PI : 0)) * 0.6 * moving;
    const sway = Math.sin(this.idleT * 1.6 + side) * 0.03;
    this.bones[upper]!.rotation.set(swing + this.crouch * 0.5, 0, side * (0.06 + sway));
    this.bones[upper + 1]!.rotation.set(0.15 + this.crouch * 0.4, 0, 0);
  }

  dispose() {
    this.material.dispose();
  }
}

/** Standing height check used by tests: the bind pose is exactly the 1.8 m capsule. */
export const CHARACTER_HEIGHT = PLAYER.standHeight;
