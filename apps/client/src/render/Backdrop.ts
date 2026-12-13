import * as THREE from 'three';
import type { MapDef } from '@blockops/shared';
import { patchStormOpen } from './Storm.ts';

/**
 * Map scenery that is drawn but not baked or collided:
 *  - barbed wire (`map.wires`): posts, strands and coils; the map adds the colliders itself as hidden blocks
 *  - a forest of bare trunks all round the outside of the map (`map.forest`), on a ground apron, fading into the fog
 *
 * Both are unlit (MeshBasicMaterial, so the fog applies and flashlights still light them) and each is ONE mesh:
 * two draw calls for everything. Thin, dark and mostly fogged, so lighting them properly would not show.
 */
export function buildBackdrop(map: MapDef): THREE.Group | null {
  if (!map.wires?.length && !map.forest) return null;
  const group = new THREE.Group();
  group.name = 'map:backdrop';
  if (map.wires?.length) group.add(wireMesh(map));
  if (map.forest) group.add(forestMesh(map));
  if (map.weather === 'rain')
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) patchStormOpen(m.material as THREE.MeshBasicMaterial);
    });
  return group;
}

// ── Geometry helpers: square beams between two points, written straight into arrays ──

class Beams {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  private c = new THREE.Color();
  private d = new THREE.Vector3();
  private u = new THREE.Vector3();
  private v = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  /** A box of cross-section `t` × `t` from a to b, in colour `hex`. */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, hex: number) {
    const d = this.d.set(bx - ax, by - ay, bz - az);
    const len = d.length();
    if (len < 1e-4) return;
    d.divideScalar(len);
    this.u.copy(Math.abs(d.y) < 0.9 ? this.tmp.set(0, 1, 0) : this.tmp.set(1, 0, 0)).cross(d).normalize();
    this.v.crossVectors(d, this.u);
    const h = t / 2;
    this.c.setHex(hex, THREE.SRGBColorSpace);
    // Four long sides (the end caps are too small to matter)
    const sides: [THREE.Vector3, number][] = [[this.u, 1], [this.v, 1], [this.u, -1], [this.v, -1]];
    for (const [axis, s] of sides) {
      const other = axis === this.u ? this.v : this.u;
      const nx = axis.x * s, ny = axis.y * s, nz = axis.z * s;
      const ox = nx * h, oy = ny * h, oz = nz * h;
      // Wind every side to face outward (d × p must point along the side's normal), or the GPU culls it as a
      // back face. Two of the four sides were wound inward, so trunks vanished from some directions (owner: "the
      // forest north / north-west is just diagonal lines": only the branches were left).
      const cx = d.y * other.z - d.z * other.y, cy = d.z * other.x - d.x * other.z, cz = d.x * other.y - d.y * other.x;
      const w = cx * nx + cy * ny + cz * nz < 0 ? -h : h;
      const px = other.x * w, py = other.y * w, pz = other.z * w;
      const quad = [
        [ax + ox - px, ay + oy - py, az + oz - pz],
        [bx + ox - px, by + oy - py, bz + oz - pz],
        [bx + ox + px, by + oy + py, bz + oz + pz],
        [ax + ox + px, ay + oy + py, az + oz + pz],
      ];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        this.pos.push(...quad[k]!);
        this.nrm.push(nx, ny, nz);
        this.col.push(this.c.r, this.c.g, this.c.b);
      }
    }
  }

  mesh(name: string, color = 0xffffff): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, vertexColors: true }));
    m.name = name;
    return m;
  }
}

/** Stable pseudo-random 0..1. */
const rnd = (a: number, b: number) => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

// Unlit, so these ARE their brightness: barely above the baked mud, so wire shows as a silhouette, not a glow
const POST = 0x0f0c0a;
const WIRE = 0x121214;

function wireMesh(map: MapDef): THREE.Mesh {
  const b = new Beams();
  for (const w of map.wires!) {
    const [ax, az] = w.a, [bx, bz] = w.b;
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const gap = w.fence ? 2.5 : 2.2;
    const n = Math.max(1, Math.round(len / gap));
    const post = (k: number): [number, number, number] => {
      const f = k / n;
      // Posts lean a little, each its own way
      return [ax + (bx - ax) * f, w.h * (0.92 + rnd(k, ax + az) * 0.12), az + (bz - az) * f];
    };
    for (let k = 0; k <= n; k++) {
      const [x, h, z] = post(k);
      const lx = (rnd(k, bx) - 0.5) * 0.25, lz = (rnd(bz, k) - 0.5) * 0.25;
      b.beam(x, -0.2, z, x + lx, h, z + lz, w.fence ? 0.1 : 0.08, POST);
    }
    // Strands between neighbouring posts (sagging slightly), plus a cross brace in every bay
    const strands = w.fence ? [0.25, 0.55, 0.85, 1.15, 1.42] : [0.35, 0.75];
    for (let k = 0; k < n; k++) {
      const [x0, , z0] = post(k), [x1, , z1] = post(k + 1);
      for (const y of strands) {
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, sag = 0.05 + rnd(k, y) * 0.06;
        b.beam(x0, y, z0, mx, y - sag, mz, 0.022, WIRE);
        b.beam(mx, y - sag, mz, x1, y, z1, 0.022, WIRE);
      }
      const top = strands[strands.length - 1]!;
      b.beam(x0, 0.1, z0, x1, top, z1, 0.022, WIRE);
      b.beam(x0, top, z0, x1, 0.1, z1, 0.022, WIRE);
    }
    // Concertina coil along the ground (entanglements only)
    if (!w.fence) {
      const r = 0.42, pitch = 0.42, perTurn = 8;
      const segs = Math.ceil((len / pitch) * perTurn);
      // Sideways axis for the coil's circle
      const sx = -dz, sz = dx;
      let prev: [number, number, number] | null = null;
      for (let s = 0; s <= segs; s++) {
        const t = (s / segs) * len;
        const a = (s / perTurn) * Math.PI * 2;
        const wob = 1 + (rnd(s, len) - 0.5) * 0.15;
        const p: [number, number, number] = [
          ax + dx * t + sx * Math.cos(a) * r * wob,
          r + 0.02 + Math.sin(a) * r * wob,
          az + dz * t + sz * Math.cos(a) * r * wob,
        ];
        if (prev) b.beam(prev[0], prev[1], prev[2], p[0], p[1], p[2], 0.02, WIRE);
        prev = p;
      }
    }
  }
  return b.mesh('map:wire');
}

function forestMesh(map: MapDef): THREE.Group {
  const f = map.forest!;
  const hx = map.size[0] / 2, hz = map.size[1] / 2;
  const inX = hx + f.margin, inZ = hz + f.margin;
  const outX = inX + f.depth, outZ = inZ + f.depth;
  const b = new Beams();
  const trunk = new THREE.Color(f.color);
  let i = 0;
  for (let gz = -outZ; gz < outZ; gz += f.spacing)
    for (let gx = -outX; gx < outX; gx += f.spacing) {
      i++;
      const x = gx + (rnd(gx, gz) - 0.5) * f.spacing * 0.9;
      const z = gz + (rnd(gz, gx) - 0.5) * f.spacing * 0.9;
      if (Math.abs(x) < inX && Math.abs(z) < inZ) continue;
      if (rnd(i, 7) < 0.15) continue; // clearings
      const h = f.height[0] + rnd(x, z) * (f.height[1] - f.height[0]);
      const lean = 0.25 + rnd(z, x) * 0.5;
      const la = rnd(x + 3, z) * Math.PI * 2;
      const tx = x + Math.cos(la) * lean, tz = z + Math.sin(la) * lean;
      // Slightly different darkness per tree so the silhouettes separate
      const shade = 0.7 + rnd(i, 3) * 0.6;
      const hex = new THREE.Color(trunk.r * shade, trunk.g * shade, trunk.b * shade).getHex();
      const t = 0.35 + rnd(i, 11) * 0.3;
      b.beam(x, -0.5, z, tx, h, tz, t, hex);
      // A few broken-off branches
      const nb = Math.floor(rnd(i, 13) * 3);
      for (let k = 0; k < nb; k++) {
        const f0 = 0.45 + rnd(i, k) * 0.45;
        const bx = x + (tx - x) * f0, by = h * f0, bz = z + (tz - z) * f0;
        const ba = rnd(k, i) * Math.PI * 2, bl = 1 + rnd(i + k, 5) * 2;
        b.beam(bx, by, bz, bx + Math.cos(ba) * bl, by + bl * 0.8, bz + Math.sin(ba) * bl, t * 0.4, hex);
      }
    }
  const g = new THREE.Group();
  g.name = 'map:forest';
  const trees = b.mesh('map:forest-trees');
  g.add(trees);
  // Ground apron: four slabs round the map, just under ground level so they never fight with the map's own ground
  const apron = new THREE.MeshBasicMaterial({ color: f.ground });
  const far = Math.max(outX, outZ) + 60;
  for (const [cx, cz, sx, sz] of [
    [0, -(hz + far) / 2, 2 * far, far - hz],
    [0, (hz + far) / 2, 2 * far, far - hz],
    [-(hx + far) / 2, 0, far - hx, 2 * hz],
    [(hx + far) / 2, 0, far - hx, 2 * hz],
  ] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz).rotateX(-Math.PI / 2), apron);
    m.position.set(cx, -0.02, cz);
    m.name = 'map:forest-ground';
    g.add(m);
  }
  return g;
}
