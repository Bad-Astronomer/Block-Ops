import * as THREE from 'three';
import { PLAYER, WEAPONS } from '@blockops/shared';
import { WEAPON_MATERIAL, loadWeaponModel } from '../WeaponModels.ts';
import { RAIL_PAIRS, visualFor } from '../../game/WeaponCatalog.ts';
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
  /** Right hand: how far down the model it holds (fraction of the bottom half; default 0.55). */
  gripDrop?: number;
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
  knife: { scale: 1.5, x: 0.3, y: -0.32, rear: -0.22, twist: -0.2, grip: 0.36, support: null, pitchMul: 0.5 }, // grip: on the karambit handle, ahead of the finger ring
  // Grenade: one hand, upright in the fist, low in front of the right side of the chest.
  grenade: { scale: 2.2, x: 0.26, y: -0.26, rear: -0.24, twist: -0.2, grip: 0.5, support: null, pitchMul: 0.4, gripDrop: 1.5 }, // big + on top of the fist, so it reads at range
};
/** Per-gun tweaks where a model's layout differs from its class (bullpup: grip and handguard sit further forward). */
const HOLD_GUN: Record<string, Partial<Hold>> = {
  bx: { grip: 0.5, support: 0.76 },
  hornet: { grip: 0.42, support: 0.72 },
  auto12: { grip: 0.28 },
  sixer: { grip: 0.22, support: 0.22 },
  // The Twins: one in each hand, square to the front (the guns sit TWINS_X either side of the middle).
  twins: { x: 0, twist: 0, rear: -0.4 },
};
/** The Twins (owner, 2026-12-16): how far each pistol is from the middle of the chest (m), turned in and canted over. */
const TWINS_X = 0.17, TWINS_TOE = 0.1, TWINS_CANT = 0.45;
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

/**
 * Per-frame animation input from the caller (RemotePlayers fills one object per player and reuses it).
 * moveX / moveZ: movement direction relative to the facing (x = right, z = back; forward is −z), unit or 0.
 */
export interface CharacterAnim {
  moveX: number;
  moveZ: number;
  sprinting: boolean;
  ads: boolean;
  reloading: boolean;
  /** Grenade: pin pulled and held (wind-up / cooking). */
  cooking?: boolean;
}
const NO_ANIM: CharacterAnim = { moveX: 0, moveZ: -1, sprinting: false, ads: false, reloading: false, cooking: false };

/** Action timings (seconds). */
const KICK_TIME = 0.12;
const SWITCH_TIME = 0.4;
const SLASH_TIME = 0.36;
const STAB_TIME = 0.42;
/** Grenade throw: overhand swing forward, then recover. RELEASE = share of the throw when it leaves the hand. */
const THROW_TIME = 0.5;
const THROW_SWING = 0.3;
const THROW_RELEASE = 0.2;
/**
 * Grenade poses (aim-frame offsets on top of the grenade hold): WIND = pin pulled, arm cocked back above the shoulder,
 * left arm pointing ahead; FWD = the end of the overhand swing, arm out in front and low.
 */
const NADE_WIND = { x: 0.1, y: 0.56, z: 0.5, pitch: 0.6, twist: -0.45 };
const NADE_FWD = { x: -0.06, y: 0.12, z: -0.42, pitch: -0.7, twist: 0.4 };
/** Left hand pointing at the target during the wind-up (body frame). */
const NADE_POINT = new THREE.Vector3(-0.12, 0.78, -0.52);
/** Wind-up: the throwing elbow comes up and out to the side. */
const POLE_ELBOW_UP = new THREE.Vector3(1, -0.15, 0.35);
const poleNade = new THREE.Vector3();
const CYCLE = { bolt: { start: 0.12, time: 0.6 }, pump: { start: 0.08, time: 0.36 } };
/** Reload hand loop (s): full magazines (hand to the mag well, down to the pouch, back) / one shell at a time. */
const MAG_LOOP = 1.0;
const SHELL_LOOP = 0.45;

const SWING_OUT = { yaw: 0, pitch: 0, x: 0, z: 0, twist: 0 };
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const tmpV = new THREE.Vector3();
const POUCH = new THREE.Vector3(-0.12, 0.28, -0.16); // left-hand pouch / belt, body frame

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
  /** The Twins (owner, 2026-12-16): the left hand's pistol (the same model mirrored), its suppressor and rail item. */
  private gunL: THREE.Mesh;
  private dual = false;
  private supL: THREE.Mesh | null = null;
  private railGroupL: THREE.Group | null = null;
  private railEmitterL: THREE.Vector3 | null = null;
  private opticId: string | null = null;
  private opticGroup: THREE.Group | null = null;
  private muzzle = new THREE.Vector3();
  private walkPhase = 0;
  private crouch = 0;
  private slide = 0;
  private air = 0;
  private idleT = Math.random() * 10;
  private flashT = 0;
  // Animation state (CH4).
  private kickT = 0;
  private cycleKind: 'bolt' | 'pump' | null = null;
  private cycleT = 99;
  private lastFire = -1;
  private swingT = 99;
  private swingStab = false;
  private switchT = 99;
  /** Grenade in hand (wind-up / throw animate), wind-up blend, throw clock. */
  private isNade = false;
  private cookB = 0;
  private throwT = 99;
  private reloadB = 0;
  private reloadClock = 0;
  private shellReload = false;
  private sprintB = 0;
  private adsB = 0;
  private landT = 0;
  private wasGrounded = true;
  private moveX = 0;
  private moveZ = -1;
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
    this.gunL = new THREE.Mesh(new THREE.BufferGeometry(), WEAPON_MATERIAL);
    this.gunL.castShadow = true;
    this.gunL.visible = false;
    this.gunL.scale.x = -1;
    this.aim.add(this.gunL);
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
    const lit = !!this.outline?.visible;
    this.dropHighlight(); // rebuilt on the new texture / skeleton
    if (lit) queueMicrotask(() => this.setHighlight(true));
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

  /** A shot (third person): recoil kick, then a bolt / pump cycle on guns that have one. */
  fire() {
    this.kickT = 1;
    this.sprintB = 0; // firing ends the sprint: straight to the firing pose, no easing out of the run pose
    if (this.cycleKind && this.idleT - this.lastFire > 0.1) this.cycleT = 0; // shotgun pellets arrive as several shots
    this.lastFire = this.idleT;
  }

  /** A knife swing (slash or stab). */
  swing(stab: boolean) {
    this.swingT = 0;
    this.swingStab = stab;
  }

  /** A grenade left their hand (third person): overhand swing from the wind-up. */
  throwNade() {
    if (!this.isNade) return;
    this.throwT = 0;
    this.cookB = 0; // the swing starts from the full wind-up itself
  }

  /**
   * Killcam highlight (owner: an outline, not a tint): a red outline where you can see them, and a see-through red
   * silhouette where walls hide them. Two extra skinned meshes on the same skeleton, made on first use.
   */
  private outline: THREE.SkinnedMesh | null = null;
  private xray: THREE.SkinnedMesh | null = null;
  setHighlight(on: boolean) {
    if (on && !this.outline) {
      const geo = this.mesh.geometry;
      ensureOutlineNormals(geo);
      const make = (mat: THREE.Material, order: number) => {
        const m = new THREE.SkinnedMesh(geo, mat);
        m.bind(this.mesh.skeleton, this.mesh.bindMatrix);
        m.frustumCulled = false;
        m.renderOrder = order;
        this.mesh.add(m); // same transform as the body, so the skinning lines up exactly
        return m;
      };
      this.outline = make(outlineMaterial(this.material.map), 1);
      this.outline.onBeforeRender = scaleOutline;
      this.xray = make(xrayMaterial(this.material.map), 2);
    }
    if (this.outline) this.outline.visible = on;
    if (this.xray) this.xray.visible = on;
    // The visible body marks the stencil so the silhouette only shows where walls hide them (not over their own arms).
    markStencil(this.material, on);
  }
  private dropHighlight() {
    for (const m of [this.outline, this.xray]) {
      if (!m) continue;
      this.mesh.remove(m);
      (m.material as THREE.Material).dispose();
    }
    this.outline = this.xray = null;
  }

  /** Brief white flash (practice dummies when hit). */
  flash(seconds = 0.08) {
    this.flashT = seconds;
  }

  setColor(_color: number) {
    // Kept for API compatibility: characters are coloured by their skin.
  }

  /** Show the model of the weapon this player holds (shared, cached geometry). null = empty hands. */
  /** On a machine gun (Zombies): their own weapon put away, both hands on its spade grips (world points). */
  private mounted = false;
  private mountL = new THREE.Vector3();
  private mountR = new THREE.Vector3();
  setMounted(left: THREE.Vector3 | null, right?: THREE.Vector3) {
    this.mounted = !!left && !!right;
    if (left && right) { this.mountL.copy(left); this.mountR.copy(right); }
    this.aim.visible = !this.mounted;
  }

  setWeapon(id: string | null) {
    if ((id ?? '') === this.weaponId) return;
    if (this.weaponId) this.switchT = 0; // weapon switch (not the first weapon): the new one comes up from low
    this.weaponId = id ?? '';
    const def = id ? WEAPONS[id === 'knife' ? 'karambit' : id] : undefined;
    const gun = def?.kind === 'gun' ? def : null;
    this.cycleKind = gun?.class === 'sniper' && gun.unscopeOnShot ? 'bolt' : id === 'breacher' ? 'pump' : null;
    this.shellReload = !!gun?.shellReload;
    this.cycleT = 99;
    this.reloadClock = 0;
    this.throwT = 99;
    this.cookB = 0;
    this.gun.scale.setScalar(1);
    this.isNade = def?.kind === 'grenade';
    this.dual = !!gun?.dual;
    this.gunL.visible = false;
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
      this.gun.position.set(this.dual ? TWINS_X : 0, 0, -wm.box.max.z);
      this.gun.rotation.set(0, this.dual ? TWINS_TOE : 0, this.dual ? TWINS_CANT : 0);
      this.gun.visible = true;
      if (this.dual) {
        this.gunL.geometry = wm.geometry;
        this.gunL.position.set(-TWINS_X, 0, -wm.box.max.z);
        this.gunL.rotation.set(0, -TWINS_TOE, -TWINS_CANT);
        this.gunL.visible = true;
      }
      this.gun.updateMatrix(); // (the hands read these before the first render)
      this.gunL.updateMatrix();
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
    if (this.railGroupL) {
      this.gunL.remove(this.railGroupL);
      this.railGroupL = null;
      this.railEmitterL = null;
    }
    if (!this.hold || !this.weaponId) return;
    const v = visualFor(this.weaponId);
    const mount = v.mounts?.rail;
    if (!this.railId || !mount) return;
    const hold = holdFor(this.weaponId, v.kind);
    const id = this.railId, weapon = this.weaponId;
    const pair = RAIL_PAIRS[id];
    if (pair) {
      // The Twins: each part on its own pistol.
      for (const left of [false, true]) {
        const part = left ? pair.left : pair.right;
        if (!part) continue;
        void mountRail(part, mount, hold.scale, v.attTheme).then((r) => {
          if (!r || this.railId !== id || this.weaponId !== weapon) return;
          if (left) {
            if (this.railGroupL) return;
            this.railGroupL = r.group;
            this.railEmitterL = r.emitter;
            this.gunL.add(r.group);
          } else {
            if (this.railGroup) return;
            this.railGroup = r.group;
            this.railEmitter = r.emitter;
            this.gun.add(r.group);
          }
        });
      }
      return;
    }
    void mountRail(id, mount, hold.scale, v.attTheme).then((r) => {
      if (!r || this.railId !== id || this.weaponId !== weapon || this.railGroup) return;
      this.railGroup = r.group;
      this.railEmitter = r.emitter;
      this.gun.add(r.group);
    });
  }

  /** World direction the gun's barrel points (follows run / reload poses). */
  barrelDirWorld(out: THREE.Vector3, left = false): THREE.Vector3 {
    const gun = left ? this.gunL : this.gun;
    gun.updateWorldMatrix(true, false);
    return out.set(0, 0, -1).transformDirection(gun.matrixWorld);
  }

  /** World position of the rail emitter (beam / light origin); false without one. `left`: the Twins' left pistol. */
  railEmitterWorld(out: THREE.Vector3, left = false): boolean {
    const em = left ? this.railEmitterL : this.railEmitter;
    if (!em) return false;
    const gun = left ? this.gunL : this.gun;
    gun.updateWorldMatrix(true, false);
    out.copy(em).applyMatrix4(gun.matrixWorld);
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
    if (this.supL) {
      this.gunL.remove(this.supL);
      this.supL = null;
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
      if (this.dual) {
        this.supL = this.suppressor.clone();
        this.gunL.add(this.supL);
      }
    });
  }

  /** Pose for this frame. */
  update(dt: number, pos: THREE.Vector3, yaw: number, pitch: number, speed: number, crouched: boolean, grounded: boolean, sliding: boolean, anim: CharacterAnim = NO_ANIM) {
    this.root.position.copy(pos);
    this.root.rotation.y = yaw;
    const k = Math.min(1, dt * 14);
    this.crouch += ((crouched && !sliding ? 1 : 0) - this.crouch) * k;
    this.slide += ((sliding ? 1 : 0) - this.slide) * k;
    this.air += ((grounded || sliding ? 0 : 1) - this.air) * Math.min(1, dt * 10);
    this.idleT += dt;

    // Action timers and blends.
    this.kickT = Math.max(0, this.kickT - dt / KICK_TIME);
    this.cycleT += dt;
    this.swingT += dt;
    this.switchT += dt;
    this.throwT += dt;
    if (grounded && !this.wasGrounded && !sliding) this.landT = 1;
    this.wasGrounded = grounded;
    this.landT = Math.max(0, this.landT - dt * 5);
    const kb = Math.min(1, dt * 10);
    this.sprintB += ((anim.sprinting && !anim.ads && !sliding ? 1 : 0) - this.sprintB) * kb;
    this.adsB += ((anim.ads && !anim.reloading ? 1 : 0) - this.adsB) * kb;
    this.reloadB += ((anim.reloading ? 1 : 0) - this.reloadB) * kb;
    this.reloadClock = anim.reloading ? this.reloadClock + dt : 0;
    this.cookB += ((anim.cooking && this.isNade && this.throwT >= THROW_TIME ? 1 : 0) - this.cookB) * Math.min(1, dt * 14);
    // Movement direction (smoothed so legs don't snap when strafing changes).
    const mk = Math.min(1, dt * 8);
    this.moveX += (anim.moveX - this.moveX) * mk;
    this.moveZ += (anim.moveZ - this.moveZ) * mk;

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
    pelvis.position.set(0, this.layout.bonePos[BONE.pelvis]!.y * stand + CROUCH.hipY * c + SLIDE.hipY * s + breathe * stand - this.landT * 0.09, CROUCH.back * c + SLIDE.back * s);
    const lean = CROUCH.lean * c + SLIDE.lean * s;
    const sw = this.swingPose();
    // Grenade: wind-up weight (cocked back) and forward-swing weight (throw).
    let nW = this.cookB, nF = 0;
    if (this.isNade && this.throwT < THROW_TIME) {
      const u = this.throwT / THROW_TIME;
      const swing = smooth(u / THROW_SWING);
      nW = 1 - swing;
      nF = u < THROW_SWING ? swing : 1 - smooth((u - THROW_SWING) / (1 - THROW_SWING));
    }
    this.gun.scale.setScalar(this.throwT < THROW_TIME && this.throwT / THROW_TIME > THROW_RELEASE ? 0.001 : 1); // it's in the air now
    const nadeAct = Math.max(nW, nF);
    const twist = (this.hold ? this.hold.twist : 0) * (1 - this.sprintB * 0.5) + sw.twist + NADE_WIND.twist * nW + NADE_FWD.twist * nF;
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
      // Stride along the movement direction (forward, backpedal, strafe), in the character's own frame.
      const sp = Math.sin(ph) * stride;
      fx += this.moveX * sp;
      fz += this.moveZ * sp;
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
    const lowered = 1 - smooth(this.switchT / SWITCH_TIME); // weapon switch: the new weapon comes up from low
    const rb = this.reloadB;
    this.aim.position.set(0, CHEST_Y + (hh?.y ?? 0) + 0.05 * this.adsB - 0.05 * rb - 0.16 * lowered, 0).applyQuaternion(body.quaternion);
    if (hh) {
      this.aim.position.x += hh.x - 0.06 * this.adsB + sw.x;
      this.aim.position.z += hh.rear + 0.035 * this.kickT + sw.z;
      if (nadeAct > 0.001) {
        this.aim.position.x += NADE_WIND.x * nW + NADE_FWD.x * nF;
        this.aim.position.y += NADE_WIND.y * nW + NADE_FWD.y * nF;
        this.aim.position.z += NADE_WIND.z * nW + NADE_FWD.z * nF;
      }
    }
    let ap = pitch * (hh?.pitchMul ?? 1);
    // Sprint: primaries lowered across the chest; secondaries and the knife point down in front (owner).
    const knifeSprint = !!hh && hh.support === null;
    const pistolSprint = !!hh && hh.support === hh.grip;
    ap += ((knifeSprint ? -1.05 : pistolSprint ? -0.8 : -0.75) - ap) * this.sprintB;
    ap += (-0.35 - ap) * rb; // reload: tipped down to see the magazine
    ap += (-1.1 - ap) * lowered;
    ap += 0.12 * this.kickT + sw.pitch;
    ap += (NADE_WIND.pitch - ap) * nW * (1 - this.sprintB) + (NADE_FWD.pitch - ap) * nF;
    this.aim.rotation.set(ap, (knifeSprint ? 0 : pistolSprint ? 0.25 : 0.55) * this.sprintB + sw.yaw, 0.5 * rb, 'YXZ');
    this.aim.updateMatrix();

    // Head: looks along the view, undoing the torso's lean / twist.
    tmpQ.copy(body.quaternion).invert();
    head.quaternion.setFromEuler(tmpE.set(this.headPitch ?? pitch * 0.8, 0, 0)).premultiply(tmpQ);

    // Arms.
    const armR = BONE.armRU, armL = BONE.armLU;
    if (this.mounted) {
      // Both fists on the machine gun's grips: world points into the body's frame.
      body.updateWorldMatrix(true, false);
      tmpM2.copy(body.matrixWorld).invert();
      this.arm(armR, target.copy(this.mountR).applyMatrix4(tmpM2), poleElbowR);
      this.arm(armL, target.copy(this.mountL).applyMatrix4(tmpM2), poleElbowL);
    } else if (this.hold && this.gun.visible) {
      // Hand points on the gun (measured from its back end), moved from the aim frame into the body frame.
      tmpM2.copy(body.matrix).invert().multiply(this.aim.matrix);
      const g = this.gun.position, box = this.gunBox, h = this.hold;
      const pistol = h.support !== null && h.support === h.grip;
      handPoint(box, h.grip, h.gripDrop ?? 0.55, target);
      // (The Twins are turned and canted: the hand goes through the gun's whole transform.)
      if (this.dual) target.applyMatrix4(this.gun.matrix);
      else target.add(g);
      this.boltHand(target, box);
      this.arm(armR, target.applyMatrix4(tmpM2), nW > 0.01 ? poleNade.copy(poleElbowR).lerp(POLE_ELBOW_UP, nW) : poleElbowR);
      if (h.support === null && nadeAct > 0.01 && this.isNade) {
        // Grenade: left arm comes up and points ahead during the wind-up, swings down and back on the throw.
        const a = this.layout.arm;
        joint.copy(this.layout.bonePos[armL]!);
        target.set(joint.x, joint.y - (a.upper + a.grip) * 0.95, joint.z - 0.05).lerp(NADE_POINT, nW * (1 - nF));
        if (nF > 0) target.lerp(tmpV.set(joint.x + 0.05, joint.y - 0.45, joint.z + 0.2), nF * 0.7);
        this.arm(armL, target, poleElbowL);
      } else if (h.support === null) this.restArm(armL, -1, moving);
      else if (this.dual) {
        // The Twins: the left hand on the left pistol's grip (mirrored), reloading or not.
        handPoint(box, h.grip, h.gripDrop ?? 0.55, target).applyMatrix4(this.gunL.matrix).applyMatrix4(tmpM2);
        this.arm(armL, target, poleElbowL);
      } else if (this.reloadB > 0.5) this.reloadHand(armL, box, g, h);
      else if (pistol) {
        pistolSupport(box, h.grip, target).add(g).applyMatrix4(tmpM2);
        this.arm(armL, target, poleElbowL);
      } else if (this.cycleKind === 'pump' && this.cycleT < CYCLE.pump.start + CYCLE.pump.time) {
        // Pump: the left hand racks the fore-end back and forward.
        const u = (this.cycleT - CYCLE.pump.start) / CYCLE.pump.time;
        const back = u <= 0 ? 0 : Math.sin(Math.min(1, u) * Math.PI) * 0.12;
        handPoint(box, h.support - back, 0.35, target).add(g).applyMatrix4(tmpM2);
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

  /** Knife swing offsets for the aim frame (slash: wind-up, sweep across, recover; stab: pull back, thrust, recover). */
  private swingPose(): { yaw: number; pitch: number; x: number; z: number; twist: number } {
    const o = SWING_OUT;
    o.yaw = o.pitch = o.x = o.z = o.twist = 0;
    if (this.hold?.support !== null) return o; // only one-handed (knife) holds swing
    if (this.swingStab) {
      const u = this.swingT / STAB_TIME;
      if (u >= 1) return o;
      const pull = u < 0.3 ? smooth(u / 0.3) : 1 - smooth((u - 0.3) / 0.15);
      const thrust = u < 0.3 ? 0 : u < 0.55 ? smooth((u - 0.3) / 0.25) : 1 - smooth((u - 0.55) / 0.45);
      o.z = 0.12 * pull - 0.4 * thrust;
      o.pitch = 0.35 * thrust;
      o.twist = -0.25 * thrust;
      return o;
    }
    const u = this.swingT / SLASH_TIME;
    if (u >= 1) return o;
    // 0–0.3 wind up to the right and high, 0.3–0.6 sweep across to the left and low, 0.6–1 recover.
    const wind = u < 0.3 ? smooth(u / 0.3) : 1 - smooth((u - 0.3) / 0.3);
    const sweep = u < 0.3 ? 0 : u < 0.6 ? smooth((u - 0.3) / 0.3) : 1 - smooth((u - 0.6) / 0.4);
    o.yaw = -0.9 * wind + 1.0 * sweep;
    o.pitch = 0.9 * wind - 0.1 * sweep;
    o.x = 0.05 * wind - 0.32 * sweep;
    o.z = -0.12 * sweep;
    o.twist = -0.3 * wind + 0.45 * sweep;
    return o;
  }

  /** Bolt guns: after a shot the right hand goes up to the bolt, pulls it back, pushes it home, returns. */
  private boltHand(grip: THREE.Vector3, box: THREE.Box3) {
    if (this.cycleKind !== 'bolt') return;
    const u = (this.cycleT - CYCLE.bolt.start) / CYCLE.bolt.time;
    if (u <= 0 || u >= 1) return;
    const len = box.max.z - box.min.z;
    const up = u < 0.25 ? smooth(u / 0.25) : u < 0.8 ? 1 : 1 - smooth((u - 0.8) / 0.2);
    const back = u < 0.25 ? 0 : u < 0.5 ? smooth((u - 0.25) / 0.25) : u < 0.75 ? 1 - smooth((u - 0.5) / 0.25) : 0;
    grip.y += (box.max.y - grip.y) * 0.8 * up;
    grip.x += 0.06 * up;
    grip.z += -0.06 * len * up + 0.1 * len * back;
  }

  /** Reload: left hand to the magazine well, down to the pouch and back (or feeding shells one at a time). */
  private reloadHand(armL: number, box: THREE.Box3, g: THREE.Vector3, h: Hold) {
    const loop = this.shellReload ? SHELL_LOOP : MAG_LOOP;
    const u = (this.reloadClock % loop) / loop;
    // Gun-side point: magazine well (just ahead of the grip, under the gun) or the loading port.
    handPoint(box, h.grip + (this.shellReload ? 0.18 : 0.12), this.shellReload ? 0.9 : 1.25, target).add(g).applyMatrix4(tmpM2);
    // 0–0.3 at the gun, 0.3–0.55 down to the pouch, 0.55–0.7 at the pouch, 0.7–1 back up.
    const away = u < 0.3 ? 0 : u < 0.55 ? smooth((u - 0.3) / 0.25) : u < 0.7 ? 1 : 1 - smooth((u - 0.7) / 0.3);
    target.lerp(tmpV.copy(POUCH), away);
    this.arm(armL, target, poleElbowL);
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
    this.dropHighlight();
  }
}

/** Killcam highlight colour. */
const HIGHLIGHT = 0xff3b2f;
/** Outline thickness: about this many metres per metre of distance (so it stays ~2 px wide), never under the minimum. */
const OUTLINE_PER_M = 0.0035;
const OUTLINE_MIN = 0.03;
const outlineCamPos = new THREE.Vector3();
const outlineMeshPos = new THREE.Vector3();

/**
 * Smoothed per-corner normals for the outline hull: the blocky parts have one normal per face, so pushing faces out
 * along them would leave gaps at every edge. Average the normals of vertices that share a position on the same bone.
 */
function ensureOutlineNormals(geo: THREE.BufferGeometry) {
  if (geo.getAttribute('outlineNormal')) return;
  const pos = geo.getAttribute('position'), nrm = geo.getAttribute('normal'), si = geo.getAttribute('skinIndex');
  const sums = new Map<string, [number, number, number]>();
  const key = (i: number) => `${si.getX(i)}|${pos.getX(i).toFixed(4)}|${pos.getY(i).toFixed(4)}|${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const v = sums.get(k) ?? [0, 0, 0];
    v[0] += nrm.getX(i);
    v[1] += nrm.getY(i);
    v[2] += nrm.getZ(i);
    sums.set(k, v);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = sums.get(key(i))!;
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    out[i * 3] = v[0] / l;
    out[i * 3 + 1] = v[1] / l;
    out[i * 3 + 2] = v[2] / l;
  }
  geo.setAttribute('outlineNormal', new THREE.BufferAttribute(out, 3));
}

/** Write stencil 1 wherever this material's pixels end up visible. */
function markStencil(m: THREE.Material, on: boolean) {
  m.stencilWrite = on;
  m.stencilRef = 1;
  m.stencilFunc = THREE.AlwaysStencilFunc;
  m.stencilZPass = THREE.ReplaceStencilOp;
}

/** Solid colour that keeps the skin's cut-outs (hat / jacket layer holes) via the texture's alpha. */
function solidFromAlpha(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <map_fragment>',
    '#ifdef USE_MAP\n  diffuseColor.a *= texture2D( map, vMapUv ).a;\n#endif',
  );
}

/** Red hull behind the body, pushed out along the smoothed normals: reads as an outline. */
function outlineMaterial(map: THREE.Texture | null): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: HIGHLIGHT, map, alphaTest: 0.5, side: THREE.BackSide, fog: false });
  markStencil(m, true);
  const width = { value: OUTLINE_MIN };
  m.userData.outlineWidth = width;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.outlineW = width;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 outlineNormal;\nuniform float outlineW;')
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3( position ) + outlineNormal * outlineW;');
    solidFromAlpha(shader);
  };
  return m;
}

/** Keep the outline about the same thickness on screen at any distance. */
function scaleOutline(this: THREE.Object3D, _r: THREE.WebGLRenderer, _s: THREE.Scene, camera: THREE.Camera) {
  const w = ((this as THREE.Mesh).material as THREE.Material).userData.outlineWidth as { value: number };
  const d = outlineCamPos.setFromMatrixPosition(camera.matrixWorld).distanceTo(outlineMeshPos.setFromMatrixPosition(this.matrixWorld));
  w.value = Math.max(OUTLINE_MIN, d * OUTLINE_PER_M);
}

/** Translucent red body drawn only where something is in front of it (behind walls). */
function xrayMaterial(map: THREE.Texture | null): THREE.Material {
  const m = new THREE.MeshBasicMaterial({ color: HIGHLIGHT, map, alphaTest: 0.2, transparent: true, opacity: 0.45, depthWrite: false, depthFunc: THREE.GreaterDepth, fog: false });
  // Only where nothing of them was drawn (stencil ≠ 1): behind walls, not behind their own arms.
  m.stencilWrite = true;
  m.stencilRef = 1;
  m.stencilFunc = THREE.NotEqualStencilFunc;
  m.stencilFail = m.stencilZFail = m.stencilZPass = THREE.KeepStencilOp;
  m.onBeforeCompile = solidFromAlpha;
  return m;
}

/** Standing height check used by tests: the bind pose is exactly the 1.8 m capsule. */
export const CHARACTER_HEIGHT = PLAYER.standHeight;
