import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PLAYER_MOVE_FILTER, SMOKE_GROW, type GrenadeArea } from '@blockops/shared';

/**
 * Smoke clouds and molotov fires (grenade areas), two instanced meshes for all of them:
 *  - smoke: big soft grey cubes that billow out from the canister, drift and turn slowly, then break up at the end
 *    (opaque, so the cloud really hides what's behind it)
 *  - fire: small unlit flame cubes licking up from the floor (yellow → orange → red as they rise and shrink), each
 *    placed on the actual ground under it (stairs, kerbs)
 * Per-cube randomness is fixed per area (seeded by its id), so a cloud looks the same frame to frame.
 */
const SMOKE_CUBES = 100;
const MAX_SMOKES = 6;
const FLAMES = 52;
const MAX_FIRES = 5;
const SMOKE_GREYS = [0xc9ccce, 0xd6d8da, 0xbfc3c6, 0xe1e3e4, 0xb3b7ba];
const FLAME_HOT = new THREE.Color(0xfff0a0);
const FLAME_MID = new THREE.Color(0xff9a1f);
const FLAME_END = new THREE.Color(0xc8321a);

interface SmokeCube { ox: number; oy: number; oz: number; size: number; spin: number; phase: number; fadeAt: number; color: number }
interface Flame { x: number; y: number; z: number; size: number; life: number; phase: number }
interface Vis { kind: 'smoke' | 'fire'; slot: number; cubes?: SmokeCube[]; flames?: Flame[]; seen: boolean; lastAge: number; duration: number; x: number; y: number; z: number }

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

export class AreaFx {
  readonly group = new THREE.Group();
  private smoke: THREE.InstancedMesh;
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

  constructor(
    private world: RAPIER.World,
    /** A fire went out early (smoke put it out): steam puff here. */
    private onFireOut: (x: number, y: number, z: number) => void,
  ) {
    // Mostly self-lit (emissive) so the cubes read as soft smoke, not a pile of lit rocks; a little sun shading stays.
    this.smoke = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0x8a8d90, emissive: 0x9ea2a5 }), SMOKE_CUBES * MAX_SMOKES);
    this.fire = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), FLAMES * MAX_FIRES);
    for (const im of [this.smoke, this.fire]) {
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
    if (a.kind === 'smoke') {
      const cubes: SmokeCube[] = [];
      for (let i = 0; i < SMOKE_CUBES; i++) {
        // A wide, low bank (owner: wider than tall): near-straight sides, only the top edge rounds in; denser low down.
        const h = Math.pow(r(), 0.9) * a.height;
        const top = h / a.height;
        const rr = a.radius * Math.sqrt(r()) * (top > 0.7 ? 1 - (top - 0.7) * 0.8 : 1);
        const ang = r() * Math.PI * 2;
        cubes.push({
          ox: Math.cos(ang) * rr, oy: 0.4 + h * 0.8, oz: Math.sin(ang) * rr,
          size: 0.9 + r() * 0.8, spin: (r() - 0.5) * 0.5, phase: r() * 6.28,
          fadeAt: a.duration - 2.6 + r() * 1.6, color: SMOKE_GREYS[Math.floor(r() * SMOKE_GREYS.length)]!,
        });
      }
      for (let i = 0; i < SMOKE_CUBES; i++) this.smoke.setColorAt(slot * SMOKE_CUBES + i, this.c.setHex(cubes[i]!.color));
      if (this.smoke.instanceColor) this.smoke.instanceColor.needsUpdate = true;
      return { kind: 'smoke', slot, cubes, seen: true, lastAge: a.age, duration: a.duration, x: a.x, y: a.y, z: a.z };
    }
    const flames: Flame[] = [];
    for (let i = 0; i < FLAMES; i++) {
      const rr = a.radius * Math.sqrt(r()) * 0.95;
      const ang = r() * Math.PI * 2;
      const x = a.x + Math.cos(ang) * rr, z = a.z + Math.sin(ang) * rr;
      // Each flame sits on the floor under it (falls back to the patch height if there's none close).
      const ray = this.ray;
      ray.origin.x = x; ray.origin.y = a.y + 0.8; ray.origin.z = z;
      const hit = this.world.castRay(ray, 2, true, undefined, PLAYER_MOVE_FILTER);
      const y = hit ? a.y + 0.8 - hit.timeOfImpact : a.y;
      flames.push({ x, y, z, size: 0.24 + r() * 0.3 + (rr < a.radius * 0.5 ? 0.14 : 0), life: 0.45 + r() * 0.45, phase: r() });
    }
    return { kind: 'fire', slot, flames, seen: true, lastAge: a.age, duration: a.duration, x: a.x, y: a.y, z: a.z };
  }

  /** Draw every area for this frame (areas = the authoritative list: server's online, local in practice). */
  update(dt: number, areas: readonly GrenadeArea[]) {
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
      if (v.kind === 'smoke') this.drawSmoke(a, v);
      else this.drawFire(a, v);
    }
    // Areas that ended: free their slots (a fire that ended early was put out by smoke: steam).
    for (const [id, v] of this.vis) {
      if (v.seen) continue;
      if (v.kind === 'fire' && v.lastAge < v.duration - 0.4) this.onFireOut(v.x, v.y + 0.3, v.z);
      const base = v.kind === 'smoke' ? SMOKE_CUBES : FLAMES;
      const im = v.kind === 'smoke' ? this.smoke : this.fire;
      for (let i = 0; i < base; i++) im.setMatrixAt(v.slot * base + i, this.zero);
      (v.kind === 'smoke' ? this.smokeSlots : this.fireSlots)[v.slot] = false;
      this.vis.delete(id);
    }
    this.smoke.instanceMatrix.needsUpdate = true;
    this.fire.instanceMatrix.needsUpdate = true;
    if (this.fire.instanceColor) this.fire.instanceColor.needsUpdate = true;
  }

  private drawSmoke(a: GrenadeArea, v: Vis) {
    const grow = Math.min(1, a.age / SMOKE_GROW);
    const out = 1 - (1 - grow) * (1 - grow) * (1 - grow); // ease out: billows fast, settles
    const t = this.clock;
    const cubes = v.cubes!;
    for (let i = 0; i < cubes.length; i++) {
      const c = cubes[i]!;
      // Pops out of the canister, swells, drifts a little, breaks up cube by cube at the end.
      const fade = a.age < c.fadeAt ? 1 : Math.max(0, 1 - (a.age - c.fadeAt) / 0.9);
      const sz = c.size * Math.min(1, a.age / 0.5 + 0.15) * fade;
      if (sz <= 0.01) {
        this.smoke.setMatrixAt(v.slot * SMOKE_CUBES + i, this.zero);
        continue;
      }
      const bob = Math.sin(t * 0.6 + c.phase) * 0.12;
      this.v.set(a.x + c.ox * out, a.y + c.oy * (0.4 + 0.6 * out) + bob + (1 - fade) * 0.6, a.z + c.oz * out);
      this.e.set(c.phase + t * c.spin, c.phase * 0.7 + t * c.spin * 0.8, 0);
      this.q.setFromEuler(this.e);
      this.s.set(sz, sz, sz);
      this.m.compose(this.v, this.q, this.s);
      this.smoke.setMatrixAt(v.slot * SMOKE_CUBES + i, this.m);
    }
  }

  private drawFire(a: GrenadeArea, v: Vis) {
    const t = this.clock;
    // Flares up fast, dies down over the last second.
    const life = Math.min(1, a.age / 0.25) * Math.min(1, (a.duration - a.age) / 1);
    const flames = v.flames!;
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i]!;
      const u = ((t / f.life + f.phase) % 1 + 1) % 1; // 0 → 1 over one lick
      const sz = f.size * (1 - u * 0.75) * life;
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
    for (const [, v] of this.vis) {
      const base = v.kind === 'smoke' ? SMOKE_CUBES : FLAMES;
      const im = v.kind === 'smoke' ? this.smoke : this.fire;
      for (let i = 0; i < base; i++) im.setMatrixAt(v.slot * base + i, this.zero);
    }
    this.vis.clear();
    this.smokeSlots.fill(false);
    this.fireSlots.fill(false);
    this.smoke.instanceMatrix.needsUpdate = true;
    this.fire.instanceMatrix.needsUpdate = true;
  }
}
