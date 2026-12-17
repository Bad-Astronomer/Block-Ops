import * as THREE from 'three';
import { BONE, BONE_COUNT, characterLayout } from '../character/CharacterGeometry.ts';
import { INJURY, rollLook, zombieSkin, type ZombieSkinId } from './ZombieSkins.ts';

/**
 * A zombie (docs/design/ZOMBIES.md, TRD-006 §4.5): the player character mesh (one SkinnedMesh, one draw call) with a
 * zombie skin, a glow map for the eyes, and its own lean procedural animator — no weapons, no IK.
 *
 * Owner direction (2026-12-13): **twitchy, scary, cursed, unnatural; some sprint, some lunge.** The animator layers:
 *  1. posture   — per-zombie broken-neck tilt, hunch, a limp side, one dead arm
 *  2. gait      — shamble (dragging limp) → jog → sprint (arms trailing, chin up), or crawl
 *  3. actions   — swipe, lunge (coil → leap → land), tear (barricade), stagger, death + head-off, rise, scream
 *  4. the curse — random snap-twitches (fast in, hold, slow out) and stop-motion freezes where the pose skips frames
 */
export type ZombieKind = 'shambler' | 'sprinter' | 'lunger' | 'crawler' | 'gasser' | 'brute' | 'sapper';

export interface ZombieKindDef {
  kind: ZombieKind;
  name: string;
  skins: ZombieSkinId[];
  /** Whole-body scale. */
  scale: number;
  /** Lab chase speed (m/s) — the server will own real speeds (TRD-006 §6). */
  speed: number;
  /** Twitches per second (average). */
  twitch: number;
}

export const ZOMBIE_KINDS: Record<ZombieKind, ZombieKindDef> = {
  shambler: { kind: 'shambler', name: 'Shambler', skins: ['tommy', 'gasmask', 'bandaged', 'bare', 'greatcoat'], scale: 1, speed: 1.4, twitch: 1.1 },
  sprinter: { kind: 'sprinter', name: 'Sprinter', skins: ['stormer', 'bare', 'tommy'], scale: 1, speed: 7.2, twitch: 1.6 },
  lunger: { kind: 'lunger', name: 'Lunger', skins: ['stormer', 'bandaged', 'gasmask'], scale: 1, speed: 3.2, twitch: 1.8 },
  crawler: { kind: 'crawler', name: 'Crawler', skins: ['tommy', 'bare', 'greatcoat', 'gasmask'], scale: 1, speed: 1.6, twitch: 1.4 },
  gasser: { kind: 'gasser', name: 'Gasser', skins: ['gasser', 'gasserResp', 'gasserBare'], scale: 1.08, speed: 1.6, twitch: 0.8 },
  brute: { kind: 'brute', name: 'Brute', skins: ['brute', 'butcher', 'armoured'], scale: 1.38, speed: 2.0, twitch: 0.5 },
  sapper: { kind: 'sapper', name: 'Sapper', skins: ['sapper'], scale: 1, speed: 2.6, twitch: 1.2 },
};

/** Things the caller can ask for. */
export type ZombieAction = 'swipe' | 'lunge' | 'stagger' | 'scream' | 'rise';

const N = BONE_COUNT;
const PI = Math.PI;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x); };
/** 0 → 1 → 0 over [0, 1]: quick rise, hold, fall. */
const bump = (t: number, a: number, b: number, c: number) => (t < a ? smooth(t / a) : t < b ? 1 : 1 - smooth((t - b) / (c - b)));

interface Twitch {
  bone: number;
  x: number;
  y: number;
  z: number;
  t: number;
  hold: number;
}

const LUNGE_COIL = 0.38;
const SWIPE_TIME = 0.62;
const STAGGER_TIME = 0.45;
const SCREAM_TIME = 1.1;
const RISE_TIME = 1.6;

export class Zombie {
  readonly root = new THREE.Group();
  /** Death fall / rise pivot between the root (feet, yaw) and the mesh. */
  private tilt = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly def: ZombieKindDef;
  readonly material: THREE.MeshLambertMaterial;
  readonly palette: number[];
  private bones: THREE.Bone[] = [];
  private rest: THREE.Vector3[] = [];
  /** Per-bone Euler (x, y, z) this frame. */
  private rot = new Float32Array(N * 3);
  private rand: () => number;

  // character (fixed per zombie)
  private neckRoll: number;
  private neckYaw: number;
  private limp: number; // −1 left, +1 right
  private deadArm: number; // −1 left, 0 none, +1 right
  private armHigh: number;
  private phaseOff: number;
  private glowBase: number;
  /** INJURY bits (missing limbs, face wounds), rolled per zombie. */
  readonly injuries: number;
  /** Headgear + face details (ZombieSkins.rollLook): the voxel head layer. */
  readonly look: number;
  /** Head scale to restore after a head-off death (brutes have small heads). */
  private headRest: THREE.Vector3 | null = null;

  // inputs
  speed = 0;
  airborne = false;
  /** Tearing at a barricade (loop). */
  tearing = false;

  // clocks
  private t = 0;
  private gait = 0;
  private swipeT = 99;
  private swipeArm = 1;
  private lungeT = 99;
  private staggerT = 99;
  private staggerDir = 1;
  private screamT = 99;
  private riseT = 99;
  private deathT = -1;
  private deathDir = -1;
  /** Died at a barricade: sinks into the mud sooner (it was lying across the way in). */
  private quickSink = false;
  private headOff = false;
  private twitches: Twitch[] = [];
  private nextTwitch = 0;
  private freeze = 0;
  private nextFreeze = 0;
  private lodAcc = 0;

  /** `injuries`: INJURY bits to force (the server will send them in Z1); default: rolled from the seed. */
  constructor(kind: ZombieKind, seed = Math.random() * 1e9, skin?: ZombieSkinId, injuries?: number) {
    let s = (Math.floor(seed) % 2147483646) + 1;
    this.rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    this.def = ZOMBIE_KINDS[kind];
    const skinId = skin ?? this.def.skins[Math.floor(this.rand() * this.def.skins.length)]!;
    this.injuries = injuries ?? rollInjuries(kind, this.rand);
    this.look = rollLook(skinId, this.rand);
    const set = zombieSkin(skinId, this.injuries, this.look);
    this.palette = set.palette;
    this.material = new THREE.MeshLambertMaterial({
      map: set.map,
      alphaTest: 0.5,
      emissiveMap: set.glow,
      emissive: new THREE.Color(set.glowColor),
      emissiveIntensity: 1.25,
    });
    this.glowBase = 1.25;
    const layout = characterLayout(false);
    this.mesh = new THREE.SkinnedMesh(set.geometry, this.material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false; // bones move the body far from the bind-pose bounds (crawl, death)
    for (let i = 0; i < N; i++) {
      const b = new THREE.Bone();
      b.position.copy(layout.bonePos[i]!);
      this.rest.push(layout.bonePos[i]!.clone());
      this.bones.push(b);
      if (layout.parent[i]! >= 0) this.bones[layout.parent[i]!]!.add(b);
    }
    this.mesh.add(this.bones[0]!);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.tilt.add(this.mesh);
    this.root.add(this.tilt);

    this.neckRoll = (this.rand() < 0.5 ? -1 : 1) * (0.18 + this.rand() * 0.4);
    this.neckYaw = (this.rand() - 0.5) * 0.5;
    this.limp = this.rand() < 0.5 ? -1 : 1;
    this.deadArm = this.rand() < 0.35 ? (this.rand() < 0.5 ? -1 : 1) : 0;
    this.armHigh = this.rand();
    this.phaseOff = this.rand() * PI * 2;
    const k = this.def.kind;
    const sc = this.def.scale * (k === 'brute' ? 1 : 0.94 + this.rand() * 0.12);
    this.root.scale.setScalar(sc);
    if (k === 'crawler') {
      // Legs gone: hidden (scaled to nothing), the body lies down (see pose).
      for (const b of [BONE.legRU, BONE.legLU]) this.bones[b]!.scale.setScalar(1e-4);
    }
    if (k === 'gasser') {
      // Swollen torso, each one differently (owner: variety): head and arms keep their size; the head a touch small.
      const bx = 1.3 + this.rand() * 0.3, by = 1.05 + this.rand() * 0.15, bz = 1.5 + this.rand() * 0.4;
      this.bones[BONE.body]!.scale.set(bx, by, bz);
      const hs = 0.88 + this.rand() * 0.1;
      this.bones[BONE.head]!.scale.set(hs / bx, hs / by, hs / bz);
      this.headRest = this.bones[BONE.head]!.scale.clone();
      for (const b of [BONE.armRU, BONE.armLU]) this.bones[b]!.scale.set(1 / bx, 1 / by, 1 / bz);
    }
    if (k === 'brute') {
      // Every brute its own hulk (owner: more variety): chest width and depth, a small head sunk between the shoulders,
      // and lopsided arms — one swollen up to 1.45×. Children are counter-scaled so only the intended part grows.
      const bw = 1 + this.rand() * 0.25, bd = 1 + this.rand() * 0.3;
      this.bones[BONE.body]!.scale.set(bw, 1, bd);
      const hs = 0.8 + this.rand() * 0.12;
      this.bones[BONE.head]!.scale.set(hs / bw, hs, hs / bd);
      this.headRest = this.bones[BONE.head]!.scale.clone();
      const big = 1.25 + this.rand() * 0.2, small = 1.05 + this.rand() * 0.12;
      const swollenRight = this.rand() < 0.5;
      for (const [b, k2] of [[BONE.armRU, swollenRight ? big : small], [BONE.armLU, swollenRight ? small : big]] as const) {
        this.bones[b]!.scale.set(k2 / bw, 1.15 + (k2 - 1) * 0.5, k2 / bd);
      }
    }
    // Dismemberment: a missing forearm collapses the lower bone (the elbow becomes the stump), a whole arm the upper.
    const inj = this.injuries;
    const gone = (b: number) => this.bones[b]!.scale.setScalar(1e-4);
    if (inj & INJURY.armR) gone(BONE.armRU);
    else if (inj & INJURY.armRLower) gone(BONE.armRL);
    if (inj & INJURY.armL) gone(BONE.armLU);
    else if (inj & INJURY.armLLower) gone(BONE.armLL);
    if (k === 'crawler') {
      // A thigh left on one side, dragging behind (the shin is gone).
      if (inj & INJURY.thighL) { this.bones[BONE.legLU]!.scale.setScalar(1); gone(BONE.legLL); }
      if (inj & INJURY.thighR) { this.bones[BONE.legRU]!.scale.setScalar(1); gone(BONE.legRL); }
    }
    this.nextTwitch = this.rand() * 1.5;
    this.nextFreeze = 1 + this.rand() * 4;
  }

  get dead() {
    return this.deathT >= 0;
  }
  /** Fully faded out after death (the caller can recycle it). */
  get gone() {
    return this.deathT > 6;
  }
  get lunging() {
    return this.lungeT < LUNGE_COIL + 1.2;
  }
  /** True for one frame-window: the coil just finished and the body should leave the ground. */
  get lungeLaunch() {
    return this.lungeT >= LUNGE_COIL && this.lungeT < LUNGE_COIL + 0.05;
  }
  get headPos(): THREE.Vector3 {
    return this.bones[BONE.head]!.getWorldPosition(new THREE.Vector3());
  }

  act(a: ZombieAction, dir = 1) {
    if (this.dead) return;
    if (a === 'swipe') {
      // Swing with a hand that's still there; no hands left → a bite.
      const r = !(this.injuries & (INJURY.armR | INJURY.armRLower)), l = !(this.injuries & (INJURY.armL | INJURY.armLLower));
      this.swipeT = 0;
      this.swipeArm = r && l ? (this.rand() < 0.5 ? -1 : 1) : r ? 1 : l ? -1 : 0;
    }
    else if (a === 'lunge') this.lungeT = 0;
    else if (a === 'stagger') { this.staggerT = 0; this.staggerDir = dir; this.freeze = 0; }
    else if (a === 'scream') this.screamT = 0;
    else if (a === 'rise') this.riseT = 0;
  }

  /** Kill it: falls forward (dir −1) or back (+1); a headshot takes the head off. */
  die(headshot: boolean, dir = this.rand() < 0.5 ? -1 : 1, quick = false) {
    if (this.dead) return;
    this.deathT = 0;
    this.deathDir = dir;
    this.quickSink = quick;
    this.headOff = headshot;
    if (headshot) this.bones[BONE.head]!.scale.setScalar(1e-4);
  }

  /** Bring a recycled zombie back to life (lab respawn). */
  reset() {
    this.deathT = -1;
    this.headOff = false;
    if (this.headRest) this.bones[BONE.head]!.scale.copy(this.headRest);
    else if (this.def.kind === 'gasser') this.bones[BONE.head]!.scale.set(1 / 1.45, 1 / 1.12, 1 / 1.7);
    else this.bones[BONE.head]!.scale.setScalar(1);
    this.tilt.rotation.set(0, 0, 0);
    this.tilt.position.set(0, 0, 0);
    this.mesh.visible = true;
    this.swipeT = this.lungeT = this.staggerT = this.screamT = 99;
  }

  /**
   * Advance the animation. `camDist` drives LOD: full rate near, 30 Hz past 20 m, hidden past `hideAt` (fog far).
   */
  update(dt: number, camDist = 0, hideAt = 44) {
    this.root.visible = camDist < hideAt;
    if (!this.root.visible) return;
    this.lodAcc += dt;
    if (camDist > 20 && this.lodAcc < 1 / 30) return;
    dt = this.lodAcc;
    this.lodAcc = 0;

    this.t += dt;
    for (const k of ['swipeT', 'lungeT', 'staggerT', 'screamT', 'riseT'] as const) this[k] += dt;
    this.material.emissiveIntensity = this.headOff ? 0 : this.glowBase * (0.8 + 0.2 * Math.sin(this.t * 5.3 + this.phaseOff) * Math.sin(this.t * 1.7));

    if (this.deathT >= 0) {
      this.deathT += dt;
      this.poseDeath();
      return;
    }

    // The curse: stop-motion freezes (the pose holds for a few frames, then snaps on).
    if (this.freeze > 0) {
      this.freeze -= dt;
      return;
    }
    if (this.t > this.nextFreeze) {
      this.freeze = 0.05 + this.rand() * 0.12;
      this.nextFreeze = this.t + 1.5 + this.rand() * 4;
    }

    this.rot.fill(0);
    const k = this.def.kind;
    const s = this.speed;
    // Gait clock: cadence grows with speed.
    const cadence = k === 'crawler' ? 2.2 + s * 1.2 : k === 'brute' ? 1.6 + s * 0.9 : 2.0 + s * 1.15;
    this.gait += dt * cadence;
    const ph = this.gait + this.phaseOff;

    const pelvis = this.bones[BONE.pelvis]!;
    pelvis.position.copy(this.rest[BONE.pelvis]!);

    if (k === 'crawler') this.poseCrawl(ph, s);
    else {
      const run = smooth((s - 2) / 3.2);
      this.poseShamble(ph, s, 1 - run);
      if (run > 0) this.poseSprint(ph, run);
      if (k === 'brute') this.rot[BONE.body * 3] -= 0.15; // hunched
    }
    this.poseActions(dt);
    this.poseTwitches(dt);
    this.apply();
  }

  // ---- layers ------------------------------------------------------------------------------------------------------

  private set(b: number, x: number, y = 0, z = 0) {
    const r = this.rot;
    r[b * 3] = x; r[b * 3 + 1] = y; r[b * 3 + 2] = z;
  }
  private add(b: number, x: number, y = 0, z = 0, w = 1) {
    const r = this.rot;
    r[b * 3]! += x * w; r[b * 3 + 1]! += y * w; r[b * 3 + 2]! += z * w;
  }

  /** Dragging limp, arms reaching (one maybe dead), head lolling at its broken angle. `w` blends it in. */
  private poseShamble(ph: number, s: number, w: number) {
    if (w <= 0) return;
    const moving = smooth(s / 1.2);
    const sw = Math.sin(ph), cw = Math.cos(ph);
    const good = this.limp > 0 ? BONE.legRU : BONE.legLU;
    const bad = this.limp > 0 ? BONE.legLU : BONE.legRU;
    // Good leg steps; the bad one drags stiff, foot turned out.
    this.add(good, sw * 0.5 * moving, 0, 0, w);
    this.add(good + 1, -Math.max(0, Math.sin(ph + 1.1)) * 0.9 * moving, 0, 0, w);
    this.add(bad, -sw * 0.22 * moving - 0.05, this.limp * 0.3, this.limp * 0.06, w);
    this.add(bad + 1, -0.12 - Math.max(0, -Math.sin(ph + 1.1)) * 0.25 * moving, 0, 0, w);
    const pelvis = this.bones[BONE.pelvis]!;
    pelvis.position.y -= (0.02 + 0.05 * Math.abs(cw) * moving) * w;
    this.add(BONE.pelvis, 0, sw * 0.1 * moving, sw * 0.13 * moving + this.limp * 0.05, w);
    // Hunched, lurching torso; idle sway when standing.
    const idle = 1 - moving;
    this.add(BONE.body, -0.32 - 0.08 * Math.abs(sw) * moving + idle * Math.sin(this.t * 0.9 + this.phaseOff) * 0.06, sw * 0.14 * moving, -sw * 0.1 * moving + idle * Math.sin(this.t * 0.6) * 0.07, w);
    // Head: broken-neck tilt, heavy nod with each step.
    this.add(BONE.head, 0.25 + Math.sin(ph * 2) * 0.1 * moving + idle * Math.sin(this.t * 1.3) * 0.06, this.neckYaw, this.neckRoll, w);
    // Arms reaching out in front, out of step with each other.
    for (const [up, lo, side] of [[BONE.armRU, BONE.armRL, 1], [BONE.armLU, BONE.armLL, -1]] as const) {
      if (this.deadArm === side) {
        // Dead arm swings limp from the shoulder.
        this.add(up, Math.sin(ph + PI) * 0.35 * moving + 0.05, 0, side * 0.05, w);
        this.add(lo, 0.05, 0, 0, w);
        continue;
      }
      const reach = 1.15 + (side > 0 ? this.armHigh : 1 - this.armHigh) * 0.35;
      this.add(up, reach + Math.sin(ph * 0.5 + side) * 0.12 + idle * Math.sin(this.t * 0.8 + side) * 0.1, side * 0.1, side * (0.12 + Math.sin(this.t * 0.7 + side) * 0.05), w);
      this.add(lo, 0.35 + Math.sin(this.t * 1.1 + side * 2) * 0.15, 0, 0, w);
    }
  }

  /** Sprint: low, chin up, arms flung back and wide, big strides. `w` blends it in. */
  private poseSprint(ph: number, w: number) {
    const sw = Math.sin(ph);
    for (const [up, lo, sign] of [[BONE.legRU, BONE.legRL, 1], [BONE.legLU, BONE.legLL, -1]] as const) {
      this.add(up, sign * sw * 0.95, 0, 0, w);
      this.add(lo, -Math.max(0, Math.sin(ph * sign + (sign > 0 ? 1.3 : PI + 1.3))) * 1.6 - 0.2, 0, 0, w);
    }
    this.bones[BONE.pelvis]!.position.y -= (0.06 + 0.06 * Math.abs(Math.cos(ph))) * w;
    this.add(BONE.body, -0.78 + Math.abs(sw) * 0.08, sw * 0.25, 0, w);
    this.add(BONE.head, 0.62 + Math.sin(ph * 2) * 0.12, this.neckYaw * 0.5, this.neckRoll * 0.6, w);
    for (const [up, lo, side] of [[BONE.armRU, BONE.armRL, 1], [BONE.armLU, BONE.armLL, -1]] as const) {
      // Trailing behind, flailing a little out of rhythm.
      this.add(up, -1.1 + Math.sin(ph * side + this.phaseOff) * 0.45, side * 0.2, side * (0.55 + Math.sin(ph * 1.7) * 0.15), w);
      this.add(lo, 0.4 + Math.sin(ph * 2.3 + side) * 0.3, 0, 0, w);
    }
  }

  /** Legless: dragged along on the arms, head craned up at you. */
  private poseCrawl(ph: number, s: number) {
    const moving = smooth(s / 0.8);
    const pelvis = this.bones[BONE.pelvis]!;
    pelvis.position.y = 0.2 + Math.abs(Math.sin(ph)) * 0.03 * moving;
    pelvis.position.z = 0.45;
    this.set(BONE.body, -1.42 + Math.sin(ph) * 0.05 * moving, Math.sin(ph) * 0.15 * moving, Math.sin(ph) * 0.08);
    this.set(BONE.head, 1.15 + Math.sin(ph * 2) * 0.08, this.neckYaw, this.neckRoll * 0.7);
    // Alternate hand-over-hand pulls.
    const a = Math.sin(ph);
    this.set(BONE.armRU, 2.35 + a * 0.55 * moving, 0, 0.25);
    this.set(BONE.armRL, 0.3 + Math.max(0, -a) * 0.9 * moving, 0, 0);
    this.set(BONE.armLU, 2.35 - a * 0.55 * moving, 0, -0.25);
    this.set(BONE.armLL, 0.3 + Math.max(0, a) * 0.9 * moving, 0, 0);
    // Thigh stumps trail behind, twitching.
    this.set(BONE.legLU, -1.35 + Math.sin(ph * 1.3) * 0.08, 0, -0.15);
    this.set(BONE.legRU, -1.35 + Math.sin(ph * 1.3 + 1) * 0.08, 0, 0.15);
  }

  private poseActions(_dt: number) {
    // Swipe: arm cocked overhead, then a hooked slash across, body twisting into it.
    if (this.swipeT < SWIPE_TIME && this.swipeArm === 0) {
      // Bite: rear back, then snap the head and body forward.
      const t = this.swipeT / SWIPE_TIME;
      const back = bump(t, 0.25, 0.4, 0.5), snap = bump(t - 0.45, 0.06, 0.2, 0.5);
      this.add(BONE.body, 0.3 * back - 0.6 * snap);
      this.add(BONE.head, 0.5 * back - 0.5 * snap, 0, (this.rand() - 0.5) * 0.2 * snap);
    } else if (this.swipeT < SWIPE_TIME) {
      const t = this.swipeT / SWIPE_TIME;
      const side = this.swipeArm;
      const up = side > 0 ? BONE.armRU : BONE.armLU;
      const lo = up + 1;
      const wind = bump(t, 0.12, 0.38, 0.5);
      const strike = bump(t, 0.42, 0.55, 1);
      this.add(up, 2.7 * wind + 1.0 * strike, -side * 0.9 * strike, side * 0.5 * wind, 1);
      this.add(lo, 0.9 * wind - 0.3 * strike, 0, 0, 1);
      this.add(BONE.body, 0.15 * wind - 0.35 * strike, side * 0.35 * wind - side * 0.6 * strike, 0, 1);
      this.add(BONE.head, -0.2 * wind, 0, 0, 1);
    }
    // Lunge: coil (sink, arms back) → leap (flat out, arms forward) → land.
    if (this.lungeT < LUNGE_COIL + 1.2) {
      const t = this.lungeT;
      const coil = t < LUNGE_COIL ? smooth(t / LUNGE_COIL) : this.airborne ? 0 : 1 - smooth((t - LUNGE_COIL) / 0.12);
      const air = t >= LUNGE_COIL && (this.airborne || t < LUNGE_COIL + 0.2) ? 1 : 0;
      const land = !air && t > LUNGE_COIL + 0.2 ? bump(t - LUNGE_COIL - 0.2, 0.05, 0.15, 0.4) : 0;
      const pelvis = this.bones[BONE.pelvis]!;
      pelvis.position.y -= 0.28 * coil + 0.2 * land;
      this.add(BONE.body, -0.7 * coil - 0.9 * air - 0.5 * land);
      this.add(BONE.head, 0.5 * coil + 0.8 * air);
      for (const [up, lo, side] of [[BONE.armRU, BONE.armRL, 1], [BONE.armLU, BONE.armLL, -1]] as const) {
        this.add(up, -0.9 * coil + 2.3 * air + 1.2 * land, 0, side * (0.3 * coil + 0.35 * air));
        this.add(lo, 0.5 * coil + 0.1 * air);
      }
      for (const [up, lo] of [[BONE.legRU, BONE.legRL], [BONE.legLU, BONE.legLL]] as const) {
        this.add(up, 0.9 * coil - 0.7 * air + 0.8 * land);
        this.add(lo, -1.6 * coil - 0.6 * air - 1.3 * land);
      }
    }
    // Tearing planks: hands alternate grabbing up front and ripping back to the chest.
    if (this.tearing) {
      const a = Math.sin(this.t * 6.5), b = Math.sin(this.t * 6.5 + PI);
      this.add(BONE.armRU, 1.9 + a * 0.6, 0, 0.1);
      this.add(BONE.armRL, 0.6 + Math.max(0, -a) * 1.2);
      this.add(BONE.armLU, 1.9 + b * 0.6, 0, -0.1);
      this.add(BONE.armLL, 0.6 + Math.max(0, -b) * 1.2);
      this.add(BONE.body, Math.sin(this.t * 13) * 0.08, Math.sin(this.t * 6.5) * 0.2);
    }
    // Stagger: knocked back, head snapping, arms thrown out.
    if (this.staggerT < STAGGER_TIME) {
      const w = bump(this.staggerT / STAGGER_TIME, 0.08, 0.2, 1);
      this.add(BONE.body, 0.55 * w * this.staggerDir, 0, 0.2 * w);
      this.add(BONE.head, 0.7 * w * this.staggerDir, 0, -0.3 * w);
      this.add(BONE.armRU, -0.6 * w, 0, 0.7 * w);
      this.add(BONE.armLU, -0.6 * w, 0, -0.7 * w);
    }
    // Scream: head thrown back, arms wide and trembling.
    if (this.screamT < SCREAM_TIME) {
      const w = bump(this.screamT / SCREAM_TIME, 0.15, 0.8, 1);
      const tr = Math.sin(this.t * 41) * 0.05;
      this.add(BONE.head, 0.85 * w + tr);
      this.add(BONE.body, 0.25 * w);
      this.add(BONE.armRU, 0.6 * w + tr, 0, 1.3 * w);
      this.add(BONE.armLU, 0.6 * w - tr, 0, -1.3 * w);
      this.add(BONE.armRL, 0.9 * w);
      this.add(BONE.armLL, 0.9 * w);
    }
    // Rise: clawing up out of the mud (the caller keeps it still; we sink the whole body and lift it out).
    if (this.riseT < RISE_TIME) {
      const t = this.riseT / RISE_TIME;
      this.tilt.position.y = -1.75 * (1 - smooth(t * 1.15));
      const claw = 1 - smooth((t - 0.55) / 0.45);
      this.add(BONE.armRU, 2.9 * claw + Math.sin(this.t * 9) * 0.3 * claw, 0, 0.3 * claw);
      this.add(BONE.armLU, 2.6 * claw + Math.sin(this.t * 9 + 2) * 0.3 * claw, 0, -0.3 * claw);
      this.add(BONE.body, -0.5 * claw);
      this.add(BONE.head, 0.6 * claw);
    } else if (this.riseT < RISE_TIME + 0.1) this.tilt.position.y = 0;
  }

  /** Random fast jerks of the head, an arm or the torso: snap in, hold, ease out. */
  private poseTwitches(dt: number) {
    if (this.t > this.nextTwitch) {
      const pick = this.rand();
      const bone = pick < 0.45 ? BONE.head : pick < 0.62 ? BONE.armRU : pick < 0.79 ? BONE.armLU : pick < 0.92 ? BONE.body : BONE.pelvis;
      const big = bone === BONE.head ? 0.9 : bone === BONE.body ? 0.35 : 0.7;
      const r = () => (this.rand() * 2 - 1) * big;
      this.twitches.push({ bone, x: r(), y: r() * (bone === BONE.head ? 1.2 : 0.6), z: r(), t: 0, hold: 0.06 + this.rand() * 0.35 });
      // Standing still (held by the wire, waiting for the shells), the curse shows more: twitches come about twice as often.
      this.nextTwitch = this.t + ((0.15 + this.rand() * 2) / this.def.twitch) * (this.speed < 0.1 ? 0.45 : 1);
      if (this.twitches.length > 3) this.twitches.shift();
    }
    for (let i = this.twitches.length - 1; i >= 0; i--) {
      const tw = this.twitches[i]!;
      tw.t += dt;
      const snap = 0.035, release = 0.18;
      const w = tw.t < snap ? tw.t / snap : tw.t < snap + tw.hold ? 1 : 1 - smooth((tw.t - snap - tw.hold) / release);
      if (tw.t > snap + tw.hold + release) {
        this.twitches.splice(i, 1);
        continue;
      }
      this.add(tw.bone, tw.x, tw.y, tw.z, w);
    }
  }

  /** Crumple: knees go, then the body hits the ground and later sinks into the mud. */
  private poseDeath() {
    const t = this.deathT;
    this.rot.fill(0);
    const fold = smooth(t / 0.35);
    const fall = smooth((t - 0.15) / 0.55);
    const pelvis = this.bones[BONE.pelvis]!;
    pelvis.position.copy(this.rest[BONE.pelvis]!);
    pelvis.position.y -= 0.25 * fold * (1 - fall);
    this.set(BONE.legRU, 0.9 * fold * (1 - fall * 0.6), 0, 0.1);
    this.set(BONE.legRL, -1.5 * fold * (1 - fall * 0.5));
    this.set(BONE.legLU, 0.6 * fold * (1 - fall * 0.6), 0, -0.1);
    this.set(BONE.legLL, -1.1 * fold * (1 - fall * 0.5));
    this.set(BONE.body, 0.3 * this.deathDir * fold);
    this.set(BONE.head, this.neckRoll * 0.5, this.neckYaw, this.neckRoll * 1.6 * fall);
    this.set(BONE.armRU, this.deathDir < 0 ? 2.6 * fall : -0.4, 0, 0.6 * fall);
    this.set(BONE.armLU, this.deathDir < 0 ? 2.2 * fall : -0.6, 0, -0.9 * fall);
    // Last-gasp twitch on the ground.
    if (t > 0.9 && t < 2.2) this.add(BONE.armRL, Math.max(0, Math.sin(t * 23)) * 0.6 * (2.2 - t));
    this.tilt.rotation.x = (PI / 2) * fall * this.deathDir * 0.96;
    const sink = this.quickSink ? 1.2 : 3.5, sinkFor = this.quickSink ? 1.3 : 2.5;
    this.tilt.position.y = t > sink ? -smooth((t - sink) / sinkFor) * 0.6 : 0;
    if (t > sink + sinkFor) this.mesh.visible = false;
    this.apply();
  }

  private apply() {
    const r = this.rot;
    for (let i = 1; i < N; i++) this.bones[i]!.rotation.set(r[i * 3]!, r[i * 3 + 1]!, r[i * 3 + 2]!);
  }
}

/**
 * Roll a zombie's injuries (owner: "dismemberment … procedurally generated"). Roughly half are missing some of an arm,
 * a third have a face wound; Brutes keep their arms (they need them), crawlers may drag a thigh.
 */
function rollInjuries(kind: ZombieKind, rand: () => number): number {
  let m = 0;
  if (kind !== 'brute') {
    const a = rand(), side = rand() < 0.5;
    if (a < 0.28) m |= side ? INJURY.armRLower : INJURY.armLLower;
    else if (a < 0.4) m |= side ? INJURY.armR : INJURY.armL;
    else if (a < 0.47) m |= INJURY.armRLower | INJURY.armLLower;
    else if (a < 0.5) m |= side ? INJURY.armR | INJURY.armLLower : INJURY.armL | INJURY.armRLower;
  }
  const f = rand();
  if (kind === 'brute') {
    if (f < 0.7) m |= rand() < 0.5 ? INJURY.faceR : INJURY.faceL;
    else if (f < 0.85) m |= INJURY.jaw;
    return m;
  }
  if (kind === 'gasser') {
    if (f < 0.35) m |= rand() < 0.5 ? INJURY.faceR : INJURY.faceL;
    else if (f < 0.45) m |= INJURY.scalp;
    return m;
  }
  const faceOk = true;
  if (faceOk) {
    if (f < 0.22) m |= rand() < 0.5 ? INJURY.faceR : INJURY.faceL;
    else if (f < 0.36) m |= INJURY.jaw;
    else if (f < 0.46) m |= INJURY.scalp;
  }
  if (kind === 'crawler') {
    const t = rand();
    if (t < 0.35) m |= INJURY.thighL;
    else if (t < 0.7) m |= INJURY.thighR;
  }
  return m;
}
