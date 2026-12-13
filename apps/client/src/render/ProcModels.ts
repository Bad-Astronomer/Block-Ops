import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WeaponModel } from './WeaponModels.ts';

/**
 * Weapon models built in code (blocky, vertex-coloured, one geometry like the baked GLBs) for things the asset pack
 * doesn't have. Model space matches the GLB bake: front (blade / barrel end) toward −Z, up +Y, scaled so the longest
 * side is `length`.
 */
type Part = { size: [number, number, number]; pos: [number, number, number]; rotX?: number; color: number };

const STEEL = 0xc9d2db;
const STEEL_DARK = 0x7f8b97;
const EDGE = 0xeef4fa;
const GRIP = 0x23262c;
const GRIP_LIGHT = 0x3a3f48;
const ACCENT = 0xf0c24b; // BlockOps yellow

/**
 * Karambit (owner: make the knife a lot cooler): a short handle with a finger ring at the back and a curved claw
 * blade sweeping forward and curling up at the front (in the hand's reverse grip it curls forward from under the
 * fist). Units: arbitrary, normalised afterwards.
 */
function karambitParts(): Part[] {
  const p: Part[] = [];
  // Handle (along Z, ring end at +Z): dark grip with lighter scales and a yellow liner.
  p.push({ size: [0.024, 0.034, 0.11], pos: [0, 0, 0.0], color: GRIP });
  p.push({ size: [0.026, 0.012, 0.022], pos: [0, 0.006, -0.025], color: GRIP_LIGHT });
  p.push({ size: [0.026, 0.012, 0.022], pos: [0, 0.006, 0.02], color: GRIP_LIGHT });
  p.push({ size: [0.027, 0.004, 0.1], pos: [0, -0.012, 0.0], color: ACCENT });
  // Finger ring at the back (square loop around a hole), steel.
  const rz = 0.085, rr = 0.03, t = 0.011;
  p.push({ size: [0.02, t, rr * 2 + t], pos: [0, rr, rz], color: STEEL });
  p.push({ size: [0.02, t, rr * 2 + t], pos: [0, -rr, rz], color: STEEL });
  p.push({ size: [0.02, rr * 2 - t, t], pos: [0, 0, rz + rr], color: STEEL });
  p.push({ size: [0.02, rr * 2 - t, t], pos: [0, 0, rz - rr + 0.004], color: STEEL_DARK });
  // Guard between handle and blade.
  p.push({ size: [0.03, 0.05, 0.012], pos: [0, 0.004, -0.06], color: STEEL_DARK });
  // Claw blade: segments along an arc from the guard, curving up (+Y) toward the tip, tapering, bright edge on the
  // inside of the curve.
  const segs = 7;
  let z = -0.066, y = -0.004, ang = 0;
  for (let i = 0; i < segs; i++) {
    const k = i / (segs - 1);
    const len = 0.026 - k * 0.006;
    const h = 0.032 - k * 0.022;
    ang = k * 1.15; // radians: the blade curls up
    const cz = z - (Math.cos(ang) * len) / 2, cy = y + (Math.sin(ang) * len) / 2;
    p.push({ size: [0.009, h, len + 0.004], pos: [0, cy, cz], rotX: ang, color: i % 2 ? STEEL : 0xd6dde4 });
    // Cutting edge on the inside (upper side) of the curve.
    p.push({ size: [0.011, 0.004, len], pos: [0, cy + Math.cos(ang) * (h / 2), cz - Math.sin(ang) * (h / 2)], rotX: ang, color: EDGE });
    z -= Math.cos(ang) * len;
    y += Math.sin(ang) * len;
  }
  return p;
}

/**
 * Frag grenade: blocky "pineapple" (olive body with dark grooves in a grid), grey fuse cap with the lever down the
 * side and the pin ring. Upright (+Y), lever on the +X side.
 */
function fragParts(): Part[] {
  const p: Part[] = [];
  const OLIVE = 0x71813f, OLIVE_DARK = 0x3e4a26, OLIVE_LIGHT = 0x8a9a55, METAL = 0x9aa3ab, METAL_DARK = 0x5d656d;
  // Body: a rounded cube (core + slightly smaller cross slabs).
  p.push({ size: [0.056, 0.064, 0.056], pos: [0, 0.0, 0], color: OLIVE });
  p.push({ size: [0.064, 0.05, 0.05], pos: [0, 0.0, 0], color: OLIVE });
  p.push({ size: [0.05, 0.05, 0.064], pos: [0, 0.0, 0], color: OLIVE });
  // Grooves: dark bands around the body (2 horizontal, 1 vertical each way), lighter raised segments between.
  for (const y of [-0.012, 0.012]) p.push({ size: [0.066, 0.004, 0.058], pos: [0, y, 0], color: OLIVE_DARK }, { size: [0.058, 0.004, 0.066], pos: [0, y, 0], color: OLIVE_DARK });
  p.push({ size: [0.004, 0.058, 0.066], pos: [0, 0, 0], color: OLIVE_DARK }, { size: [0.066, 0.058, 0.004], pos: [0, 0, 0], color: OLIVE_DARK });
  p.push({ size: [0.03, 0.01, 0.03], pos: [0, -0.034, 0], color: OLIVE_LIGHT });
  // Fuse cap + neck.
  p.push({ size: [0.026, 0.012, 0.026], pos: [0, 0.038, 0], color: METAL_DARK });
  p.push({ size: [0.03, 0.014, 0.03], pos: [0, 0.05, 0], color: METAL });
  // Lever (spoon): over the top and down the +X side.
  p.push({ size: [0.024, 0.006, 0.014], pos: [0.012, 0.059, 0], color: METAL });
  p.push({ size: [0.006, 0.05, 0.014], pos: [0.03, 0.036, 0], color: METAL });
  // Pin ring on the −X side.
  p.push({ size: [0.004, 0.004, 0.02], pos: [-0.02, 0.05, 0], color: METAL_DARK });
  p.push({ size: [0.004, 0.022, 0.004], pos: [-0.024, 0.05, 0.011], color: METAL_DARK });
  p.push({ size: [0.004, 0.022, 0.004], pos: [-0.024, 0.05, -0.011], color: METAL_DARK });
  p.push({ size: [0.004, 0.004, 0.026], pos: [-0.024, 0.061, 0], color: METAL_DARK });
  p.push({ size: [0.004, 0.004, 0.026], pos: [-0.024, 0.039, 0], color: METAL_DARK });
  return p;
}

/** Smoke grenade: a grey-green canister with a white band, holes in the top, cap, lever and pin ring. Upright (+Y). */
function smokeParts(): Part[] {
  const p: Part[] = [];
  const CAN = 0x6f7c74, CAN_DARK = 0x4c5650, BAND = 0xe8e8e2, METAL = 0x9aa3ab, METAL_DARK = 0x5d656d;
  p.push({ size: [0.05, 0.09, 0.05], pos: [0, 0, 0], color: CAN });
  p.push({ size: [0.056, 0.08, 0.044], pos: [0, 0, 0], color: CAN });
  p.push({ size: [0.044, 0.08, 0.056], pos: [0, 0, 0], color: CAN });
  p.push({ size: [0.058, 0.014, 0.058], pos: [0, 0.012, 0], color: BAND });
  p.push({ size: [0.046, 0.006, 0.046], pos: [0, -0.047, 0], color: CAN_DARK });
  // Vent holes on top.
  for (const [x, z] of [[-0.012, -0.012], [0.012, -0.012], [-0.012, 0.012], [0.012, 0.012]]) p.push({ size: [0.008, 0.004, 0.008], pos: [x!, 0.046, z!], color: CAN_DARK });
  p.push({ size: [0.022, 0.012, 0.022], pos: [0, 0.052, 0], color: METAL });
  p.push({ size: [0.02, 0.006, 0.012], pos: [0.01, 0.06, 0], color: METAL });
  p.push({ size: [0.006, 0.05, 0.012], pos: [0.027, 0.036, 0], color: METAL });
  p.push({ size: [0.004, 0.02, 0.02], pos: [-0.016, 0.054, 0], color: METAL_DARK });
  return p;
}

/** Molotov: a brown-green glass bottle with a long neck and a cloth rag stuffed in it, hanging over the side. Upright. */
function molotovParts(): Part[] {
  const p: Part[] = [];
  const GLASS = 0x7a6a2e, GLASS_LIGHT = 0x9c8a44, FUEL = 0xc9922a, RAG = 0xe9e0c8, RAG_DARK = 0xb8ad94;
  p.push({ size: [0.058, 0.09, 0.058], pos: [0, -0.02, 0], color: GLASS });
  p.push({ size: [0.05, 0.05, 0.05], pos: [0, -0.04, 0], color: FUEL }); // fuel inside (shows on the sides)
  p.push({ size: [0.06, 0.04, 0.03], pos: [0, -0.045, 0], color: GLASS_LIGHT });
  p.push({ size: [0.04, 0.016, 0.04], pos: [0, 0.032, 0], color: GLASS }); // shoulder
  p.push({ size: [0.02, 0.05, 0.02], pos: [0, 0.064, 0], color: GLASS }); // neck
  p.push({ size: [0.024, 0.008, 0.024], pos: [0, 0.088, 0], color: GLASS_LIGHT });
  p.push({ size: [0.018, 0.03, 0.018], pos: [0, 0.104, 0], color: RAG }); // rag out of the neck
  p.push({ size: [0.03, 0.012, 0.016], pos: [0.014, 0.114, 0], color: RAG });
  p.push({ size: [0.012, 0.05, 0.016], pos: [0.028, 0.09, 0], rotX: 0.15, color: RAG_DARK }); // hanging over the side
  return p;
}

/** Flashbang: a dark steel canister with rows of vent slots and a bright band, cap, lever and pin ring. Upright. */
function flashParts(): Part[] {
  const p: Part[] = [];
  const BODY = 0x66707a, SLOT = 0x262a30, BAND = 0xd9dde2, METAL = 0x9aa3ab, METAL_DARK = 0x5d656d;
  p.push({ size: [0.046, 0.1, 0.046], pos: [0, 0, 0], color: BODY });
  p.push({ size: [0.052, 0.09, 0.04], pos: [0, 0, 0], color: BODY });
  p.push({ size: [0.04, 0.09, 0.052], pos: [0, 0, 0], color: BODY });
  // Vent slots (two rows, all four sides).
  for (const y of [-0.022, 0.012]) {
    p.push({ size: [0.054, 0.012, 0.014], pos: [0, y, 0], color: SLOT });
    p.push({ size: [0.014, 0.012, 0.054], pos: [0, y, 0], color: SLOT });
  }
  p.push({ size: [0.054, 0.008, 0.054], pos: [0, 0.035, 0], color: BAND });
  p.push({ size: [0.044, 0.006, 0.044], pos: [0, -0.052, 0], color: METAL_DARK });
  p.push({ size: [0.022, 0.012, 0.022], pos: [0, 0.056, 0], color: METAL });
  p.push({ size: [0.02, 0.006, 0.012], pos: [0.01, 0.064, 0], color: METAL });
  p.push({ size: [0.006, 0.05, 0.012], pos: [0.026, 0.04, 0], color: METAL });
  p.push({ size: [0.004, 0.02, 0.02], pos: [-0.016, 0.058, 0], color: METAL_DARK });
  return p;
}

const BUILDERS: Record<string, () => Part[]> = { karambit: karambitParts, frag: fragParts, smoke: smokeParts, molotov: molotovParts, flash: flashParts };

export function buildProcModel(name: string, length: number): WeaponModel {
  const parts = (BUILDERS[name] ?? karambitParts)();
  const geos: THREE.BufferGeometry[] = [];
  const c = new THREE.Color();
  for (const pt of parts) {
    const g = new THREE.BoxGeometry(...pt.size).toNonIndexed();
    if (pt.rotX) g.rotateX(pt.rotX);
    g.translate(...pt.pos);
    c.setHex(pt.color).convertSRGBToLinear();
    const n = g.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.deleteAttribute('uv');
    geos.push(g);
  }
  const geo = mergeGeometries(geos)!;
  geo.computeBoundingBox();
  const size = geo.boundingBox!.getSize(new THREE.Vector3());
  const s = length / Math.max(size.x, size.y, size.z);
  geo.scale(s, s, s);
  geo.computeBoundingBox();
  const ctr = geo.boundingBox!.getCenter(new THREE.Vector3());
  geo.translate(-ctr.x, -ctr.y, -ctr.z);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const box = geo.boundingBox!.clone();
  return { geometry: geo, length, muzzle: new THREE.Vector3(0, 0, box.min.z), sightY: box.max.y, box, glass: null, glassRear: null, glassGeometry: null };
}
