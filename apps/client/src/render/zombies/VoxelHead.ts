import * as THREE from 'three';
import { SKIN_LAYOUT, SKIN_PX, SKIN_SIZE, faceRect, type FaceName } from '@blockops/shared';
import { BONE, characterLayout } from '../character/CharacterGeometry.ts';

/**
 * "3D skin layers" for zombie heads (owner, 2026-12-13): instead of the flat outer shell, every opaque pixel of the
 * head's overlay layer becomes a 1-pixel voxel standing out of the face — hoods, bandages, wire, flaps and boils get
 * real depth, the way the popular Minecraft "3D skin layers" mod draws them (our own code; nothing copied).
 *
 * The result is the shared character geometry with the six flat head-overlay quads dropped (they are always quads
 * 6–11: the head's base box then its overlay box are built first) and the voxels appended, bound to the head bone.
 * Built once per zombie look (skin + injuries + headgear) and shared by every zombie with that look. Cost: one outer
 * quad per pixel plus side walls only where a neighbour is empty — typically 1–2k triangles, still one draw call.
 */
const DEPTH = 1; // voxel depth (px)
const HEAD_OVERLAY_INDEX = [36, 72] as const; // index range of the flat head-overlay quads in the character geometry

type V3 = [number, number, number];

export function voxelHeadGeometry(skin: HTMLCanvasElement): THREE.BufferGeometry {
  const baseGeo = characterLayout(false).geometry;
  const pos = Array.from(baseGeo.getAttribute('position').array as Float32Array);
  const nrm = Array.from(baseGeo.getAttribute('normal').array as Float32Array);
  const uv = Array.from(baseGeo.getAttribute('uv').array as Float32Array);
  const si = Array.from(baseGeo.getAttribute('skinIndex').array as Uint16Array);
  const sw = Array.from(baseGeo.getAttribute('skinWeight').array as Float32Array);
  const srcIdx = baseGeo.getIndex()!.array;
  const idx: number[] = [];
  for (let i = 0; i < srcIdx.length; i++) if (i < HEAD_OVERLAY_INDEX[0] || i >= HEAD_OVERLAY_INDEX[1]) idx.push(srcIdx[i]!);

  const g = skin.getContext('2d', { willReadFrequently: true })!;
  const img = g.getImageData(0, 0, SKIN_SIZE, SKIN_SIZE).data;
  const opaque = (x: number, y: number) => img[(y * SKIN_SIZE + x) * 4 + 3]! > 127;
  const S = SKIN_PX;

  const quad = (c: [V3, V3, V3, V3], n: V3, u: number, v: number) => {
    const base = pos.length / 3;
    for (const p of c) {
      pos.push(p[0] * S, p[1] * S, p[2] * S);
      nrm.push(...n);
      uv.push(u, v);
      si.push(BONE.head, 0, 0, 0);
      sw.push(1, 0, 0, 0);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  /** An axis-aligned voxel [min, max] in px; `sides` = which of its 6 faces to emit (outward normals). */
  const box = (min: V3, max: V3, u: number, v: number, faces: { px?: boolean; nx?: boolean; py?: boolean; ny?: boolean; pz?: boolean; nz?: boolean }) => {
    const [x0, y0, z0] = min, [x1, y1, z1] = max;
    if (faces.px) quad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0], u, v);
    if (faces.nx) quad([[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]], [-1, 0, 0], u, v);
    if (faces.py) quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [0, 1, 0], u, v);
    if (faces.ny) quad([[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]], [0, -1, 0], u, v);
    if (faces.pz) quad([[x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]], [0, 0, 1], u, v);
    if (faces.nz) quad([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], [0, 0, -1], u, v);
  };

  // Head base box: x −4..4, y 24..32, z −4..4 (px). Each face's texture column i / row j → a voxel on that face,
  // with the same orientation as the character builder's quads.
  const l = SKIN_LAYOUT.head;
  const D = DEPTH;
  const faces: FaceName[] = ['front', 'back', 'right', 'left', 'top', 'bottom'];
  for (const f of faces) {
    const [fx, fy, fw, fh] = faceRect(l.overlay[0], l.overlay[1], 8, 8, 8, f);
    const at = (i: number, j: number) => i >= 0 && j >= 0 && i < fw && j < fh && opaque(fx + i, fy + j);
    for (let j = 0; j < fh; j++) {
      for (let i = 0; i < fw; i++) {
        if (!at(i, j)) continue;
        const u = (fx + i + 0.5) / SKIN_SIZE, v = 1 - (fy + j + 0.5) / SKIN_SIZE;
        // Side walls only where the neighbour on this face is empty (or at the face's edge).
        const L = !at(i - 1, j), R = !at(i + 1, j), T = !at(i, j - 1), B = !at(i, j + 1);
        switch (f) {
          case 'front': { // −Z; column i runs +X → −X, row j top → bottom
            const x1 = 4 - i, x0 = x1 - 1, y1 = 32 - j, y0 = y1 - 1;
            box([x0, y0, -4 - D], [x1, y1, -4], u, v, { nz: true, px: L, nx: R, py: T, ny: B });
            break;
          }
          case 'back': { // +Z; column i runs −X → +X
            const x0 = -4 + i, x1 = x0 + 1, y1 = 32 - j, y0 = y1 - 1;
            box([x0, y0, 4], [x1, y1, 4 + D], u, v, { pz: true, nx: L, px: R, py: T, ny: B });
            break;
          }
          case 'right': { // +X; column i runs +Z → −Z
            const z1 = 4 - i, z0 = z1 - 1, y1 = 32 - j, y0 = y1 - 1;
            box([4, y0, z0], [4 + D, y1, z1], u, v, { px: true, pz: L, nz: R, py: T, ny: B });
            break;
          }
          case 'left': { // −X; column i runs −Z → +Z
            const z0 = -4 + i, z1 = z0 + 1, y1 = 32 - j, y0 = y1 - 1;
            box([-4 - D, y0, z0], [-4, y1, z1], u, v, { nx: true, nz: L, pz: R, py: T, ny: B });
            break;
          }
          case 'top': { // +Y; column i runs +X → −X, row j runs +Z → −Z
            const x1 = 4 - i, x0 = x1 - 1, z1 = 4 - j, z0 = z1 - 1;
            box([x0, 32, z0], [x1, 32 + D, z1], u, v, { py: true, px: L, nx: R, pz: T, nz: B });
            break;
          }
          case 'bottom': { // −Y; column i runs +X → −X, row j runs −Z → +Z
            const x1 = 4 - i, x0 = x1 - 1, z0 = -4 + j, z1 = z0 + 1;
            box([x0, 24 - D, z0], [x1, 24, z1], u, v, { ny: true, px: L, nx: R, nz: T, pz: B });
            break;
          }
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
