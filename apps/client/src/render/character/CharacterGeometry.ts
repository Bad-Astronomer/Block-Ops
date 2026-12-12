import * as THREE from 'three';
import { JOINT_SPLIT, SKIN_LAYOUT, SKIN_PX, SKIN_SIZE, faceRect, partWidth, type FaceName, type SkinPart } from '@blockops/shared';

/**
 * The character mesh (ADR-0007): every box of both skin layers in one geometry, each vertex bound 100% to one bone.
 * Built once per arm width and shared by every character. Bind pose: standing, arms hanging, facing −Z, feet at 0.
 * Units in this file are skin pixels until `SKIN_PX` scales them to metres.
 */
export const BONE = {
  root: 0,
  pelvis: 1,
  body: 2,
  head: 3,
  armRU: 4,
  armRL: 5,
  armLU: 6,
  armLL: 7,
  legRU: 8,
  legRL: 9,
  legLU: 10,
  legLL: 11,
} as const;
export const BONE_COUNT = 12;

export interface CharacterLayout {
  geometry: THREE.BufferGeometry;
  /** Bone positions relative to their parent (metres) and parent indices (−1 = none). */
  bonePos: THREE.Vector3[];
  parent: number[];
  /** Upper-limb (joint → elbow / knee) and lower-limb (elbow / knee → hand grip / sole) lengths, metres. */
  arm: { upper: number; lower: number; grip: number };
  leg: { upper: number; lower: number };
  slim: boolean;
}

type V3 = [number, number, number];

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  skin: number[] = [];

  /** One textured quad. Corners in order: texture top-left, top-right, bottom-right, bottom-left. */
  quad(c: [V3, V3, V3, V3], n: V3, rect: [number, number, number, number], bone: number) {
    const base = this.pos.length / 3;
    const [x, y, w, h] = rect;
    const uvs: [number, number][] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    for (let i = 0; i < 4; i++) {
      const p = c[i]!;
      this.pos.push(p[0] * SKIN_PX, p[1] * SKIN_PX, p[2] * SKIN_PX);
      this.nrm.push(...n);
      this.uv.push(uvs[i]![0] / SKIN_SIZE, 1 - uvs[i]![1] / SKIN_SIZE);
      this.skin.push(bone);
    }
    this.idx.push(base, base + 3, base + 2, base, base + 2, base + 1);
  }

  /**
   * A box (or one half of a split limb: texture rows r0..r1 of its side faces). `grow` inflates it (overlay layer),
   * except across the split line, so the two halves of a limb never overlap.
   */
  box(min: V3, max: V3, tex: readonly [number, number], size: readonly [number, number, number], r0: number, r1: number, bone: number, grow: number, caps: boolean) {
    const [w, h, d] = size;
    const [u, v] = tex;
    const x0 = min[0] - grow, x1 = max[0] + grow;
    const z0 = min[2] - grow, z1 = max[2] + grow;
    const y1 = max[1] + (r0 === 0 ? grow : 0);
    const y0 = min[1] - (r1 === h ? grow : 0);
    const side = (f: FaceName): [number, number, number, number] => {
      const [fx, fy, fw] = faceRect(u, v, w, h, d, f);
      return [fx, fy + r0, fw, r1 - r0];
    };
    this.quad([[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]], [0, 0, -1], side('front'), bone);
    this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]], [0, 0, 1], side('back'), bone);
    this.quad([[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]], [1, 0, 0], side('right'), bone);
    this.quad([[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]], [-1, 0, 0], side('left'), bone);
    // Ends: the real top / bottom faces, or (base layer only) a cap at the split coloured like the row beside it,
    // which is what shows in the wedge when an elbow or knee bends.
    const [fx, fy, fw] = faceRect(u, v, w, h, d, 'front');
    if (r0 === 0) this.quad([[x1, y1, z1], [x0, y1, z1], [x0, y1, z0], [x1, y1, z0]], [0, 1, 0], faceRect(u, v, w, h, d, 'top'), bone);
    else if (caps) this.quad([[x1, y1, z1], [x0, y1, z1], [x0, y1, z0], [x1, y1, z0]], [0, 1, 0], [fx, fy + r0 + 0.25, fw, 0.5], bone);
    if (r1 === h) this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1]], [0, -1, 0], faceRect(u, v, w, h, d, 'bottom'), bone);
    else if (caps) this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1]], [0, -1, 0], [fx, fy + r1 - 0.75, fw, 0.5], bone);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    const si: number[] = [], sw: number[] = [];
    for (const b of this.skin) si.push(b, 0, 0, 0), sw.push(1, 0, 0, 0);
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const cache = new Map<string, CharacterLayout>();

/**
 * Shared layout for classic (4 px) or slim (3 px) arms. `armsOnly` builds just the two arms (first-person arms): same
 * bones and texture mapping, no head / body / legs.
 */
export function characterLayout(slim: boolean, armsOnly = false): CharacterLayout {
  const key = `${slim}|${armsOnly}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const aw = partWidth('armR', slim);
  const b = new Builder();
  const S = JOINT_SPLIT;

  const part = (name: SkinPart, min: V3, max: V3, upperBone: number, lowerBone?: number) => {
    const l = SKIN_LAYOUT[name];
    const size: [number, number, number] = [partWidth(name, slim), l.size[1], l.size[2]];
    for (const layer of [0, 1] as const) {
      const tex = layer ? l.overlay : l.base;
      const grow = layer ? l.inflate : 0;
      if (lowerBone === undefined) {
        b.box(min, max, tex, size, 0, size[1], upperBone, grow, false);
      } else {
        const ySplit = max[1] - S;
        b.box([min[0], ySplit, min[2]], max, tex, size, 0, S, upperBone, grow, layer === 0);
        b.box(min, [max[0], ySplit, max[2]], tex, size, S, size[1], lowerBone, grow, layer === 0);
      }
    }
  };
  if (!armsOnly) {
    part('head', [-4, 24, -4], [4, 32, 4], BONE.head);
    part('body', [-4, 12, -2], [4, 24, 2], BONE.body);
  }
  part('armR', [4, 12, -2], [4 + aw, 24, 2], BONE.armRU, BONE.armRL);
  part('armL', [-4 - aw, 12, -2], [-4, 24, 2], BONE.armLU, BONE.armLL);
  if (!armsOnly) {
    part('legR', [0, 0, -2], [4, 12, 2], BONE.legRU, BONE.legRL);
    part('legL', [-4, 0, -2], [0, 12, 2], BONE.legLU, BONE.legLL);
  }

  // Bone pivots (px, world in bind pose): shoulders 2 px below the arm tops, elbows / knees at the split.
  const ax = 4 + aw / 2;
  const world: V3[] = [];
  world[BONE.root] = [0, 0, 0];
  world[BONE.pelvis] = [0, 12, 0];
  world[BONE.body] = [0, 12, 0];
  world[BONE.head] = [0, 24, 0];
  world[BONE.armRU] = [ax, 22, 0];
  world[BONE.armRL] = [ax, 24 - S, 0];
  world[BONE.armLU] = [-ax, 22, 0];
  world[BONE.armLL] = [-ax, 24 - S, 0];
  world[BONE.legRU] = [2, 12, 0];
  world[BONE.legRL] = [2, 12 - S, 0];
  world[BONE.legLU] = [-2, 12, 0];
  world[BONE.legLL] = [-2, 12 - S, 0];
  const parent = [-1, BONE.root, BONE.pelvis, BONE.body, BONE.body, BONE.armRU, BONE.body, BONE.armLU, BONE.pelvis, BONE.legRU, BONE.pelvis, BONE.legLU];
  const bonePos = world.map((p, i) => {
    const q = parent[i]! < 0 ? [0, 0, 0] : world[parent[i]!]!;
    return new THREE.Vector3(p[0] - q[0], p[1] - q[1], p[2] - q[2]).multiplyScalar(SKIN_PX);
  });

  const layout: CharacterLayout = {
    geometry: b.geometry(),
    bonePos,
    parent,
    // Grip point: the middle of the fist (the last 1.5 px of the arm).
    arm: { upper: (22 - (24 - S)) * SKIN_PX, lower: (24 - S - 12) * SKIN_PX, grip: (24 - S - 12.75) * SKIN_PX },
    leg: { upper: S * SKIN_PX, lower: (12 - S) * SKIN_PX },
    slim,
  };
  cache.set(key, layout);
  return layout;
}
