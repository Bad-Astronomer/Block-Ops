import * as THREE from 'three';

/**
 * Rail attachments' visible effects, cheap enough for the M4 Air:
 *   laser beams  — thin additive boxes + a glowing dot where they hit (one instanced draw each), for everyone
 *   light cones  — other players' flashlights: a faint additive cone + lens glow (no real light per player)
 *   own light    — your flashlight is the one real SpotLight; it always exists (intensity 0 when off) so toggling
 *                  never changes the scene's light count (which would recompile every shader = a hitch).
 *   light pools  — a soft additive circle where any flashlight hits. Needed because baked maps (Saffron) use unlit
 *                  materials that no dynamic light can brighten; on lit maps it adds to the SpotLight.
 */
const MAX = 16;
const BEAM_W = 0.005;
const CONE_LEN = 7;
const CONE_R = 1.6;

export class Beams {
  readonly group = new THREE.Group();
  readonly spot = new THREE.SpotLight(0xfff1d8, 0, 32, 0.42, 0.55, 1.2);
  private beams: THREE.InstancedMesh;
  private dots: THREE.InstancedMesh;
  private cones: THREE.InstancedMesh;
  private glows: THREE.InstancedMesh;
  private pools: THREE.InstancedMesh;
  private nBeams = 0;
  private nCones = 0;
  private nPools = 0;
  private p = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private d = new THREE.Vector3();
  private c = new THREE.Color();
  private fwd = new THREE.Vector3(0, 0, 1);

  constructor() {
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false } as const;
    this.beams = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ ...additive, opacity: 0.7 }), MAX);
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ ...additive }), MAX);
    // Cone: tip at the origin, opening along +Z.
    const cone = new THREE.ConeGeometry(1, 1, 18, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2);
    this.cones = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ ...additive, color: 0xfff1d8, opacity: 0.07, side: THREE.DoubleSide }), MAX);
    this.glows = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ ...additive, color: 0xfff6e6, opacity: 0.9 }), MAX);
    this.pools = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ ...additive, map: poolTexture(), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
      MAX,
    );
    this.pools.setColorAt(0, this.c.set(0xffffff));
    for (const im of [this.beams, this.dots, this.cones, this.glows, this.pools]) {
      im.frustumCulled = false;
      im.count = 0;
      im.renderOrder = 5;
      this.group.add(im);
    }
    this.beams.setColorAt(0, this.c.set(0xffffff));
    this.dots.setColorAt(0, this.c.set(0xffffff));
    this.spot.castShadow = false;
    this.group.add(this.spot, this.spot.target);
  }

  begin() {
    this.nBeams = this.nCones = this.nPools = 0;
  }

  /** Where a flashlight lands: a soft warm circle on the surface, bigger and dimmer with distance. */
  pool(point: THREE.Vector3, normal: THREE.Vector3, dist: number) {
    if (this.nPools >= MAX) return;
    const i = this.nPools++;
    const r = 0.35 + dist * 0.2;
    const k = Math.max(0.15, Math.min(1, 1.25 - dist / 22));
    this.q.setFromUnitVectors(this.fwd, normal);
    this.p.copy(point).addScaledVector(normal, 0.02);
    this.m.compose(this.p, this.q, this.s.set(r * 2, r * 2, 1));
    this.pools.setMatrixAt(i, this.m);
    this.pools.setColorAt(i, this.c.setRGB(k, k * 0.95, k * 0.85));
  }

  /** A laser from `from` to `to` (the hit point), with a dot there when it hit something. */
  laser(from: THREE.Vector3, to: THREE.Vector3, color: number, hit: boolean, dotScale = 1) {
    if (this.nBeams >= MAX) return;
    const i = this.nBeams++;
    this.d.subVectors(to, from);
    const len = this.d.length();
    if (len < 1e-3) return;
    this.q.setFromUnitVectors(this.fwd, this.d.multiplyScalar(1 / len));
    this.m.compose(from, this.q, this.s.set(BEAM_W, BEAM_W, len));
    this.beams.setMatrixAt(i, this.m);
    this.beams.setColorAt(i, this.c.set(color));
    const r = hit ? 0.022 * dotScale : 0;
    this.m.compose(to, this.q, this.s.set(r, r, r));
    this.dots.setMatrixAt(i, this.m);
    this.dots.setColorAt(i, this.c.set(color));
  }

  /** Another player's flashlight: a faint cone from `from` along `dir` (unit). */
  cone(from: THREE.Vector3, dir: THREE.Vector3) {
    if (this.nCones >= MAX) return;
    const i = this.nCones++;
    this.q.setFromUnitVectors(this.fwd, dir);
    this.m.compose(from, this.q, this.s.set(CONE_R, CONE_R, CONE_LEN));
    this.cones.setMatrixAt(i, this.m);
    this.m.compose(from, this.q, this.s.set(0.03, 0.03, 0.03));
    this.glows.setMatrixAt(i, this.m);
  }

  /** Your own flashlight (the real light): on/off, from `from` along `dir` (unit). */
  ownLight(on: boolean, from?: THREE.Vector3, dir?: THREE.Vector3) {
    this.spot.intensity = on ? 22 : 0;
    if (on && from && dir) {
      this.spot.position.copy(from);
      this.spot.target.position.copy(from).addScaledVector(dir, 10);
      this.spot.target.updateMatrixWorld();
    }
  }

  end() {
    this.beams.count = this.dots.count = this.nBeams;
    this.cones.count = this.glows.count = this.nCones;
    this.pools.count = this.nPools;
    for (const im of [this.beams, this.dots, this.cones, this.glows, this.pools]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
}

/** Radial falloff for light pools (bright centre, soft edge). */
function poolTexture(): THREE.Texture {
  const n = 64;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
