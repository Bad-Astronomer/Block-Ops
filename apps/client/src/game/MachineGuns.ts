import * as THREE from 'three';
import { MG, MG_POSTS, mgStep, type MgHeat } from '@blockops/shared';

/**
 * The north's mounted machine guns on the client (owner, 2026-12-16; shared MG / MG_POSTS): a water-cooled gun on a
 * tripod behind a low sandbag wall, one at the back of each north comm trench. Broken (barrel down, no belt) until
 * someone repairs it. The gun turns to where its gunner looks, kicks when it fires and its jacket glows as it heats.
 * Server truth comes in 'zmg'; the gunner's own client fires it at once (the same heat model, mgStep) and the server
 * does the hitting.
 */
export interface MgState { ok: boolean; gunner: number; heat: number; over: boolean; yaw: number; pitch: number }

interface MgParts {
  root: THREE.Group;
  turn: THREE.Group;
  tilt: THREE.Group;
  belt: THREE.Object3D[];
  jacket: THREE.MeshLambertMaterial;
  flash: THREE.Mesh;
  flashT: number;
  kick: number;
  /** Shown aim (eases towards the gunner's). */
  yaw: number;
  pitch: number;
}

const BROKEN = { yaw: 0.35, pitch: -0.42 };
const MUZZLE_Z = -0.86;

export class MachineGuns {
  readonly group = new THREE.Group();
  readonly state: MgState[] = MG_POSTS.map(() => ({ ok: false, gunner: 0, heat: 0, over: false, yaw: 0, pitch: 0 }));
  /** Can they be repaired yet (wave 6, or the south sealed). */
  armed = false;
  private parts: MgParts[];
  /** The gun you're on: its heat as your client runs it. */
  private local: MgHeat = { heat: 0, over: false, cd: 0, idle: 9 };
  private localGun = -1;
  /** A gun just got repaired (for the sound and a puff). */
  onRepaired: (i: number, x: number, y: number, z: number) => void = () => {};

  constructor() {
    this.parts = MG_POSTS.map((post) => {
      const p = buildGun();
      p.root.position.set(post.p[0], post.p[1], post.p[2]);
      p.root.rotation.y = post.yaw;
      this.group.add(p.root);
      return p;
    });
    this.parts.forEach((_, i) => this.pose(i));
  }

  /** The gun player `id` is on, or −1. */
  gunOf(id: number): number {
    if (!id) return -1;
    for (let i = 0; i < this.state.length; i++) if (this.state[i]!.gunner === id) return i;
    return -1;
  }

  /** 'zmg' [armed, per gun: repaired, gunner, heat ×100, too hot, yaw ×100, pitch ×100]. `me`: your id. */
  onState(m: number[], me: number) {
    if (!Array.isArray(m)) return;
    this.armed = m[0] === 1;
    this.state.forEach((s, i) => {
      const o = 1 + i * 6;
      const ok = m[o] === 1;
      if (ok && !s.ok) {
        const post = MG_POSTS[i]!;
        this.onRepaired(i, post.p[0], post.p[1], post.p[2]);
      }
      s.ok = ok;
      s.gunner = m[o + 1] ?? 0;
      s.heat = (m[o + 2] ?? 0) / 100;
      s.over = m[o + 3] === 1;
      s.yaw = (m[o + 4] ?? 0) / 100;
      s.pitch = (m[o + 5] ?? 0) / 100;
      const p = this.parts[i]!;
      for (const b of p.belt) b.visible = ok;
    });
    // Your own gun: the server's heat wins when it's well off yours (or it says the gun's too hot).
    const mine = this.gunOf(me);
    if (mine !== this.localGun) {
      this.localGun = mine;
      if (mine >= 0) Object.assign(this.local, { heat: this.state[mine]!.heat, over: this.state[mine]!.over, cd: 0, idle: 9 });
    } else if (mine >= 0) {
      const s = this.state[mine]!;
      if (s.over && !this.local.over) { this.local.over = true; this.local.heat = s.heat; }
      else if (Math.abs(s.heat - this.local.heat) > 0.2) this.local.heat = s.heat;
    }
  }

  /** Your gun, one input tick: rounds it fires now (the server fires the same ones). */
  fireLocal(trigger: boolean, dt: number): number {
    if (this.localGun < 0) return 0;
    return mgStep(this.local, trigger, dt);
  }

  /** Your gun's heat (0..1) and whether it's too hot, for the HUD. */
  get localHeat(): { heat: number; over: boolean } {
    return this.local;
  }

  /** A round went off from gun `i`: the kick and the flash. */
  kick(i: number) {
    const p = this.parts[i];
    if (!p) return;
    p.kick = 1;
    p.flashT = 0.045;
    p.flash.visible = true;
    p.flash.rotation.z = Math.random() * Math.PI;
  }

  /** Where gun `i`'s muzzle is in the world. */
  muzzle(i: number, out: THREE.Vector3): THREE.Vector3 {
    const p = this.parts[i]!;
    p.tilt.updateWorldMatrix(true, false);
    return p.tilt.localToWorld(out.set(0, 0.02, MUZZLE_Z));
  }

  /**
   * Per frame. `myGun`/`myYaw`/`myPitch`: the gun you're on and where you look (it follows you at once); the others
   * ease towards their gunner's aim.
   */
  update(dt: number, myGun: number, myYaw: number, myPitch: number) {
    this.parts.forEach((p, i) => {
      const s = this.state[i]!;
      let ty: number, tp: number;
      if (!s.ok) { ty = BROKEN.yaw; tp = BROKEN.pitch; }
      else if (i === myGun) { ty = wrap(myYaw - MG_POSTS[i]!.yaw); tp = myPitch; }
      else if (s.gunner) { ty = wrap(s.yaw - MG_POSTS[i]!.yaw); tp = s.pitch; }
      else { ty = 0; tp = -0.08; }
      const k = i === myGun ? 1 : 1 - Math.exp(-dt * 10);
      p.yaw += (ty - p.yaw) * k;
      p.pitch += (tp - p.pitch) * k;
      p.kick = Math.max(0, p.kick - dt * 14);
      if (p.flashT > 0) { p.flashT -= dt; if (p.flashT <= 0) p.flash.visible = false; }
      this.pose(i);
      // The jacket goes from steel to a dull red glow as it heats (yours shows your own count).
      const heat = i === myGun ? this.local.heat : s.heat;
      p.jacket.emissive.setRGB(heat * heat * 0.55, heat * heat * 0.12, 0);
    });
  }

  private pose(i: number) {
    const p = this.parts[i]!;
    p.turn.rotation.y = p.yaw;
    p.tilt.rotation.x = p.pitch + p.kick * 0.018;
    p.tilt.position.z = p.kick * 0.035;
  }
}

function wrap(a: number): number {
  return a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
}

/**
 * A water-cooled machine gun on a tripod (forward = −z, the pivot at the origin, the trench floor MG_POSTS' height
 * below), behind a low wall of sandbags.
 */
function buildGun(): MgParts {
  const root = new THREE.Group();
  const steel = new THREE.MeshLambertMaterial({ color: 0x2a2c30 });
  const steelLt = new THREE.MeshLambertMaterial({ color: 0x3c3f44 });
  const jacket = new THREE.MeshLambertMaterial({ color: 0x4a4d40, emissive: 0x000000 });
  const wood = new THREE.MeshLambertMaterial({ color: 0x4a3a2a });
  const brass = new THREE.MeshLambertMaterial({ color: 0x8a7440 });
  const olive = new THREE.MeshLambertMaterial({ color: 0x4d5238 });
  const bag = new THREE.MeshLambertMaterial({ color: 0x77694c });
  const bagDk = new THREE.MeshLambertMaterial({ color: 0x5e5340 });
  const box = (parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const cyl = (parent: THREE.Object3D, r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, seg = 8) => {
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    g.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const floor = -(MG_POSTS[0]!.p[1] - MG_POSTS[0]!.seat[1]);
  // Sandbags: a low wall in front of the tripod, two courses, staggered.
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < (row ? 3 : 4); k++) {
      const x = -0.66 + (row ? 0.22 : 0) + k * 0.44;
      const b = box(root, 0.42, 0.2, 0.3, (k + row) % 2 ? bag : bagDk, x, floor + 0.1 + row * 0.19, -0.72 + (row ? 0.03 : 0));
      b.rotation.y = (k % 2 ? 1 : -1) * 0.05;
    }
  }
  // Tripod: a head under the pivot and three legs to the floor (two forward, one back).
  box(root, 0.14, 0.1, 0.14, steel, 0, -0.1, 0);
  for (const [lx, lz] of [[-0.42, -0.4], [0.42, -0.4], [0, 0.55]] as const) {
    const top = new THREE.Vector3(0, -0.12, 0), foot = new THREE.Vector3(lx, floor, lz);
    const len = top.distanceTo(foot);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, len, 0.045), steelLt);
    leg.position.copy(top).add(foot).multiplyScalar(0.5);
    leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), foot.clone().sub(top).normalize());
    root.add(leg);
  }
  // The gun: it turns (yaw) on the tripod head and tilts (pitch) on its cradle.
  const turn = new THREE.Group();
  root.add(turn);
  box(turn, 0.1, 0.08, 0.16, steel, 0, -0.04, 0); // cradle
  const tilt = new THREE.Group();
  turn.add(tilt);
  box(tilt, 0.15, 0.17, 0.44, steel, 0, 0.02, 0.06); // receiver
  box(tilt, 0.155, 0.03, 0.4, steelLt, 0, 0.115, 0.06); // top cover
  cyl(tilt, 0.068, 0.56, jacket, 0, 0.02, -0.44, 10); // water jacket
  for (const z of [-0.2, -0.68]) cyl(tilt, 0.074, 0.035, steelLt, 0, 0.02, z, 10); // jacket bands
  cyl(tilt, 0.028, 0.14, steel, 0, 0.02, -0.78); // muzzle
  cyl(tilt, 0.04, 0.05, steelLt, 0, 0.02, -0.84); // flash cone
  box(tilt, 0.03, 0.06, 0.03, steelLt, 0, 0.13, -0.66); // front sight
  box(tilt, 0.05, 0.05, 0.02, steelLt, 0, 0.15, 0.2); // rear sight
  // Spade grips at the back, the trigger between them.
  for (const s of [-1, 1]) box(tilt, 0.035, 0.12, 0.035, wood, s * 0.07, 0.0, 0.33);
  box(tilt, 0.17, 0.03, 0.03, steel, 0, 0.055, 0.31);
  // A steel shield with a sighting slot (two plates and a bar across).
  for (const s of [-1, 1]) box(tilt, 0.25, 0.4, 0.015, olive, s * 0.17, 0.0, -0.26);
  box(tilt, 0.6, 0.08, 0.015, olive, 0, -0.16, -0.26);
  // Ammo box on the left, a belt feeding in (only once it's working).
  const belt: THREE.Object3D[] = [];
  belt.push(box(tilt, 0.13, 0.17, 0.27, olive, -0.2, -0.08, 0.05));
  for (let k = 0; k < 5; k++) belt.push(box(tilt, 0.03, 0.05, 0.012, brass, -0.12 + k * 0.012, 0.0 - k * 0.012, 0.03 + (k % 2) * 0.01));
  // The muzzle flash: a small bright star, shown for a frame or two.
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ color: 0xffd38a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  flash.position.set(0, 0.02, MUZZLE_Z - 0.08);
  flash.visible = false;
  const side = flash.clone();
  side.rotation.y = Math.PI / 2;
  side.position.set(0, 0, 0);
  flash.add(side);
  tilt.add(flash);
  return { root, turn, tilt, belt, jacket, flash, flashT: 0, kick: 0, yaw: BROKEN.yaw, pitch: BROKEN.pitch };
}

/** Rounds per second, for the client's own sound pacing (MG.rpm). */
export const MG_RATE = MG.rpm / 60;
