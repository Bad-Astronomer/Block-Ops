import * as THREE from 'three';
import type { Block, MapDef, Surface } from '@blockops/shared';
import { SURFACE_SCALE, surfaceTexture } from './textures.ts';

/**
 * Turns a MapDef's block list into ONE mesh per surface type (≈5 draw calls for the
 * whole map, no matter how many blocks). Each block gets:
 *  - world-space tiling UVs (textures line up across neighbouring blocks)
 *  - vertex colours = block tint × cheap fake ambient occlusion (darker at the bottom of side faces)
 */

// Face definitions: normal axis, sign, and the two in-plane axes used for UVs.
const FACES: { n: [number, number, number]; u: 0 | 1 | 2; v: 0 | 1 | 2 }[] = [
  { n: [1, 0, 0], u: 2, v: 1 },
  { n: [-1, 0, 0], u: 2, v: 1 },
  { n: [0, 1, 0], u: 0, v: 2 },
  { n: [0, -1, 0], u: 0, v: 2 },
  { n: [0, 0, 1], u: 0, v: 1 },
  { n: [0, 0, -1], u: 0, v: 1 },
];

interface Buffers {
  pos: number[];
  nrm: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

const tmpV = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpColor = new THREE.Color();

export function blockMatrix(b: Block, out = new THREE.Matrix4()): THREE.Matrix4 {
  const q = new THREE.Quaternion();
  if (b.r) q.setFromEuler(new THREE.Euler(...b.r.map(THREE.MathUtils.degToRad) as [number, number, number]));
  return out.compose(new THREE.Vector3(...b.p), q, new THREE.Vector3(1, 1, 1));
}

function addBlock(buf: Buffers, b: Block) {
  const half = [b.s[0] / 2, b.s[1] / 2, b.s[2] / 2];
  const m = blockMatrix(b);
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const scale = SURFACE_SCALE[b.surface];
  tmpColor.setHex(b.color, THREE.SRGBColorSpace);

  for (const f of FACES) {
    const na = f.n.findIndex((x) => x !== 0);
    const sgn = f.n[na]!;
    const base = buf.pos.length / 3;
    // 4 corners in (u, v) ∈ {-1, 1}²
    const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [cu, cv] of corners) {
      const local = [0, 0, 0];
      local[na] = sgn * half[na]!;
      local[f.u] = cu * half[f.u]!;
      local[f.v] = cv * half[f.v]!;
      tmpV.set(local[0]!, local[1]!, local[2]!).applyMatrix4(m);
      buf.pos.push(tmpV.x, tmpV.y, tmpV.z);
      tmpN.set(...f.n).applyMatrix3(nm).normalize();
      buf.nrm.push(tmpN.x, tmpN.y, tmpN.z);

      if (scale === 'face') {
        buf.uv.push((cu + 1) / 2, (cv + 1) / 2);
      } else {
        // World-aligned tiling for unrotated blocks; local tiling for rotated ones.
        const wu = (b.r ? 0 : b.p[f.u]) + local[f.u]!;
        const wv = (b.r ? 0 : b.p[f.v]) + local[f.v]!;
        buf.uv.push(wu / scale, wv / scale);
      }

      // Fake AO: side faces darken toward their bottom edge; bottom faces dark.
      let ao = 1;
      if (f.n[1] === 0) ao = cv < 0 ? 0.74 : 1.0;
      else if (f.n[1] < 0) ao = 0.6;
      buf.col.push(tmpColor.r * ao, tmpColor.g * ao, tmpColor.b * ao);
    }
    // Winding: ensure CCW when viewed from outside.
    const flip = (sgn > 0) !== (((f.u + 1) % 3) === f.v);
    if (flip) buf.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

export function buildMapMeshes(map: MapDef, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'map';
  const bySurface = new Map<Surface, Buffers>();
  for (const b of map.blocks) {
    let buf = bySurface.get(b.surface);
    if (!buf) bySurface.set(b.surface, (buf = { pos: [], nrm: [], uv: [], col: [], idx: [] }));
    addBlock(buf, b);
  }
  for (const [surface, buf] of bySurface) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
    g.setIndex(buf.idx);
    g.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ map: surfaceTexture(surface, anisotropy), vertexColors: true });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = `map:${surface}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}
