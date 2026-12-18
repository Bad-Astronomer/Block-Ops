import type { Block, LightDef, MapDef, PropDef, SpawnPoint, Surface, WireDef } from '../map.ts';

/**
 * "Mudline" — an original trench map, 68 × 88 m, played in the dark. There is no daytime version.
 *
 *   Each team: a spawn trench with three roofed dugouts → three straight covered communication trenches → a front line
 *   with fire steps and a sandbag parapet. Saps run out from both ends of the front line to forward MG nests.
 *   No-man's-land between the lines: craters, wire belts, dead trees.
 *     West = FARMHOUSE  roofless brick ruin across the centre line (mid range)
 *     Mid  = TUNNELS    from each front line down to a collapsed concrete bunker under the big central crater,
 *                       crossed by a tunnel under no-man's-land that links both saps
 *     East = GROVE      a stand of dead trees and fallen logs (close range)
 *
 * Lighting: overcast, no moon. One dim lantern in each command dugout and two in the bunker; everything else is
 * flashlights, flares, muzzle flash and (later) night vision / thermal. See docs/design/MAP_MUDLINE.md.
 *
 * Mirrored north/south (z → −z). North = team 1, south = team 0.
 * Axes: +X east, +Z south, +Y up. Ground y = 0, trench floor y = −2, tunnel floor y = −4.
 *
 * Construction: the ground is a 1 m grid of columns (see `Cell`), merged into as few boxes as possible so the
 * lightmap atlas stays small. Everything else (walls, trees, parapets, revetments) is ordinary blocks + Kenney props.
 */

// ───────────────────────────── Palette ─────────────────────────────
const C = {
  mud: 0x5b4a3a,
  mudDark: 0x4a3c2f,
  mudWet: 0x3f362e,
  plank: 0x6e5a44,
  plankDark: 0x56463a,
  sandbag: 0x9a8a68,
  concrete: 0x8a8a84,
  concreteDark: 0x6f706c,
  brick: 0x8a5544,
  stone: 0x8c8577,
  deadwood: 0x4b4038,
  /** Team marks: a strip of cloth on the dugout doors. North (team 1) teal, mirrored to orange. */
  teal: 0x2f9a93,
  orange: 0xe8842c,
};

type V3 = [number, number, number];
const blocks: Block[] = [];
const props: PropDef[] = [];
const lights: LightDef[] = [];
const wires: WireDef[] = [];

/** Stable pseudo-random 0..1 from a position, so dressing varies without changing between builds. */
const rand = (x: number, z: number) => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

interface Opt {
  noCollide?: boolean;
  hidden?: boolean;
  r?: V3;
  wire?: boolean;
}
function ext(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, surface: Surface, color: number, opt: Opt & { buried?: number } = {}) {
  const b: Block = {
    p: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    s: [Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)],
    surface,
    color,
  };
  if (opt.r) b.r = opt.r;
  if (opt.noCollide) b.noCollide = true;
  if (opt.hidden) b.hidden = true;
  if (opt.wire) b.wire = true;
  if (opt.buried !== undefined) b.buried = opt.buried;
  blocks.push(b);
}
function box(p: V3, s: V3, surface: Surface, color: number, opt: Opt = {}) {
  const b: Block = { p, s, surface, color };
  if (opt.r) b.r = opt.r;
  if (opt.noCollide) b.noCollide = true;
  if (opt.hidden) b.hidden = true;
  blocks.push(b);
}
function prop(model: string, x: number, y: number, z: number, yaw = 0, scale = 1) {
  props.push({ model, p: [x, y, z], yaw, scale });
}

/** Runs `fn` (which authors the NORTH half, z < 0) and adds a z-mirrored copy of the blocks/props/lights/wires it made. */
function mirrored(fn: () => void) {
  const b0 = blocks.length, p0 = props.length, l0 = lights.length, w0 = wires.length;
  fn();
  const b1 = blocks.length, p1 = props.length, l1 = lights.length, w1 = wires.length;
  for (let i = b0; i < b1; i++) {
    const b = blocks[i]!;
    const m: Block = { p: [b.p[0], b.p[1], -b.p[2]], s: b.s, surface: b.surface, color: b.color === C.teal ? C.orange : b.color };
    if (b.r) m.r = [-b.r[0], -b.r[1], b.r[2]];
    if (b.noCollide) m.noCollide = true;
    if (b.hidden) m.hidden = true;
    if (b.wire) m.wire = true;
    // Mirroring swaps the +Z and −Z faces
    if (b.buried !== undefined) m.buried = (b.buried & 0b001111) | ((b.buried >> 4) & 1) << 5 | ((b.buried >> 5) & 1) << 4;
    blocks.push(m);
  }
  for (let i = p0; i < p1; i++) {
    const p = props[i]!;
    props.push({ model: p.model, p: [p.p[0], p.p[1], -p.p[2]], yaw: 180 - (p.yaw ?? 0), scale: p.scale ?? 1 });
  }
  for (let i = l0; i < l1; i++) {
    const l = lights[i]!;
    lights.push({ ...l, p: [l.p[0], l.p[1], -l.p[2]] });
  }
  for (let i = w0; i < w1; i++) {
    const w = wires[i]!;
    wires.push({ ...w, a: [w.a[0], -w.a[1]], b: [w.b[0], -w.b[1]] });
  }
}

// ───────────────────────────── Ground grid ─────────────────────────────
const X0 = -34, X1 = 34, Z0 = -44, Z1 = 44;
const NX = X1 - X0, NZ = Z1 - Z0;
const BASE = -4.6; // bottom of all ground
const FLOOR = -2.0; // trench floor
const TUNNEL = -4.0; // tunnel / bunker floor
const ROOF = -1.6; // underside of tunnel / bunker roofs (2.4 m headroom)
const STEP = -1.2; // fire-step top (eye 0.42 m above the ground when standing on it)

/**
 * One 1 × 1 m column of ground. Solid from BASE up to `lo`. If `hi` is set there is a roof: solid again from
 * `hi` up to `top` (tunnels, the bunker, dugouts).
 */
interface Cell {
  lo: number;
  hi?: number;
  top?: number;
  s: Surface;
  c: number;
}
const grid: Cell[] = Array.from({ length: NX * NZ }, () => ({ lo: 0, s: 'mud', c: C.mud }));
const at = (x: number, z: number) => grid[(x - X0) + (z - Z0) * NX]!;

/** Sets the cells x ∈ [x0, x1), z ∈ [z0, z1) — and the mirrored cells on the south side. */
function carve(x0: number, x1: number, z0: number, z1: number, cell: Partial<Cell>) {
  for (let z = z0; z < z1; z++)
    for (let x = x0; x < x1; x++)
      for (const zz of new Set([z, -z - 1])) {
        if (x < X0 || x >= X1 || zz < Z0 || zz >= Z1) continue;
        const c = at(x, zz);
        Object.assign(c, cell);
        if (cell.hi === undefined && 'hi' in cell) delete c.hi;
      }
}
const trench = (x0: number, x1: number, z0: number, z1: number) => carve(x0, x1, z0, z1, { lo: FLOOR, hi: undefined, s: 'mud', c: C.mudDark });

/** Steps out of a trench: `n` cells rising 0.4 m each from `from`, starting at (x, z) and heading along (dx, dz). 2 m wide. */
function stairs(x: number, z: number, dx: number, dz: number, from: number, n: number) {
  for (let k = 0; k < n; k++) {
    const cx = x + dx * k, cz = z + dz * k;
    const lo = from + 0.4 * (k + 1);
    if (dx) carve(cx, cx + 1, cz, cz + 2, { lo, hi: undefined });
    else carve(cx, cx + 2, cz, cz + 1, { lo, hi: undefined });
  }
}

// ── Spawn trench + dugouts
trench(-16, 16, -41, -36);
// Dugouts dug into the back wall: roofed with timber + earth, a little mound above ground.
const dugout = (x0: number, x1: number) => carve(x0, x1, -43, -41, { lo: FLOOR, hi: -0.1, top: 0.4, s: 'mud', c: C.mudDark });
dugout(-4, 4); // command dugout
dugout(-14, -10);
dugout(10, 14);

// ── Communication trenches: straight and roofed over (timber + earth), so they're easy to follow in the dark and
// safe from above. Open for a metre at each end. Roof underside at ground level: 2 m headroom.
const COMMS = [-14, -1, 12]; // west edge of each 2 m passage
for (const x of COMMS) {
  trench(x, x + 2, -36, -26);
  carve(x, x + 2, -35, -28, { lo: FLOOR, hi: 0, top: 0.4, s: 'mud', c: C.mudDark });
}

// ── Front line: 6 m bays, 3 m wide, with a fire step on the enemy side (owner, 2026-12-15: wider and less zig-zag).
// Neighbouring bays step back / forward by only 1 m, so they overlap by 2 m and join directly (no dog-legs).
/** Width of a bay's floor (not counting the fire step). */
const LINE_W = 3;
/** z of the fire-step row for the bay containing x. */
const fireRow = (x: number) => (Math.floor((x + 30) / 6) % 2 === 0 ? -25 : -24);
for (let k = 0; k < 10; k++) {
  const x0 = -30 + 6 * k;
  const fr = fireRow(x0);
  trench(x0, x0 + 6, fr - LINE_W, fr);
  carve(x0, x0 + 6, fr, fr + 1, { lo: STEP, hi: undefined, s: 'mud', c: C.mudDark });
}
// Exits over the top (2 m wide): from the trench floor up through the fire-step row into no-man's-land.
const EXITS = [-22, -9, 8, 21];
for (const x of EXITS) stairs(x, fireRow(x), 0, 1, FLOOR, 4);
// Solid ground at the west corner (owner, 2026-12-16): the first metre of the second bay's fire step filled in, so the
// lip between the sap and that bay is 3 m wide, room for the corner barricade (Zombies) to stand on it, like the east one.
carve(-24, -23, fireRow(-24), fireRow(-24) + 1, { lo: 0, hi: undefined });

// Room behind each of the north line's machine guns (Zombies' MG_POSTS: x, fire-step row; owner, 2026-12-18): the trench
// dug a metre further back for 3 m round each, so the gun's steps don't block the way along the trench.
const MG_ALCOVES = [[-13, -25], [-2.35, -25], [12.7, -24]] as const;
for (const [gx, fr] of MG_ALCOVES) trench(Math.floor(gx - 1.5), Math.ceil(gx + 1.5), fr - LINE_W - 1, fr - LINE_W);

// ── Saps + MG nests at both ends of the front line
for (const sx of [-1, 1]) {
  const sapX = sx < 0 ? -28 : 26; // west edge of the 2 m sap
  trench(sapX, sapX + 2, fireRow(sapX), -13);
  const nx0 = sx < 0 ? -30 : 24;
  trench(nx0, nx0 + 6, -13, -11);
  carve(nx0, nx0 + 6, -11, -10, { lo: STEP, hi: undefined, s: 'mud', c: C.mudDark });
  // Way out of the nest, towards the middle
  stairs(sx < 0 ? nx0 + 6 : nx0 - 1, -13, -sx, 0, FLOOR, 4);
}

// ── Tunnel: from a landing behind the middle of the front line, down to the bunker
trench(-2, 2, -26, -23);
carve(1, 2, -23, -22, { lo: 0, hi: undefined }); // earth beside the stairwell
const tunnel = (x0: number, x1: number, z0: number, z1: number) =>
  carve(x0, x1, z0, z1, { lo: TUNNEL, hi: ROOF, top: 0, s: 'mud', c: C.mudWet });
carve(-1, 1, -23, -22, { lo: -2.4, hi: undefined });
carve(-1, 1, -22, -21, { lo: -2.8, hi: undefined });
carve(-1, 1, -21, -20, { lo: -3.2, hi: undefined });
carve(-1, 1, -20, -19, { lo: -3.6, hi: undefined }); // still open: you need the headroom to step down
tunnel(-1, 1, -19, -6);
tunnel(1, 4, -11, -8); // side chamber (ammo store)
// Cross tunnel under no-man's-land (rows z −16…−14): from each sap, down a stairwell, to the mid tunnel.
// Straight on purpose: one turn at each end, nothing to get lost in.
const CROSS_Z = -16;
tunnel(-22, 22, CROSS_Z, CROSS_Z + 2);
for (const sx of [-1, 1]) {
  // Stairwell beside the sap, open to the sky (you need the headroom to step down), stepping 0.4 m towards the middle
  [-2.4, -2.8, -3.2, -3.6].forEach((lo, k) => {
    const x = sx < 0 ? -26 + k : 25 - k;
    carve(x, x + 1, CROSS_Z, CROSS_Z + 2, { lo, hi: undefined, s: 'mud', c: C.mudWet });
  });
}

// ── Bunker under the central crater (spans both halves: carve() mirrors, so author it once)
carve(-7, 7, -7, 0, { lo: 0, hi: undefined, s: 'concrete', c: C.concreteDark }); // concrete shell
for (let z = -6; z < 0; z++)
  for (let x = -6; x < 6; x++) {
    const r = Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5));
    carve(x, x + 1, z, z + 1, { lo: TUNNEL, hi: ROOF, top: r < 3 ? -1.0 : r < 5 ? -0.5 : 0, s: 'concrete', c: C.concrete });
  }
tunnel(-1, 1, -7, -6); // tunnel mouth through the shell
// Crater rim outside the bunker roof
for (let z = -9; z < 0; z++)
  for (let x = -9; x < 9; x++) {
    const r = Math.hypot(x + 0.5, z + 0.5);
    if (r < 8.5 && at(x, z).hi === undefined && at(x, z).lo === 0) carve(x, x + 1, z, z + 1, { lo: -0.3, s: 'mud', c: C.mudWet });
  }
// The collapse: a hole in the roof with a slope of rubble climbing east, out into the crater
[-3.6, -3.2, -2.8, -2.4, -2.0, -1.6, -1.2].forEach((lo, k) => carve(-4 + k, -3 + k, -1, 0, { lo, hi: undefined, s: 'mud', c: C.mudWet }));
carve(3, 4, -1, 0, { lo: -0.8, hi: undefined, s: 'mud', c: C.mudWet });

// ── Craters in no-man's-land (north half; mirrored). Kept off the tunnel line.
function crater(cx: number, cz: number, r: number) {
  for (let z = Math.floor(cz - r); z < cz + r; z++)
    for (let x = Math.floor(cx - r); x < cx + r; x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      const c = at(x, z);
      if (d >= r || c.lo !== 0 || c.hi !== undefined) continue;
      carve(x, x + 1, z, z + 1, { lo: d < r - 1.2 ? -0.9 : -0.45, s: 'mud', c: C.mudWet });
    }
}
crater(-15, -20.5, 2.2);
crater(-7, -12, 3.2);
crater(5, -20, 2.0);
crater(13, -11, 3.0);
crater(-19, -10, 2.2);
crater(5, -6, 2.0);
crater(-11, -4, 2.4);

crater(18, -3, 2.0);

/** Is the vertical range [y0, y1] solid ground in this cell? Off the map counts as solid below ground level. */
function covers(x: number, z: number, y0: number, y1: number): boolean {
  if (x < X0 || x >= X1 || z < Z0 || z >= Z1) return y1 <= 0.01;
  const c = at(x, z);
  if (y1 <= c.lo + 1e-3) return true;
  return c.hi !== undefined && y0 >= c.hi - 1e-3 && y1 <= (c.top ?? 0) + 1e-3;
}

/**
 * Merge cells with identical contents into as few boxes as possible, one layer at a time. Faces against solid
 * ground are marked `buried` (not drawn, one lightmap texel), which keeps the atlas about the size of Saffron's.
 */
function emitGrid() {
  type Layer = { key: (c: Cell) => string | null; y: (c: Cell) => [number, number] };
  const layers: Layer[] = [
    // Bedrock under everything that isn't dug below the trench floor (`+` = covered by ground above)
    { key: (c) => (c.lo >= FLOOR && c.hi === undefined ? `s${c.s}${c.c}${c.lo > FLOOR ? '+' : ''}` : null), y: () => [BASE, FLOOR] },
    // Ground above the trench floor
    { key: (c) => (c.lo > FLOOR ? `g${c.lo}${c.s}${c.c}` : null), y: (c) => [FLOOR, c.lo] },
    // Floors below the trench floor (tunnels, bunker, steps down)
    { key: (c) => (c.lo < FLOOR || (c.hi !== undefined && c.lo <= FLOOR) ? `d${c.lo}${c.s}${c.c}` : null), y: (c) => [BASE, c.lo] },
    // Roofs
    { key: (c) => (c.hi !== undefined ? `r${c.hi}|${c.top}${c.s}${c.c}` : null), y: (c) => [c.hi!, c.top ?? 0] },
  ];
  for (const layer of layers) {
    const done = new Uint8Array(NX * NZ);
    for (let j = 0; j < NZ; j++)
      for (let i = 0; i < NX; i++) {
        const c0 = grid[i + j * NX]!;
        const k = layer.key(c0);
        if (done[i + j * NX] || k === null) continue;
        let w = 1;
        while (i + w < NX && !done[i + w + j * NX] && layer.key(grid[i + w + j * NX]!) === k) w++;
        let h = 1;
        grow: while (j + h < NZ) {
          for (let ii = i; ii < i + w; ii++) if (done[ii + (j + h) * NX] || layer.key(grid[ii + (j + h) * NX]!) !== k) break grow;
          h++;
        }
        for (let jj = j; jj < j + h; jj++) for (let ii = i; ii < i + w; ii++) done[ii + jj * NX] = 1;
        const [y0, y1] = layer.y(c0);
        if (y1 - y0 <= 1e-3) continue;
        const xa = X0 + i, xb = xa + w, za = Z0 + j, zb = za + h;
        // Which faces are against solid ground all the way along?
        const side = (cells: [number, number][]) => cells.every(([x, z]) => covers(x, z, y0, y1));
        const xs = Array.from({ length: w }, (_, n) => xa + n), zs = Array.from({ length: h }, (_, n) => za + n);
        let buried = 0;
        if (side(zs.map((z) => [xb, z]))) buried |= 1; // +X
        if (side(zs.map((z) => [xa - 1, z]))) buried |= 2; // −X
        if (xs.every((x) => zs.every((z) => covers(x, z, y1, y1 + 0.02) && !(at(x, z).hi !== undefined && y1 <= at(x, z).lo + 1e-3 && at(x, z).hi! - y1 > 0.05)))) buried |= 4; // +Y
        if (y0 <= BASE + 1e-3) buried |= 8; // −Y: the bottom of the world
        if (side(xs.map((x) => [x, zb]))) buried |= 16; // +Z
        if (side(xs.map((x) => [x, za - 1]))) buried |= 32; // −Z
        ext(xa, xb, y0, y1, za, zb, c0.s, c0.c, { buried });
      }
  }
}
emitGrid();

/**
 * Timber revetment: plank facing on trench walls. For every trench edge where the ground rises 1 m or more,
 * a thin board panel runs along the wall (merged along the run). Visual only.
 */
function revetments() {
  const sides: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dz] of sides) {
    // Walk lines along the edge direction and merge runs with the same height span.
    const lines = dx ? NX : NZ;
    const len = dx ? NZ : NX;
    for (let l = 0; l < lines; l++) {
      let run: { start: number; y0: number; y1: number } | null = null;
      const flush = (end: number) => {
        if (!run) return;
        const r = run;
        run = null;
        if (rand(l * 3.1 + dx, r.start * 1.7 + dz) < 0.2) return; // a few bare stretches where the boards are gone
        const t = 0.06;
        if (dx) {
          const x = X0 + l + (dx > 0 ? 1 - t : 0);
          ext(x, x + t, r.y0, r.y1, Z0 + r.start, Z0 + end, 'wood', (r.start & 1) ? C.plank : C.plankDark, { noCollide: true, buried: (dx > 0 ? 1 : 2) | 8 });
        } else {
          const z = Z0 + l + (dz > 0 ? 1 - t : 0);
          ext(X0 + r.start, X0 + end, r.y0, r.y1, z, z + t, 'wood', (r.start & 1) ? C.plank : C.plankDark, { noCollide: true, buried: (dz > 0 ? 16 : 32) | 8 });
        }
      };
      for (let m = 0; m <= len; m++) {
        let span: [number, number] | null = null;
        if (m < len) {
          const x = X0 + (dx ? l : m), z = Z0 + (dx ? m : l);
          const c = at(x, z);
          const nx = x + dx, nz = z + dz;
          if (c.hi === undefined && c.lo <= STEP && c.s === 'mud' && nx >= X0 && nx < X1 && nz >= Z0 && nz < Z1) {
            const n = at(nx, nz);
            if (n.hi === undefined && n.lo - c.lo >= 1) span = [c.lo, Math.min(n.lo, 0) - 0.08];
          }
        }
        if (run && (!span || span[0] !== run.y0 || span[1] !== run.y1 || m - run.start >= 8)) flush(m);
        if (span && !run) run = { start: m, y0: span[0], y1: span[1] };
      }
    }
  }
}
revetments();

// ───────────────────────────── Dressing ─────────────────────────────
/** Sandbag wall on the ground, x/z extents, `h` tall. Solid. */
const sandbags = (x0: number, x1: number, z0: number, z1: number, h = 0.3, y = 0) => ext(x0, x1, y, y + h, z0, z1, 'sandbag', C.sandbag);

/** A dead tree: bare trunk (solid) with a couple of broken branches (visual). */
function deadTree(x: number, z: number, h: number, y = 0) {
  const lean = (rand(x, z) - 0.5) * 8;
  const t = 0.42 + rand(z, x) * 0.12;
  box([x, y + h / 2, z], [t, h, t], 'wood', C.deadwood, { r: [lean * 0.5, rand(x + 2, z) * 90, lean] });
  const n = 1 + Math.floor(rand(x + 1, z + 1) * 3);
  for (let k = 0; k < n; k++) {
    const by = y + h * (0.5 + 0.4 * rand(x + k, z - k));
    const len = 1.0 + rand(x - k, z + k) * 1.6;
    const yaw = rand(x * 2 + k, z) * 360;
    const a = (yaw * Math.PI) / 180;
    box([x + Math.sin(a) * len * 0.4, by + len * 0.3, z + Math.cos(a) * len * 0.4], [0.16, len, 0.16], 'wood', C.deadwood, {
      noCollide: true,
      r: [Math.cos(a) * 50, 0, -Math.sin(a) * 50],
    });
  }
}
/** Fallen log (Kenney) with a collider. Lies along X when yaw = 90. */
function log(x: number, z: number, yaw: number, y = 0) {
  box([x, y + 0.3, z], [0.6, 0.6, 3.0], 'wood', C.deadwood, { hidden: true, r: [0, yaw, 0] });
  prop('survival/tree-log', x, y + 0.33, z, yaw, 3);
}
/** Ammo boxes (Kenney) on a collider. */
function ammo(x: number, z: number, y: number, yaw = 0) {
  ext(x - 0.4, x + 0.4, y, y + 0.5, z - 0.4, z + 0.4, 'wood', C.plank, { hidden: true });
  prop('survival/box-large', x, y, z, yaw, 2);
}
/** Wire entanglement along a straight line; with a waist-high collider you have to jump. */
function wire(ax: number, az: number, bx: number, bz: number, h = 1.0, fence = false) {
  wires.push({ a: [ax, az], b: [bx, bz], h, fence });
  const t = fence ? 0.3 : 0.7;
  if (ax === bx) ext(ax - t / 2, ax + t / 2, 0, fence ? 8 : h, Math.min(az, bz), Math.max(az, bz), 'flat', C.deadwood, { hidden: true, wire: !fence });
  else ext(Math.min(ax, bx), Math.max(ax, bx), 0, fence ? 8 : h, az - t / 2, az + t / 2, 'flat', C.deadwood, { hidden: true, wire: !fence });
}
/** Lantern (Kenney) with its light. Very dim on this map. */
function lantern(x: number, y: number, z: number, intensity = 1.4, range = 5) {
  prop('lamps/lantern-candle', x, y, z, rand(x, z) * 360, 1.6);
  lights.push({ p: [x, y + 0.32, z], color: 0xffa04a, intensity, range });
}

/**
 * Trench bridges (owner, 2026-12-13: with crossings only at the trench ends, zombies funnel and are easy to cheese):
 * duckboard bridges of four planks on cross battens, top 0.1 m above the ground, one walkable collider. 2 m of head room
 * underneath, so the trench below stays walkable. Bots and zombies find them on their own (the nav grid is built from
 * the colliders).
 */
const FRONT_BRIDGES = [-15, -4.5, 4, 15]; // mid-bay, away from the exits, the tunnel landing, the traverses and the saps
const BRIDGE_W = 1.2;
/** A bridge running along Z (across a trench that runs along X). */
function bridgeZ(cx: number, z0: number, z1: number) {
  const w = BRIDGE_W, n = 4, pw = w / n;
  for (let i = 0; i < n; i++) {
    const x0 = cx - w / 2 + i * pw;
    ext(x0 + 0.015, x0 + pw - 0.015, 0.02 + (i % 2) * 0.012, 0.1, z0 + (i === 1 ? 0.12 : 0), z1 - (i === 2 ? 0.1 : 0), 'wood', i % 2 ? C.plank : C.plankDark, { noCollide: true, buried: 0 });
  }
  for (const z of [z0 + 0.25, (z0 + z1) / 2, z1 - 0.25]) ext(cx - w / 2 - 0.08, cx + w / 2 + 0.08, -0.12, 0.02, z - 0.07, z + 0.07, 'wood', C.plankDark, { noCollide: true, buried: 0 });
  ext(cx - w / 2, cx + w / 2, 0, 0.1, z0, z1, 'wood', C.plank, { hidden: true });
}
/** A bridge running along X (across a trench that runs along Z: the saps). */
function bridgeX(x0: number, x1: number, cz: number) {
  const w = BRIDGE_W, n = 4, pw = w / n;
  for (let i = 0; i < n; i++) {
    const z0 = cz - w / 2 + i * pw;
    ext(x0 + (i === 1 ? 0.12 : 0), x1 - (i === 2 ? 0.1 : 0), 0.02 + (i % 2) * 0.012, 0.1, z0 + 0.015, z0 + pw - 0.015, 'wood', i % 2 ? C.plank : C.plankDark, { noCollide: true, buried: 0 });
  }
  for (const x of [x0 + 0.25, (x0 + x1) / 2, x1 - 0.25]) ext(x - 0.07, x + 0.07, -0.12, 0.02, cz - w / 2 - 0.08, cz + w / 2 + 0.08, 'wood', C.plankDark, { noCollide: true, buried: 0 });
  ext(x0, x1, 0, 0.1, cz - w / 2, cz + w / 2, 'wood', C.plank, { hidden: true });
}

mirrored(() => {
  // ── Trench bridges
  for (const x of [-7, 7]) bridgeZ(x, -41.6, -35.4); // over the spawn trench
  for (const x of FRONT_BRIDGES) {
    const fr = fireRow(x);
    bridgeZ(x, fr - LINE_W - 0.6, fr + 1.8); // over the bay and its fire step, past the parapet
  }
  bridgeX(-28.6, -25.4, -21); // over the saps
  bridgeX(25.4, 28.6, -21);

  // ── Spawn trench
  // Duckboards down the middle of the front line's bays (stopping short of the comm mouths and the saps)
  for (let x = -29.5; x < 30; x += 1) {
    if ([-28, 26].some((s) => x > s - 0.5 && x < s + 2.5)) continue; // the saps
    prop('survival/floor-old', x, FLOOR, fireRow(x) - LINE_W / 2, rand(x, 3) < 0.5 ? 0 : 90, 2);
  }
  // Duckboards down the middle of the spawn trench and the communication trenches
  for (let x = -15.5; x < 16; x += 1) prop('survival/floor-old', x, FLOOR, -38.5, rand(x, 1) < 0.5 ? 0 : 90, 2);
  for (let z = -35.5; z < -26; z += 1) for (const x of COMMS) prop('survival/floor-old', x + 1, FLOOR, z, 0, 2);
  // Dugout fronts (no cloth team mark: owner, round 8, it blocked the view in; no timber lintel hanging across the top
  // of the doorway either: owner, 2026-12-18)
  for (const [x0, x1] of [[-4, 4], [-14, -10], [10, 14]] as const) {
    sandbags(x0 + 0.1, x1 - 0.1, -42.9, -41.1, 0.35, 0.4); // sandbags on the dugout roofs (on the roof, not over its edge)
  }
  // Command dugout: map table, crates, the one lantern
  ext(-1.2, 1.2, FLOOR, FLOOR + 0.8, -42.8, -42.0, 'wood', C.plank);
  lantern(0.6, FLOOR + 0.8, -42.4);
  prop('survival/chest', -0.6, FLOOR + 0.8, -42.4, 0, 2);
  ammo(-1.83, -42.35, FLOOR); // (by the table: the finale's generator stands at the west end, Zombies)
  ammo(3.2, -42.3, FLOOR, 90);
  prop('survival/bedroll', -12, FLOOR, -42, 90, 2.4);
  prop('survival/bedroll', 12, FLOOR, -42, 90, 2.4);
  prop('survival/campfire-pit', 12.8, FLOOR, -40.2, 0, 3);
  ammo(-15.3, -37, FLOOR);
  prop('graveyard/shovel-dirt', 15, FLOOR, -40.4, 30, 1.6);
  // Parados (sandbags on the rear lip of the spawn trench)
  sandbags(-16, 16, -43.8, -43.2, 0.4);

  // ── Front line: parapet along the enemy side, broken at the exits
  for (let k = 0; k < 10; k++) {
    const x0 = -30 + 6 * k;
    const fr = fireRow(x0);
    // Gaps: the exits, the tunnel landing, and the traverse ends (where the next bay's trench is)
    // (also a gap at each far corner, where Zombies has its barricades: x −24.4 and 25)
    const gaps = [[-28, -23.1], [23.8, 28], ...EXITS.map((e) => [e, e + 2]), ...FRONT_BRIDGES.map((b) => [b - BRIDGE_W / 2 - 0.1, b + BRIDGE_W / 2 + 0.1]), [-2, 2]].sort((p, q) => p[0]! - q[0]!);
    let a = x0;
    for (const [g0, g1] of gaps as [number, number][]) {
      if (g1 <= a || g0 >= x0 + 6) continue;
      if (g0 - a >= 0.5) sandbags(a, g0, fr + 1, fr + 1.6); // (no slivers)
      a = Math.max(a, g1);
    }
    if (x0 + 6 - a >= 0.5) sandbags(a, x0 + 6, fr + 1, fr + 1.6);
  }
  // Sandbags around the tunnel stairs so you can't fall in from the side
  sandbags(-1.6, -1, -23, -19.5, 0.6);
  sandbags(1, 1.6, -23, -19.5, 0.6);
  // MG nests: thicker parapet
  for (const nx0 of [-30, 24]) sandbags(nx0, nx0 + 6, -10, -9.3, 0.45);
  ammo(-29.3, -12.3, FLOOR);
  ammo(29.3, -12.3, FLOOR, 90);
  // Kit lying about in the trenches
  // (a shovel stuck in its pile of dirt: the loose tools stood up on end, owner 2026-12-16)
  prop('graveyard/shovel-dirt', -18.4, FLOOR, fireRow(-18.4) - LINE_W + 0.5, 80, 1.6);
  ammo(-6.6, -26.5, FLOOR, 90);
  ammo(18.6, fireRow(18.6) - LINE_W + 0.45, FLOOR); // against the back wall (in the bay it made a step to shoot from)

  // ── No-man's-land: wire belts (gaps at the exits, so each exit has a way through)
  // (Broken over the saps, owner 2026-12-16: on top of the wire the dead could drop into the sap.)
  wire(-33, -19, -28.4, -19);
  wire(-25.6, -19, -24, -19);
  wire(-19, -19, -11, -19);
  wire(-6, -19, 5, -19);
  wire(11, -19, 19, -19);
  wire(24, -19, 25.6, -19);
  wire(28.4, -19, 33, -19);
  wire(-13, -7, -6, -7);
  wire(7, -8, 13, -8);
  // Dead trees and stumps
  for (const [x, z, h] of [[-30, -21, 9], [-17, -22, 7], [-4, -16, 8.5], [7.5, -17, 6], [17, -14, 10], [30, -21, 8], [-17.5, -17.5, 7.5], [-9, -9, 6.5]] as const)
    deadTree(x, z, h);
  for (const [x, z] of [[-30.5, -16], [-2, -11], [11, -21], [20, -20], [-15, -14]] as const) {
    ext(x - 0.25, x + 0.25, 0, 0.8, z - 0.25, z + 0.25, 'wood', C.deadwood, { hidden: true });
    prop(rand(x, z) < 0.5 ? 'graveyard/trunk-long' : 'graveyard/trunk', x, 0, z, rand(z, x) * 360, 1.8);
  }
  log(-4.5, -21.5, 80);
  log(15, -6.5, 20);
  prop('graveyard/rocks', -12, 0, -21, 40, 1.6);
  prop('graveyard/debris', 2.5, 0, -14, 0, 2.2);
  prop('graveyard/debris-wood', -20, 0, -16, 60, 2.2);
  prop('survival/rock-b', 10, 0, -4, 20, 2);

  // ── West: farmhouse ruin (x −26…−17, z −5…5, authored north half; doors on the long walls)
  const fh = { x0: -26, x1: -17, z0: -5 };
  ext(fh.x0, fh.x1, 0, 0.12, fh.z0, 0, 'stone', C.stone); // floor slab
  // North wall, broken: door + a collapsed stretch
  ext(fh.x0, -23, 0, 3.0, fh.z0, fh.z0 + 0.5, 'brick', C.brick);
  ext(-21.5, -20, 0, 1.3, fh.z0, fh.z0 + 0.5, 'brick', C.brick);
  ext(-20, fh.x1, 0, 2.2, fh.z0, fh.z0 + 0.5, 'brick', C.brick);
  // West + east gable walls (half each), with windows
  ext(fh.x0, fh.x0 + 0.5, 0, 3.6, fh.z0 + 0.5, -2.2, 'brick', C.brick);
  ext(fh.x0, fh.x0 + 0.5, 0, 1.0, -2.2, -0.9, 'brick', C.brick);
  ext(fh.x0, fh.x0 + 0.5, 2.0, 3.6, -2.2, -0.9, 'brick', C.brick);
  ext(fh.x0, fh.x0 + 0.5, 0, 3.6, -0.9, 0, 'brick', C.brick);
  ext(fh.x1 - 0.5, fh.x1, 0, 2.6, fh.z0 + 0.5, -1.2, 'brick', C.brick);
  // Interior: chimney stack, fallen roof beam, rubble
  ext(-24.6, -23.4, 0, 5.2, -1.2, 0, 'brick', C.brick);
  box([-19.6, 0.9, -2.4], [0.3, 0.3, 4.2], 'wood', C.deadwood, { noCollide: true, r: [22, 30, 0] });
  prop('graveyard/debris', -22, 0.12, -3.6, 10, 2.5);
  prop('graveyard/rocks-tall', -18.2, 0.12, -3.4, 70, 1.4);
  ext(-18.9, -17.5, 0.12, 0.7, -3.9, -2.9, 'stone', C.stone, { hidden: true });
  prop('graveyard/fence-damaged', -28.5, 0, -6.5, 90, 2.4);
  prop('graveyard/fence-damaged', -28.5, 0, -9, 80, 2.4);

  // ── East: the grove — dead trees close together, fallen logs to fight across
  for (const [x, z, h] of [[17, -5, 11], [20, -9, 9], [23, -4, 12], [26, -8, 10], [29, -3, 9], [21, -1.5, 8], [19, -18.5, 7], [18.5, -12, 8.5], [31.5, -18, 11]] as const)
    deadTree(x, z, h);
  log(24, -6.5, 95);
  log(28, -1.5, 15);
  prop('graveyard/trunk', 20.5, 0, -6.6, 0, 2);
  prop('survival/rock-c', 29, 0, -8, 45, 2.2);

  // ── Tunnel: timber frames every 3 m (posts + lintel)
  for (const z of [-18, -12, -9]) {
    ext(-1, -0.86, TUNNEL, ROOF, z - 0.1, z + 0.1, 'wood', C.plank);
    ext(0.86, 1, TUNNEL, ROOF, z - 0.1, z + 0.1, 'wood', C.plank);
    ext(-1, 1, ROOF - 0.18, ROOF, z - 0.1, z + 0.1, 'wood', C.plank, { noCollide: true });
  }
  for (const x of [-19, -15, -11, -7, -3, 3, 7, 11, 15, 19]) {
    ext(x - 0.1, x + 0.1, TUNNEL, ROOF, CROSS_Z, CROSS_Z + 0.14, 'wood', C.plank);
    ext(x - 0.1, x + 0.1, TUNNEL, ROOF, CROSS_Z + 1.86, CROSS_Z + 2, 'wood', C.plank);
    ext(x - 0.1, x + 0.1, ROOF - 0.18, ROOF, CROSS_Z, CROSS_Z + 2, 'wood', C.plank, { noCollide: true });
  }
  // The side room by the bunker door: one ammo box in its far corner (Zombies puts the generator in the rest of it).
  ammo(3.3, -10.45, TUNNEL);
  // Sandbags round the cross tunnel's stairwells
  for (const x0 of [-26, 22]) {
    sandbags(x0, x0 + 4, CROSS_Z - 0.6, CROSS_Z, 0.5);
    sandbags(x0, x0 + 4, CROSS_Z + 2, CROSS_Z + 2.6, 0.5);
  }
  // Covered communication trenches: timber frames inside, sandbags on the roof ends
  for (const x of COMMS) {
    for (let z = -34; z <= -29; z += 2.5) {
      ext(x, x + 0.14, FLOOR, 0, z - 0.1, z + 0.1, 'wood', C.plank);
      ext(x + 1.86, x + 2, FLOOR, 0, z - 0.1, z + 0.1, 'wood', C.plank);
    }
    // On the ends of the roof (it runs z −35 … −28), not over the open trench.
    sandbags(x + 0.05, x + 1.95, -35, -34.6, 0.35, 0.4);
    sandbags(x + 0.05, x + 1.95, -28.4, -28, 0.35, 0.4);
  }

  // ── Bunker: collapsed slabs + the two lanterns (the only light in the middle of the map)
  ext(-5.6, -4.2, TUNNEL, TUNNEL + 1.0, -5.6, -4.4, 'concrete', C.concreteDark);
  ext(3.6, 5.8, TUNNEL, TUNNEL + 0.9, -5.8, -4.9, 'concrete', C.concreteDark);
  ammo(-5.3, -2.4, TUNNEL, 90);
  lantern(4.7, TUNNEL + 0.9, -5.35, 1.2, 6);
  // (No bedroll here: the medical supplies sit under the Twins, owner 2026-12-18.)

  // ── Boundary: wire fence all the way round (the forest beyond it is scenery)
  wire(-34, -44, 34, -44, 1.5, true);
  wire(-34, -44, -34, 0, 1.5, true);
  wire(34, -44, 34, 0, 1.5, true);
  // Trees just inside the fence so the forest reads as continuous
  for (const [x, z, h] of [[-32.5, -40, 12], [-32, -30, 10], [-32.8, -15, 13], [-32.2, -6, 9], [32.5, -38, 11], [32, -27, 13], [32.8, -18, 9.5], [31.8, -6, 12], [-24, -43, 10], [24, -43.2, 12], [-8, -43.3, 9]] as const)
    deadTree(x, z, h);
});

// Centre line dressing (not mirrored)
deadTree(-11, 0.5, 9);
deadTree(12, -0.5, 7);
wire(-16, 0, -12, 0);

// ───────────────────────────── Spawns ─────────────────────────────
const SPAWN_X = [-12, -8, -4, 0, 4, 8, 12];
const north: SpawnPoint[] = SPAWN_X.map((x) => ({ p: [x, FLOOR + 0.05, -38.5], yaw: 180, team: 1 }));
const south: SpawnPoint[] = SPAWN_X.map((x) => ({ p: [x, FLOOR + 0.05, 38.5], yaw: 0, team: 0 }));

export const MUDLINE_AREAS: { name: string; p: [number, number] }[] = [
  { name: 'North Trench', p: [0, -38.5] },
  { name: 'South Trench', p: [0, 38.5] },
  { name: 'North Line', p: [-10, -25.5] },
  { name: 'South Line', p: [10, 25.5] },
  { name: 'West Sap N', p: [-27, -12] },
  { name: 'West Sap S', p: [-27, 12] },
  { name: 'East Sap N', p: [27, -12] },
  { name: 'East Sap S', p: [27, 12] },
  { name: 'Farmhouse', p: [-21.5, 0] },
  { name: 'Grove', p: [23, 0] },
  { name: 'Bunker', p: [0, 0] },
  { name: 'Tunnel N', p: [0, -11] },
  { name: 'Cross Tunnel N', p: [-12, -15] },
  { name: 'Cross Tunnel S', p: [12, 15] },
  { name: 'Tunnel S', p: [0, 13] },
];

export const MUDLINE: MapDef = {
  name: 'Mudline',
  size: [X1 - X0, Z1 - Z0],
  // Overcast night: no moon, no stars. The horizon matches the fog so the forest fades into nothing.
  sky: { top: 0x040506, horizon: 0x0b0d10, bottom: 0x07080a },
  fog: { color: 0x0b0d10, near: 4, far: 42 },
  sun: { dir: [0.3, 0.9, -0.25], color: 0x7d8aa0, intensity: 0.14 },
  ambient: { sky: 0x2a3240, ground: 0x0b0c0e, intensity: 0.22 },
  look: 'toon',
  lightmap: { file: 'mudline', density: 6 },
  time: 'night',
  lampsOn: true,
  overcast: true,
  propTint: 0x8c8278,
  // Thunderstorm version (its own card): a strike every 10–15 s (owner), rain, fog closing in
  storm: { every: [10, 15], flash: 0.9, color: 0xc9d6ff, drops: 5000, fog: { near: 3, far: 34 } },
  lights,
  wires,
  forest: { margin: 2, depth: 40, spacing: 3.4, height: [8, 16], color: 0x050506, ground: 0x09090a },
  blocks,
  props,
  spawns: [...north, ...south],
  targets: [
    { p: [-9, 0, -14], yaw: 180 },
    { p: [22, 0, -7], yaw: 180 },
    { p: [0, TUNNEL, -10], yaw: 180 },
    { p: [-21, 0.12, -2], yaw: 90 },
  ],
};
