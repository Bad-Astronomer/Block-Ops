import * as THREE from 'three';
import { patchFlashlights } from './Flashlights.ts';
import RAPIER from '@dimforge/rapier3d-compat';
import { FIRE_SPREAD, FIRE_START, PLAYER_MOVE_FILTER, SMOKE_GROW, type GrenadeArea } from '@blockops/shared';

/**
 * Smoke clouds and molotov fires (grenade areas), instanced meshes shared by all of them:
 *  - smoke (owner pass 2026-12-13): upright voxel puffs (no tumbling), a solid core that really hides what's behind it
 *    plus a half-see-through outer shell for soft edges, lighter on top. It billows out, then slowly **settles** (sinks
 *    and spreads along the ground), and **clears around you when you're inside it** (your screen only: cubes near you
 *    fade out, then refill; everyone else sees the full cloud).
 *  - fire: small unlit flame cubes licking up from the floor (yellow → orange → red as they rise and shrink), each
 *    placed on the actual ground under it (stairs, kerbs)
 * Per-cube randomness is fixed per area (seeded by its id), so a cloud looks the same frame to frame.
 */
const SMOKE_CUBES = 100;
const MAX_SMOKES = 6;
const FLAMES = 140;
const MAX_FIRES = 5;
/** Settling over the cloud's life: the top sinks by this share of the height, the sides spread by this share. */
const SETTLE_SINK = 0.3;
const SETTLE_SPREAD = 0.14;
/** Cubes this close (m, horizontal) to a body inside the cloud fade out; how fast they fade / refill (1/s). */
const CLEAR_RADIUS = 1.25;
const CLEAR_RATE = 5;
const REFILL_RATE = 1.6;
/**
 * Bullets carve the smoke (owner, visual only: name tags / line of sight are unchanged). A big cube a tracer passes
 * through splits once into 8 half cubes and only the halves on the bullet's line vanish (owner: don't delete whole big
 * cubes); they stay gone CARVE_HOLD s, regrow, and once all 8 are back the cube merges into one again. At most
 * SPLIT_POOL split cubes per cloud at a time; past that a hit cube just vanishes whole if the line goes near its middle.
 */
const CARVE_HOLD = 0.5;
const SPLIT_POOL = 24;
/**
 * Owner: splitting alone is hard to see through, removing whole cubes too clear. The closer the bullet passes to a whole
 * cube's centre, the likelier it removes the cube entirely: certain within WHOLE_SURE x its size, falling to never at
 * WHOLE_NEVER x its size (there it splits; grazes always split).
 */
const WHOLE_SURE = 0.2;
const WHOLE_NEVER = 0.7;
/**
 * A frag blows the smoke away (owner, CS2-style, visual only): cubes within BLAST_RADIUS m of the explosion vanish and
 * stay gone longer the closer they were, so the hole refills from its edges inward (BLAST_HOLD_EDGE .. BLAST_HOLD_CENTRE s).
 */
const BLAST_RADIUS = 3.5;
const BLAST_HOLD_EDGE = 2.0;
const BLAST_HOLD_CENTRE = 2.6;
/** Blown-away cubes regrow slower than bullet holes (owner): seconds from gone to full size. */
const BLAST_REGROW = 1.5;
const CHILDREN = SPLIT_POOL * 8;
/** A bullet removes an already split cube when it passes within this share of the cube's reach (owner: 90%). */
const SPLIT_HIT = 0.9;
/** Child offsets (x 1/4 of the parent's size): the 8 octants. */
const OCT = [-1, -1, -1, 1, -1, -1, -1, 1, -1, 1, 1, -1, -1, -1, 1, 1, -1, 1, -1, 1, 1, 1, 1, 1];
const SMOKE_TOP = new THREE.Color(0xffffff);
const SMOKE_BOTTOM = new THREE.Color(0xd9dee2);
const FLAME_HOT = new THREE.Color(0xfff0a0);
const FLAME_MID = new THREE.Color(0xff9a1f);
const FLAME_END = new THREE.Color(0xc8321a);

interface SmokeCube { ox: number; oy: number; oz: number; size: number; yaw: number; phase: number; fadeAt: number; rim: boolean; color: THREE.Color }
interface Flame { x: number; y: number; z: number; size: number; life: number; phase: number; /** distance from the middle as a share of the radius (spread order) */ at: number; ok: boolean }
interface Vis {
  kind: 'smoke' | 'fire';
  slot: number;
  cubes?: SmokeCube[];
  /** Per cube: 1 = full, → 0 while a body is close (smoke clearing around players); below 0 = carved by a bullet. */
  clear?: Float32Array;
  /** Per cube: how fast it regrows (1/s): REFILL_RATE, or slower after a frag blew it away. */
  rate?: Float32Array;
  /** Per cube: its centre, size and yaw this frame (stride 5), for bullet carving. */
  pos?: Float32Array;
  /** Per cube: index into the split pool (-1 = whole); per pool entry: which cube owns it (-1 = free). */
  split?: Int16Array;
  owner?: Int16Array;
  /** Per child (pool entry x 8): 1 = there, below 0 = carved (regrows like clear). */
  childClear?: Float32Array;
  flames?: Flame[];
  seen: boolean;
  lastAge: number;
  duration: number;
  x: number; y: number; z: number;
}

/** Small deterministic RNG (mulberry32) so a cloud is the same every frame. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * How lit smoke is where it hangs (owner): set by Game. Bright grey on a bright day map; dark on a night map; lit up
 * near lamps, muzzle flashes, fires and lightning. Called once per cloud per frame (cheap: a handful of clouds).
 */
export const smokeLighting = {
  at: (_x: number, _y: number, _z: number, out: THREE.Color): THREE.Color => out.setRGB(1, 1, 1),
};

/** Smoke materials: the self-lit glow is scaled per instance by its cloud's light (`aSmokeLit`). */
function litSmoke(mat: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec3 aSmokeLit;\nvarying vec3 vSmokeLit;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSmokeLit = aSmokeLit;');
    shader.fragmentShader = 'varying vec3 vSmokeLit;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vSmokeLit;');
  };
  mat.customProgramCacheKey = () => 'lit-smoke' + (mat.transparent ? '-rim' : '');
  // Flashlight beams and muzzle flashes light the smoke too (same shader term as the map)
  patchFlashlights(mat);
  return mat;
}

export class AreaFx {
  readonly group = new THREE.Group();
  /** Smoke: solid core + see-through shell (each cube lives in one of them; its slot in the other stays empty). */
  private core: THREE.InstancedMesh;
  private rim: THREE.InstancedMesh;
  /** Half cubes of split (bullet-hit) cubes, core and shell like their parents. */
  private childCore: THREE.InstancedMesh;
  private childRim: THREE.InstancedMesh;
  private fire: THREE.InstancedMesh;
  private vis = new Map<number, Vis>();
  private smokeSlots: boolean[] = new Array(MAX_SMOKES).fill(false);
  private fireSlots: boolean[] = new Array(MAX_FIRES).fill(false);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private clock = 0;
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  private lit = new THREE.Color();

  constructor(
    private world: RAPIER.World,
    /** A fire went out early (smoke put it out): steam puff here. */
    private onFireOut: (x: number, y: number, z: number) => void,
  ) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    // Each smoke mesh gets its own geometry: it carries a per-instance light attribute (aSmokeLit)
    const smokeBox = (count: number) => {
      const g = box.clone();
      g.setAttribute('aSmokeLit', new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage));
      return g;
    };
    // Mostly self-lit (emissive) so it reads as soft smoke rather than lit rocks; a little sun shading stays.
    this.core = new THREE.InstancedMesh(smokeBox(SMOKE_CUBES * MAX_SMOKES), litSmoke(new THREE.MeshLambertMaterial({ color: 0x7d8185, emissive: 0xc4c9cd })), SMOKE_CUBES * MAX_SMOKES);
    this.rim = new THREE.InstancedMesh(
      smokeBox(SMOKE_CUBES * MAX_SMOKES),
      litSmoke(new THREE.MeshLambertMaterial({ color: 0x7d8185, emissive: 0xc4c9cd, transparent: true, opacity: 0.5, depthWrite: false })),
      SMOKE_CUBES * MAX_SMOKES,
    );
    this.rim.renderOrder = 2;
    this.childCore = new THREE.InstancedMesh(smokeBox(CHILDREN * MAX_SMOKES), this.core.material, CHILDREN * MAX_SMOKES);
    this.childRim = new THREE.InstancedMesh(smokeBox(CHILDREN * MAX_SMOKES), this.rim.material, CHILDREN * MAX_SMOKES);
    this.childRim.renderOrder = 2;
    this.fire = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), FLAMES * MAX_FIRES);
    for (const im of [this.core, this.rim, this.childCore, this.childRim, this.fire]) {
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < im.count; i++) {
        im.setMatrixAt(i, this.zero);
        im.setColorAt(i, FLAME_HOT);
      }
      this.group.add(im);
    }
  }

  private makeVis(a: GrenadeArea): Vis | null {
    const slots = a.kind === 'smoke' ? this.smokeSlots : this.fireSlots;
    const slot = slots.indexOf(false);
    if (slot < 0) return null; // too many at once: the extra one isn't drawn (still works)
    slots[slot] = true;
    const r = rng(a.id * 7919 + 13);
    const base = { slot, seen: true, lastAge: a.age, duration: a.duration, x: a.x, y: a.y, z: a.z };
    if (a.kind === 'smoke') {
      const cubes: SmokeCube[] = [];
      for (let i = 0; i < SMOKE_CUBES; i++) {
        // A wide, low bank: near-straight sides, only the top edge rounds in; denser low down.
        const h = Math.pow(r(), 0.9) * a.height;
        const top = h / a.height;
        const edge = Math.sqrt(r());
        const rr = a.radius * edge * (top > 0.7 ? 1 - (top - 0.7) * 0.8 : 1);
        const ang = r() * Math.PI * 2;
        // Lighter toward the top.
        const color = new THREE.Color().copy(SMOKE_BOTTOM).lerp(SMOKE_TOP, Math.min(1, top * 1.1 + (r() - 0.5) * 0.15));
        cubes.push({
          ox: Math.cos(ang) * rr, oy: 0.4 + h * 0.8, oz: Math.sin(ang) * rr,
          size: 0.85 + r() * 0.75, yaw: (r() - 0.5) * 0.6, phase: r() * 6.28,
          fadeAt: a.duration - 2.6 + r() * 1.6,
          // Outer shell (sides and top) = the see-through cubes: soft edges, the core still hides everything.
          rim: edge > 0.78 || top > 0.78,
          color,
        });
        this.core.setColorAt(slot * SMOKE_CUBES + i, color);
        this.rim.setColorAt(slot * SMOKE_CUBES + i, color);
      }
      if (this.core.instanceColor) this.core.instanceColor.needsUpdate = true;
      if (this.rim.instanceColor) this.rim.instanceColor.needsUpdate = true;
      return {
        kind: 'smoke', cubes, clear: new Float32Array(SMOKE_CUBES).fill(1), rate: new Float32Array(SMOKE_CUBES).fill(REFILL_RATE), pos: new Float32Array(SMOKE_CUBES * 5),
        split: new Int16Array(SMOKE_CUBES).fill(-1), owner: new Int16Array(SPLIT_POOL).fill(-1), childClear: new Float32Array(CHILDREN).fill(1),
        ...base,
      };
    }
    const flames: Flame[] = [];
    for (let i = 0; i < FLAMES; i++) {
      const rr = a.radius * Math.sqrt(r()) * 0.95;
      const ang = r() * Math.PI * 2;
      const x = a.x + Math.cos(ang) * rr, z = a.z + Math.sin(ang) * rr;
      // Walls stop the fire: no flame where the line from the middle (just above the floor) hits the map.
      const ray = this.ray;
      let ok = true;
      if (rr > 0.2) {
        ray.origin.x = a.x; ray.origin.y = a.y + 0.4; ray.origin.z = a.z;
        ray.dir.x = (x - a.x) / rr; ray.dir.y = 0; ray.dir.z = (z - a.z) / rr;
        ok = this.world.castRay(ray, rr, true, undefined, PLAYER_MOVE_FILTER) === null;
      }
      // Each flame sits on the floor under it (falls back to the patch height if there's none close).
      ray.origin.x = x; ray.origin.y = a.y + 0.8; ray.origin.z = z;
      ray.dir.x = 0; ray.dir.y = -1; ray.dir.z = 0;
      const hit = this.world.castRay(ray, 2, true, undefined, PLAYER_MOVE_FILTER);
      const y = hit ? a.y + 0.8 - hit.timeOfImpact : a.y;
      flames.push({ x, y, z, size: 0.24 + r() * 0.3 + (rr < a.radius * 0.5 ? 0.14 : 0), life: 0.45 + r() * 0.45, phase: r(), at: rr / a.radius, ok });
    }
    return { kind: 'fire', flames, ...base };
  }

  /**
   * Draw every area for this frame (areas = the authoritative list: server's online, local in practice).
   * `bodies` = feet positions (x, y, z triples) of everyone who should clear smoke around them; `nBodies` of them.
   */
  update(dt: number, areas: readonly GrenadeArea[], bodies: Float32Array, nBodies: number) {
    this.clock += dt;
    for (const v of this.vis.values()) v.seen = false;
    for (const a of areas) {
      let v = this.vis.get(a.id);
      if (!v) {
        const made = this.makeVis(a);
        if (!made) continue;
        v = made;
        this.vis.set(a.id, v);
      }
      v.seen = true;
      v.lastAge = a.age;
      if (v.kind === 'smoke') this.drawSmoke(a, v, dt, bodies, nBodies);
      else this.drawFire(a, v);
    }
    // Areas that ended: free their slots (a fire that ended early was put out by smoke: steam).
    // Each cloud's light (one sample at its middle), into its cubes' aSmokeLit
    for (const v of this.vis.values()) if (v.kind === 'smoke') this.lightCloud(v);
    for (const [id, v] of this.vis) {
      if (v.seen) continue;
      if (v.kind === 'fire' && v.lastAge < v.duration - 0.4) this.onFireOut(v.x, v.y + 0.3, v.z);
      this.hide(v);
      (v.kind === 'smoke' ? this.smokeSlots : this.fireSlots)[v.slot] = false;
      this.vis.delete(id);
    }
    this.core.instanceMatrix.needsUpdate = true;
    this.rim.instanceMatrix.needsUpdate = true;
    this.childCore.instanceMatrix.needsUpdate = true;
    this.childRim.instanceMatrix.needsUpdate = true;
    this.fire.instanceMatrix.needsUpdate = true;
    if (this.fire.instanceColor) this.fire.instanceColor.needsUpdate = true;
  }

  /** A frag went off here: blow a hole in any smoke around it that refills from the edges (visual only). */
  blast(x: number, y: number, z: number) {
    const R = BLAST_RADIUS;
    for (const v of this.vis.values()) {
      if (v.kind !== 'smoke') continue;
      if (Math.hypot(v.x - x, v.z - z) > R + 5 || Math.abs(v.y - y) > R + 4) continue;
      const pos = v.pos!, clear = v.clear!, rate = v.rate!;
      const slow = 1 / BLAST_REGROW;
      for (let i = 0; i < SMOKE_CUBES; i++) {
        const dx = pos[i * 5]! - x, dy = pos[i * 5 + 1]! - y, dz = pos[i * 5 + 2]! - z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= R) continue;
        const hold = BLAST_HOLD_EDGE + (BLAST_HOLD_CENTRE - BLAST_HOLD_EDGE) * (1 - d / R);
        rate[i] = slow;
        clear[i] = Math.min(clear[i]!, -hold * slow);
      }
    }
  }

  /** A bullet flew from a to b: carve a tunnel through any smoke on that line (visual only). */
  carve(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len2 = dx * dx + dy * dy + dz * dz;
    if (len2 < 1e-6) return;
    for (const v of this.vis.values()) {
      if (v.kind !== 'smoke') continue;
      // Skip clouds the line doesn't come near (their centre vs the segment, with the cloud's reach).
      let t = ((v.x - ax) * dx + (v.y + 1.3 - ay) * dy + (v.z - az) * dz) / len2;
      t = Math.max(0, Math.min(1, t));
      const cx = ax + dx * t - v.x, cy = ay + dy * t - v.y - 1.3, cz = az + dz * t - v.z;
      if (cx * cx + cy * cy + cz * cz > 30) continue; // > ~5.5 m away
      const pos = v.pos!, clear = v.clear!, split = v.split!, owner = v.owner!, cc = v.childClear!;
      const cubes = v.cubes!;
      for (let i = 0; i < SMOKE_CUBES; i++) {
        const px = pos[i * 5]!, py = pos[i * 5 + 1]!, pz = pos[i * 5 + 2]!, size = pos[i * 5 + 3]!, yaw = pos[i * 5 + 4]!;
        if (size <= 0.02) continue;
        const reach = size * 0.87; // half the cube's diagonal: the line passes through it (or close)
        const d2 = segDist2(ax, ay, az, dx, dy, dz, len2, px, py, pz);
        if (d2 > reach * reach) continue;
        let k = split[i]!;
        if (k >= 0) {
          // Already split (owner): a bullet within 90% of its reach takes all of its halves (the outer 10% is a miss).
          if (d2 < SPLIT_HIT * SPLIT_HIT * reach * reach) cc.fill(-CARVE_HOLD * REFILL_RATE, k * 8, k * 8 + 8);
          continue;
        }
        const wholeChance = 1 - (Math.sqrt(d2) / size - WHOLE_SURE) / (WHOLE_NEVER - WHOLE_SURE);
        if (k < 0 && Math.random() < wholeChance) {
          clear[i] = Math.min(clear[i]!, -CARVE_HOLD * REFILL_RATE);
          v.rate![i] = REFILL_RATE;
          continue;
        }
        if (k < 0) {
          k = owner.indexOf(-1);
          if (k < 0) {
            // Pool full: the whole cube goes if the line is near its middle.
            if (d2 < size * size * 0.25) {
              clear[i] = -CARVE_HOLD * REFILL_RATE;
              v.rate![i] = REFILL_RATE;
            }
            continue;
          }
          owner[k] = i;
          split[i] = k;
          cc.fill(1, k * 8, k * 8 + 8);
          const mesh = cubes[i]!.rim ? this.childRim : this.childCore;
          for (let j = 0; j < 8; j++) mesh.setColorAt((v.slot * SPLIT_POOL + k) * 8 + j, cubes[i]!.color);
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
        // Only the halves the bullet goes through vanish.
        const q = size * 0.25, cyw = Math.cos(yaw), syw = Math.sin(yaw);
        const childReach = size * 0.36;
        for (let j = 0; j < 8; j++) {
          const ox = OCT[j * 3]! * q, oy = OCT[j * 3 + 1]! * q, oz = OCT[j * 3 + 2]! * q;
          const qx = px + ox * cyw + oz * syw, qy = py + oy * 0.9, qz = pz - ox * syw + oz * cyw;
          if (segDist2(ax, ay, az, dx, dy, dz, len2, qx, qy, qz) < childReach * childReach) cc[k * 8 + j] = -CARVE_HOLD * REFILL_RATE;
        }
      }
    }
  }

  private lightCloud(v: Vis) {
    const c = smokeLighting.at(v.x, v.y + 1.2, v.z, this.lit);
    const write = (mesh: THREE.InstancedMesh, from: number, n: number) => {
      const attr = mesh.geometry.getAttribute('aSmokeLit') as THREE.InstancedBufferAttribute;
      const a = attr.array as Float32Array;
      if (Math.abs(a[from * 3]! - c.r) < 0.01 && Math.abs(a[from * 3 + 1]! - c.g) < 0.01 && Math.abs(a[from * 3 + 2]! - c.b) < 0.01) return;
      for (let i = from; i < from + n; i++) {
        a[i * 3] = c.r;
        a[i * 3 + 1] = c.g;
        a[i * 3 + 2] = c.b;
      }
      attr.needsUpdate = true;
    };
    write(this.core, v.slot * SMOKE_CUBES, SMOKE_CUBES);
    write(this.rim, v.slot * SMOKE_CUBES, SMOKE_CUBES);
    write(this.childCore, v.slot * CHILDREN, CHILDREN);
    write(this.childRim, v.slot * CHILDREN, CHILDREN);
  }

  private hide(v: Vis) {
    if (v.kind === 'smoke') {
      for (let i = 0; i < SMOKE_CUBES; i++) {
        this.core.setMatrixAt(v.slot * SMOKE_CUBES + i, this.zero);
        this.rim.setMatrixAt(v.slot * SMOKE_CUBES + i, this.zero);
      }
      for (let i = 0; i < CHILDREN; i++) {
        this.childCore.setMatrixAt(v.slot * CHILDREN + i, this.zero);
        this.childRim.setMatrixAt(v.slot * CHILDREN + i, this.zero);
      }
    } else for (let i = 0; i < FLAMES; i++) this.fire.setMatrixAt(v.slot * FLAMES + i, this.zero);
  }

  private drawSmoke(a: GrenadeArea, v: Vis, dt: number, bodies: Float32Array, nBodies: number) {
    const grow = Math.min(1, a.age / SMOKE_GROW);
    const out = 1 - (1 - grow) * (1 - grow) * (1 - grow); // ease out: billows fast
    // Settling: after it has billowed out, the cloud slowly sinks and spreads along the ground.
    const settle = Math.min(1, Math.max(0, (a.age - SMOKE_GROW) / (a.duration - SMOKE_GROW - 1)));
    const sink = 1 - SETTLE_SINK * settle * (2 - settle);
    const spread = out * (1 + SETTLE_SPREAD * settle);
    const t = this.clock;
    const cubes = v.cubes!;
    const clear = v.clear!;
    for (let i = 0; i < cubes.length; i++) {
      const c = cubes[i]!;
      const idx = v.slot * SMOKE_CUBES + i;
      const x = a.x + c.ox * spread, z = a.z + c.oz * spread;
      const y = a.y + c.oy * (0.4 + 0.6 * out) * sink;
      // Clear around bodies inside the cloud (horizontal distance to their axis, within their height).
      let near = false;
      for (let b = 0; b < nBodies; b++) {
        const bx = bodies[b * 3]!, by = bodies[b * 3 + 1]!, bz = bodies[b * 3 + 2]!;
        const dx = x - bx, dz = z - bz;
        if (dx * dx + dz * dz < CLEAR_RADIUS * CLEAR_RADIUS && y > by - 0.5 && y < by + 2.3) {
          near = true;
          break;
        }
      }
      const rate = v.rate!;
      clear[i] = near ? Math.max(0, clear[i]! - dt * CLEAR_RATE) : Math.min(1, clear[i]! + dt * rate[i]!);
      if (clear[i]! >= 1) rate[i] = REFILL_RATE; // back to normal once whole
      // Pops out of the canister, swells, breaks up cube by cube at the end.
      const fade = a.age < c.fadeAt ? 1 : Math.max(0, 1 - (a.age - c.fadeAt) / 0.9);
      const sz = c.size * Math.min(1, a.age / 0.5 + 0.15) * fade * Math.max(0, clear[i]!);
      const mesh = c.rim ? this.rim : this.core;
      (c.rim ? this.core : this.rim).setMatrixAt(idx, this.zero);
      const bob = Math.sin(t * 0.5 + c.phase) * 0.08;
      const px = x, py = y + bob + (1 - fade) * 0.5, pz = z;
      const yaw = c.yaw + Math.sin(t * 0.15 + c.phase) * 0.08; // upright voxels, the slightest drift
      const pos = v.pos!;
      pos[i * 5] = px; pos[i * 5 + 1] = py; pos[i * 5 + 2] = pz; pos[i * 5 + 3] = sz; pos[i * 5 + 4] = yaw;
      this.e.set(0, yaw, 0);
      this.q.setFromEuler(this.e);
      const k = v.split![i]!;
      if (k >= 0) {
        // Split by a bullet: the 8 halves (carved ones regrow); merges back once all are whole again.
        mesh.setMatrixAt(idx, this.zero);
        this.drawChildren(v, i, k, c.rim, px, py, pz, sz, yaw, dt);
        continue;
      }
      if (sz <= 0.01) {
        mesh.setMatrixAt(idx, this.zero);
        continue;
      }
      this.v.set(px, py, pz);
      this.s.set(sz, sz * 0.9, sz);
      this.m.compose(this.v, this.q, this.s);
      mesh.setMatrixAt(idx, this.m);
    }
  }

  /** The 8 halves of a split cube (its rotation is in this.q already). */
  private drawChildren(v: Vis, i: number, k: number, rim: boolean, px: number, py: number, pz: number, size: number, yaw: number, dt: number) {
    const cc = v.childClear!;
    const mesh = rim ? this.childRim : this.childCore;
    const other = rim ? this.childCore : this.childRim;
    const q = size * 0.25, cyw = Math.cos(yaw), syw = Math.sin(yaw);
    let whole = true;
    for (let j = 0; j < 8; j++) {
      const ci = k * 8 + j;
      cc[ci] = Math.min(1, cc[ci]! + dt * REFILL_RATE);
      if (cc[ci]! < 1) whole = false;
      const idx = (v.slot * SPLIT_POOL + k) * 8 + j;
      other.setMatrixAt(idx, this.zero);
      const s = size * 0.5 * Math.max(0, cc[ci]!);
      if (s <= 0.005) {
        mesh.setMatrixAt(idx, this.zero);
        continue;
      }
      const ox = OCT[j * 3]! * q, oy = OCT[j * 3 + 1]! * q, oz = OCT[j * 3 + 2]! * q;
      this.v.set(px + ox * cyw + oz * syw, py + oy * 0.9, pz - ox * syw + oz * cyw);
      this.s.set(s, s * 0.9, s);
      this.m.compose(this.v, this.q, this.s);
      mesh.setMatrixAt(idx, this.m);
    }
    if (whole) {
      // All halves back: one cube again (drawn whole from the next frame).
      v.split![i] = -1;
      v.owner![k] = -1;
      for (let j = 0; j < 8; j++) mesh.setMatrixAt((v.slot * SPLIT_POOL + k) * 8 + j, this.zero);
    }
  }

  private drawFire(a: GrenadeArea, v: Vis) {
    const t = this.clock;
    // Flares up fast, dies down over the last second.
    const life = Math.min(1, a.age / 0.25) * Math.min(1, (a.duration - a.age) / 1);
    const flames = v.flames!;
    // Spreads out from the middle over FIRE_SPREAD s (same spread the damage uses).
    const spread = Math.min(1, FIRE_START + (1 - FIRE_START) * (a.age / FIRE_SPREAD));
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i]!;
      const u = ((t / f.life + f.phase) % 1 + 1) % 1; // 0 → 1 over one lick
      const catchUp = f.ok ? Math.min(1, Math.max(0, (spread - f.at) * 8)) : 0; // flames catch as the spread reaches them
      const sz = f.size * (1 - u * 0.75) * life * catchUp;
      const idx = v.slot * FLAMES + i;
      if (sz <= 0.01) {
        this.fire.setMatrixAt(idx, this.zero);
        continue;
      }
      this.v.set(f.x + Math.sin(t * 3 + f.phase * 9) * 0.05, f.y + sz * 0.5 + u * 0.9 * life, f.z);
      this.e.set(0, f.phase * 6 + u, 0);
      this.q.setFromEuler(this.e);
      this.s.set(sz, sz * 1.5, sz);
      this.m.compose(this.v, this.q, this.s);
      this.fire.setMatrixAt(idx, this.m);
      if (u < 0.35) this.c.copy(FLAME_HOT).lerp(FLAME_MID, u / 0.35);
      else this.c.copy(FLAME_MID).lerp(FLAME_END, (u - 0.35) / 0.65);
      this.fire.setColorAt(idx, this.c);
    }
  }

  clear() {
    for (const v of this.vis.values()) this.hide(v);
    this.vis.clear();
    this.smokeSlots.fill(false);
    this.fireSlots.fill(false);
    this.core.instanceMatrix.needsUpdate = true;
    this.rim.instanceMatrix.needsUpdate = true;
    this.childCore.instanceMatrix.needsUpdate = true;
    this.childRim.instanceMatrix.needsUpdate = true;
    this.fire.instanceMatrix.needsUpdate = true;
  }
}

/** Squared distance from a point to the segment a to a + d (len2 = |d| squared). */
function segDist2(ax: number, ay: number, az: number, dx: number, dy: number, dz: number, len2: number, px: number, py: number, pz: number): number {
  let u = ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / len2;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const ex = ax + dx * u - px, ey = ay + dy * u - py, ez = az + dz * u - pz;
  return ex * ex + ey * ey + ez * ez;
}
