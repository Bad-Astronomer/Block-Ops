import * as THREE from 'three';
import { BONE, BONE_COUNT, characterLayout, type CharacterLayout } from './CharacterGeometry.ts';
import { handPoint, holdFor, type Hold } from './Character.ts';
import { solveLimb } from './Ik.ts';

/**
 * First-person arms (TRD-005 CH3): your own skin's arms holding the viewmodel weapon. One rigid-skinned mesh (both
 * skin layers, classic or slim) in the viewmodel camera's space; each frame the hands are put on the gun with
 * two-bone IK, so everything the viewmodel does to the gun (bob, sway, kick, reload dip, sprint, draw) carries the
 * hands with it. Grip points are shared with the third-person character (`handPoint`).
 *
 * Shoulders sit below and behind the camera, off screen. Blocky arms are short, so when a hand target is out of
 * reach the shoulder slides toward it along the same line (invisible: it's off screen) instead of the hand stopping
 * short of the gun.
 */

/** Arm size in first person (1 = the character's real arm, 22 cm thick: far too chunky next to a real-size gun). */
const ARM_SCALE = 0.5;
/**
 * Shoulder anchors in viewmodel-camera space (metres; camera looks down −Z): low and behind the camera, so the
 * forearms come forward into view from the bottom corners (right to the grip, left out to the handguard).
 */
const SHOULDER_R = new THREE.Vector3(0.24, -0.34, 0.22);
const SHOULDER_L = new THREE.Vector3(-0.26, -0.36, 0.12);
/**
 * The Twins (owner, 2026-12-16, from screenshots: "arms straight out with the pistols on them"): each shoulder right
 * behind its gun, so the arm runs straight out along it; thinner arms (`scale`: so close to the eye the usual ones
 * filled the bottom of the screen). Live-tunable.
 */
export const TWINS_SHOULDERS = {
  // (r / l: unused now, the shoulders go on each gun's line: behind().)
  r: new THREE.Vector3(0.16, -0.3, 0.4), l: new THREE.Vector3(-0.16, -0.3, 0.4),
  /** Elbows: down, a little out. */
  poleR: new THREE.Vector3(0.3, -1, 0), poleL: new THREE.Vector3(-0.3, -1, 0),
  scale: 0.36,
};
/** Elbows point down and outward. */
const POLE_R = new THREE.Vector3(0.9, -1, 0.2);
const POLE_L = new THREE.Vector3(-0.9, -1, 0.2);
/** How far down the gun the fists sit (0 = centreline, 1 = bottom of the model). */
const FP_GRIP_DROP = 0.3;
const FP_SUPPORT_DROP = 0.05;
const FP_PISTOL_GRIP_DROP = 0.75;
const FP_PISTOL_SUPPORT_DROP = 1.3;
/**
 * Per-gun first-person hand tweaks where a model's grip sits differently (owner: Service and G-18 are right as they
 * are). grip = fraction from the back end, drop / supportDrop = how far down the model, supportX / supportZ = cupping
 * hand offset as fractions of the gun length.
 */
interface FpHands { grip?: number; drop?: number; supportDrop?: number; supportX?: number; supportZ?: number }
export const FP_GUN_HANDS: Record<string, FpHands> = {
  // Taller grip: the hand sat too low on it.
  handcannon: { grip: 0.25, drop: 0.45, supportDrop: 1.05 },
  // Revolver grip angles back behind the cylinder: the hand clipped the frame diagonally.
  sixer: { grip: 0.14, drop: 0.6, supportDrop: 1.15, supportZ: 0.02 },
  // Grip right at the back of a long slide.
  whisper: { grip: 0.18 },
  // The Twins: the fist round the handle only, under the slide (owner, 2026-12-16: it clipped into the barrel).
  twins: { grip: 0.17, drop: 0.6 },
  // Snipers: the tall scope lifts the model's centreline, so both hands sat high over the stock (owner: lower).
  longbow: { drop: 0.6, supportDrop: 0.75 },
  sparrow: { drop: 0.6, supportDrop: 0.75 },
  // Grenade upright in the fist: hand on the lower body, cap and lever showing above it.
  frag: { drop: 1.0 },
  smoke: { drop: 1.0 },
  flash: { drop: 1.0 },
  molotov: { drop: 0.7 },
};

/** Off-screen point (viewmodel-camera space) the left hand drops to when swapping a mag or fetching a shell. */
const LEFT_AWAY = new THREE.Vector3(-0.12, -0.42, -0.2);
const away = new THREE.Vector3();
const tmpInv = new THREE.Matrix4();
const shoulder = new THREE.Vector3();
const behindPt = new THREE.Vector3();
const downV = new THREE.Vector3();
/** Back from a Twins grip towards the shoulder (camera frame: +z back, −y down): live-tunable. */
export const BACK = new THREE.Vector3(0, -0.3, 1);
const target = new THREE.Vector3();
const dir = new THREE.Vector3();

export class FirstPersonArms {
  readonly mesh: THREE.SkinnedMesh;
  private layout: CharacterLayout;
  private bones: THREE.Bone[] = [];
  private material: THREE.MeshLambertMaterial;
  private hold: Hold | null = null;
  private box = new THREE.Box3();
  private tex: THREE.Texture | null = null;
  /** Hidden with the viewmodel (sniper scope overlay); survives a weapon model finishing loading meanwhile. */
  private hidden = false;
  private weaponId = '';
  /** The Twins (owner, 2026-12-16): the left hand holds a second pistol (Viewmodel passes it to update). */
  private dual = false;
  /** Live-tunable per-gun hand table (dev / scripted checks). */
  readonly gunHands = FP_GUN_HANDS;

  constructor(tex: THREE.Texture, slim = false) {
    this.layout = characterLayout(slim, true);
    this.material = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5 });
    this.tex = tex;
    this.mesh = new THREE.SkinnedMesh(this.layout.geometry, this.material);
    this.mesh.frustumCulled = false; // bones move the arms far from the bind-pose bounds
    this.mesh.scale.setScalar(ARM_SCALE);
    this.mesh.visible = false;
    this.buildSkeleton();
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
    const scale = this.mesh.scale.x;
    this.mesh.scale.setScalar(1);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh.scale.setScalar(scale);
    // Arms hang off the body bone; put its frame at the mesh origin so shoulder positions are plain mesh-local points.
    this.bones[BONE.pelvis]!.position.set(0, 0, 0);
  }

  /** Your skin and arm width. */
  setSkin(tex: THREE.Texture, slim: boolean) {
    if (tex === this.tex && slim === this.layout.slim) return;
    this.tex = tex;
    this.material.map = tex;
    if (slim !== this.layout.slim) {
      this.mesh.remove(this.bones[0]!);
      this.bones = [];
      this.layout = characterLayout(slim, true);
      this.mesh.geometry = this.layout.geometry;
      this.buildSkeleton();
    }
  }

  /** The weapon in hand (catalog id + class) and its model bounds, or null for nothing. */
  setWeapon(id: string | null, kind: string, box: THREE.Box3 | null) {
    this.hold = id && box ? holdFor(id, kind) : null;
    this.weaponId = id ?? '';
    if (box) this.box.copy(box);
    this.mesh.visible = !this.hidden && this.hold !== null;
    // One-handed (knife): hide the left arm by collapsing its bones.
    const oneHand = this.hold?.support === null;
    this.bones[BONE.armLU]!.scale.setScalar(oneHand ? 0 : 1);
  }

  /** Holding the Twins: both arms out, each on its own gun. */
  setDual(on: boolean) {
    this.dual = on;
    this.mesh.scale.setScalar(on ? TWINS_SHOULDERS.scale : ARM_SCALE);
  }

  /** Arm size (the machine gun's arms, in the world camera, are a little heavier than the viewmodel's). */
  setScale(s: number) {
    this.mesh.scale.setScalar(s);
  }

  /**
   * On a machine gun (owner, 2026-12-17: the first-person pose): this set lives on the world camera (the viewmodel is
   * hidden) and puts both fists on the gun's spade grips, world points, from the usual shoulders.
   */
  reachWorld(left: THREE.Vector3, right: THREE.Vector3) {
    this.mesh.visible = true;
    this.bones[BONE.armLU]!.scale.setScalar(1);
    this.mesh.updateWorldMatrix(true, false);
    tmpInv.copy(this.mesh.matrixWorld).invert();
    const cam = this.mesh.parent!;
    this.reachArm(BONE.armRU, SHOULDER_R, target.copy(right).applyMatrix4(tmpInv), POLE_R, cam);
    this.reachArm(BONE.armLU, SHOULDER_L, target.copy(left).applyMatrix4(tmpInv), POLE_L, cam);
  }

  setHidden(hidden: boolean) {
    this.hidden = hidden;
    this.mesh.visible = !hidden && this.hold !== null;
  }

  /**
   * Per-frame hand animation (CH5), set by the viewmodel before update():
   *  leftAt / rightAt  gun-local point for that hand instead of its usual place (mag well, bolt, pump), or null
   *  leftAway          0..1 blend of the left hand toward LEFT_AWAY (off screen: dropping / fetching a mag or shell)
   */
  readonly leftAt = new THREE.Vector3();
  readonly rightAt = new THREE.Vector3();
  useLeftAt = false;
  useRightAt = false;
  leftAway = 0;

  /** The usual hand points on the current gun (gun-local), for the viewmodel's animations to start from. */
  gripPoint(out: THREE.Vector3): THREE.Vector3 {
    const h = this.hold;
    if (!h) return out.set(0, 0, 0);
    // Pistols: low on the grip, so the fist doesn't swallow the frame / slide (owner).
    const t = FP_GUN_HANDS[this.weaponId];
    return handPoint(this.box, t?.grip ?? h.grip, t?.drop ?? (h.support === h.grip ? FP_PISTOL_GRIP_DROP : FP_GRIP_DROP), out);
  }
  supportPoint(out: THREE.Vector3): THREE.Vector3 {
    const h = this.hold;
    if (!h || h.support === null) return out.set(0, 0, 0);
    if (h.support === h.grip) {
      // Cupping hand under and slightly behind the shooting hand (it poked through some pistols' frames).
      const len = this.box.max.z - this.box.min.z;
      const t = FP_GUN_HANDS[this.weaponId];
      handPoint(this.box, t?.grip ?? h.grip, t?.supportDrop ?? FP_PISTOL_SUPPORT_DROP, out);
      out.x -= (t?.supportX ?? 0.1) * len;
      out.z += (t?.supportZ ?? 0.04) * len;
      return out;
    }
    const tl = FP_GUN_HANDS[this.weaponId];
    handPoint(this.box, h.support, tl?.supportDrop ?? FP_SUPPORT_DROP, out);
    out.x = this.box.min.x * 0.6;
    return out;
  }
  get gunBox(): THREE.Box3 {
    return this.box;
  }
  get holdInfo(): Hold | null {
    return this.hold;
  }

  /** Put the hands on the gun. Call after the viewmodel has posed the gun for this frame. */
  update(gun: THREE.Object3D, gunL: THREE.Object3D | null = null) {
    const h = this.hold;
    if (!h || !this.mesh.visible) return;
    gun.updateWorldMatrix(true, false);
    this.mesh.updateWorldMatrix(true, false);
    tmpInv.copy(this.mesh.matrixWorld).invert();
    const cam = this.mesh.parent!; // the viewmodel camera

    // In first person the fists wrap the gun (a hand under it would be below the screen): right fist around the
    // lower receiver, left fist around the handguard, a little to its left side.
    if (this.useRightAt) target.copy(this.rightAt);
    else this.gripPoint(target);
    target.applyMatrix4(gun.matrixWorld).applyMatrix4(tmpInv);
    if (this.dual) this.reachArm(BONE.armRU, this.behind(gun), target, this.gunDown(gun), cam, true);
    else this.reachArm(BONE.armRU, SHOULDER_R, target, POLE_R, cam);

    if (h.support === null) return;
    if (this.dual && gunL) {
      // The Twins: the left fist on the left pistol's grip (the same point on the mirrored gun).
      gunL.updateWorldMatrix(true, false);
      this.gripPoint(target).applyMatrix4(gunL.matrixWorld).applyMatrix4(tmpInv);
      this.reachArm(BONE.armLU, this.behind(gunL), target, this.gunDown(gunL), cam, true);
      return;
    }
    if (this.useLeftAt) target.copy(this.leftAt);
    else this.supportPoint(target);
    target.applyMatrix4(gun.matrixWorld).applyMatrix4(tmpInv);
    if (this.leftAway > 0) target.lerp(away.copy(LEFT_AWAY).applyMatrix4(cam.matrixWorld).applyMatrix4(tmpInv), this.leftAway);
    this.reachArm(BONE.armLU, SHOULDER_L, target, POLE_L, cam);
  }

  /**
   * The Twins (owner, 2026-12-16: "arms straight out, the handles perpendicular to them"): the shoulder on the gun's own
   * line, straight back from the grip (mesh-local), so each arm runs in line with its gun, through the kick and the reload.
   */
  private behind(gun: THREE.Object3D): THREE.Vector3 {
    // Straight back from the grip in the camera's frame (not the gun's), a little below it: the arms sit a touch lower
    // than the guns (owner), and don't swing up into view when the guns tip down for a sprint or the reload (owner:
    // the shoulders showed while sprinting).
    this.gripPoint(behindPt).applyMatrix4(gun.matrixWorld).applyMatrix4(tmpInv);
    return behindPt.addScaledVector(BACK, 3);
  }

  /** A gun's own down (gun-local −y) in mesh space: the Twins' elbows bend that way, so each arm rolls with its gun's cant. */
  private gunDown(gun: THREE.Object3D): THREE.Vector3 {
    return downV.set(0, -1, 0).transformDirection(gun.matrixWorld).transformDirection(tmpInv);
  }

  private reachArm(upper: number, anchor: THREE.Vector3, hand: THREE.Vector3, pole: THREE.Vector3, cam: THREE.Object3D, meshLocal = false) {
    const a = this.layout.arm;
    // Keep a slight bend in the elbow (the Twins: dead straight, owner: "arms straight out").
    const reach = (a.upper + a.grip) * (meshLocal ? 0.999 : 0.92);
    if (meshLocal) shoulder.copy(anchor);
    else shoulder.copy(anchor).applyMatrix4(cam.matrixWorld).applyMatrix4(tmpInv);
    dir.subVectors(hand, shoulder);
    const d = dir.length();
    if (d > reach) shoulder.addScaledVector(dir, (d - reach) / d);
    const up = this.bones[upper]!;
    up.position.copy(shoulder);
    solveLimb(shoulder, hand, pole, a.upper, a.grip, up, this.bones[upper + 1]!);
  }
}
