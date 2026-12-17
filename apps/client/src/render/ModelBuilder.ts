import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Builds a detailed prop out of primitives (boxes, rounded boxes, cylinders, spheres, cones, tori, lathes, struts),
 * collected by material and merged into one mesh per material: a model of hundreds of parts is a handful of draw calls
 * (60 fps on the M4 Air). Positions and rotations are in the builder's own space; `into` adds the meshes to a parent.
 */
export class ModelBuilder {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  /** Any geometry, placed (rotation in radians, XYZ order; `sc` scales it first). */
  geo(mat: THREE.Material, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    this.e.set(rx, ry, rz);
    g.applyMatrix4(this.m.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e), this.s.set(sx, sy, sz)));
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    if (g.getAttribute('uv1')) g.deleteAttribute('uv1');
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
    return this;
  }
  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    return this.geo(mat, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  }
  /** A box with rounded edges (radius `r`). */
  rbox(mat: THREE.Material, w: number, h: number, d: number, r: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 2): this {
    return this.geo(mat, new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) * 0.999), x, y, z, rx, ry, rz);
  }
  /** A cylinder along `axis` (radii at the −axis and +axis ends). */
  cyl(mat: THREE.Material, r0: number, r1: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', seg = 10, open = false): this {
    const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, open);
    if (axis === 'x') g.rotateZ(-Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    return this.geo(mat, g, x, y, z);
  }
  /** A cylinder from `a` to `b`. */
  rod(mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 6, r1 = r): this {
    const len = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(r1, r, len, seg);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
    return this.geo(mat, g);
  }
  /** A square-section strut from `a` to `b`, `t` thick. */
  strut(mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, t: number, t2 = t): this {
    const g = new THREE.BoxGeometry(t, a.distanceTo(b), t2);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
    return this.geo(mat, g);
  }
  sphere(mat: THREE.Material, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, seg = 12, rx = 0, ry = 0, rz = 0): this {
    return this.geo(mat, new THREE.SphereGeometry(r, seg, Math.max(4, Math.round(seg * 0.6))), x, y, z, rx, ry, rz, sx, sy, sz);
  }
  /** A cone along +y (tip up) unless rotated. */
  cone(mat: THREE.Material, r: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 10): this {
    return this.geo(mat, new THREE.ConeGeometry(r, h, seg), x, y, z, rx, ry, rz);
  }
  torus(mat: THREE.Material, r: number, tube: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 16, arc = Math.PI * 2): this {
    return this.geo(mat, new THREE.TorusGeometry(r, tube, 6, seg, arc), x, y, z, rx, ry, rz);
  }
  /** A lathe (profile of [radius, y] points turned round the y axis). */
  lathe(mat: THREE.Material, profile: [number, number][], x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 16, sx = 1, sy = 1, sz = 1): this {
    return this.geo(mat, new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg), x, y, z, rx, ry, rz, sx, sy, sz);
  }

  /** One mesh per material into `parent` (returned, by material). */
  into(parent: THREE.Object3D): Map<THREE.Material, THREE.Mesh> {
    const out = new Map<THREE.Material, THREE.Mesh>();
    for (const [mat, list] of this.parts) {
      const geo = mergeGeometries(list)!;
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      parent.add(mesh);
      out.set(mat, mesh);
      for (const g of list) g.dispose();
    }
    this.parts.clear();
    return out;
  }
}
