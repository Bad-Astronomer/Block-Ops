import * as THREE from 'three';
import { buildBoxModel, skinBoxModel, type BoneDef, type BoxDef, type BoxModel, type Face, type FacePaint, type V3 } from './BoxModel.ts';

/**
 * "The Major" — the wave-10 boss (docs/design/ZOMBIES.md). Owner (2026-12-13): **his own model, not the player shape.**
 *
 * An original design: a hunched 3.3 m giant in a rotting officer's greatcoat and peaked cap, a gas mask with burning
 * eyes, the ribcage torn open over a glowing ember of a heart. The right arm has swollen into a club of fused iron and
 * barbed wire; the long, thin left arm carries a lantern (a real light — the only one in no-man's-land). A tattered
 * regimental standard rides on his back. Built from boxes with painted pixel textures (BoxModel.ts): one draw call.
 *
 * Animations: idle (heavy breathing, twitching head), stomp walk / charge, overhead ground slam, sweeping club swing,
 * roar, death.
 */

// ---- palette -----------------------------------------------------------------------------------------------------
const COAT = 0x33342b;
const COAT_DARK = 0x25261f;
const COAT_EDGE = 0x41412f;
const BRASS = 0x7a6532;
const FLESH = 0x6b6f5a;
const FLESH_DARK = 0x4a4c3e;
const VEIN = 0x2f2b2a;
const BLOOD = 0x5a1010;
const BLOOD_DARK = 0x330808;
const BONE_C = 0xc4b99a;
const RUBBER = 0x1d1e1a;
const IRON = 0x3f3833;
const RUST = 0x6e3f22;
const WIRE = 0x8b8b82;
const LEATHER = 0x2a2018;
const MUD = 0x3a3026;
const CAP_BAND = 0x4a1414;
const FLAG = 0x4e1d18;

// ---- paints ------------------------------------------------------------------------------------------------------
const coat = (mudBelow = true): FacePaint => (p, f, w, h) => {
  p.fill(COAT, 0.08);
  p.speckle(Math.floor(w * h * 0.08), COAT_DARK);
  if (f !== 'py' && f !== 'ny' && mudBelow) p.rect(0, h * 0.7, w, h * 0.3, MUD, 0.18);
  p.blots(Math.max(1, Math.floor(w * h / 120)), BLOOD_DARK, 3);
  if (f === 'py' || f === 'ny') return;
  p.rect(0, 0, w, 1, COAT_EDGE, 0.05);
};
const flesh: FacePaint = (p, _f, w, h) => {
  p.fill(FLESH, 0.1);
  p.speckle(Math.floor(w * h * 0.1), FLESH_DARK);
  for (let i = 0; i < Math.max(1, (w * h) / 60); i++) {
    const x = Math.floor(p.rnd() * w);
    for (let y = Math.floor(p.rnd() * h), n = 0; n < 5 && y < h; n++, y++) p.px(x + (n % 2), y, VEIN); // veins
  }
  p.blots(Math.max(1, Math.floor(w * h / 50)), BLOOD, 2);
};
const leather: FacePaint = (p, f, w, h) => {
  p.fill(LEATHER, 0.08);
  if (f !== 'ny') p.rect(0, h * 0.55, w, h * 0.45, MUD, 0.2);
};
const iron: FacePaint = (p, _f, w, h) => {
  p.fill(IRON, 0.1);
  p.blots(Math.floor((w * h) / 18), RUST, 2, 0.15);
  // Barbed wire wrapped diagonally.
  for (let k = -h; k < w; k += 5) for (let i = 0; i < h; i++) {
    const x = k + i;
    if (x >= 0 && x < w) p.px(x, i, WIRE, 0.1);
    if (i % 3 === 0 && x + 1 < w && x >= 0) p.px(x + 1, i, 0xa8a89c, 0.05); // barbs
  }
  p.blots(Math.floor((w * h) / 40), BLOOD_DARK, 2);
};
const rubber: FacePaint = (p) => p.fill(RUBBER, 0.06);
const brass: FacePaint = (p) => p.fill(BRASS, 0.1);
const metal: FacePaint = (p) => { p.fill(0x55585a, 0.12); p.speckle(3, RUST); };

/** Torso: greatcoat front torn open over the ribcage, brass buttons down one flap, belt, a cross-strap. */
const torso: FacePaint = (p, f, w, h) => {
  coat(false)(p, f, w, h);
  if (f === 'nz') {
    const cx = Math.floor(w / 2);
    // Cavity with ribs.
    p.rect(cx - 7, 4, 14, 13, 0x1a1110, 0.08);
    p.rect(cx - 8, 3, 16, 1, BLOOD_DARK, 0.1);
    p.rect(cx - 8, 17, 16, 2, BLOOD, 0.12);
    for (let r = 5; r < 16; r += 3) {
      p.rect(cx - 7, r, 5, 1, BONE_C, 0.06);
      p.rect(cx + 2, r, 5, 1, BONE_C, 0.06);
    }
    p.rect(cx - 1, 4, 2, 12, BONE_C, 0.06); // sternum
    p.rect(cx - 2, 9, 4, 3, 0xb04a1c, 0.1); // the ember heart
    for (let y = 3; y < h - 4; y += 3) p.rect(cx - 11, y, 2, 1, BRASS, 0.08); // buttons
    p.rect(0, h - 3, w, 2, LEATHER, 0.05); // belt
    for (let i = 0; i < Math.min(w, h); i++) p.px(Math.floor(w * 0.72) - i * 0.6, i, LEATHER, 0.05); // cross-strap
  }
};
const torsoGlow: FacePaint = (p, f, w) => {
  if (f !== 'nz') return;
  const cx = Math.floor(w / 2);
  p.rect(cx - 2, 9, 4, 3, 0xffffff, 0);
  p.rect(cx - 1, 8, 2, 1, 0x808080, 0);
  p.rect(cx - 1, 12, 2, 1, 0x808080, 0);
};
/** Head: gas-mask rubber over rotten flesh, round lenses. */
const head: FacePaint = (p, f, w, h) => {
  if (f === 'nz') {
    p.fill(RUBBER, 0.06);
    const ly = Math.floor(h * 0.32);
    p.rect(1, ly, 4, 4, 0x2c1a12, 0.04);
    p.rect(w - 5, ly, 4, 4, 0x2c1a12, 0.04);
    p.rect(2, ly + 1, 2, 2, 0xff6a2a, 0.05);
    p.rect(w - 4, ly + 1, 2, 2, 0xff6a2a, 0.05);
    p.rect(w - 4, ly, 1, 3, 0x6a5a3a, 0); // cracked lens
  } else if (f === 'py') flesh(p, f, w, h);
  else {
    flesh(p, f, w, h);
    p.rect(0, 2, w, 2, RUBBER, 0.05); // mask straps
  }
};
const headGlow: FacePaint = (p, f, w, h) => {
  if (f !== 'nz') return;
  const ly = Math.floor(h * 0.32);
  p.rect(2, ly + 1, 2, 2, 0xffffff, 0);
  p.rect(w - 4, ly + 1, 2, 2, 0xffffff, 0);
  p.rect(1, ly + 1, 1, 2, 0x606060, 0);
  p.rect(w - 2, ly + 1, 1, 2, 0x606060, 0);
};
const cap: FacePaint = (p, f, w, h) => {
  p.fill(0x272822, 0.06);
  if (f !== 'py' && f !== 'ny') p.rect(0, h - 2, w, 2, CAP_BAND, 0.06);
  if (f === 'nz') p.rect(Math.floor(w / 2) - 1, 0, 2, 2, BRASS, 0.05); // badge
};
const lanternPaint: FacePaint = (p, f, w, h) => {
  p.fill(BRASS, 0.08);
  if (f !== 'py' && f !== 'ny') p.rect(1, 1, w - 2, h - 2, 0xffd890, 0.06);
};
const lanternGlow: FacePaint = (p, f, w, h) => {
  if (f !== 'py' && f !== 'ny') p.rect(1, 1, w - 2, h - 2, 0xffffff, 0);
};
const flagPaint: FacePaint = (p, _f, w, h) => {
  p.fill(FLAG, 0.12);
  p.rect(0, Math.floor(h * 0.4), w, 2, 0x2a1210, 0.06);
  p.rect(Math.floor(w * 0.35), Math.floor(h * 0.15), Math.floor(w * 0.3), Math.floor(h * 0.3), 0x15100f, 0.05); // stitched black disc
  // Tatters: torn edge and holes.
  for (let x = 0; x < w; x++) {
    const tear = Math.floor(p.rnd() * p.rnd() * h * 0.5);
    p.clear(x, h - tear, 1, tear);
  }
  for (let i = 0; i < 5; i++) p.clear(Math.floor(p.rnd() * w), Math.floor(p.rnd() * h * 0.8), 2, 1);
  for (let y = 0; y < h; y++) if (p.rnd() < 0.3) p.clear(w - 1 - Math.floor(p.rnd() * 3), y, 3, 1);
};
const wood: FacePaint = (p) => { p.fill(0x3e2f22, 0.1); };

// ---- the model ---------------------------------------------------------------------------------------------------
const BONES: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'pelvis', parent: 'root', at: [0, 1.35, 0] },
  { name: 'torso', parent: 'pelvis', at: [0, 1.5, 0] },
  { name: 'head', parent: 'torso', at: [0, 2.32, -0.6] },
  { name: 'armR', parent: 'torso', at: [1.08, 2.5, -0.05] },
  { name: 'foreR', parent: 'armR', at: [1.1, 1.65, -0.05] },
  { name: 'armL', parent: 'torso', at: [-0.98, 2.45, 0] },
  { name: 'foreL', parent: 'armL', at: [-1.0, 1.62, 0] },
  { name: 'handL', parent: 'foreL', at: [-1.0, 0.98, 0] },
  { name: 'lantern', parent: 'handL', at: [-1.0, 0.75, -0.05] },
  { name: 'legR', parent: 'pelvis', at: [0.42, 1.3, 0] },
  { name: 'shinR', parent: 'legR', at: [0.42, 0.7, 0.04] },
  { name: 'legL', parent: 'pelvis', at: [-0.42, 1.3, 0] },
  { name: 'shinL', parent: 'legL', at: [-0.42, 0.7, 0.04] },
  { name: 'coatB', parent: 'pelvis', at: [0, 1.28, 0.42] },
  { name: 'flag', parent: 'torso', at: [0, 2.3, 0.56] },
];

const box = (bone: string, min: V3, max: V3, paint: FacePaint, glow?: FacePaint): BoxDef => ({ bone, min, max, paint, glow });
const mirror = (b: BoxDef, bone: string): BoxDef => ({ ...b, bone, min: [-b.max[0], b.min[1], b.min[2]], max: [-b.min[0], b.max[1], b.max[2]] });

function boxes(): BoxDef[] {
  const shinR = box('shinR', [0.2, 0.18, -0.24], [0.64, 0.74, 0.26], coat());
  const bootR = box('shinR', [0.18, 0, -0.42], [0.66, 0.24, 0.28], leather);
  const legR = box('legR', [0.2, 0.66, -0.25], [0.64, 1.38, 0.25], coat());
  const list: BoxDef[] = [
    shinR, bootR, legR, mirror(shinR, 'shinL'), mirror(bootR, 'shinL'), mirror(legR, 'legL'),
    box('pelvis', [-0.74, 1.12, -0.44], [0.74, 1.62, 0.44], coat(false)),
    // Greatcoat skirt round the thighs; the back tail swings on its own bone.
    box('pelvis', [-0.76, 0.6, -0.48], [-0.04, 1.14, -0.38], coat()),
    box('pelvis', [0.04, 0.6, -0.48], [0.76, 1.14, -0.38], coat()),
    box('pelvis', [0.68, 0.58, -0.4], [0.78, 1.14, 0.4], coat()),
    box('pelvis', [-0.78, 0.58, -0.4], [-0.68, 1.14, 0.4], coat()),
    box('coatB', [-0.76, 0.45, 0.38], [0.76, 1.3, 0.48], coat()),
    // Torso: narrow belly, huge chest, and a hump of shoulders that rises above the head.
    box('torso', [-0.7, 1.5, -0.5], [0.7, 2.0, 0.46], coat(false)),
    box('torso', [-1.0, 1.95, -0.66], [1.0, 2.8, 0.56], torso, torsoGlow),
    box('torso', [-0.85, 2.55, -0.35], [0.85, 3.2, 0.66], coat(false)),
    box('torso', [-0.5, 3.1, -0.15], [0.5, 3.32, 0.5], coat(false)),
    box('torso', [-0.12, 2.05, -0.98], [0.12, 2.42, -0.66], rubber), // mask hose down the chest
    box('torso', [-0.16, 1.98, -1.0], [0.16, 2.14, -0.66], metal), // filter canister
    // Head sunk low and forward under the hump; cap, mask snout.
    box('head', [-0.3, 2.3, -1.12], [0.3, 2.86, -0.56], head, headGlow),
    box('head', [-0.33, 2.84, -1.14], [0.33, 2.98, -0.54], cap),
    box('head', [-0.33, 2.81, -1.3], [0.33, 2.86, -1.12], cap),
    box('head', [-0.13, 2.36, -1.32], [0.13, 2.6, -1.1], rubber),
    // Right arm: swollen, iron plate on the shoulder, the fused club.
    box('armR', [0.8, 1.6, -0.4], [1.4, 2.72, 0.32], flesh),
    box('armR', [0.76, 2.5, -0.46], [1.5, 2.86, 0.4], iron),
    box('armR', [1.0, 2.86, -0.2], [1.18, 3.2, -0.02], metal), // pauldron spikes
    box('armR', [1.22, 2.86, 0.1], [1.4, 3.1, 0.28], metal),
    box('foreR', [0.84, 0.82, -0.38], [1.4, 1.7, 0.34], flesh),
    box('foreR', [0.7, 0.08, -0.56], [1.52, 0.86, 0.44], iron),
    box('foreR', [1.52, 0.3, -0.18], [1.66, 0.46, -0.04], metal), // spikes
    box('foreR', [0.56, 0.5, 0.0], [0.7, 0.64, 0.14], metal),
    box('foreR', [1.0, 0.36, -0.7], [1.14, 0.5, -0.56], metal),
    box('foreR', [1.2, 0.0, 0.44], [1.34, 0.14, 0.58], metal),
    box('foreR', [0.9, -0.06, -0.2], [1.04, 0.08, -0.06], metal),
    // Left arm: long and thin, an epaulette, a claw-like hand round the lantern ring.
    box('armL', [-1.14, 1.58, -0.13], [-0.86, 2.56, 0.13], coat(false)),
    box('armL', [-1.2, 2.38, -0.22], [-0.78, 2.66, 0.22], brass),
    box('foreL', [-1.13, 0.96, -0.12], [-0.87, 1.66, 0.12], flesh),
    box('handL', [-1.15, 0.74, -0.15], [-0.85, 0.98, 0.15], flesh),
    box('lantern', [-1.03, 0.56, -0.08], [-0.97, 0.76, -0.02], brass),
    box('lantern', [-1.14, 0.2, -0.19], [-0.86, 0.56, 0.09], lanternPaint, lanternGlow),
    box('lantern', [-1.16, 0.54, -0.21], [-0.84, 0.6, 0.11], brass),
    // The standard on his back.
    box('flag', [-0.05, 1.9, 0.5], [0.05, 4.15, 0.6], wood),
    box('flag', [0.05, 3.15, 0.53], [1.0, 3.95, 0.57], flagPaint),
  ];
  return list;
}

let shared: BoxModel | null = null;
function model(): BoxModel {
  return (shared ??= buildBoxModel(BONES, boxes(), 31));
}

export type MajorAction = 'slam' | 'swing' | 'roar';
const SLAM_TIME = 1.7;
const SLAM_HIT = 1.0;
const SWING_TIME = 1.15;
const ROAR_TIME = 2.2;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const bump = (t: number, a: number, b: number, c: number) => (t < a ? smooth(t / a) : t < b ? 1 : 1 - smooth((t - b) / (c - b)));

export class Major {
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly material: THREE.MeshLambertMaterial;
  private tilt = new THREE.Group();
  private bones: Record<string, THREE.Bone>;
  private rest: Record<string, THREE.Vector3>;
  speed = 0;
  private t = 0;
  private gait = 0;
  private slamT = 99;
  private swingT = 99;
  private roarT = 99;
  private deathT = -1;
  private lanternA = 0;
  private lanternV = 0;
  private twitchT = 0;
  private twitch = { x: 0, y: 0, z: 0, t: 99 };
  private slamFired = false;
  /** Set for one update when the club hits the ground (camera shake, dust, damage in the real game). */
  slamImpact = false;

  constructor() {
    const m = model();
    this.material = new THREE.MeshLambertMaterial({ map: m.map, emissiveMap: m.glow, emissive: new THREE.Color(0xffa060), emissiveIntensity: 1.8, alphaTest: 0.5, side: THREE.DoubleSide });
    const sk = skinBoxModel(m, this.material);
    this.mesh = sk.mesh;
    this.mesh.castShadow = true;
    this.bones = sk.bones;
    this.rest = sk.rest;
    this.tilt.add(this.mesh);
    this.root.add(this.tilt);
    this.root.scale.setScalar(1.15); // ~3.7 m to the top of the hump
  }

  get dead() {
    return this.deathT >= 0;
  }

  act(a: MajorAction) {
    if (this.dead) return;
    if (a === 'slam') { this.slamT = 0; this.slamFired = false; }
    else if (a === 'swing') this.swingT = 0;
    else this.roarT = 0;
  }
  die() {
    if (!this.dead) this.deathT = 0;
  }
  reset() {
    this.deathT = -1;
    this.tilt.rotation.set(0, 0, 0);
    this.tilt.position.set(0, 0, 0);
    this.mesh.visible = true;
  }

  /** World position of the lantern glass (for its light). */
  lanternWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.bones.lantern!.localToWorld(out.set(0, -0.37, 0));
  }

  update(dt: number) {
    this.t += dt;
    this.slamT += dt; this.swingT += dt; this.roarT += dt;
    this.slamImpact = false;
    const B = this.bones;
    for (const k in B) {
      B[k]!.rotation.set(0, 0, 0);
      B[k]!.position.copy(this.rest[k]!);
    }
    this.material.emissiveIntensity = this.dead ? Math.max(0, 1.8 - this.deathT) : 1.6 + Math.sin(this.t * 3.1) * 0.25 + Math.sin(this.t * 17) * 0.08;

    if (this.deathT >= 0) {
      this.deathT += dt;
      this.poseDeath();
      return;
    }
    const s = this.speed;
    const moving = smooth(s / 1.0);
    const charge = smooth((s - 2.5) / 2);
    this.gait += dt * (1.7 + s * 0.85);
    const ph = this.gait, sw = Math.sin(ph);
    const r = (n: string, x: number, y = 0, z = 0) => { const b = B[n]!.rotation; b.x += x; b.y += y; b.z += z; };

    // Breathing / stomp.
    const breath = Math.sin(this.t * 1.6);
    B.pelvis!.position.y -= 0.05 * Math.abs(Math.cos(ph)) * moving + 0.02 * breath * (1 - moving) + 0.15 * charge;
    r('pelvis', 0, sw * 0.12 * moving, sw * 0.08 * moving);
    r('torso', -0.3 - 0.35 * charge + breath * 0.03, -sw * 0.1 * moving, -sw * 0.1 * moving);
    r('head', 0.4 + 0.3 * charge + breath * 0.04, 0.15, -0.2);
    for (const [leg, shin, sign] of [['legR', 'shinR', 1], ['legL', 'shinL', -1]] as const) {
      r(leg, sign * sw * (0.35 + 0.3 * charge) * moving);
      r(shin, -Math.max(0, Math.sin(ph * sign + (sign > 0 ? 1.2 : Math.PI + 1.2))) * (0.7 + 0.5 * charge) * moving);
    }
    // Club drags; lantern arm held out ahead.
    r('armR', 0.1 + sw * 0.12 * moving - 0.4 * charge, 0, 0.12);
    r('foreR', 0.25 + 0.3 * charge);
    r('armL', 0.5 + breath * 0.04 + 0.5 * charge, 0, -0.12);
    r('foreL', 0.35);
    r('coatB', -0.1 - 0.35 * moving * Math.abs(sw) - 0.4 * charge);
    r('flag', Math.sin(this.t * 2.1) * 0.05 + sw * 0.06 * moving, 0, Math.sin(this.t * 1.3) * 0.08);

    // Lantern: a pendulum driven by the body's sway.
    const drive = -sw * 2.5 * moving - Math.cos(this.t * 1.6) * 0.3;
    this.lanternV += (drive - this.lanternA * 18 - this.lanternV * 2.2) * dt;
    this.lanternA += this.lanternV * dt;
    r('lantern', this.lanternA * 0.6 - 0.5, 0, this.lanternA * 0.3);

    // Slam: club overhead, hold, then down into the ground.
    if (this.slamT < SLAM_TIME) {
      const t = this.slamT;
      const lift = t < 0.75 ? smooth(t / 0.75) : t < 0.9 ? 1 : 1 - smooth((t - 0.9) / 0.12);
      const down = t < 0.9 ? 0 : t < SLAM_HIT + 0.35 ? smooth((t - 0.9) / 0.1) : 1 - smooth((t - SLAM_HIT - 0.35) / 0.35);
      r('armR', 2.9 * lift + 1.0 * down, 0.3 * lift, -0.15 * lift);
      r('foreR', 0.6 * lift - 0.2 * down);
      r('torso', 0.35 * lift - 0.65 * down, 0.2 * lift);
      r('head', -0.3 * lift + 0.2 * down);
      B.pelvis!.position.y -= 0.32 * down;
      r('legR', 0.4 * down); r('shinR', -0.8 * down);
      r('legL', -0.2 * down); r('shinL', -0.6 * down);
      if (t >= SLAM_HIT && !this.slamFired) { this.slamFired = true; this.slamImpact = true; }
    }
    // Swing: wind the club back to the right, sweep it across.
    if (this.swingT < SWING_TIME) {
      const t = this.swingT / SWING_TIME;
      const wind = bump(t, 0.3, 0.4, 0.5);
      const sweep = bump(t - 0.4, 0.12, 0.3, 0.6);
      r('armR', 1.2 * (wind + sweep), 0.9 * wind - 1.1 * sweep, 1.0 * (wind + sweep));
      r('torso', -0.1, -0.6 * wind + 0.8 * sweep);
      r('head', 0, 0.3 * wind - 0.3 * sweep);
    }
    // Roar: head thrown back, arms wide, everything shaking.
    if (this.roarT < ROAR_TIME) {
      const w = bump(this.roarT / ROAR_TIME, 0.15, 0.8, 1);
      const sh = Math.sin(this.t * 37) * 0.04 * w;
      r('torso', 0.4 * w + sh);
      r('head', 0.9 * w + sh * 2);
      r('armR', 0.4 * w, 0, 0.9 * w);
      r('armL', 0.6 * w, 0, -1.2 * w);
      this.lanternV += sh * 30;
    }
    // Head twitches.
    if (this.t > this.twitchT) {
      this.twitch = { x: (Math.random() - 0.5) * 0.8, y: (Math.random() - 0.5) * 1.2, z: (Math.random() - 0.5) * 0.8, t: 0 };
      this.twitchT = this.t + 0.6 + Math.random() * 2.5;
    }
    this.twitch.t += dt;
    const tw = this.twitch.t < 0.04 ? this.twitch.t / 0.04 : this.twitch.t < 0.3 ? 1 : 1 - smooth((this.twitch.t - 0.3) / 0.25);
    if (tw > 0) r('head', this.twitch.x * tw, this.twitch.y * tw, this.twitch.z * tw);
  }

  private poseDeath() {
    const t = this.deathT, B = this.bones;
    const kneel = smooth(t / 0.8);
    const fall = smooth((t - 1.2) / 0.9);
    B.pelvis!.position.y -= 0.65 * kneel;
    B.legR!.rotation.x = 1.4 * kneel; B.shinR!.rotation.x = -2.2 * kneel;
    B.legL!.rotation.x = 1.3 * kneel; B.shinL!.rotation.x = -2.1 * kneel;
    B.torso!.rotation.x = 0.4 * kneel * (1 - fall) - 0.3;
    B.head!.rotation.x = 0.7 * kneel;
    B.armR!.rotation.z = 0.3;
    B.armL!.rotation.z = -0.5 * kneel;
    this.tilt.rotation.x = -(Math.PI / 2) * 0.92 * fall;
    this.material.emissiveIntensity = Math.max(0, 1.8 - t * 0.8);
    if (t > 5) this.tilt.position.y = -smooth((t - 5) / 3) * 1.2;
    if (t > 8) this.mesh.visible = false;
  }
}

/** Box faces list (re-exported for tests / tools). */
export type { Face };
