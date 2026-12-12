#!/usr/bin/env node
/**
 * Bakes a chunkier, toy-like look into weapon GLBs (no runtime cost):
 *   1. widen:  scale the gun's thickness axis (side-to-side) by a factor
 *   2. fatten: push every vertex outward along its smoothed normal by `fatten × gun length`
 *              (like Blender's Shrink/Fatten), so thin parts — barrel, sights, stock —
 *              get proportionally much thicker while big parts barely change.
 * Vertices are welded by position across all primitives first, so the mesh never cracks.
 *   0. parts (optional, before 1–2): scale small separate parts (mesh islands) about their base, e.g. iron sights.
 *      Each part = the islands that sit entirely inside `box` (gun space in metres at the gun's in-game `length`:
 *      barrel along −Z, up +Y, centred — the same space as WeaponCatalog mounts).
 *
 * Sources (untouched originals): assets-src/weapons/quaternius/*.glb
 * Output (served to the game):   apps/client/public/models/weapons/quaternius/*.glb
 *
 * Usage: node scripts/chunkify-weapons.mjs            (all models in CONFIG)
 *        node scripts/chunkify-weapons.mjs assault-rifle-a
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'assets-src/weapons/quaternius');
const OUT = join(ROOT, 'apps/client/public/models/weapons/quaternius');

/** Per-model settings. widen = thickness scale, fatten = outward offset as a fraction of gun length. */
const DEFAULT = { widen: 1.35, fatten: 0.008 };
/** Short guns need a bigger relative offset to read as chunky as the rifles. */
const SHORT = { widen: 1.35, fatten: 0.014 };
/** Pistols: no extra width, only slightly rounded/chunked edges. */
const PISTOL = { widen: 1.0, fatten: 0.006 };
/** Scope lenses ship near-black; give them a readable glassy blue (linear RGB). */
const GLASS_COLOR = [0.18, 0.42, 0.75, 1];
/** Scale a preset's chunkiness (widen above 1 and fatten) by k — e.g. 0.9 = "10% less chubby". */
const less = (preset, k) => ({ widen: 1 + (preset.widen - 1) * k, fatten: preset.fatten * k });

// Owner tuning 2026-12-12: R4 −10%, SMGs −40%, pistols: no widening (never thinner than the original).
const CONFIG = {
  'assault-rifle-a': DEFAULT, 'assault-rifle-b': DEFAULT, 'assault-rifle-c': less(DEFAULT, 0.9), bullpup: DEFAULT,
  'sniper-a': DEFAULT, 'sniper-b': DEFAULT, 'sniper-c': DEFAULT, 'sniper-d': DEFAULT,
  'shotgun-a': DEFAULT, 'shotgun-b': DEFAULT, 'shotgun-short-stock': DEFAULT, 'shotgun-sawed-off': DEFAULT,
  'smg-a': less(DEFAULT, 0.6), 'smg-b': less(DEFAULT, 0.6),
  'pistol-a': PISTOL, 'pistol-b': PISTOL, 'pistol-d': PISTOL,
  // Hand Cannon (owner, 2026-12-12): iron sights 60% bigger (front blade; the two rear posts scale as one notch).
  'pistol-c': {
    ...PISTOL,
    length: 0.25,
    parts: [
      // pivotY = the slide's top (before fatten), so the part above the slide grows the full 60%
      { box: { x: [-0.012, 0.012], y: [0.072, 0.096], z: [-0.115, -0.078] }, scale: 1.6, pivotY: 0.0795 },
      { box: { x: [-0.016, 0.016], y: [0.072, 0.094], z: [0.084, 0.104] }, scale: 1.6, pivotY: 0.0795 },
    ],
  },
  'revolver-a': SHORT, 'revolver-b': SHORT, 'revolver-c': SHORT,
  'att-bayonet': SHORT,
};

function readGlb(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binHeader = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binHeader);
  const bin = Buffer.from(buf.subarray(binHeader + 8, binHeader + 8 + binLen));
  return { json, bin };
}

function writeGlb(json, bin) {
  let jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = (4 - (bin.length % 4)) % 4;
  const binBuf = Buffer.concat([bin, Buffer.alloc(binPad, 0)]);
  const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonBuf.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4); // 'JSON'
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binBuf.length, 0);
  bh.writeUInt32LE(0x004e4942, 4); // 'BIN\0'
  return Buffer.concat([header, jh, jsonBuf, bh, binBuf]);
}

/** Float32 VEC3 view into the BIN chunk for an accessor (handles byteStride). */
function vec3View(json, bin, accessorIndex) {
  const acc = json.accessors[accessorIndex];
  if (acc.componentType !== 5126 || acc.type !== 'VEC3') throw new Error('expected float VEC3');
  const bv = json.bufferViews[acc.bufferView];
  const stride = bv.byteStride ?? 12;
  const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  return {
    acc,
    count: acc.count,
    get: (i, c) => bin.readFloatLE(base + i * stride + c * 4),
    set: (i, c, v) => bin.writeFloatLE(v, base + i * stride + c * 4),
  };
}

function indexList(json, bin, accessorIndex) {
  const acc = json.accessors[accessorIndex];
  const bv = json.bufferViews[acc.bufferView];
  const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const size = acc.componentType === 5125 ? 4 : acc.componentType === 5123 ? 2 : 1;
  const out = [];
  for (let i = 0; i < acc.count; i++) {
    const o = base + i * size;
    out.push(size === 4 ? bin.readUInt32LE(o) : size === 2 ? bin.readUInt16LE(o) : bin.readUInt8(o));
  }
  return out;
}

/**
 * Scale whole mesh islands about their base centre (uniform, so normals stay valid). Gun space is the game's
 * (WeaponModels.bake): mesh node rotated −90° about X → world (x, z, −y)·s; barrel = world +X → gun −Z; centred; scaled
 * so the length is `length` m. A uniform scale about a point is the same in local space, so we just map the pivot back.
 */
function scaleParts(json, bin, prims, P, length, parts) {
  const node = json.nodes.find((n) => n.mesh !== undefined);
  const s = node.scale?.[0] ?? 1;
  const toGunRaw = (x, y, z) => [-y * s, z * s, -x * s];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const v of P) for (let i = 0; i < v.count; i++) toGunRaw(v.get(i, 0), v.get(i, 1), v.get(i, 2)).forEach((g, c) => { lo[c] = Math.min(lo[c], g); hi[c] = Math.max(hi[c], g); });
  const k = length / (hi[2] - lo[2]);
  const mid = lo.map((l, c) => (l + hi[c]) / 2);
  const gun = (v, i) => toGunRaw(v.get(i, 0), v.get(i, 1), v.get(i, 2)).map((g, c) => (g - mid[c]) * k);
  // islands: union-find per primitive over triangles + identical positions
  const islands = [];
  prims.forEach((p, pi) => {
    const v = P[pi];
    const par = [...Array(v.count).keys()];
    const f = (x) => (par[x] === x ? x : (par[x] = f(par[x])));
    const u = (a, b) => { a = f(a); b = f(b); if (a !== b) par[a] = b; };
    const idx = indexList(json, bin, p.indices);
    for (let t = 0; t < idx.length; t += 3) { u(idx[t], idx[t + 1]); u(idx[t], idx[t + 2]); }
    const seen = new Map();
    for (let i = 0; i < v.count; i++) {
      const key = [0, 1, 2].map((c) => v.get(i, c).toFixed(6)).join();
      if (seen.has(key)) u(i, seen.get(key)); else seen.set(key, i);
    }
    const by = new Map();
    for (let i = 0; i < v.count; i++) {
      const r = f(i);
      const e = by.get(r) ?? { pi, verts: [], lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
      gun(v, i).forEach((g, c) => { e.lo[c] = Math.min(e.lo[c], g); e.hi[c] = Math.max(e.hi[c], g); });
      e.verts.push(i);
      by.set(r, e);
    }
    islands.push(...by.values());
  });
  const log = [];
  for (const part of parts) {
    const b = part.box;
    const inside = (e) => [b.x, b.y, b.z].every((r, c) => e.lo[c] >= r[0] && e.hi[c] <= r[1]);
    const sel = islands.filter(inside);
    if (!sel.length) throw new Error('scaleParts: no island inside ' + JSON.stringify(b));
    const plo = [Infinity, Infinity, Infinity], phi = [-Infinity, -Infinity, -Infinity];
    for (const e of sel) for (let c = 0; c < 3; c++) { plo[c] = Math.min(plo[c], e.lo[c]); phi[c] = Math.max(phi[c], e.hi[c]); }
    // pivot = base centre, or `pivotY` (e.g. the slide's top, so the visible height scales fully) (gun space) → local: gun = (raw − mid)·k, raw = (−y·s, z·s, −x·s)
    const pg = [(plo[0] + phi[0]) / 2, part.pivotY ?? plo[1], (plo[2] + phi[2]) / 2].map((g, c) => g / k + mid[c]);
    const pivot = [-pg[2] / s, -pg[0] / s, pg[1] / s];
    for (const e of sel) {
      const v = P[e.pi];
      for (const i of e.verts) for (let c = 0; c < 3; c++) v.set(i, c, pivot[c] + (v.get(i, c) - pivot[c]) * part.scale);
    }
    log.push(`${sel.length} island(s) ×${part.scale}`);
  }
  return log;
}

function chunkify(name, { widen, fatten, length, parts }) {
  const { json, bin } = readGlb(readFileSync(join(SRC, name + '.glb')));
  const prims = json.meshes.flatMap((m) => m.primitives);
  const P = prims.map((p) => vec3View(json, bin, p.attributes.POSITION));
  const N = prims.map((p) => (p.attributes.NORMAL !== undefined ? vec3View(json, bin, p.attributes.NORMAL) : null));
  if (parts) console.log(`${name}: parts ${scaleParts(json, bin, prims, P, length, parts).join(', ')}`);

  // Mesh-local bounds → length axis (longest) and thickness axis (shortest).
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const v of P) for (let i = 0; i < v.count; i++) for (let c = 0; c < 3; c++) {
    const x = v.get(i, c);
    min[c] = Math.min(min[c], x);
    max[c] = Math.max(max[c], x);
  }
  const size = max.map((m, c) => m - min[c]);
  const lengthAxis = size.indexOf(Math.max(...size));
  const thinAxis = size.indexOf(Math.min(...size));
  const centre = (min[thinAxis] + max[thinAxis]) / 2;
  const offset = fatten * size[lengthAxis];

  // 1) widen along the thickness axis (positions + normals).
  for (let p = 0; p < P.length; p++) {
    const v = P[p], n = N[p];
    for (let i = 0; i < v.count; i++) {
      v.set(i, thinAxis, centre + (v.get(i, thinAxis) - centre) * widen);
      if (n) {
        const nn = [n.get(i, 0), n.get(i, 1), n.get(i, 2)];
        nn[thinAxis] /= widen;
        const l = Math.hypot(...nn) || 1;
        for (let c = 0; c < 3; c++) n.set(i, c, nn[c] / l);
      }
    }
  }

  // 2) fatten: weld by position (across primitives), average normals, push outward.
  const q = (x) => Math.round(x / (size[lengthAxis] * 1e-5));
  const key = (v, i) => `${q(v.get(i, 0))},${q(v.get(i, 1))},${q(v.get(i, 2))}`;
  const sum = new Map();
  for (let p = 0; p < P.length; p++) {
    const v = P[p], n = N[p];
    if (!n) continue;
    for (let i = 0; i < v.count; i++) {
      const k = key(v, i);
      const s = sum.get(k) ?? [0, 0, 0];
      s[0] += n.get(i, 0); s[1] += n.get(i, 1); s[2] += n.get(i, 2);
      sum.set(k, s);
    }
  }
  const moves = P.map((v) => {
    const m = new Float32Array(v.count * 3);
    for (let i = 0; i < v.count; i++) {
      const s = sum.get(key(v, i));
      if (!s) continue;
      const l = Math.hypot(...s) || 1;
      for (let c = 0; c < 3; c++) m[i * 3 + c] = (s[c] / l) * offset;
    }
    return m;
  });
  for (let p = 0; p < P.length; p++) {
    const v = P[p];
    const nmin = [Infinity, Infinity, Infinity], nmax = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < v.count; i++) for (let c = 0; c < 3; c++) {
      const x = v.get(i, c) + moves[p][i * 3 + c];
      v.set(i, c, x);
      nmin[c] = Math.min(nmin[c], x);
      nmax[c] = Math.max(nmax[c], x);
    }
    v.acc.min = nmin;
    v.acc.max = nmax;
  }

  // Recolour scope glass so scopes read as scopes.
  for (const m of json.materials ?? []) {
    if (/glass/i.test(m.name ?? '')) {
      m.pbrMetallicRoughness = { ...(m.pbrMetallicRoughness ?? {}), baseColorFactor: GLASS_COLOR };
    }
  }

  json.asset.extras = { ...(json.asset.extras ?? {}), blockops: { chunkified: { widen, fatten } } };
  writeFileSync(join(OUT, name + '.glb'), writeGlb(json, bin));
  const thinBefore = size[thinAxis], thinAfter = thinBefore * widen + offset * 2;
  console.log(`${name}: thickness ${(thinBefore / size[lengthAxis] * 100).toFixed(1)}% → ${(thinAfter / size[lengthAxis] * 100).toFixed(1)}% of length`);
}

const only = process.argv[2];
for (const [name, cfg] of Object.entries(CONFIG)) if (!only || only === name) chunkify(name, cfg);
