import * as THREE from 'three';

/**
 * Pooled, instanced combat effects — fixed draw-call cost no matter how much you shoot:
 *  - tracers: 1 InstancedMesh of chunky square "bullet blocks" that fly muzzle → hit point
 *    (purely visual — damage is still instant hitscan, so aim feel is unchanged)
 *  - bullet holes: 1 InstancedMesh ring buffer (oldest gets reused)
 *  - impact puffs: 1 InstancedMesh of small cubes (blocky particles)
 */
const MAX_TRACERS = 32;
/** Visual bullet speed (m/s). Slow enough to see, fast enough to feel snappy. */
const TRACER_SPEED = 420;
/** Bullet block length and square thickness (m). */
const TRACER_LEN = 3.2;
const TRACER_THICK = 0.055;
const MAX_DECALS = 128;
const MAX_PUFFS = 96;

interface Tracer { start: THREE.Vector3; dir: THREE.Vector3; dist: number; travelled: number; faint: boolean }
/** Tracer colours: normal, and suppressed (owner: very slightly fainter, ~15% dimmer and thinner). */
const TRACER_COLOR = new THREE.Color(0xffc93c);
const TRACER_FAINT_COLOR = new THREE.Color(0xffc93c).multiplyScalar(0.85);
const FAINT_THICK = 0.85;
interface Puff { pos: THREE.Vector3; vel: THREE.Vector3; life: number; size: number }
interface Gib { pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; life: number; size: number; floor: number }
const MAX_GIBS = 480; // a whole team bursting at the end of a match (finale) without recycling live cubes
const GIB_LIFE = 1.8;
/** Grenade blast: glowing cubes (white-yellow → orange → smoke grey), pooled like everything else. */
interface Blast { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; rx: number; ry: number; pal: number }
const MAX_BLAST = 96;
const BLAST_HOT = new THREE.Color(0xfff1b0);
const BLAST_FIRE = new THREE.Color(0xff8a1e);
const BLAST_SMOKE = new THREE.Color(0x4a4744);
/** Blast colour ramps [hot, mid, end]: frag fireball, smoke / steam puff, molotov flare. */
const PALETTES: [THREE.Color, THREE.Color, THREE.Color][] = [
  [BLAST_HOT, BLAST_FIRE, BLAST_SMOKE],
  [new THREE.Color(0xf4f6f7), new THREE.Color(0xd9dcde), new THREE.Color(0xaeb3b6)],
  [new THREE.Color(0xfff3a0), new THREE.Color(0xff7a1a), new THREE.Color(0x5a2a18)],
  [new THREE.Color(0xffffff), new THREE.Color(0xfffbe0), new THREE.Color(0xdcdcdc)],
];

export class Effects {
  readonly group = new THREE.Group();
  private tracers: THREE.InstancedMesh;
  private tracerData: Tracer[] = [];
  private decals: THREE.InstancedMesh;
  private decalIdx = 0;
  private puffs: THREE.InstancedMesh;
  private puffData: Puff[] = [];
  private gibs: THREE.InstancedMesh;
  private gibData: Gib[] = [];
  private gibCursor = 0;
  private blast: THREE.InstancedMesh;
  private blastData: Blast[] = [];
  private blastCursor = 0;
  private col = new THREE.Color();
  private e = new THREE.Euler();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private up = new THREE.Vector3(0, 0, 1);
  private back = new THREE.Vector3(0, 0, -1);

  constructor() {
    this.tracers = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5), // spans local +Z from the bullet head
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), // colour per instance (normal / suppressed)
      MAX_TRACERS,
    );
    const holeTex = makeHoleTexture();
    this.decals = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.11, 0.11),
      new THREE.MeshBasicMaterial({ map: holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
      MAX_DECALS,
    );
    this.puffs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xd8d2c4 }), MAX_PUFFS);
    // Death "cube burst" in the player's colour (per-instance colours, one draw call).
    this.gibs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_GIBS);
    this.gibs.castShadow = true;
    this.gibs.setColorAt(0, new THREE.Color(0xffffff));
    // Per-instance tracer colours exist from the start, so the first tracer doesn't recompile the shader.
    for (let i = 0; i < MAX_TRACERS; i++) this.tracers.setColorAt(i, TRACER_COLOR);
    // Unlit, so the fireball glows at night too (colour per instance, one draw call).
    this.blast = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), MAX_BLAST);
    for (let i = 0; i < MAX_BLAST; i++) this.blast.setColorAt(i, BLAST_HOT);
    for (const im of [this.tracers, this.decals, this.puffs, this.gibs, this.blast]) {
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < im.count; i++) im.setMatrixAt(i, this.zero);
      this.group.add(im);
    }
  }

  /** A bullet tracer from the muzzle to the hit point; `faint` for suppressed shots. */
  tracer(start: THREE.Vector3, end: THREE.Vector3, faint = false) {
    if (this.tracerData.length >= MAX_TRACERS) this.tracerData.shift();
    const dir = new THREE.Vector3().subVectors(end, start);
    const dist = dir.length();
    if (dist < 0.05) return;
    dir.divideScalar(dist);
    this.tracerData.push({ start: start.clone(), dir, dist, travelled: 0, faint });
  }

  /**
   * Bullet impact: puffs, plus a bullet hole stuck to the surface. `hole` = false for hits on players and dummies:
   * they move (and die), so a hole would be left floating in the air.
   */
  impact(point: THREE.Vector3, normal: THREE.Vector3, color = 0xd8d2c4, hole = true) {
    if (hole) this.bulletHole(point, normal);
    // Puffs
    for (let i = 0; i < 5; i++) {
      if (this.puffData.length >= MAX_PUFFS) this.puffData.shift();
      const vel = normal.clone().multiplyScalar(1.5 + Math.random() * 2).add(new THREE.Vector3((Math.random() - 0.5) * 2.5, Math.random() * 2, (Math.random() - 0.5) * 2.5));
      this.puffData.push({ pos: point.clone().addScaledVector(normal, 0.05), vel, life: 0.35 + Math.random() * 0.2, size: 0.04 + Math.random() * 0.04 });
    }
    (this.puffs.material as THREE.MeshLambertMaterial).color.setHex(color);
  }

  private bulletHole(point: THREE.Vector3, normal: THREE.Vector3) {
    this.q.setFromUnitVectors(this.up, normal);
    this.v.copy(point).addScaledVector(normal, 0.003);
    const sc = 0.8 + Math.random() * 0.5;
    this.s.set(sc, sc, sc);
    this.m.compose(this.v, this.q, this.s);
    this.decals.setMatrixAt(this.decalIdx, this.m);
    this.decalIdx = (this.decalIdx + 1) % MAX_DECALS;
    this.decals.instanceMatrix.needsUpdate = true;
  }

  /**
   * A player bursts into cubes: one colour (plus a few skin/dark cubes), or a skin palette
   * ([head, body, armR, armL, legR, legL] averages, see skinPalette) weighted by how much of the body each part is.
   */
  /** Death burst in the player's skin colours. `power` > 1 = more cubes, flung harder (end-of-match finale). */
  cubeBurst(at: THREE.Vector3, color: number | readonly number[], power = 1) {
    const c = new THREE.Color();
    const n = Math.round(46 * power), v = 0.6 + 0.4 * power;
    for (let i = 0; i < n; i++) {
      const slot = this.gibCursor;
      this.gibCursor = (this.gibCursor + 1) % MAX_GIBS;
      const h = Math.random() * 1.7;
      const gib: Gib = {
        pos: new THREE.Vector3(at.x + (Math.random() - 0.5) * 0.5, at.y + h, at.z + (Math.random() - 0.5) * 0.5),
        vel: new THREE.Vector3((Math.random() - 0.5) * 6 * v, (2 + Math.random() * 5) * v, (Math.random() - 0.5) * 6 * v),
        rot: new THREE.Euler(Math.random() * 3, Math.random() * 3, 0),
        spin: new THREE.Vector3((Math.random() - 0.5) * 12 * v, (Math.random() - 0.5) * 12 * v, 0),
        life: GIB_LIFE * (0.75 + Math.random() * 0.35) * (power > 1 ? 1.4 : 1),
        size: (0.09 + Math.random() * 0.12) * (power > 1 ? 1.15 : 1),
        floor: at.y,
      };
      this.gibData[slot] = gib;
      const r = Math.random();
      if (typeof color === 'number') c.setHex(r < 0.7 ? color : r < 0.85 ? 0xf1c27d : 0x2f3542);
      else c.setHex(color[r < 0.15 ? 0 : r < 0.45 ? 1 : r < 0.55 ? 2 : r < 0.65 ? 3 : r < 0.82 ? 4 : 5] ?? 0xcccccc);
      this.gibs.setColorAt(slot, c);
    }
    if (this.gibs.instanceColor) this.gibs.instanceColor.needsUpdate = true;
  }

  /** Frag explosion: a fast fireball of glowing cubes that cools to smoke, plus dark debris cubes. */
  explosion(at: THREE.Vector3) {
    this.blastCubes(at, 34, 2.5, 6, 0.35, 0.45, 0.55, 0);
    this.cubeBurst(at, [0x2f3136, 0x4a4744, 0x5b4636, 0x2f3136, 0x6b6660, 0x3a3a3a]);
  }

  /** Smaller bursts: a smoke canister popping, a molotov bottle breaking into flame, steam from a fire put out. */
  /** A small wisp of steam rising (a hot machine-gun jacket). */
  wisp(at: THREE.Vector3) {
    this.blastCubes(at, 2, 0.1, 0.25, 0.05, 0.06, 0.7, 1);
  }

  burst(at: THREE.Vector3, kind: 'smoke' | 'molotov' | 'steam' | 'flash') {
    if (kind === 'flash') this.blastCubes(at, 20, 3, 6, 0.3, 0.35, 0.12, 3);
    else if (kind === 'smoke') this.blastCubes(at, 16, 1, 2.5, 0.3, 0.3, 0.6, 1);
    else if (kind === 'steam') this.blastCubes(at, 14, 0.5, 1.5, 0.25, 0.35, 0.9, 1);
    else {
      this.blastCubes(at, 22, 1.5, 4, 0.25, 0.35, 0.5, 2);
      for (let i = 0; i < 10; i++) this.impact(at, this.v.set(Math.random() - 0.5, 1, Math.random() - 0.5).normalize(), 0x9fd0a8, false); // glass
    }
  }

  private blastCubes(at: THREE.Vector3, n: number, spMin: number, spAdd: number, sizeMin: number, sizeAdd: number, lifeMin: number, pal: number) {
    for (let i = 0; i < n; i++) {
      const slot = this.blastCursor;
      this.blastCursor = (this.blastCursor + 1) % MAX_BLAST;
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const sp = spMin + Math.random() * spAdd;
      this.blastData[slot] = {
        x: at.x, y: at.y + 0.2, z: at.z,
        vx: Math.cos(a) * r * sp, vy: Math.abs(u) * sp * 0.8 + 1, vz: Math.sin(a) * r * sp,
        age: 0, life: lifeMin + Math.random() * 0.6, size: sizeMin + Math.random() * sizeAdd, rx: Math.random() * 3, ry: Math.random() * 3, pal,
      };
    }
  }

  update(dt: number) {
    // Blast cubes: fly out with heavy drag, swell then shrink, colour hot → fire → smoke.
    for (let i = 0; i < MAX_BLAST; i++) {
      const b = this.blastData[i];
      if (!b || b.age >= b.life) {
        this.blast.setMatrixAt(i, this.zero);
        continue;
      }
      b.age += dt;
      const k = Math.min(1, b.age / b.life);
      const drag = Math.max(0, 1 - dt * 5);
      b.vx *= drag; b.vy = b.vy * drag + dt * 1.5; b.vz *= drag;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const sz = b.size * (k < 0.15 ? 0.4 + k * 4 : 1 - (k - 0.15) * 0.9);
      this.s.set(sz, sz, sz);
      this.e.set(b.rx + k * 2, b.ry + k * 1.5, 0);
      this.q.setFromEuler(this.e);
      this.v.set(b.x, b.y, b.z);
      this.m.compose(this.v, this.q, this.s);
      this.blast.setMatrixAt(i, this.m);
      const pal = PALETTES[b.pal] ?? PALETTES[0]!;
      if (k < 0.25) this.col.copy(pal[0]).lerp(pal[1], k / 0.25);
      else this.col.copy(pal[1]).lerp(pal[2], Math.min(1, (k - 0.25) / 0.45));
      this.blast.setColorAt(i, this.col);
    }
    this.blast.instanceMatrix.needsUpdate = true;
    if (this.blast.instanceColor) this.blast.instanceColor.needsUpdate = true;

    // Gibs: gravity, bounce on the floor they spawned on, spin, shrink out.
    for (let i = 0; i < MAX_GIBS; i++) {
      const g = this.gibData[i];
      if (!g || g.life <= 0) {
        if (g) this.gibData[i] = undefined as unknown as Gib;
        this.gibs.setMatrixAt(i, this.zero);
        continue;
      }
      g.life -= dt;
      g.vel.y -= 14 * dt;
      g.pos.addScaledVector(g.vel, dt);
      const half = g.size / 2;
      if (g.pos.y < g.floor + half) {
        g.pos.y = g.floor + half;
        g.vel.y = Math.abs(g.vel.y) * 0.35;
        g.vel.x *= 0.7;
        g.vel.z *= 0.7;
        g.spin.multiplyScalar(0.6);
      }
      g.rot.x += g.spin.x * dt;
      g.rot.y += g.spin.y * dt;
      const sz = g.size * Math.min(1, g.life / 0.4);
      this.s.set(sz, sz, sz);
      this.q.setFromEuler(g.rot);
      this.m.compose(g.pos, this.q, this.s);
      this.gibs.setMatrixAt(i, this.m);
    }
    this.gibs.instanceMatrix.needsUpdate = true;

    // Tracers
    // Tracers: advance the head; the block's tail is clipped at the muzzle and it
    // disappears once the whole block has reached the hit point.
    for (const t of this.tracerData) t.travelled += TRACER_SPEED * dt;
    this.tracerData = this.tracerData.filter((t) => t.travelled - TRACER_LEN < t.dist);
    for (let i = 0; i < MAX_TRACERS; i++) {
      const t = this.tracerData[i];
      if (!t) {
        this.tracers.setMatrixAt(i, this.zero);
        continue;
      }
      const head = Math.min(t.travelled, t.dist);
      const tail = Math.max(0, t.travelled - TRACER_LEN);
      const len = head - tail;
      if (len <= 0.01) {
        this.tracers.setMatrixAt(i, this.zero);
        continue;
      }
      this.v.copy(t.start).addScaledVector(t.dir, head);
      // Map local -Z onto the travel direction, so the box (local +Z) trails behind the head.
      this.q.setFromUnitVectors(this.back, t.dir);
      const thick = t.faint ? TRACER_THICK * FAINT_THICK : TRACER_THICK;
      this.s.set(thick, thick, len);
      this.m.compose(this.v, this.q, this.s);
      this.tracers.setMatrixAt(i, this.m);
      this.tracers.setColorAt(i, t.faint ? TRACER_FAINT_COLOR : TRACER_COLOR);
    }
    this.tracers.instanceMatrix.needsUpdate = true;
    if (this.tracers.instanceColor) this.tracers.instanceColor.needsUpdate = true;

    // Puffs
    this.puffData = this.puffData.filter((p) => (p.life -= dt) > 0);
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = this.puffData[i];
      if (!p) {
        this.puffs.setMatrixAt(i, this.zero);
        continue;
      }
      p.vel.y -= 9 * dt;
      p.vel.multiplyScalar(1 - dt * 3);
      p.pos.addScaledVector(p.vel, dt);
      const sz = p.size * Math.min(1, p.life * 4);
      this.s.set(sz, sz, sz);
      this.q.identity();
      this.m.compose(p.pos, this.q, this.s);
      this.puffs.setMatrixAt(i, this.m);
    }
    this.puffs.instanceMatrix.needsUpdate = true;
  }
}

function makeHoleTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d')!;
  // Blocky bullet hole: dark square core with a lighter chipped ring.
  ctx.fillStyle = 'rgba(40,36,32,0.55)';
  ctx.fillRect(3, 3, 10, 10);
  ctx.fillStyle = 'rgba(15,12,10,0.95)';
  ctx.fillRect(5, 5, 6, 6);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
