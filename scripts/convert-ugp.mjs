#!/usr/bin/env node
/**
 * Converts models from Quaternius' expanded "Ultimate Gun Pack" (July 2019, 40 guns + accessories, CC0) from OBJ/MTL
 * to GLB for the game. The pack ships .blend / .fbx / .obj only; OBJ + MTL is the simplest to convert faithfully
 * (flat colours per material, normals from the file).
 *
 * Sources (untouched originals): assets-src/weapons/quaternius-ugp/<name>.obj + .mtl
 * Output (served to the game):   apps/client/public/models/weapons/<OUT[name]>.glb
 *
 * The output keeps the OBJ's own units and axes (Y up, one node, no transform). The game turns a gun / suppressor's
 * longest axis into the barrel at load time (WeaponModels.bake), and sizes it in metres; UGP_SCALE below records the
 * pack's unit so parts can keep their true size relative to our guns (same artist, same scale as our 25-gun pack).
 *
 * Usage: node scripts/convert-ugp.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'assets-src/weapons/quaternius-ugp');
const OUT_DIR = join(ROOT, 'apps/client/public/models/weapons');

/**
 * Source OBJ (without extension) → served path under models/weapons (without .glb) + fixes.
 *   girth  scale the cross-section (the two short axes) about the model's centre, keeping its length
 *   tint   material name → linear RGB, replacing the MTL colour
 * Owner, 2026-12-13: suppressors = Silencer 2 on pistols, Silencer 3 on everything else, both 25% chubbier so they
 * match our chunky guns.
 */
const OUT = {
  Silencer_2: { out: 'attachments/ugp/silencer-2', girth: 1.25 },
  Silencer_3: { out: 'attachments/ugp/silencer-3', girth: 1.25 },
  // The Twins (owner, 2026-12-16): first Pistol_4 (the silver one; its extended mag didn't fit), now Pistol_2, the
  // Service's outline in silver and wood (the only pistol in the pack not already in the game with a flush mag).
  // (Owner: silver: every metal part silver in three shades, the slide included; the wood grips kept.)
  Pistol_2: { out: 'ugp/pistol-twin-silver', tint: { LightMetal: [0.55, 0.56, 0.59], Metal: [0.36, 0.365, 0.38], Black: [0.26, 0.265, 0.28] } },
};

/** Scale the cross-section (everything but the longest axis) about the centre; normals follow. */
function applyGirth(groups, k) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { pos } of groups.values()) for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], pos[i + c]); hi[c] = Math.max(hi[c], pos[i + c]); }
  const size = hi.map((h, c) => h - lo[c]);
  const long = size.indexOf(Math.max(...size));
  const mid = lo.map((l, c) => (l + hi[c]) / 2);
  for (const { pos, nrm } of groups.values()) {
    for (let i = 0; i < pos.length; i += 3) {
      for (let c = 0; c < 3; c++) if (c !== long) { pos[i + c] = mid[c] + (pos[i + c] - mid[c]) * k; nrm[i + c] /= k; }
      const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
      for (let c = 0; c < 3; c++) nrm[i + c] /= l;
    }
  }
}

function parseMtl(text) {
  const mats = {};
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const [k, ...r] = line.trim().split(/\s+/);
    if (k === 'newmtl') mats[(cur = r.join(' '))] = [0.8, 0.8, 0.8, 1];
    else if (k === 'Kd' && cur) mats[cur] = [+r[0], +r[1], +r[2], 1];
  }
  return mats;
}

function parseObj(text) {
  const v = [], vn = [];
  const groups = new Map(); // material → { pos: [], nrm: [] } (flat, triangulated)
  let mat = 'default';
  const g = () => groups.get(mat) ?? (groups.set(mat, { pos: [], nrm: [] }), groups.get(mat));
  for (const line of text.split(/\r?\n/)) {
    const [k, ...r] = line.trim().split(/\s+/);
    if (k === 'v') v.push([+r[0], +r[1], +r[2]]);
    else if (k === 'vn') vn.push([+r[0], +r[1], +r[2]]);
    else if (k === 'usemtl') mat = r.join(' ');
    else if (k === 'f') {
      const corners = r.map((c) => {
        const [vi, , ni] = c.split('/');
        const iv = +vi, in_ = ni ? +ni : 0;
        return { p: v[iv < 0 ? v.length + iv : iv - 1], n: in_ ? vn[in_ < 0 ? vn.length + in_ : in_ - 1] : null };
      });
      // face normal fallback
      const [a, b, c] = corners.map((q) => q.p);
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      let fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l = Math.hypot(...fn) || 1;
      fn = fn.map((x) => x / l);
      const grp = g();
      for (let i = 1; i + 1 < corners.length; i++) {
        for (const q of [corners[0], corners[i], corners[i + 1]]) {
          grp.pos.push(...q.p);
          grp.nrm.push(...(q.n ?? fn));
        }
      }
    }
  }
  return groups;
}

function toGlb(groups, mats) {
  const chunks = [];
  let offset = 0;
  const bufferViews = [], accessors = [], materials = [], primitives = [];
  const push = (arr, target) => {
    const buf = Buffer.from(new Float32Array(arr).buffer);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
    chunks.push(buf);
    offset += buf.length;
    return bufferViews.length - 1;
  };
  for (const [name, { pos, nrm }] of groups) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) { min[c] = Math.min(min[c], pos[i + c]); max[c] = Math.max(max[c], pos[i + c]); }
    const count = pos.length / 3;
    accessors.push({ bufferView: push(pos, 34962), componentType: 5126, count, type: 'VEC3', min, max });
    const pa = accessors.length - 1;
    accessors.push({ bufferView: push(nrm, 34962), componentType: 5126, count, type: 'VEC3' });
    const na = accessors.length - 1;
    materials.push({ name, pbrMetallicRoughness: { baseColorFactor: mats[name] ?? [0.8, 0.8, 0.8, 1], metallicFactor: 0, roughnessFactor: 1 } });
    primitives.push({ attributes: { POSITION: pa, NORMAL: na }, material: materials.length - 1 });
  }
  const json = {
    asset: { version: '2.0', generator: 'BlockOps scripts/convert-ugp.mjs', extras: { source: 'Quaternius Ultimate Gun Pack (July 2019), CC0' } },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'model', mesh: 0 }], meshes: [{ primitives }],
    materials, accessors, bufferViews, buffers: [{ byteLength: offset }],
  };
  const bin = Buffer.concat(chunks);
  let jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
  const binBuf = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4, 0)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonBuf.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binBuf.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, jsonBuf, bh, binBuf]);
}

for (const [name, { out, girth, tint }] of Object.entries(OUT)) {
  const obj = readFileSync(join(SRC, name + '.obj'), 'utf8');
  const mtlName = /^mtllib\s+(.+)$/m.exec(obj)?.[1]?.trim();
  const mats = mtlName ? parseMtl(readFileSync(join(SRC, mtlName), 'utf8')) : {};
  const groups = parseObj(obj);
  for (const [m, rgb] of Object.entries(tint ?? {})) mats[m] = [...rgb, 1];
  if (girth) applyGirth(groups, girth);
  const path = join(OUT_DIR, out + '.glb');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, toGlb(groups, mats));
  const tris = [...groups.values()].reduce((n, g) => n + g.pos.length / 9, 0);
  console.log(`${name.padEnd(16)} → ${out}.glb  (${tris} tris${girth ? `, girth ×${girth}` : ''})`);
}
