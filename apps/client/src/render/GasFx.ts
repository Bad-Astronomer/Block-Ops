import * as THREE from 'three';
import { groundHeight } from '@blockops/shared';

/**
 * Poison gas (owner, 2026-12-16: "like our smoke grenade, big green cubes rolling in"): the smoke grenade's voxel look
 * (AreaFx: upright cubes, a solid core and a see-through shell, mostly self-lit, flashlights light it) in a sickly green.
 * Two uses, one pair of instanced meshes:
 *  - the Crossing's gas front: a bank of big cubes across the whole map at the front, a few rows deep, rolling over as
 *    it comes on (each cube turns about the line it rolls along) and bobbing;
 *  - a Gasser's cloud: a puff of cubes that swells out of the body, hangs, and breaks up cube by cube.
 */
const MAX = 520;
const FRONT_STEP = 1.45; // m between cubes along the front
const FRONT_ROWS = [0.2, 1.5, 2.9];
const X0 = -35, X1 = 35;
const CLOUD_CUBES = 34;
/**
 * Owner, after seeing it: the gas glows, all of it alike (it read wrong with the haze glowing and the cubes only showing
 * under a flashlight). Unlit, not dimmed by the night fog, darker low down.
 */
const CLOUD_LOW = new THREE.Color(0x6a7a28), CLOUD_TOP = new THREE.Color(0xa6b84c);
const CORE = new THREE.Color(0x3f4919), TOP = new THREE.Color(0x66742a), LOW = new THREE.Color(0x2a3210);

interface Cube { ox: number; oy: number; oz: number; size: number; phase: number; rim: boolean; color: THREE.Color; /** a Gasser's: see-through, so it doesn't blind you */ thin?: boolean }
interface Cloud { x: number; y: number; z: number; r: number; life: number; age: number; slot: number; cubes: Cube[] }

export class GasFx {
  readonly group = new THREE.Group();
  private core: THREE.InstancedMesh;
  private rim: THREE.InstancedMesh;
  private thin: THREE.InstancedMesh;
  private front: { z: number; from: number; cubes: (Cube & { x: number; base: number })[] } | null = null;
  private clouds: Cloud[] = [];
  private used = 0;
  private t = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const mat = (opacity: number) => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, fog: false });
    this.core = new THREE.InstancedMesh(box, mat(1), MAX);
    this.rim = new THREE.InstancedMesh(box, mat(0.5), MAX);
    this.thin = new THREE.InstancedMesh(box, mat(0.26), MAX);
    this.rim.renderOrder = 2;
    this.thin.renderOrder = 2;
    for (const im of [this.core, this.rim, this.thin]) {
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < MAX; i++) {
        im.setMatrixAt(i, this.zero);
        im.setColorAt(i, CORE);
      }
      this.group.add(im);
    }
  }

  /** The Crossing's gas front at z (coming from `from`, the +z side), or none. */
  setFront(z: number | null, from = 44) {
    if (z === null) {
      this.front = null;
      return;
    }
    if (!this.front) {
      let seed = 97;
      const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const cubes: (Cube & { x: number; base: number })[] = [];
      for (let x = X0; x <= X1; x += FRONT_STEP) {
        FRONT_ROWS.forEach((oz, row) => {
          const stack = row === 0 ? 1 : 1 + (r() < 0.6 ? 1 : 0);
          for (let k = 0; k < stack; k++) {
            const size = 1.3 + r() * 0.9 - row * 0.1;
            const top = k / 1.5;
            const color = new THREE.Color().copy(LOW).lerp(TOP, Math.min(1, 0.25 + top * 0.6 + r() * 0.2));
            cubes.push({ x: x + (r() - 0.5) * 0.8, base: 0, ox: 0, oy: size * 0.45 + k * size * 0.8, oz: oz + (r() - 0.5) * 0.5, size, phase: r() * 6.28, rim: row === 2 || k > 0 || r() < 0.3, color });
          }
        });
      }
      this.front = { z, from, cubes };
      this.recolour();
    }
    this.front.z = z;
  }

  /** A Gasser's cloud at (x, y, z), `r` m across, hanging `life` s. */
  cloud(x: number, y: number, z: number, r: number, life: number) {
    // A positive seed whatever the spot (2026-12-17: it was `(… >>> 0) | 1`, and `| 1` turns it back into a signed int,
    // so wherever x * 31 + z * 17 < 0, most of the north half, every cube got a negative size or a NaN place and the
    // cloud never showed).
    let seed = (Math.abs(Math.floor(x * 31 + z * 17)) % 2147483646) + 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const cubes: Cube[] = [];
    for (let i = 0; i < CLOUD_CUBES; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r * 0.85, h = Math.pow(rnd(), 0.8) * 2.2;
      // (Brighter than the front's: see-through, it would vanish at night in the front's dark greens.)
      const color = new THREE.Color().copy(CLOUD_LOW).lerp(CLOUD_TOP, Math.min(1, h / 2.2 + (rnd() - 0.5) * 0.2));
      cubes.push({ ox: Math.cos(a) * d, oy: 0.35 + h, oz: Math.sin(a) * d, size: 0.7 + rnd() * 0.7, phase: rnd() * 6.28, rim: true, thin: true, color });
    }
    this.clouds.push({ x, y, z, r, life, age: 0, slot: 0, cubes });
    if (this.clouds.length > 8) this.clouds.shift(); // (8 x 34 cubes + the front fit in MAX)
    this.recolour();
  }

  clear() {
    this.front = null;
    this.clouds.length = 0;
  }

  /** Colours follow the cubes' order in the instance buffers (front first, then the clouds). */
  private recolour() {
    let i = 0;
    const set = (c: Cube) => {
      if (i >= MAX) return;
      this.core.setColorAt(i, c.color);
      this.rim.setColorAt(i, c.color);
      this.thin.setColorAt(i, c.color);
      i++;
    };
    if (this.front) for (const c of this.front.cubes) set(c);
    for (const cl of this.clouds) for (const c of cl.cubes) set(c);
    if (this.core.instanceColor) this.core.instanceColor.needsUpdate = true;
    if (this.rim.instanceColor) this.rim.instanceColor.needsUpdate = true;
    if (this.thin.instanceColor) this.thin.instanceColor.needsUpdate = true;
  }

  update(dt: number) {
    if (!this.front && !this.clouds.length && !this.used) return;
    this.t += dt;
    const t = this.t;
    let i = 0;
    const put = (c: Cube, x: number, y: number, z: number, size: number, roll: number) => {
      if (i >= MAX) return;
      const mesh = c.thin ? this.thin : c.rim ? this.rim : this.core;
      for (const o of [this.core, this.rim, this.thin]) if (o !== mesh) o.setMatrixAt(i, this.zero);
      if (size <= 0.02) mesh.setMatrixAt(i, this.zero);
      else {
        this.e.set(roll, c.phase, 0, 'YXZ');
        this.q.setFromEuler(this.e);
        this.v.set(x, y, z);
        this.s.set(size, size * 0.9, size);
        this.m.compose(this.v, this.q, this.s);
        mesh.setMatrixAt(i, this.m);
      }
      i++;
    };
    const f = this.front;
    if (f) {
      const travelled = f.from - f.z;
      for (const c of f.cubes) {
        const z = f.z + c.oz;
        const ground = Math.max(-2, Math.min(0.2, groundHeight(c.x, z)));
        // Rolling: each turns over as the front comes on (a full turn every few metres), and bobs.
        const roll = -(travelled / (c.size * 1.6) + c.phase);
        put(c, c.x, ground + c.oy + Math.sin(t * 0.9 + c.phase) * 0.12, z + Math.sin(t * 0.5 + c.phase) * 0.15, c.size, roll);
      }
    }
    // Oldest first, the same order recolour() gives them their colours in.
    for (let k = 0; k < this.clouds.length; k++) {
      const cl = this.clouds[k]!;
      cl.age += dt;
      if (cl.age > cl.life + 1) { this.clouds.splice(k--, 1); this.recolour(); continue; }
      const grow = Math.min(1, cl.age / 0.6);
      const out = 1 - (1 - grow) * (1 - grow) * (1 - grow);
      cl.cubes.forEach((c, j) => {
        const fadeAt = cl.life - 1.4 + (j / cl.cubes.length) * 1.2;
        const fade = cl.age < fadeAt ? 1 : Math.max(0, 1 - (cl.age - fadeAt) / 0.8);
        put(c, cl.x + c.ox * out, cl.y + c.oy * (0.5 + 0.5 * out) + Math.sin(t * 0.6 + c.phase) * 0.07 + cl.age * 0.05, cl.z + c.oz * out, c.size * out * fade, Math.sin(t * 0.2 + c.phase) * 0.1);
      });
    }
    const n = i;
    for (; i < this.used; i++) {
      this.core.setMatrixAt(i, this.zero);
      this.rim.setMatrixAt(i, this.zero);
      this.thin.setMatrixAt(i, this.zero);
    }
    this.used = n;
    this.core.instanceMatrix.needsUpdate = true;
    this.rim.instanceMatrix.needsUpdate = true;
    this.thin.instanceMatrix.needsUpdate = true;
  }
}

/** A Gasser's cloud: as wide and as long-lived as the server's (ZombieTest GAS_CLOUD). */
export const GASSER_CLOUD = { r: 3.2, time: 6 } as const;

/** One for the game: the Crossing's front (ZombiesWorld) and the Gassers' clouds (ZombiesClient) share it. */
export const gasFx = new GasFx();
