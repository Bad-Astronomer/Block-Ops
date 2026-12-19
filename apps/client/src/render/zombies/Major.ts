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
const BRASS = 0x7a6532;
/**
 * His skin (owner, 2026-12-18: the green looked generic): `rot` the old zombie green; `grave` cold blue-grey, a corpse
 * left out in the rain; `bruise` livid purple-grey; `ash` charred grey with ember-red cracks for veins; `pallid` sick
 * yellow-white, drained. base / dark (speckle) / vein.
 */
export const MAJOR_SKINS = {
  rot: [0x5f634f, 0x43453a, 0x2a2626],
  grave: [0x6c7479, 0x4a5156, 0x262a36],
  bruise: [0x6b5862, 0x4a3a44, 0x2c1622],
  ash: [0x3a3634, 0x211e1d, 0x4e0b09], // (darker; its cracks deep dried-blood red, not glowing: owner, 2026-12-18)
  pallid: [0x9a9278, 0x6e6852, 0x52281e],
} as const;
export type MajorSkin = keyof typeof MAJOR_SKINS;
/** The eyes' glow (× the material's warm emissive: a burning red-orange). */
const EYE_GLOW = 0xff3418;
/** The small eye deep in the skull's socket: a deeper, darker red. */
const SOCKET_GLOW = 0xb00a06;

/**
 * The ash skin's cracks, the same pixels for the colour and the glow (so the glow sits in them): short jagged runs
 * down the face, from a seed made of the face's size and side. Flat [x, y, x, y, ...].
 */
function crackPixels(w: number, h: number, face: string): number[] {
  let s = (w * 73856093) ^ (h * 19349663) ^ (face.charCodeAt(0) * 83492791) ^ (face.charCodeAt(1) * 2654435761);
  s = (Math.abs(s) % 2147483646) + 1;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const out: number[] = [];
  const n = Math.max(2, Math.floor((w * h) / 34));
  for (let k = 0; k < n; k++) {
    let x = Math.floor(r() * w), y = Math.floor(r() * h * 0.7);
    const len = 4 + Math.floor(r() * 7);
    for (let i = 0; i < len && y < h; i++, y++) {
      out.push(x, y);
      const j = r();
      if (j < 0.25) x = Math.max(0, x - 1); else if (j > 0.75) x = Math.min(w - 1, x + 1);
      if (r() < 0.2) out.push(Math.min(w - 1, x + 1), y); // a branch
    }
  }
  return out;
}
const BLOOD = 0x4a0e0c;
const BLOOD_DARK = 0x2c0807;
const BONE_C = 0x8e8468; // (stained, yellowed bone: darker, owner 2026-12-18)
const RUBBER = 0x1d1e1a;
const IRON = 0x3a3430;
const RUST = 0x5e3820;
const WIRE = 0x7e7e76;
const LEATHER = 0x2a2018;
const MUD = 0x342b22;
const FLAG = 0x40201a;
const LENS = 0xd04a24; // (red-hot eyes: owner, 2026-12-18, scarier)

/** Greatcoat colours (owner: variety): field grey, khaki, black. */
const COATS = [
  { base: 0x30312a, dark: 0x22231d, edge: 0x3c3c2e, band: 0x3a1a16 },
  { base: 0x3b3424, dark: 0x2a2519, edge: 0x494030, band: 0x2c2a1e },
  { base: 0x222120, dark: 0x171615, edge: 0x2e2c29, band: 0x3c3a34 },
  // Deep charcoal grey, cold (owner, 2026-12-18: for the ash skin; the finale's Major wears it): MAJOR_ASH_COAT.
  { base: 0x1d1e20, dark: 0x111213, edge: 0x2b2c2f, band: 0x3c130d },
];
/** The deep grey greatcoat (COATS index) that goes with the ash skin. */
export const MAJOR_ASH_COAT = 3;
type Coat = (typeof COATS)[number];

/**
 * A Major is put together from parts (owner: more variety) — rolled from a seed, so every client builds the same one:
 * coat colour, weapon arm, head, and what's on his back.
 */
export interface MajorLook {
  coat: number;
  weapon: 'club' | 'spade' | 'cleaver' | 'machete' | 'none';
  head: 'cap' | 'helmet' | 'torn';
  back: 'flag' | 'rifles' | 'wire' | 'nails';
  /**
   * What's over his body (owner, 2026-12-18: the body looked generic): the greatcoat torn open over his ribs, trench
   * armour (riveted steel plates down his front), a butcher's apron, chains wrapped round him, or ammo bandoliers.
   */
  body: 'greatcoat' | 'armour' | 'apron' | 'chains' | 'bandolier';
  skin: MajorSkin;
}
export const MAJOR_BODIES: MajorLook['body'][] = ['greatcoat', 'armour', 'apron', 'chains', 'bandolier'];
export function rollMajorLook(seed: number): MajorLook {
  let s = (Math.floor(Math.abs(seed)) % 2147483646) + 1;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  r(); r();
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]!;
  const look: MajorLook = { coat: Math.floor(r() * 3), weapon: pick(['club', 'spade', 'cleaver'] as const), head: pick(['cap', 'helmet', 'torn'] as const), back: pick(['flag', 'rifles', 'wire'] as const), body: 'greatcoat', skin: 'rot' };
  look.body = pick(MAJOR_BODIES);
  return look;
}

// ---- paints ------------------------------------------------------------------------------------------------------
const coatPaint = (c: Coat, mudBelow = true): FacePaint => (p, f, w, h) => {
  p.fill(c.base, 0.08);
  p.speckle(Math.floor(w * h * 0.08), c.dark);
  if (f !== 'py' && f !== 'ny' && mudBelow) p.rect(0, h * 0.7, w, h * 0.3, MUD, 0.18);
  p.blots(Math.max(1, Math.floor(w * h / 120)), BLOOD_DARK, 3);
  if (f === 'py' || f === 'ny') return;
  p.rect(0, 0, w, 1, c.edge, 0.05);
};
const fleshPaint = (skin: MajorSkin): FacePaint => (p, f, w, h) => {
  const [base, dark, vein] = MAJOR_SKINS[skin];
  p.fill(base, 0.1);
  p.speckle(Math.floor(w * h * 0.1), dark);
  if (skin === 'ash') {
    // Cracked, burnt skin split open, the cracks caked with dried blood (darker at their heart).
    const c = crackPixels(w, h, f);
    for (let i = 0; i < c.length; i += 2) p.px(c[i]!, c[i + 1]!, i % 6 === 0 ? 0x2e0605 : vein, 0.12);
    p.blots(Math.max(1, Math.floor(w * h / 70)), 0x0e0c0b, 2); // soot
    p.blots(Math.max(1, Math.floor(w * h / 60)), BLOOD_DARK, 2);
    return;
  }
  for (let i = 0; i < Math.max(1, (w * h) / 60); i++) {
    const x = Math.floor(p.rnd() * w);
    for (let y = Math.floor(p.rnd() * h), n = 0; n < 5 && y < h; n++, y++) p.px(x + (n % 2), y, vein); // veins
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
    if (i % 3 === 0 && x + 1 < w && x >= 0) p.px(x + 1, i, 0x9a9a8e, 0.05); // barbs
  }
  p.blots(Math.floor((w * h) / 40), BLOOD_DARK, 2);
};
const steel: FacePaint = (p, _f, w, h) => {
  p.fill(0x4a4c48, 0.12);
  p.blots(Math.floor((w * h) / 25) + 1, RUST, 2, 0.15);
  p.blots(Math.floor((w * h) / 30) + 1, BLOOD_DARK, 2, 0.15);
};
const edge: FacePaint = (p, _f, w, h) => {
  // A blade: dull steel, a bright worn edge along one side, dried blood.
  p.fill(0x55585a, 0.1);
  p.rect(0, 0, 1, h, 0x8e928f, 0.05);
  p.blots(Math.floor((w * h) / 12) + 1, BLOOD_DARK, 2, 0.15);
};
const rubber: FacePaint = (p) => p.fill(RUBBER, 0.06);
const brass: FacePaint = (p) => p.fill(BRASS, 0.1);
const metal: FacePaint = (p) => { p.fill(0x50534f, 0.12); p.speckle(3, RUST); };
const wood: FacePaint = (p) => { p.fill(0x3a2c20, 0.1); p.speckle(2, 0x2a2018); };
const wireCoil: FacePaint = (p, _f, w, h) => {
  // Barbed-wire coil: sparse strands with barbs, the rest see-through.
  p.fill(WIRE, 0.12);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + y * 2) % 4 !== 0 && (x * 3 + y) % 5 !== 0) p.clear(x, y);
};

/** Trench armour: a dull steel plate, riveted round its edge, dented and rusted, splashed with blood. */
const platePaint: FacePaint = (p, f, w, h) => {
  p.fill(0x4c4e4a, 0.1);
  p.blots(Math.floor((w * h) / 20) + 1, RUST, 2, 0.15);
  if (f === 'nz') {
    for (let x = 1; x < w - 1; x += 3) { p.px(x, 1, 0x8a8a80, 0.05); p.px(x, h - 2, 0x8a8a80, 0.05); } // rivets
    p.rect(0, 0, w, 1, 0x666862, 0.05); // the rolled top edge
    p.blots(2, 0x2a2b28, 2); // dents
  }
  p.blots(Math.floor((w * h) / 35) + 1, BLOOD_DARK, 2, 0.15);
};
/** A butcher's apron: pale stained canvas, soaked dark at the hem and splashed down the front. */
const apronPaint: FacePaint = (p, f, w, h) => {
  p.fill(0x7a6e58, 0.1);
  p.rect(0, Math.floor(h * 0.75), w, Math.ceil(h * 0.25), BLOOD_DARK, 0.15);
  p.blots(Math.max(2, Math.floor((w * h) / 30)), BLOOD, 3, 0.2);
  p.blots(Math.max(2, Math.floor((w * h) / 45)), BLOOD_DARK, 3, 0.2);
  if (f === 'nz') for (let y = 0; y < h; y += 4) p.px(Math.floor(p.rnd() * w), y, 0x5a2016, 0.1); // drips
};
/** Heavy chain: dark iron links on their sides and flat in turn, rusted. */
const chainPaint: FacePaint = (p, _f, w, h) => {
  p.fill(0x1c1c1c, 0.05);
  for (let x = 0; x < w; x += 4) {
    p.rect(x, 0, 3, h, 0x56585a, 0.1);
    p.rect(x + 1, Math.floor(h / 2) - 1 < 0 ? 0 : Math.floor(h / 2) - 1, 1, Math.min(2, h), 0x1c1c1c, 0.03); // the link's hole
  }
  p.blots(Math.floor((w * h) / 25) + 1, RUST, 1, 0.15);
};
/** An ammo bandolier: a leather belt with brass rounds in loops. */
const bandolierPaint: FacePaint = (p, _f, w, h) => {
  p.fill(LEATHER, 0.08);
  for (let x = 1; x < w; x += 2) p.rect(x, 1, 1, Math.max(1, h - 2), BRASS, 0.1);
  p.rect(0, 0, w, 1, 0x1a140f, 0.05);
};

/** Torso: greatcoat front torn open over the ribcage, brass buttons down one flap, belt, a cross-strap. */
const torsoPaint = (c: Coat): FacePaint => (p, f, w, h) => {
  coatPaint(c, false)(p, f, w, h);
  if (f === 'nz') {
    const cx = Math.floor(w / 2);
    p.rect(cx - 7, 4, 14, 13, 0x150e0d, 0.08);
    p.rect(cx - 8, 3, 16, 1, BLOOD_DARK, 0.1);
    p.rect(cx - 8, 17, 16, 2, BLOOD, 0.12);
    for (let r = 5; r < 16; r += 3) {
      p.rect(cx - 7, r, 5, 1, BONE_C, 0.06);
      p.rect(cx + 2, r, 5, 1, BONE_C, 0.06);
    }
    p.rect(cx - 1, 4, 2, 12, BONE_C, 0.06); // sternum
    p.rect(cx - 2, 9, 4, 3, 0x9a4a1e, 0.1); // the ember heart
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
/** Head: gas-mask rubber over rotten flesh with round lenses — or (torn) half the mask ripped off, skull beneath. */
/** The ash skin's glow: its cracks, smouldering. Nothing for the other skins. */
// (They glowed like lava at first; the owner wanted dried blood: nothing glows now. Kept for another skin.)
const fleshGlow = (_skin: MajorSkin): FacePaint | undefined => undefined;
/** A huge nail / spike: black iron, rusted, blood where it comes out of him (the base: the bottom rows). */
const nailPaint: FacePaint = (p, f, w, h) => {
  p.fill(0x262422, 0.1);
  p.blots(Math.floor((w * h) / 10) + 1, RUST, 1, 0.15);
  if (f !== 'py' && f !== 'ny') {
    p.rect(0, Math.floor(h * 0.78), w, Math.ceil(h * 0.22), BLOOD_DARK, 0.15);
    p.rect(0, 0, w, 1, 0x4a4844, 0.05); // the worn point
  }
};

const headPaint = (torn: boolean, flesh: FacePaint): FacePaint => (p, f, w, h) => {
  const ly = Math.floor(h * 0.32);
  if (f === 'nz') {
    p.fill(RUBBER, 0.06);
    p.rect(w - 5, ly, 4, 4, 0x2c1a12, 0.04);
    p.rect(w - 4, ly + 1, 2, 2, LENS, 0.05);
    p.rect(w - 4, ly, 1, 3, 0x6a5a3a, 0); // cracked lens
    if (torn) {
      // The left half is gone: bare skull, a deep socket with the eye still burning, teeth, a ragged rubber edge.
      const half = Math.floor(w / 2);
      p.rect(0, 0, half, h, BONE_C, 0.12);
      p.rect(1, ly, 3, 3, 0x0e0807, 0.04);
      p.rect(2, ly + 1, 1, 1, 0x7a0c08, 0.03); // the eye in the bare socket: deep red (owner, 2026-12-18)
      p.rect(0, Math.floor(h * 0.72), half, 1, 0x0e0807, 0.04);
      for (let x = 0; x < half; x += 2) p.rect(x, Math.floor(h * 0.72), 1, 1, 0x948a6c, 0.04); // teeth
      for (let y = 0; y < h; y++) p.rect(half - 1 + (y % 3 === 0 ? 1 : 0), y, 1, 1, BLOOD_DARK, 0.1); // torn edge
      p.blots(3, BLOOD_DARK, 2);
    } else {
      p.rect(1, ly, 4, 4, 0x2c1a12, 0.04);
      p.rect(2, ly + 1, 2, 2, LENS, 0.05);
    }
  } else if (f === 'py') flesh(p, f, w, h);
  else {
    flesh(p, f, w, h);
    p.rect(0, 2, w, 2, RUBBER, 0.05); // mask straps
  }
};
const headGlow = (torn: boolean): FacePaint => (p, f, w, h) => {
  if (f !== 'nz') return;
  const ly = Math.floor(h * 0.32);
  p.rect(w - 4, ly + 1, 2, 2, EYE_GLOW, 0);
  p.rect(w - 2, ly + 1, 1, 2, 0x601408, 0);
  if (torn) p.rect(2, ly + 1, 1, 1, SOCKET_GLOW, 0);
  else {
    p.rect(2, ly + 1, 2, 2, EYE_GLOW, 0);
    p.rect(1, ly + 1, 1, 2, 0x606060, 0);
  }
};
const capPaint = (c: Coat): FacePaint => (p, f, w, h) => {
  p.fill(c.dark, 0.06);
  if (f !== 'py' && f !== 'ny') p.rect(0, h - 2, w, 2, c.band, 0.06);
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
  p.rect(0, Math.floor(h * 0.4), w, 2, 0x231010, 0.06);
  p.rect(Math.floor(w * 0.35), Math.floor(h * 0.15), Math.floor(w * 0.3), Math.floor(h * 0.3), 0x15100f, 0.05); // stitched black disc
  for (let x = 0; x < w; x++) {
    const tear = Math.floor(p.rnd() * p.rnd() * h * 0.5);
    p.clear(x, h - tear, 1, tear);
  }
  for (let i = 0; i < 5; i++) p.clear(Math.floor(p.rnd() * w), Math.floor(p.rnd() * h * 0.8), 2, 1);
  for (let y = 0; y < h; y++) if (p.rnd() < 0.3) p.clear(w - 1 - Math.floor(p.rnd() * 3), y, 3, 1);
};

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

const box = (bone: string, min: V3, max: V3, paint: FacePaint, glow?: FacePaint, rot?: V3): BoxDef => ({ bone, min, max, paint, glow, rot });
const mirror = (b: BoxDef, bone: string): BoxDef => ({ ...b, bone, min: [-b.max[0], b.min[1], b.min[2]], max: [-b.min[0], b.max[1], b.max[2]] });

/**
 * A spike growing out of him (owner, 2026-12-18: the nails floated; make them come out of the body): rooted at `base`
 * (inside the body), out along `dir` for `len` m, thick at the root and narrowing to a point: a shaft and a tip.
 * (Box rotations are XYZ Euler about the box's centre: a y-aligned box turned by (ax, 0, az) points along
 * (−sin az, cos az·cos ax, cos az·sin ax).)
 */
function spike(bone: string, base: V3, dir: V3, len: number, t = 0.12): BoxDef[] {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const d: V3 = [dir[0] / l, dir[1] / l, dir[2] / l];
  const az = Math.asin(Math.max(-1, Math.min(1, -d[0]))), ax = Math.atan2(d[2], d[1]);
  const at = (k: number): V3 => [base[0] + d[0] * k, base[1] + d[1] * k, base[2] + d[2] * k];
  const seg = (from: number, to: number, th: number): BoxDef => {
    const c = at((from + to) / 2), hl = (to - from) / 2;
    return { bone, min: [c[0] - th / 2, c[1] - hl, c[2] - th / 2], max: [c[0] + th / 2, c[1] + hl, c[2] + th / 2], paint: nailPaint, rot: [ax, 0, az] };
  };
  return [seg(0, len * 0.6, t), seg(len * 0.6 - 0.02, len * 0.88, t * 0.65), seg(len * 0.88 - 0.02, len, t * 0.35)];
}
/** Where his nails come out (bone, root inside him, outward, length): the hump, the back, the shoulders, the arms, the thighs. */
const NAILS: [string, V3, V3, number][] = [
  ['torso', [0, 3.15, 0.25], [0, 1, 0.45], 1.25],
  ['torso', [-0.35, 3.1, 0.3], [-0.45, 1, 0.6], 1.1],
  ['torso', [0.35, 3.1, 0.3], [0.5, 1, 0.5], 1.15],
  ['torso', [0, 2.9, 0.45], [0.05, 0.55, 1], 1.3],
  ['torso', [-0.55, 2.85, 0.45], [-0.6, 0.6, 1], 1.0],
  ['torso', [0.55, 2.85, 0.45], [0.65, 0.7, 1], 1.05],
  ['torso', [-0.2, 2.6, 0.45], [-0.2, 0.25, 1], 0.95],
  ['torso', [0.25, 2.4, 0.42], [0.25, 0.15, 1], 0.9],
  ['torso', [-0.6, 2.2, 0.4], [-0.6, 0.05, 1], 0.75],
  ['torso', [0.6, 2.15, 0.4], [0.6, 0.0, 1], 0.8],
  ['torso', [-0.75, 2.6, -0.2], [-1, 0.5, -0.2], 0.6],
  ['torso', [0.75, 2.55, -0.25], [1, 0.55, -0.15], 0.55],
  ['armR', [1.1, 2.7, 0.0], [0.55, 1, 0.2], 0.85],
  ['armR', [1.3, 2.35, 0.15], [0.85, 0.3, 0.6], 0.7],
  ['armR', [1.25, 1.9, 0.1], [1, -0.1, 0.5], 0.55],
  ['armL', [-1.0, 2.5, 0.0], [-0.6, 1, 0.3], 0.7],
  ['armL', [-1.05, 2.0, 0.05], [-1, 0.2, 0.5], 0.55],
  ['foreR', [1.2, 1.4, 0.2], [0.5, 0.15, 1], 0.6],
  ['foreL', [-1.0, 1.3, 0.05], [-0.6, 0.1, 1], 0.45],
  ['legR', [0.42, 1.05, 0.15], [0.3, 0.1, 1], 0.5],
  ['legL', [-0.42, 1.0, 0.15], [-0.3, 0.15, 1], 0.45],
];

function boxes(look: MajorLook): BoxDef[] {
  const flesh = fleshPaint(look.skin), fGlow = fleshGlow(look.skin);
  const c = COATS[look.coat] ?? COATS[0]!;
  const coat = (mud = true) => coatPaint(c, mud);
  const shinR = box('shinR', [0.2, 0.18, -0.24], [0.64, 0.74, 0.26], coat());
  const bootR = box('shinR', [0.18, 0, -0.42], [0.66, 0.24, 0.28], leather);
  const legR = box('legR', [0.2, 0.66, -0.25], [0.64, 1.38, 0.25], coat());
  const torn = look.head === 'torn';
  const list: BoxDef[] = [
    shinR, bootR, legR, mirror(shinR, 'shinL'), mirror(bootR, 'shinL'), mirror(legR, 'legL'),
    box('pelvis', [-0.74, 1.12, -0.44], [0.74, 1.62, 0.44], coat(false)),
    // Greatcoat skirt round the thighs; the back tail swings on its own bone.
    box('pelvis', [-0.76, 0.6, -0.48], [-0.04, 1.14, -0.38], coat()),
    box('pelvis', [0.04, 0.6, -0.48], [0.76, 1.14, -0.38], coat()),
    box('pelvis', [0.68, 0.58, -0.4], [0.78, 1.14, 0.4], coat()),
    box('pelvis', [-0.78, 0.58, -0.4], [-0.68, 1.14, 0.4], coat()),
    // The back tail, split up the middle like the front (owner, 2026-12-18: from behind one panel hid both legs): a
    // flap over each thigh, a gap between them.
    box('coatB', [-0.76, 0.74, 0.38], [-0.13, 1.3, 0.48], coat()),
    box('coatB', [0.13, 0.74, 0.38], [0.76, 1.3, 0.48], coat()),
    // Torso: narrow belly, huge chest, and a hump of shoulders that rises above the head.
    box('torso', [-0.7, 1.5, -0.5], [0.7, 2.0, 0.46], coat(false)),
    box('torso', [-1.0, 1.95, -0.66], [1.0, 2.8, 0.56], torsoPaint(c), torsoGlow),
    box('torso', [-0.85, 2.55, -0.35], [0.85, 3.2, 0.66], coat(false)),
    box('torso', [-0.5, 3.1, -0.15], [0.5, 3.32, 0.5], coat(false)),
    box('torso', [-0.12, 2.05, -0.98], [0.12, 2.42, -0.66], rubber), // mask hose down the chest
    box('torso', [-0.16, 1.98, -1.0], [0.16, 2.14, -0.66], metal), // filter canister
    // Head sunk low and forward under the hump; the mask snout (gone with the torn half).
    box('head', [-0.3, 2.3, -1.12], [0.3, 2.86, -0.56], headPaint(torn, flesh), headGlow(torn)),
    torn ? box('head', [0.0, 2.36, -1.3], [0.13, 2.6, -1.1], rubber) : box('head', [-0.13, 2.36, -1.32], [0.13, 2.6, -1.1], rubber),
    // Left arm: long and thin, an epaulette, a claw-like hand round the lantern ring.
    box('armL', [-1.14, 1.58, -0.13], [-0.86, 2.56, 0.13], coat(false)),
    box('armL', [-1.2, 2.38, -0.22], [-0.78, 2.66, 0.22], brass),
    box('foreL', [-1.13, 0.96, -0.12], [-0.87, 1.66, 0.12], flesh, fGlow),
    box('handL', [-1.15, 0.74, -0.15], [-0.85, 0.98, 0.15], flesh, fGlow),
    box('lantern', [-1.03, 0.56, -0.08], [-0.97, 0.76, -0.02], brass),
    box('lantern', [-1.14, 0.2, -0.19], [-0.86, 0.56, 0.09], lanternPaint, lanternGlow),
    box('lantern', [-1.16, 0.54, -0.21], [-0.84, 0.6, 0.11], brass),
    // Right upper arm: swollen, iron plate on the shoulder.
    box('armR', [0.8, 1.6, -0.4], [1.4, 2.72, 0.32], flesh, fGlow),
    box('armR', [0.76, 2.5, -0.46], [1.5, 2.86, 0.4], iron),
    box('armR', [1.0, 2.86, -0.2], [1.18, 3.2, -0.02], metal),
    box('armR', [1.22, 2.86, 0.1], [1.4, 3.1, 0.28], metal),
    box('foreR', [0.84, 0.82, -0.38], [1.4, 1.7, 0.34], flesh, fGlow),
  ];
  // What's over his body.
  if (look.body === 'armour') {
    // Trench armour (a sentry's breastplate, scaled to him): overlapping plates down his front, hooks on the shoulders,
    // straps round the sides.
    list.push(
      box('torso', [-0.66, 2.32, -0.78], [0.66, 2.82, -0.64], platePaint),
      box('torso', [-0.6, 1.96, -0.76], [0.6, 2.38, -0.62], platePaint),
      box('torso', [-0.5, 1.6, -0.62], [0.5, 1.98, -0.5], platePaint),
      box('pelvis', [-0.46, 1.2, -0.56], [0.46, 1.6, -0.44], platePaint),
      box('torso', [-0.82, 2.72, -0.72], [-0.58, 2.86, -0.6], metal),
      box('torso', [0.58, 2.72, -0.72], [0.82, 2.86, -0.6], metal),
      box('torso', [-1.04, 2.1, -0.4], [-0.98, 2.3, 0.4], leather),
      box('torso', [0.98, 2.1, -0.4], [1.04, 2.3, 0.4], leather),
    );
  } else if (look.body === 'apron') {
    // A butcher's apron from his chest to his knees, its strap over the hump, meat hooks hanging off his belt.
    list.push(
      box('torso', [-0.78, 1.55, -0.74], [0.78, 2.74, -0.66], apronPaint),
      box('pelvis', [-0.74, 0.68, -0.58], [0.74, 1.6, -0.5], apronPaint),
      box('torso', [-0.42, 2.72, -0.72], [-0.3, 3.24, -0.3], leather),
      box('torso', [0.3, 2.72, -0.72], [0.42, 3.24, -0.3], leather),
      box('pelvis', [-0.78, 1.38, -0.62], [0.78, 1.46, 0.48], leather), // the belt
      box('pelvis', [0.58, 0.92, -0.66], [0.64, 1.38, -0.6], metal), // hooks
      box('pelvis', [0.48, 0.9, -0.66], [0.64, 0.96, -0.6], metal),
      box('pelvis', [-0.66, 0.98, -0.66], [-0.6, 1.38, -0.6], metal),
      box('pelvis', [-0.66, 0.96, -0.66], [-0.5, 1.02, -0.6], metal),
    );
  } else if (look.body === 'chains') {
    // Heavy chains wrapped round him, crossed over his chest, round his belly with a padlock, one hanging off the arm.
    list.push(
      box('torso', [-1.05, 2.2, -0.74], [1.05, 2.34, -0.62], chainPaint, undefined, [0, 0, 0.5]),
      box('torso', [-1.05, 2.2, -0.74], [1.05, 2.34, -0.62], chainPaint, undefined, [0, 0, -0.5]),
      // ...and on round, crossed over his back too (owner, 2026-12-18), over the shoulders between the two.
      box('torso', [-1.05, 2.2, 0.56], [1.05, 2.34, 0.68], chainPaint, undefined, [0, 0, 0.5]),
      box('torso', [-1.05, 2.2, 0.56], [1.05, 2.34, 0.68], chainPaint, undefined, [0, 0, -0.5]),
      box('torso', [-1.04, 2.62, -0.6], [-0.9, 2.76, 0.6], chainPaint),
      box('torso', [0.9, 2.62, -0.6], [1.04, 2.76, 0.6], chainPaint),
      box('torso', [-0.76, 1.7, -0.56], [0.76, 1.84, 0.52], chainPaint),
      box('pelvis', [-0.8, 1.3, -0.5], [0.8, 1.42, 0.5], chainPaint),
      box('torso', [-0.12, 1.58, -0.64], [0.12, 1.84, -0.54], brass), // padlock
      box('armR', [1.4, 1.5, -0.08], [1.5, 2.7, 0.02], chainPaint),
      box('pelvis', [0.3, 0.6, -0.56], [0.4, 1.32, -0.5], chainPaint), // the loose end
    );
  } else if (look.body === 'bandolier') {
    // Two ammo bandoliers crossed over his chest, stick grenades and pouches on his belt.
    list.push(
      box('torso', [-1.04, 2.14, -0.74], [1.04, 2.3, -0.62], bandolierPaint, undefined, [0, 0, 0.55]),
      box('torso', [-1.04, 2.14, -0.74], [1.04, 2.3, -0.62], bandolierPaint, undefined, [0, 0, -0.55]),
      box('pelvis', [-0.78, 1.36, -0.5], [0.78, 1.5, 0.48], bandolierPaint),
      box('pelvis', [-0.62, 1.12, -0.6], [-0.34, 1.4, -0.46], leather),
      box('pelvis', [-0.3, 1.12, -0.6], [-0.06, 1.4, -0.46], leather),
    );
    for (const x of [0.22, 0.4, 0.58]) {
      list.push(box('pelvis', [x - 0.04, 1.0, -0.6], [x + 0.04, 1.42, -0.52], wood));
      list.push(box('pelvis', [x - 0.08, 1.38, -0.64], [x + 0.08, 1.54, -0.48], metal));
    }
  }
  // Headgear.
  if (look.head === 'helmet') {
    list.push(box('head', [-0.36, 2.82, -1.16], [0.36, 3.06, -0.52], steel)); // steel dome
    list.push(box('head', [-0.42, 2.78, -1.2], [0.42, 2.84, -0.48], steel)); // brim
    list.push(box('head', [-0.36, 2.98, -1.0], [0.36, 3.04, -0.95], RIDGE)); // ridge
  } else {
    const cap = capPaint(c);
    list.push(box('head', [-0.33, 2.84, -1.14], [0.33, 2.98, -0.54], cap));
    list.push(box('head', [-0.33, 2.81, -1.3], [0.33, 2.86, -1.12], cap));
  }
  // Weapon arm.
  if (look.weapon === 'club') {
    list.push(
      box('foreR', [0.7, 0.08, -0.56], [1.52, 0.86, 0.44], iron),
      box('foreR', [1.52, 0.3, -0.18], [1.66, 0.46, -0.04], metal),
      box('foreR', [0.56, 0.5, 0.0], [0.7, 0.64, 0.14], metal),
      box('foreR', [1.0, 0.36, -0.7], [1.14, 0.5, -0.56], metal),
      box('foreR', [1.2, 0.0, 0.44], [1.34, 0.14, 0.58], metal),
      box('foreR', [0.9, -0.06, -0.2], [1.04, 0.08, -0.06], metal),
    );
  } else if (look.weapon === 'spade') {
    // A trench spade grown into the hand: wire-bound wrist, a long haft, a wide blade.
    list.push(
      box('foreR', [0.86, 0.68, -0.36], [1.38, 0.9, 0.32], iron), // wire-bound wrist
      box('foreR', [1.06, -0.1, -0.08], [1.18, 0.7, 0.04], wood), // haft
      box('foreR', [0.82, -0.75, -0.06], [1.42, -0.08, 0.02], edge), // blade
      box('foreR', [0.86, -0.1, -0.1], [1.38, -0.02, 0.06], metal), // socket
    );
  } else if (look.weapon === 'machete') {
    // The second phase (owner, 2026-12-18): a long machete in his fist, wire-bound grip, a guard, the blade running
    // down past the fist and curving to its tip, a dark spine along its back.
    list.push(
      box('foreR', [0.86, 0.62, -0.34], [1.38, 0.9, 0.3], iron), // wire-bound fist
      box('foreR', [1.04, 0.52, -0.42], [1.2, 0.62, 0.14], metal), // guard
      box('foreR', [1.09, -0.5, -0.36], [1.15, 0.54, 0.04], edge),
      box('foreR', [1.09, -1.25, -0.42], [1.15, -0.48, -0.02], edge, undefined, [0.1, 0, 0]),
      box('foreR', [1.09, -1.75, -0.4], [1.15, -1.22, -0.1], edge, undefined, [0.24, 0, 0]),
      box('foreR', [1.08, -1.25, 0.0], [1.16, 0.54, 0.07], metal), // the spine
    );
  } else if (look.weapon === 'none') {
    // Empty-handed (between throwing the mace and drawing the machete): a bare fist.
    list.push(box('foreR', [0.86, 0.66, -0.34], [1.38, 0.88, 0.3], flesh, fGlow));
  } else {
    // A cleaver blade fused along the forearm and out past the fist.
    list.push(
      box('foreR', [0.86, 0.7, -0.36], [1.38, 0.88, 0.32], iron),
      box('foreR', [1.08, -0.85, -0.42], [1.16, 1.4, 0.1], edge, undefined, [0.12, 0, 0]),
      box('foreR', [1.04, 0.85, -0.44], [1.2, 0.95, 0.16], metal), // guard
    );
  }
  // What's on his back.
  if (look.back === 'flag') {
    list.push(box('flag', [-0.05, 1.9, 0.5], [0.05, 4.15, 0.6], wood));
    list.push(box('flag', [0.05, 3.15, 0.53], [1.0, 3.95, 0.57], flagPaint));
  } else if (look.back === 'nails') {
    // Huge nails (owner, 2026-12-18): driven out through him from inside, all over his back, hump, shoulders and arms.
    for (const [bone, base, dir, len] of NAILS) list.push(...spike(bone, base, dir, len));
  } else if (look.back === 'rifles') {
    // Rifles and bayonets stuck in his back at angles, like a pincushion.
    const rifles: [V3, V3][] = [
      [[-0.45, 2.6, 0.55], [0.5, 0, 0.35]],
      [[0.1, 2.9, 0.6], [0.7, 0, -0.15]],
      [[0.5, 2.4, 0.5], [0.45, 0, -0.5]],
      [[-0.2, 2.2, 0.52], [0.9, 0, 0.1]],
    ];
    for (const [[x, y, z], rot] of rifles) {
      list.push(box('flag', [x - 0.04, y - 0.1, z - 0.04], [x + 0.04, y + 1.1, z + 0.04], wood, undefined, rot));
      list.push(box('flag', [x - 0.02, y + 1.1, z - 0.02], [x + 0.02, y + 1.45, z + 0.02], edge, undefined, rot)); // bayonet
    }
  } else {
    // Coils of barbed wire slung over the hump and round the shoulders.
    list.push(box('flag', [-0.8, 2.9, 0.1], [0.8, 3.35, 0.7], wireCoil, undefined, [0.2, 0, 0]));
    list.push(box('flag', [-0.95, 2.4, 0.35], [-0.55, 3.0, 0.75], wireCoil, undefined, [0, 0, 0.3]));
    list.push(box('flag', [0.55, 2.4, 0.35], [0.95, 3.0, 0.75], wireCoil, undefined, [0, 0, -0.3]));
  }
  return list;
}
const RIDGE: FacePaint = (p) => p.fill(0x3a3c38, 0.08);

const models = new Map<string, BoxModel>();
function model(look: MajorLook): BoxModel {
  const key = `${look.coat}|${look.weapon}|${look.head}|${look.back}|${look.body}|${look.skin}`;
  let m = models.get(key);
  if (!m) models.set(key, (m = buildBoxModel(BONES, boxes(look), 31)));
  return m;
}

export type MajorAction = 'slam' | 'swing' | 'roar' | 'rise' | 'shed' | 'slash' | 'cut' | 'pant' | 'coil' | 'chop' | 'spin' | 'drag' | 'vault';
/** The change to the machete (the second phase; ZombiesClient keeps it in step with the server's MAJOR_P2.change). */
const SHED_TIME = 3.2;
const SLAM_TIME = 1.7;
const SLAM_HIT = 1.0;
const SWING_TIME = 1.15;
const ROAR_TIME = 2.2;
/** How far down he starts when he climbs out of the crater (m, before his 1.15 scale). */
const RISE_DEPTH = 3.4;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x); };
/** The spin's wind-up (the tell), the turn itself, and the whole move (s). The turn's middle lands on the blow. */
const SPIN_WIND = 0.5, SPIN_TURN = 0.75, SPIN_TIME = SPIN_WIND + SPIN_TURN + 0.35;
const bump = (t: number, a: number, b: number, c: number) => (t < a ? smooth(t / a) : t < b ? 1 : 1 - smooth((t - b) / (c - b)));

export class Major {
  readonly root = new THREE.Group();
  mesh: THREE.SkinnedMesh;
  material: THREE.MeshLambertMaterial;
  private tilt = new THREE.Group();
  private bones: Record<string, THREE.Bone>;
  private rest: Record<string, THREE.Vector3>;
  speed = 0;
  private t = 0;
  private gait = 0;
  private slamT = 99;
  private swingT = 99;
  private roarT = 99;
  private roarFor = ROAR_TIME;
  /** Climbing out of the crater (the finale): time in, and how long it takes. */
  private riseT = 99;
  private riseFor = 4;
  private deathT = -1;
  private lanternA = 0;
  private lanternV = 0;
  private twitchT = 0;
  /**
   * Twitchiness (owner, 2026-12-18): now and then a part of him jerks (snap in, hold, ease out), and his whole pose
   * freezes for a few frames like stop-motion, more often while he's moving or attacking.
   */
  private jerks: { bone: string; x: number; y: number; z: number; t: number }[] = [];
  private jerkT = 0.5;
  private freezeLeft = 0;
  private freezeT = 2;
  private twitch = { x: 0, y: 0, z: 0, t: 99 };
  private slamFired = false;
  /** Set for one update when the club hits the ground (camera shake, dust, damage in the real game). */
  slamImpact = false;
  /** The change (act 'shed'): set for one update each as he throws the mace, draws the machete, and roars. */
  shedThrow = false;
  shedDraw = false;
  shedRoar = false;
  /** In the air (his lunge): legs tucked, the machete up. Set by the caller each frame. */
  airborne = false;
  private shedT = 99;
  private slashT = 99;
  private slashDir = 1;
  private slashQuick = false;
  private pantT = 99;
  private coilT = 99;
  private chopT = 99;
  private spinT = 99;
  private dragT = 99;
  private vaultT = 99;
  /** How he flies when airborne: 0 the leap (tucked, blade up), 1 the dash (flat, blade out ahead), 2 the vault (high, tucked). */
  airStyle = 0;
  private airK = 0;

  look: MajorLook;

  /** `seed`: the server's (every client builds the same Major); default random. `over`: parts set whatever the seed. */
  constructor(seed = Math.random() * 1e9, over?: Partial<MajorLook>) {
    this.look = { ...rollMajorLook(seed), ...over };
    const m = model(this.look);
    this.material = new THREE.MeshLambertMaterial({ map: m.map, emissiveMap: m.glow, emissive: new THREE.Color(0xffc488), emissiveIntensity: 1.6, alphaTest: 0.5, side: THREE.DoubleSide });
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

  /** Change what's in his right hand (rebuilds his body: the change to the machete, twice in a fight at most). */
  setWeapon(weapon: MajorLook['weapon']) {
    if (weapon === this.look.weapon) return;
    this.look = { ...this.look, weapon };
    const m = model(this.look);
    const mat = new THREE.MeshLambertMaterial({ map: m.map, emissiveMap: m.glow, emissive: new THREE.Color(0xffc488), emissiveIntensity: this.material.emissiveIntensity, alphaTest: 0.5, side: THREE.DoubleSide });
    const sk = skinBoxModel(m, mat);
    this.tilt.remove(this.mesh);
    this.material.dispose();
    this.material = mat;
    this.mesh = sk.mesh;
    this.mesh.castShadow = true;
    this.bones = sk.bones;
    this.rest = sk.rest;
    this.tilt.add(this.mesh);
  }

  /** The second phase's moves: `dir` which way a slash goes (±1). */
  act2(a: 'slash' | 'cut', dir: number) {
    if (this.dead) return;
    this.slashT = 0;
    this.slashDir = dir;
    this.slashQuick = a === 'cut';
  }

  /** `dur`: how long a roar or a rise lasts (s; the finale's scripted scream is longer than his usual roar). */
  act(a: MajorAction, dur?: number) {
    if (this.dead) return;
    if (a === 'slam') { this.slamT = 0; this.slamFired = false; }
    else if (a === 'swing') this.swingT = 0;
    else if (a === 'rise') { this.riseT = 0; this.riseFor = dur ?? 4; this.tilt.position.y = -RISE_DEPTH; }
    else if (a === 'shed') this.shedT = 0;
    else if (a === 'slash' || a === 'cut') this.act2(a, this.slashDir * -1);
    else if (a === 'pant') this.pantT = 0;
    else if (a === 'coil') this.coilT = 0;
    else if (a === 'chop') this.chopT = 0;
    else if (a === 'spin') this.spinT = 0;
    else if (a === 'drag') this.dragT = 0;
    else if (a === 'vault') this.vaultT = 0;
    else { this.roarT = 0; this.roarFor = dur ?? ROAR_TIME; }
  }

  /** Still climbing out. */
  get rising() {
    return this.riseT < this.riseFor;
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
    this.slamT += dt; this.swingT += dt; this.roarT += dt; this.riseT += dt;
    this.slamImpact = false;
    this.shedThrow = this.shedDraw = this.shedRoar = false;
    const shedWas = this.shedT;
    this.shedT += dt; this.slashT += dt; this.pantT += dt; this.coilT += dt; this.chopT += dt; this.spinT += dt; this.dragT += dt; this.vaultT += dt;
    this.airK += ((this.airborne ? 1 : 0) - this.airK) * Math.min(1, dt * 12);
    if (shedWas < 1.1 && this.shedT >= 1.1) this.shedThrow = true;
    if (shedWas < 1.8 && this.shedT >= 1.8) this.shedDraw = true;
    if (shedWas < 2.3 && this.shedT >= 2.3) this.shedRoar = true;
    const B = this.bones;
    // Stop-motion: the pose holds for a few frames, then snaps on (not while dying or climbing out).
    if (this.deathT < 0 && this.riseT >= this.riseFor) {
      const busy = this.speed > 0.4 || this.slashT < 1.3 || this.spinT < SPIN_TIME || this.slamT < SLAM_TIME || this.swingT < SWING_TIME;
      if (this.spinT < SPIN_TIME) this.freezeLeft = 0; // (no stop-motion through his spin: it has to read)
      if (this.freezeLeft > 0) {
        this.freezeLeft -= dt;
        return;
      }
      this.freezeT -= dt * (busy ? 1.8 : 1);
      if (this.freezeT <= 0) {
        this.freezeT = 1.2 + Math.random() * 2.8;
        this.freezeLeft = 0.05 + Math.random() * 0.1;
      }
    }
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
    if (this.roarT < this.roarFor) {
      const w = bump(this.roarT / this.roarFor, 0.15, 0.8, 1);
      const sh = Math.sin(this.t * 37) * 0.04 * w;
      r('torso', 0.4 * w + sh);
      r('head', 0.9 * w + sh * 2);
      r('armR', 0.4 * w, 0, 0.9 * w);
      r('armL', 0.6 * w, 0, -1.2 * w);
      this.lanternV += sh * 30;
    }
    // Rise (the finale): he hauls himself up out of the crater in three heaves, clawing at the mud over his head, then
    // straightens up.
    if (this.riseT < this.riseFor + 0.6) {
      const p = clamp01(this.riseT / this.riseFor);
      const n = 3, f = Math.min(n - 1e-6, p * n), k = Math.floor(f);
      const up = Math.min(1, (k + smooth((f - k) * 1.7)) / n);
      this.tilt.position.y = -RISE_DEPTH * (1 - up);
      const claw = 1 - smooth((p - 0.7) / 0.3);
      const heave = Math.sin((f - k) * Math.PI) * claw;
      this.tilt.rotation.x = -0.35 * claw + 0.12 * heave;
      r('armR', 2.5 * claw - 0.9 * heave, 0, 0.4 * claw);
      r('foreR', 0.9 * claw + 0.6 * heave);
      r('armL', 2.7 * claw - 0.7 * heave + Math.sin(this.t * 7) * 0.15 * claw, 0, -0.4 * claw);
      r('foreL', 0.8 * claw + 0.5 * heave);
      r('torso', -0.45 * claw + 0.2 * heave);
      r('head', 0.5 * claw);
      // The last of it: straightening up, a shudder.
      const st = smooth((this.riseT - this.riseFor) / 0.6);
      if (p >= 1) this.tilt.rotation.x = Math.sin(this.t * 31) * 0.02 * (1 - st);
    } else if (this.riseT < this.riseFor + 1.5) { this.tilt.position.y = 0; this.tilt.rotation.x = 0; }
    // ---- The second phase (owner, 2026-12-18) ----
    // The change: down on a knee, the mace flung away, the machete drawn from his hip, up again and roaring.
    if (this.shedT < SHED_TIME) {
      const t = this.shedT;
      const kneel = t < 0.5 ? smooth(t / 0.5) : t < 1.9 ? 1 : 1 - smooth((t - 1.9) / 0.5);
      B.pelvis!.position.y -= 0.55 * kneel;
      r('legR', 1.25 * kneel); r('shinR', -2.1 * kneel);
      r('legL', 0.25 * kneel); r('shinL', -1.0 * kneel);
      r('torso', -0.55 * kneel);
      const wind = bump(clamp01((t - 0.45) / 0.7), 0.5, 0.6, 1);
      const fling = t < 0.85 ? 0 : t < 1.15 ? smooth((t - 0.85) / 0.3) : 1 - smooth((t - 1.15) / 0.4);
      r('armR', -1.1 * wind + 1.3 * fling, 0, 0.3 * wind + 1.5 * fling);
      r('torso', 0, 0.5 * wind - 0.7 * fling);
      const draw = t < 1.3 ? 0 : t < 1.75 ? smooth((t - 1.3) / 0.45) : 1 - smooth((t - 1.75) / 0.3);
      r('armR', 0.5 * draw, -0.9 * draw, -0.7 * draw);
      r('foreR', 1.1 * draw);
      const up = t < 1.9 ? 0 : bump((t - 1.9) / (SHED_TIME - 1.9), 0.25, 0.85, 1);
      const sh = Math.sin(this.t * 37) * 0.05 * up;
      r('armR', 2.7 * up + sh, 0, 0.5 * up);
      r('head', 0.9 * up + sh * 2);
      r('torso', 0.4 * up + sh);
      r('armL', 0.6 * up, 0, -1.1 * up);
      this.lanternV += sh * 20;
    }
    // A wide slash (or a quicker cut of the combo): wound back across his body, then swept right round in front.
    const SL = this.slashQuick ? 0.5 : 1.25, hitAt = this.slashQuick ? 0.16 : 0.78;
    if (this.slashT < SL) {
      const t = this.slashT, d = this.slashDir;
      const wind = t < hitAt ? smooth(t / hitAt) : 0;
      const sweep = t < hitAt ? 0 : t < hitAt + 0.14 ? smooth((t - hitAt) / 0.14) : 1 - smooth((t - hitAt - 0.14) / (SL - hitAt - 0.14));
      r('armR', 1.35 * (wind + sweep), d * (0.9 * wind - 1.3 * sweep), 0.9 * wind + 0.3 * sweep);
      r('foreR', 0.3 * wind);
      r('torso', -0.15 * (wind + sweep), d * (0.6 * wind - 0.8 * sweep));
      r('pelvis', 0, d * (0.2 * wind - 0.3 * sweep));
      r('head', 0, d * (-0.3 * wind + 0.3 * sweep));
    }
    // The spin (owner, 2026-12-19): crouched and wound up, the machete drawn back across his body (the tell), then one
    // full turn with it held straight out, and a stagger to a stop.
    if (this.spinT < SPIN_TIME) {
      const t = this.spinT;
      const wind = t < SPIN_WIND ? smooth(t / SPIN_WIND) : 1 - smooth((t - SPIN_WIND) / 0.12);
      const p = clamp01((t - SPIN_WIND) / SPIN_TURN);
      const out = t < SPIN_WIND ? 0 : t < SPIN_WIND + SPIN_TURN ? smooth(clamp01((t - SPIN_WIND) / 0.1)) : 1 - smooth((t - SPIN_WIND - SPIN_TURN) / 0.3);
      // (Eased in and out, but most of the turn at full speed: one clear, whole revolution.)
      const turn = p - Math.sin(Math.PI * 2 * p) / (Math.PI * 2);
      this.tilt.rotation.y = -Math.PI * 2 * turn;
      B.pelvis!.position.y -= 0.3 * wind + 0.15 * out;
      r('legR', 0.5 * wind, 0, -0.25 * out); r('shinR', -0.9 * wind);
      r('legL', 0.3 * wind, 0, 0.25 * out); r('shinL', -0.6 * wind);
      r('torso', -0.35 * wind - 0.15 * out, 0.9 * wind, -0.2 * out);
      // The machete: drawn far back across his body, then held straight out to the side, level, through the turn.
      r('armR', 1.2 * wind + 1.57 * out, 1.4 * wind, 0.6 * wind + 1.5 * out);
      r('foreR', 0.5 * wind);
      r('armL', 0.5 * out, 0, -1.3 * out);
      r('head', 0, -0.4 * out);
    } else if (this.spinT < SPIN_TIME + 0.1) this.tilt.rotation.y = 0;
    // Catching his breath after the combo: hunched, heaving, the blade hanging (the time to punish him).
    if (this.pantT < 2) {
      const w = bump(this.pantT / 2, 0.15, 0.85, 1);
      const heave = Math.sin(this.t * 7) * 0.08 * w;
      r('torso', -0.55 * w + heave);
      r('head', 0.45 * w - heave);
      r('armR', -0.35 * w, 0, 0.1 * w);
      r('armL', -0.2 * w);
      B.pelvis!.position.y -= 0.15 * w;
    }
    // Coiling for the lunge (the tell): low, the machete drawn back.
    if (this.coilT < 0.7) {
      const w = bump(this.coilT / 0.7, 0.4, 0.9, 1);
      B.pelvis!.position.y -= 0.4 * w;
      r('legR', 0.7 * w); r('shinR', -1.2 * w); r('legL', 0.7 * w); r('shinL', -1.2 * w);
      r('torso', -0.5 * w);
      r('armR', -1.3 * w, 0, 0.6 * w);
    }
    // The dash's tell: low and leaning in, the machete dragged back along the ground behind him, the other arm reaching.
    if (this.dragT < 0.9) {
      const w = bump(this.dragT / 0.9, 0.35, 0.95, 1);
      const scrape = Math.sin(this.t * 40) * 0.04 * w;
      B.pelvis!.position.y -= 0.35 * w;
      r('legR', -0.5 * w); r('shinR', -0.4 * w); r('legL', 0.9 * w); r('shinL', -1.3 * w);
      r('torso', -0.75 * w);
      r('head', 0.5 * w);
      r('armR', -1.5 * w + scrape, 0.3 * w, 0.35 * w);
      r('foreR', 0.1 * w);
      r('armL', 1.3 * w, 0, -0.3 * w);
    }
    // The vault's tell: down in a deep crouch, both arms high over his head, shaking with the effort.
    if (this.vaultT < 1.2) {
      const w = bump(this.vaultT / 1.2, 0.3, 0.95, 1);
      const sh = Math.sin(this.t * 33) * 0.05 * w;
      B.pelvis!.position.y -= 0.6 * w;
      r('legR', 1.2 * w); r('shinR', -2.0 * w); r('legL', 1.2 * w); r('shinL', -2.0 * w);
      r('torso', -0.2 * w + sh);
      r('head', -0.5 * w);
      r('armR', 3.0 * w + sh, 0, 0.3 * w);
      r('armL', 2.8 * w - sh, 0, -0.3 * w);
    }
    // In the air as the dash: flat out, leaning hard into it, the blade held out ahead and low.
    if (this.airK > 0.01 && this.airStyle === 1) {
      const w = this.airK;
      r('torso', -0.9 * w);
      r('legR', -0.6 * w); r('shinR', -0.3 * w); r('legL', 0.7 * w); r('shinL', -0.9 * w);
      r('armR', 1.4 * w, 0, 0.2 * w);
      r('armL', -0.6 * w);
    }
    // In the air (the leap, the vault): legs tucked, the machete up over his head.
    if (this.airK > 0.01 && this.airStyle !== 1) {
      const w = this.airK;
      r('legR', 1.0 * w); r('shinR', -1.5 * w); r('legL', 0.8 * w); r('shinL', -1.3 * w);
      r('armR', 2.8 * w, 0, 0.2 * w);
      r('torso', 0.2 * w);
    }
    // Landing: the machete down hard in front of him.
    if (this.chopT < 0.7) {
      const t = this.chopT;
      const down = t < 0.12 ? smooth(t / 0.12) : 1 - smooth((t - 0.3) / 0.4);
      r('armR', 2.8 * (1 - smooth(t / 0.12)) * (t < 0.12 ? 1 : 0) - 0.2 * down);
      r('torso', -0.6 * down);
      B.pelvis!.position.y -= 0.3 * down;
    }
    // Jerks: a shoulder, an arm, his torso or a leg snapping out of line and back.
    this.jerkT -= dt * (this.speed > 0.4 || this.slashT < 1.3 ? 1.7 : 1);
    if (this.jerkT <= 0 && this.jerks.length < 2) {
      this.jerkT = 0.35 + Math.random() * 1.3;
      const bone = (['torso', 'armR', 'armL', 'foreL', 'pelvis', 'head', 'armL', 'torso'] as const)[Math.floor(Math.random() * 8)]!;
      const a = bone === 'pelvis' ? 0.18 : bone === 'torso' ? 0.28 : 0.5;
      this.jerks.push({ bone, x: (Math.random() - 0.5) * a * 2, y: (Math.random() - 0.5) * a * 2, z: (Math.random() - 0.5) * a * 2, t: 0 });
    }
    for (let k = this.jerks.length - 1; k >= 0; k--) {
      const j = this.jerks[k]!;
      j.t += dt;
      const w = j.t < 0.035 ? j.t / 0.035 : j.t < 0.18 ? 1 : 1 - smooth((j.t - 0.18) / 0.22);
      if (j.t > 0.4) { this.jerks.splice(k, 1); continue; }
      r(j.bone, j.x * w, j.y * w, j.z * w);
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
