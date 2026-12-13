import * as THREE from 'three';

/**
 * A blocky skinned model built from code: named bones + boxes, each face painted as pixel art into a generated texture
 * atlas (plus a matching glow atlas for the emissive map). One SkinnedMesh, one material, one draw call — the same
 * rendering contract as the player characters (ADR-0007), for models that aren't player-shaped (the boss, ADR-0009).
 *
 * Coordinates are metres in the bind pose, model space: feet at y = 0, facing −Z.
 */
export type V3 = [number, number, number];
export type Face = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';

export interface BoneDef {
  name: string;
  parent: string | null;
  /** Pivot in model space (bind pose). */
  at: V3;
}

/** Paints one face (w × h pixels). (0, 0) is the face's top-left as seen from outside, "up" = +Y on side faces. */
export type FacePaint = (p: PixelPainter, face: Face, w: number, h: number) => void;

export interface BoxDef {
  bone: string;
  min: V3;
  max: V3;
  paint: FacePaint;
  /** Glow (emissive) paint for the same face; default: nothing glows. */
  glow?: FacePaint;
  /** Rotation (radians, XYZ) about the box centre, for slanted parts (rifles stuck in a back, wire coils). */
  rot?: V3;
}

/** Pixel art inside one face rect of the atlas; seeded noise keeps surfaces from looking flat. */
export class PixelPainter {
  private seed: number;
  ox = 0;
  oy = 0;
  w = 0;
  h = 0;
  constructor(readonly g: CanvasRenderingContext2D, seed = 7) {
    this.seed = seed;
  }
  rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }
  private css(hex: number, noise: number): string {
    const k = noise ? 1 + (this.rnd() * 2 - 1) * noise : 1;
    const r = Math.min(255, ((hex >> 16) & 255) * k) | 0;
    const g = Math.min(255, ((hex >> 8) & 255) * k) | 0;
    const b = Math.min(255, (hex & 255) * k) | 0;
    return `rgb(${r},${g},${b})`;
  }
  /** A rect inside the face (clipped). */
  rect(x: number, y: number, w: number, h: number, hex: number, noise = 0.06) {
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      this.g.fillStyle = this.css(hex, noise);
      this.g.fillRect(this.ox + i, this.oy + j, 1, 1);
    }
  }
  fill(hex: number, noise = 0.06) {
    this.rect(0, 0, this.w, this.h, hex, noise);
  }
  px(x: number, y: number, hex: number, noise = 0.03) {
    this.rect(x, y, 1, 1, hex, noise);
  }
  /** Make pixels see-through (tattered cloth; the material uses alphaTest). */
  clear(x: number, y: number, w = 1, h = 1) {
    this.g.clearRect(this.ox + Math.round(x), this.oy + Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  }
  /** Scatter `n` single-pixel speckles of a colour. */
  speckle(n: number, hex: number, noise = 0.08) {
    for (let i = 0; i < n; i++) this.px(Math.floor(this.rnd() * this.w), Math.floor(this.rnd() * this.h), hex, noise);
  }
  /** Blobs (blood, mud, rot): `n` small rects of random size. */
  blots(n: number, hex: number, maxSize = 3, noise = 0.1) {
    for (let i = 0; i < n; i++) {
      const s = 1 + Math.floor(this.rnd() * maxSize);
      this.rect(Math.floor(this.rnd() * this.w), Math.floor(this.rnd() * this.h), s, 1 + Math.floor(this.rnd() * maxSize), hex, noise);
    }
  }
}

export interface BoxModel {
  geometry: THREE.BufferGeometry;
  map: THREE.CanvasTexture;
  glow: THREE.CanvasTexture;
  bones: BoneDef[];
}

/** Pixels per metre of the painted textures. */
const PPM = 20;

/** Build geometry + atlases. Call once per model type and share the result. */
export function buildBoxModel(bones: BoneDef[], boxes: BoxDef[], seed = 7): BoxModel {
  const boneIdx = new Map(bones.map((b, i) => [b.name, i]));
  // 1. Face rects and shelf packing.
  interface Slot { box: BoxDef; face: Face; w: number; h: number; x: number; y: number }
  const slots: Slot[] = [];
  for (const box of boxes) {
    const sx = box.max[0] - box.min[0], sy = box.max[1] - box.min[1], sz = box.max[2] - box.min[2];
    const dims: Record<Face, [number, number]> = { pz: [sx, sy], nz: [sx, sy], px: [sz, sy], nx: [sz, sy], py: [sx, sz], ny: [sx, sz] };
    for (const f of ['nz', 'pz', 'px', 'nx', 'py', 'ny'] as Face[]) {
      const [a, b] = dims[f];
      slots.push({ box, face: f, w: Math.max(1, Math.round(a * PPM)), h: Math.max(1, Math.round(b * PPM)), x: 0, y: 0 });
    }
  }
  const W = 512;
  const order = [...slots].sort((a, b) => b.h - a.h);
  let cx = 0, cy = 0, rowH = 0;
  for (const s of order) {
    if (cx + s.w + 1 > W) { cx = 0; cy += rowH + 1; rowH = 0; }
    s.x = cx; s.y = cy;
    cx += s.w + 1;
    rowH = Math.max(rowH, s.h);
  }
  let H = 64;
  while (H < cy + rowH + 1) H *= 2;

  // 2. Paint both atlases.
  const mk = () => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    return c;
  };
  const cMap = mk(), cGlow = mk();
  const gMap = cMap.getContext('2d', { willReadFrequently: true })!;
  const gGlow = cGlow.getContext('2d')!;
  gGlow.fillStyle = '#000';
  gGlow.fillRect(0, 0, W, H);
  const pm = new PixelPainter(gMap, seed), pg = new PixelPainter(gGlow, seed + 1);
  for (const s of slots) {
    for (const p of [pm, pg]) { p.ox = s.x; p.oy = s.y; p.w = s.w; p.h = s.h; }
    s.box.paint(pm, s.face, s.w, s.h);
    s.box.glow?.(pg, s.face, s.w, s.h);
  }

  // 3. Geometry: same corner order as the character builder (texture TL, TR, BR, BL).
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [], skin: number[] = [];
  for (const s of slots) {
    const [x0, y0, z0] = s.box.min, [x1, y1, z1] = s.box.max;
    const C: Record<Face, [V3, V3, V3, V3]> = {
      nz: [[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]],
      pz: [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]],
      px: [[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]],
      nx: [[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]],
      py: [[x1, y1, z1], [x0, y1, z1], [x0, y1, z0], [x1, y1, z0]],
      ny: [[x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1]],
    };
    const N: Record<Face, V3> = { nz: [0, 0, -1], pz: [0, 0, 1], px: [1, 0, 0], nx: [-1, 0, 0], py: [0, 1, 0], ny: [0, -1, 0] };
    const base = pos.length / 3;
    const u0 = s.x / W, u1 = (s.x + s.w) / W, v0 = 1 - s.y / H, v1 = 1 - (s.y + s.h) / H;
    const uvs: [number, number][] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    const bone = boneIdx.get(s.box.bone) ?? 0;
    for (let i = 0; i < 4; i++) {
      if (s.box.rot) {
        const m = rotOf(s.box);
        const c = C[s.face][i]!;
        const v = tmpV.set(c[0] - m.cx, c[1] - m.cy, c[2] - m.cz).applyMatrix4(m.mat);
        pos.push(v.x + m.cx, v.y + m.cy, v.z + m.cz);
        const n = tmpV.set(...N[s.face]).applyMatrix4(m.mat);
        nrm.push(n.x, n.y, n.z);
      } else {
        pos.push(...C[s.face][i]!);
        nrm.push(...N[s.face]);
      }
      uv.push(...uvs[i]!);
      skin.push(bone);
    }
    idx.push(base, base + 3, base + 2, base, base + 2, base + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const si: number[] = [], sw: number[] = [];
  for (const b of skin) si.push(b, 0, 0, 0), sw.push(1, 0, 0, 0);
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setIndex(idx);
  geo.computeBoundingSphere();

  const tex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { geometry: geo, map: tex(cMap), glow: tex(cGlow), bones };
}

/** A skeleton for a box model: bones by name, rest positions, bound to a new SkinnedMesh. */
export function skinBoxModel(model: BoxModel, material: THREE.Material): { mesh: THREE.SkinnedMesh; bones: Record<string, THREE.Bone>; rest: Record<string, THREE.Vector3> } {
  const mesh = new THREE.SkinnedMesh(model.geometry, material);
  const list: THREE.Bone[] = [];
  const bones: Record<string, THREE.Bone> = {};
  const rest: Record<string, THREE.Vector3> = {};
  const at = new Map(model.bones.map((b) => [b.name, b.at]));
  for (const def of model.bones) {
    const b = new THREE.Bone();
    b.name = def.name;
    const p = def.parent ? at.get(def.parent)! : [0, 0, 0];
    b.position.set(def.at[0] - p[0], def.at[1] - p[1], def.at[2] - p[2]);
    rest[def.name] = b.position.clone();
    bones[def.name] = b;
    list.push(b);
    if (def.parent) bones[def.parent]!.add(b);
  }
  mesh.add(list[0]!);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));
  mesh.frustumCulled = false;
  return { mesh, bones, rest };
}

const tmpV = new THREE.Vector3();
const rots = new WeakMap<BoxDef, { mat: THREE.Matrix4; cx: number; cy: number; cz: number }>();
function rotOf(b: BoxDef) {
  let r = rots.get(b);
  if (!r) {
    const mat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(b.rot![0], b.rot![1], b.rot![2]));
    r = { mat, cx: (b.min[0] + b.max[0]) / 2, cy: (b.min[1] + b.max[1]) / 2, cz: (b.min[2] + b.max[2]) / 2 };
    rots.set(b, r);
  }
  return r;
}
