/**
 * Bakes a map's static lighting into a lightmap image: `npm run bake:maps`.
 *
 * For every texel of every drawn block face it traces rays against ALL the map's
 * blocks (including visual-only and collider-only ones):
 *   - sun: a small cone of rays toward the sun  → soft-edged shadows that widen with distance
 *   - sky: a hemisphere of short rays           → ambient occlusion in corners, doorways and alleys
 * Output: apps/client/public/maps/<file>.light.png + <file>.light.json (see LightmapMeta).
 * The client then draws the map unlit × lightmap, with no realtime shadow pass.
 *
 * Re-run after ANY change to a baked map's blocks or props.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Block, MapDef } from '../packages/shared/src/map.ts';
import { LM_FACES, lightmapLayout, type LightmapMeta } from '../packages/shared/src/lightmap.ts';
import { MAPS } from '../packages/shared/src/maps/index.ts';
import { blockQuat } from '../packages/shared/src/physics/world.ts';

const OUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../apps/client/public/maps');

const RANGE = 1.5; // image stores light / RANGE
const SUN_SCALE = 0.4; // sun.intensity × this = light on a face that looks straight at the sun
const AMBIENT_SCALE = 0.43; // ambient.intensity × this = ambient light with an open sky
const AO_FLOOR = 0.35; // share of ambient that survives full occlusion
const SUN_SAMPLES = 24;
const SUN_CONE = (2.2 * Math.PI) / 180; // half-angle: bigger = softer shadow edges
const SKY_SAMPLES = 32;
const SKY_REACH = 7; // metres an occluder can be away and still darken a texel
const EPS = 0.02;

type V3 = [number, number, number];
const srgbToLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linToSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const hexLin = (hex: number, k = 1): V3 => [srgbToLin(((hex >> 16) & 255) / 255) * k, srgbToLin(((hex >> 8) & 255) / 255) * k, srgbToLin((hex & 255) / 255) * k];
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Two unit vectors perpendicular to n. */
function basis(n: V3): [V3, V3] {
  const a: V3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t = norm(cross(a, n));
  return [t, cross(n, t)];
}
function rotate(q: { x: number; y: number; z: number; w: number }, v: V3): V3 {
  const { x, y, z, w } = q;
  const ix = w * v[0] + y * v[2] - z * v[1];
  const iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0];
  const iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

/** Fixed, well-spread sample directions (same for every texel, so the result is smooth, not noisy). */
function coneDirs(axis: V3, halfAngle: number, n: number): V3[] {
  const [t, b] = basis(axis);
  const out: V3[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n) * Math.tan(halfAngle);
    const a = i * 2.39996323;
    out.push(norm([axis[0] + (t[0] * Math.cos(a) + b[0] * Math.sin(a)) * r, axis[1] + (t[1] * Math.cos(a) + b[1] * Math.sin(a)) * r, axis[2] + (t[2] * Math.cos(a) + b[2] * Math.sin(a)) * r]));
  }
  return out;
}
/** Cosine-weighted hemisphere around +Z of a local frame: [x, y, z] with z along the normal. */
const HEMI: V3[] = Array.from({ length: SKY_SAMPLES }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / SKY_SAMPLES);
  const a = i * 2.39996323;
  return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)] as V3;
});

function png(width: number, height: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function bake(id: string, map: MapDef) {
  const lm = map.lightmap!;
  const t0 = Date.now();
  const layout = lightmapLayout(map, lm.density);
  const { width: W, height: H } = layout;

  // Every block casts and occludes, whether or not players collide with it.
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  for (const b of map.blocks)
    world.createCollider(RAPIER.ColliderDesc.cuboid(b.s[0] / 2, b.s[1] / 2, b.s[2] / 2).setTranslation(b.p[0], b.p[1], b.p[2]).setRotation(blockQuat(b)), body);
  world.step();
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  /** Distance to the first hit along d (Infinity if none within `max`). 0 = the origin is inside a block. */
  const trace = (o: V3, d: V3, max: number): number => {
    ray.origin.x = o[0]; ray.origin.y = o[1]; ray.origin.z = o[2];
    ray.dir.x = d[0]; ray.dir.y = d[1]; ray.dir.z = d[2];
    const hit = world.castRay(ray, max, true) as { timeOfImpact?: number; toi?: number } | null;
    return hit ? (hit.timeOfImpact ?? hit.toi ?? 0) : Infinity;
  };

  const sunDir = norm(map.sun.dir);
  const sunDirs = coneDirs(sunDir, SUN_CONE, SUN_SAMPLES);
  const sun = hexLin(map.sun.color, map.sun.intensity * SUN_SCALE);
  const sky = hexLin(map.ambient.sky, map.ambient.intensity * AMBIENT_SCALE);
  const ground = hexLin(map.ambient.ground, map.ambient.intensity * AMBIENT_SCALE);

  /** Light arriving at a point with normal n. Returns null if the point is inside a block. */
  const lightAt = (o: V3, n: V3): V3 | null => {
    if (trace(o, n, 0.001) === 0) return null;
    let vis = 0;
    const ndl = n[0] * sunDir[0] + n[1] * sunDir[1] + n[2] * sunDir[2];
    if (ndl > 0) {
      for (const d of sunDirs) if (trace(o, d, 300) === Infinity) vis++;
      vis /= SUN_SAMPLES;
    }
    const [t, b] = basis(n);
    let open = 0;
    for (const h of HEMI) {
      const d: V3 = [t[0] * h[0] + b[0] * h[1] + n[0] * h[2], t[1] * h[0] + b[1] * h[1] + n[1] * h[2], t[2] * h[0] + b[2] * h[1] + n[2] * h[2]];
      const dist = trace(o, d, SKY_REACH);
      open += dist === Infinity ? 1 : (dist / SKY_REACH) ** 2;
    }
    const amb = AO_FLOOR + (1 - AO_FLOOR) * (open / SKY_SAMPLES);
    const k = 0.5 + 0.5 * n[1];
    const s = Math.max(ndl, 0) * vis;
    return [
      sun[0] * s + (ground[0] + (sky[0] - ground[0]) * k) * amb,
      sun[1] * s + (ground[1] + (sky[1] - ground[1]) * k) * amb,
      sun[2] * s + (ground[2] + (sky[2] - ground[2]) * k) * amb,
    ];
  };

  const light = new Float32Array(W * H * 3);
  let texels = 0;
  layout.drawn.forEach((blk: Block, bi) => {
    const q = blockQuat(blk);
    const half = [blk.s[0] / 2, blk.s[1] / 2, blk.s[2] / 2];
    for (let f = 0; f < 6; f++) {
      const face = LM_FACES[f]!;
      const r = layout.rects[bi * 6 + f]!;
      const na = face.n.findIndex((x) => x !== 0);
      const n = rotate(q, face.n);
      const valid = new Uint8Array(r.w * r.h);
      const at = (i: number, j: number) => ((r.y + j) * W + r.x + i) * 3;
      for (let j = 0; j < r.h; j++)
        for (let i = 0; i < r.w; i++) {
          const local: V3 = [0, 0, 0];
          local[na] = face.n[na]! * half[na]!;
          local[face.u] = (-1 + (2 * (i + 0.5)) / r.w) * half[face.u]!;
          local[face.v] = (-1 + (2 * (j + 0.5)) / r.h) * half[face.v]!;
          const p = rotate(q, local);
          const l = lightAt([blk.p[0] + p[0] + n[0] * EPS, blk.p[1] + p[1] + n[1] * EPS, blk.p[2] + p[2] + n[2] * EPS], n);
          texels++;
          if (!l) continue;
          valid[j * r.w + i] = 1;
          light.set(l, at(i, j));
        }
      // Texels buried in another block (under a wall, behind a decal) take their lit neighbours' value,
      // so darkness never bleeds out from under things.
      for (let pass = 0; pass < 6; pass++) {
        const next = valid.slice();
        let changed = false;
        for (let j = 0; j < r.h; j++)
          for (let i = 0; i < r.w; i++) {
            if (valid[j * r.w + i]) continue;
            let cnt = 0;
            const acc = [0, 0, 0];
            for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
              const ii = i + di, jj = j + dj;
              if (ii < 0 || jj < 0 || ii >= r.w || jj >= r.h || !valid[jj * r.w + ii]) continue;
              const k = at(ii, jj);
              acc[0] += light[k]!; acc[1] += light[k + 1]!; acc[2] += light[k + 2]!;
              cnt++;
            }
            if (!cnt) continue;
            light.set([acc[0]! / cnt, acc[1]! / cnt, acc[2]! / cnt], at(i, j));
            next[j * r.w + i] = 1;
            changed = true;
          }
        valid.set(next);
        if (!changed) break;
      }
      // 1-texel border = copy of the edge, so bilinear filtering never reads a neighbouring face.
      for (let j = -1; j <= r.h; j++)
        for (let i = -1; i <= r.w; i++) {
          if (i >= 0 && i < r.w && j >= 0 && j < r.h) continue;
          const src = at(Math.min(r.w - 1, Math.max(0, i)), Math.min(r.h - 1, Math.max(0, j)));
          light.copyWithin(at(i, j), src, src + 3);
        }
    }
  });

  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0; i < light.length; i++) rgb[i] = Math.round(255 * linToSrgb(Math.min(1, light[i]! / RANGE)));

  // Props are lit per vertex on the client; here we only work out how much sun and sky each one gets.
  const props: [number, number][] = (map.props ?? []).map((p) => {
    const o: V3 = [p.p[0], p.p[1] + 1.2, p.p[2]];
    for (let k = 0; k < 6 && trace(o, [0, 1, 0], 0.001) === 0; k++) o[1] += 0.5;
    let vis = 0;
    for (const d of sunDirs) if (trace(o, d, 300) === Infinity) vis++;
    let open = 0;
    for (const h of HEMI) {
      const dist = trace(o, [h[0], h[2], h[1]], SKY_REACH);
      open += dist === Infinity ? 1 : (dist / SKY_REACH) ** 2;
    }
    return [Math.round((vis / SUN_SAMPLES) * 100) / 100, Math.round((open / SKY_SAMPLES) * 100) / 100];
  });

  const meta: LightmapMeta = { signature: layout.signature, range: RANGE, sun, sunDir, sky, ground, aoFloor: AO_FLOOR, props };
  mkdirSync(OUT_DIR, { recursive: true });
  const image = png(W, H, rgb);
  writeFileSync(resolve(OUT_DIR, `${lm.file}.light.png`), image);
  writeFileSync(resolve(OUT_DIR, `${lm.file}.light.json`), JSON.stringify(meta));
  console.log(`${id}: ${W}×${H} atlas, ${texels} texels, ${(image.length / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

await RAPIER.init();
for (const m of MAPS) if (m.def.lightmap) bake(m.id, m.def);
