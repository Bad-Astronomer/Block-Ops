#!/usr/bin/env node
/**
 * Bakes our fixes into the attachment models (Pichuliru "Gun Attachments", CC0) — no runtime patching.
 *
 * Sources (untouched originals): assets-src/weapons/pichuliru/*.glb
 * Output (served to the game):   apps/client/public/models/weapons/attachments/*.glb
 *
 * Per model (see FIXES below):
 *   stripInWindow  remove the model's built-in reticle: faces of these materials whose centre sits in the middle of
 *                  the sight window (an ellipse at 85% of the glass outline, between the front and rear glass)
 *   glassOffset    move the glass panes (fraction of the model's length, world axes) — Holo Square's panes are
 *                  modelled below its window
 *   clearBore      remove the inside of a tube between its front and rear glass (the bore walls you'd otherwise see
 *                  through the rear lens) so the eyepiece shows the world across its whole opening; outer shell kept
 *   scaleX         narrow the model side-to-side (Tall Reflex is too wide for the M4 rail)
 *   girth          scale the cross-section of suppressors (X and Y), keeping their length
 * Models are authored upright with the sight window facing +Z (the shooter) in world space; the game loads them in
 * that orientation. The mesh node is rotated −90° about X (FBX Z-up), so world (x, y, z) = local (x, z, −y) × scale.
 *
 * Usage: node scripts/fix-attachments.mjs     (npm run assets:attachments)
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'assets-src/weapons/pichuliru');
const OUT = join(ROOT, 'apps/client/public/models/weapons/attachments');

const RETICLE = ['Blue', 'Red'];
const FIXES = {
  'holo-b': { stripInWindow: RETICLE },
  'holo-a': { glassOffset: [0, 0.29, 0], stripInWindow: RETICLE },
  'reflex-a': { stripInWindow: RETICLE },
  'reflex-b': { stripInWindow: RETICLE, scaleX: 0.72 },
  'reddot-a': { stripInWindow: RETICLE, clearBore: true },
  'reddot-b': { stripInWindow: RETICLE },
  // Magnified optics also carry a black reticle post inside the lens.
  'magnified-a': { stripInWindow: [...RETICLE, 'Black'] },
  'magnified-b': { stripInWindow: [...RETICLE, 'Black'] },
  // Suppressor girth (owner: R4 slightly thicker, Whisper thin and long).
  'suppressor-a': { girth: 1.2 },
  'suppressor-b': { girth: 0.85 },
};

// ------------------------------------------------------------------ GLB helpers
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

function vec3View(json, bin, index) {
  const acc = json.accessors[index];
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

function indexView(json, bin, index) {
  const acc = json.accessors[index];
  const bv = json.bufferViews[acc.bufferView];
  const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const size = acc.componentType === 5125 ? 4 : acc.componentType === 5123 ? 2 : 1;
  const read = size === 4 ? (o) => bin.readUInt32LE(o) : size === 2 ? (o) => bin.readUInt16LE(o) : (o) => bin.readUInt8(o);
  const write = size === 4 ? (v, o) => bin.writeUInt32LE(v, o) : size === 2 ? (v, o) => bin.writeUInt16LE(v, o) : (v, o) => bin.writeUInt8(v, o);
  return { acc, get: (i) => read(base + i * size), set: (i, v) => write(v, base + i * size) };
}

function recomputeMinMax(v) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.count; i++) for (let c = 0; c < 3; c++) {
    const x = v.get(i, c);
    min[c] = Math.min(min[c], x);
    max[c] = Math.max(max[c], x);
  }
  v.acc.min = min;
  v.acc.max = max;
}

// ------------------------------------------------------------------ fixes
function fix(name, f) {
  const { json, bin } = readGlb(readFileSync(join(SRC, name + '.glb')));
  const node = json.nodes.find((n) => n.mesh !== undefined);
  const s = node.scale?.[0] ?? 1;
  const mesh = json.meshes[node.mesh];
  const prims = mesh.primitives.map((p) => ({ p, mat: json.materials[p.material]?.name ?? '', P: vec3View(json, bin, p.attributes.POSITION), N: p.attributes.NORMAL !== undefined ? vec3View(json, bin, p.attributes.NORMAL) : null }));
  // world (x, y, z) = local (x, z, −y) × s   (node rotation −90° about X)
  const world = (P, i) => [P.get(i, 0) * s, P.get(i, 2) * s, -P.get(i, 1) * s];

  // Model bounds (world) → length = longest side.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { P } of prims) for (let i = 0; i < P.count; i++) world(P, i).forEach((x, c) => { lo[c] = Math.min(lo[c], x); hi[c] = Math.max(hi[c], x); });
  const length = Math.max(...hi.map((h, c) => h - lo[c]));
  const log = [];

  const glass = prims.filter((q) => /Glass/i.test(q.mat));
  if (f.glassOffset) {
    const [ox, oy, oz] = f.glassOffset.map((k) => k * length);
    for (const { P } of glass) for (let i = 0; i < P.count; i++) {
      // world → local: x = X, y = −Z, z = Y (all / s)
      P.set(i, 0, P.get(i, 0) + ox / s);
      P.set(i, 1, P.get(i, 1) - oz / s);
      P.set(i, 2, P.get(i, 2) + oy / s);
    }
    log.push(`glass moved ${f.glassOffset.join(',')}`);
  }

  if (f.stripInWindow && glass.length) {
    const gl = [Infinity, Infinity, Infinity], gh = [-Infinity, -Infinity, -Infinity];
    for (const { P } of glass) for (let i = 0; i < P.count; i++) world(P, i).forEach((x, c) => { gl[c] = Math.min(gl[c], x); gh[c] = Math.max(gh[c], x); });
    const cx = (gl[0] + gh[0]) / 2, cy = (gl[1] + gh[1]) / 2, hx = (gh[0] - gl[0]) / 2, hy = (gh[1] - gl[1]) / 2;
    const pad = length * 0.03;
    const inWindow = (x, y, z) => ((x - cx) / hx) ** 2 + ((y - cy) / hy) ** 2 < 0.72 && z > gl[2] - pad && z < gh[2] + pad;
    for (const q of prims) {
      if (!f.stripInWindow.some((m) => q.mat.includes(m)) || /Glass/i.test(q.mat)) continue;
      const I = indexView(json, bin, q.p.indices);
      const n = I.acc.count;
      const keep = [];
      for (let t = 0; t < n; t += 3) {
        const a = I.get(t), b = I.get(t + 1), c = I.get(t + 2);
        const [ax, ay, az] = world(q.P, a), [bx, by, bz] = world(q.P, b), [ccx, ccy, ccz] = world(q.P, c);
        if (!inWindow((ax + bx + ccx) / 3, (ay + by + ccy) / 3, (az + bz + ccz) / 3)) keep.push(a, b, c);
      }
      if (keep.length === n) continue;
      log.push(`${q.mat.replace('M_PCL_Flat_', '')}: −${(n - keep.length) / 3} tris`);
      keep.forEach((v, i) => I.set(i, v));
      I.acc.count = keep.length;
      if (!keep.length) q.p.__remove = true;
    }
    mesh.primitives = mesh.primitives.filter((p) => !p.__remove);
  }

  if (f.clearBore && glass.length) {
    // Panes = glass z clusters; bore = cylinder around the glass axis, a bit wider than the rear pane.
    const gl = [Infinity, Infinity, Infinity], gh = [-Infinity, -Infinity, -Infinity];
    for (const { P } of glass) for (let i = 0; i < P.count; i++) world(P, i).forEach((x, c) => { gl[c] = Math.min(gl[c], x); gh[c] = Math.max(gh[c], x); });
    const cx = (gl[0] + gh[0]) / 2, cy = (gl[1] + gh[1]) / 2, R = Math.max(gh[0] - gl[0], gh[1] - gl[1]) / 2 * 1.45;
    const zFront = gl[2], zRear = gh[2];
    let removed = 0;
    for (const q of prims) {
      if (/Glass/i.test(q.mat)) continue;
      const I = indexView(json, bin, q.p.indices);
      const n = I.acc.count;
      const keep = [];
      for (let t = 0; t < n; t += 3) {
        const a = I.get(t), b = I.get(t + 1), c = I.get(t + 2);
        const A = world(q.P, a), B = world(q.P, b), C = world(q.P, c);
        const m = [0, 1, 2].map((k) => (A[k] + B[k] + C[k]) / 3);
        const u = [0, 1, 2].map((k) => B[k] - A[k]), v = [0, 1, 2].map((k) => C[k] - A[k]);
        const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const dx = m[0] - cx, dy = m[1] - cy;
        const inside = Math.hypot(dx, dy) < R && m[2] > zFront + 0.0005 && m[2] < zRear;
        // Only faces you can see from inside the tube: facing the axis or the eyepiece (+Z). Outer surfaces stay.
        const seenFromBore = nrm[0] * dx + nrm[1] * dy < 0 || nrm[2] > 0;
        if (inside && seenFromBore) removed++;
        else keep.push(a, b, c);
      }
      if (keep.length === n) continue;
      keep.forEach((x, i) => I.set(i, x));
      I.acc.count = keep.length;
      if (!keep.length) q.p.__remove = true;
    }
    mesh.primitives = mesh.primitives.filter((p) => !p.__remove);
    log.push(`bore cleared −${removed} tris`);
  }

  if (f.scaleX) {
    // world X = local X
    const mid = (lo[0] + hi[0]) / 2 / s;
    for (const { P, N } of prims) {
      for (let i = 0; i < P.count; i++) {
        P.set(i, 0, mid + (P.get(i, 0) - mid) * f.scaleX);
        if (N) {
          const nn = [N.get(i, 0) / f.scaleX, N.get(i, 1), N.get(i, 2)];
          const l = Math.hypot(...nn) || 1;
          for (let c = 0; c < 3; c++) N.set(i, c, nn[c] / l);
        }
      }
    }
    log.push(`width ×${f.scaleX}`);
  }

  if (f.girth) {
    // Cross-section = world X and Y (= local X and Z); length (world Z) untouched.
    const mx = (lo[0] + hi[0]) / 2 / s, mz = (lo[1] + hi[1]) / 2 / s;
    for (const { P, N } of prims) for (let i = 0; i < P.count; i++) {
      P.set(i, 0, mx + (P.get(i, 0) - mx) * f.girth);
      P.set(i, 2, mz + (P.get(i, 2) - mz) * f.girth);
      if (N) {
        const nn = [N.get(i, 0) / f.girth, N.get(i, 1), N.get(i, 2) / f.girth];
        const l = Math.hypot(...nn) || 1;
        for (let c = 0; c < 3; c++) N.set(i, c, nn[c] / l);
      }
    }
    log.push(`girth ×${f.girth}`);
  }

  for (const { P } of prims) recomputeMinMax(P);
  json.asset = { ...json.asset, extras: { ...(json.asset?.extras ?? {}), blockops: 'fixed by scripts/fix-attachments.mjs' } };
  writeFileSync(join(OUT, name + '.glb'), writeGlb(json, bin));
  return log;
}

mkdirSync(OUT, { recursive: true });
for (const file of readdirSync(SRC).filter((f) => f.endsWith('.glb'))) {
  const name = file.replace(/\.glb$/, '');
  if (FIXES[name]) console.log(`${name.padEnd(14)} ${fix(name, FIXES[name]).join(' · ') || '(no change)'}`);
  else {
    writeFileSync(join(OUT, file), readFileSync(join(SRC, file)));
    console.log(`${name.padEnd(14)} copied as-is`);
  }
}
