import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MG, MG_POSTS, groundHeight, mgStep, type MgHeat, type MgPostDef } from '@blockops/shared';

/**
 * The north's mounted machine guns on the client (owner, 2026-12-16; shared MG / MG_POSTS): a water-cooled gun dug in
 * on the north front line (owner, 2026-12-17): its tripod planted on a level sandbag nest at the parapet, low cheek
 * walls of bags either side, the gunner on a stack of ammo boxes behind it. Broken (slewed round and slumped on the
 * bags, no belt) until someone repairs it. The gun turns to where its gunner looks; each round kicks it, flashes, feeds
 * the belt one link and throws a brass case out of its right side to rattle down on the bags; the jacket glows and
 * steams as it heats. Server truth comes in 'zmg'; the gunner's own client fires it at once (the same heat model,
 * mgStep) and the server does the hitting.
 *
 * Draw calls (60 fps on an M4 Air): every static piece of a post (the nest, platform, tripod) is merged into one mesh
 * per material, the gun's body likewise; the cases are one instanced mesh for all three guns.
 */
export interface MgState { ok: boolean; gunner: number; heat: number; over: boolean; yaw: number; pitch: number }

interface MgParts {
  root: THREE.Group;
  turn: THREE.Group;
  tilt: THREE.Group;
  /** The ammo box and the belt (shown once it works); the belt's links slide along one pitch per round. */
  belt: THREE.Object3D[];
  links: THREE.Group;
  jacket: THREE.MeshLambertMaterial;
  flash: THREE.Mesh;
  flashT: number;
  kick: number;
  /** Shown aim (eases towards the gunner's). */
  yaw: number;
  pitch: number;
  /** Rounds fired (the belt's feed) and the time to its next wisp of steam. */
  fed: number;
  steamT: number;
}

const BROKEN = { yaw: 0.45, pitch: -0.06 }; // (slumped on the nest's bags)
const MUZZLE_Z = -0.86;
const LINK = 0.024;
/** Spent cases: how many can be in the air at once (all guns), how long one lies on the bags. */
const CASES = 72;
const CASE_LIFE = 2.2;

const MAT = {
  steel: new THREE.MeshLambertMaterial({ color: 0x2a2c30 }),
  steelLt: new THREE.MeshLambertMaterial({ color: 0x3c3f44 }),
  wood: new THREE.MeshLambertMaterial({ color: 0x4a3a2a }),
  brass: new THREE.MeshLambertMaterial({ color: 0x9a7f42, emissive: 0x1c1405 }),
  olive: new THREE.MeshLambertMaterial({ color: 0x4d5238 }),
  bag: new THREE.MeshLambertMaterial({ color: 0x77694c }),
  bagDk: new THREE.MeshLambertMaterial({ color: 0x5e5340 }),
  crate: new THREE.MeshLambertMaterial({ color: 0x5a4a34 }),
  crateDk: new THREE.MeshLambertMaterial({ color: 0x46392a }),
  plank: new THREE.MeshLambertMaterial({ color: 0x6a5238 }),
  stencil: new THREE.MeshLambertMaterial({ color: 0x2c2a24 }),
  oliveLt: new THREE.MeshLambertMaterial({ color: 0x626a48 }),
  pale: new THREE.MeshLambertMaterial({ color: 0xb4ad94, emissive: 0x141310 }),
  rubber: new THREE.MeshLambertMaterial({ color: 0x1c1c1b }),
  rope: new THREE.MeshLambertMaterial({ color: 0x86744f }),
  iron: new THREE.MeshLambertMaterial({ color: 0x1f2023 }),
  // The map's own earth and revetment timber (Mudline's mudDark / plankDark), for the steps.
  mud: new THREE.MeshLambertMaterial({ color: 0x4a3c2f }),
  revet: new THREE.MeshLambertMaterial({ color: 0x56463a }),
};
type MatKey = keyof typeof MAT;

/** Collects boxes and cylinders by material, then merges them into one mesh per material. */
class Builder {
  private parts = new Map<MatKey, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private add(mat: MatKey, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.e.set(rx, ry, rz);
    g.applyMatrix4(this.m.compose(new THREE.Vector3(x, y, z), this.q.setFromEuler(this.e), new THREE.Vector3(1, 1, 1)));
    g.deleteAttribute('uv');
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }
  box(mat: MatKey, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.add(mat, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  }
  /** A cylinder along z. */
  cyl(mat: MatKey, r: number, len: number, x: number, y: number, z: number, seg = 8) {
    this.add(mat, new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2), x, y, z);
  }
  /** A cylinder (or a cone: r0 at the −end, r1 at the +end) along x, y or z. */
  tube(mat: MatKey, r0: number, r1: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', seg = 10) {
    const g = new THREE.CylinderGeometry(r1, r0, len, seg); // (CylinderGeometry: radiusTop is the +y end)
    if (axis === 'z') g.rotateX(Math.PI / 2);
    else if (axis === 'x') g.rotateZ(-Math.PI / 2);
    this.add(mat, g, x, y, z);
  }
  /** A box from `a` to `b` (a leg, a strut), `t` thick. */
  strut(mat: MatKey, a: THREE.Vector3, b: THREE.Vector3, t: number) {
    const g = new THREE.BoxGeometry(t, a.distanceTo(b), t);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
    g.deleteAttribute('uv');
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }
  /** One mesh per material into `parent`. */
  into(parent: THREE.Object3D) {
    for (const [k, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list)!, MAT[k]);
      parent.add(mesh);
      for (const g of list) g.dispose();
    }
    this.parts.clear();
  }
}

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
  /** A wisp of steam off a hot jacket (the effects' puff). */
  onSteam: (x: number, y: number, z: number) => void = () => {};

  // Spent cases: one instanced mesh, a ring of slots.
  private cases: THREE.InstancedMesh;
  private cx = new Float32Array(CASES * 3);
  private cv = new Float32Array(CASES * 3);
  private cr = new Float32Array(CASES * 3);
  private cs = new Float32Array(CASES * 3);
  private cage = new Float32Array(CASES).fill(CASE_LIFE);
  private cfloor = new Float32Array(CASES);
  private caseNext = 0;
  private tm = new THREE.Matrix4();
  private tq = new THREE.Quaternion();
  private te = new THREE.Euler();
  private tv = new THREE.Vector3();
  private tw = new THREE.Vector3();
  private ts = new THREE.Vector3(1, 1, 1);

  constructor() {
    this.parts = MG_POSTS.map((post) => {
      const p = buildGun(post);
      p.root.position.set(post.p[0], post.p[1], post.p[2]);
      p.root.rotation.y = post.yaw;
      this.group.add(p.root);
      this.group.add(buildEmplacement(post));
      return p;
    });
    this.parts.forEach((_, i) => this.pose(i));
    this.cases = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.05, 6).rotateX(Math.PI / 2), MAT.brass, CASES);
    this.cases.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cases.frustumCulled = false;
    this.cases.count = 0;
    this.group.add(this.cases);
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

  /** A round went off from gun `i`: the kick, the flash, the belt feeds a link and a case flies out of the right. */
  kick(i: number) {
    const p = this.parts[i];
    if (!p) return;
    p.kick = 1;
    p.flashT = 0.045;
    p.flash.visible = true;
    p.flash.rotation.z = Math.random() * Math.PI;
    p.fed++;
    p.links.position.x = (p.fed % 2) * LINK; // (the links step across one pitch and back: the next one along)
    this.eject(i);
  }

  /** A spent case out of the right side of gun `i`'s receiver: up, out and a little back, spinning. */
  private eject(i: number) {
    const p = this.parts[i]!;
    const k = this.caseNext;
    this.caseNext = (k + 1) % CASES;
    p.tilt.updateWorldMatrix(true, false);
    const at = p.tilt.localToWorld(this.tv.set(0.085, 0.03, 0.04));
    p.tilt.getWorldQuaternion(this.tq);
    // (Gently enough that they land on the bags inside the right cheek wall: about half a metre out.)
    const v = this.tw.set(0.8 + Math.random() * 0.6, 1.2 + Math.random() * 0.6, 0.25 + Math.random() * 0.3).applyQuaternion(this.tq);
    this.cx.set([at.x, at.y, at.z], k * 3);
    this.cv.set([v.x, v.y, v.z], k * 3);
    this.cr.set([Math.random() * 3, Math.random() * 3, Math.random() * 3], k * 3);
    this.cs.set([(Math.random() - 0.5) * 40, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 40], k * 3);
    this.cage[k] = 0;
    // Where it lands: the nest and the parapet are level (the tripod's feet), the trench floor beyond them.
    this.cfloor[k] = MG_POSTS[i]!.feet + 0.007;
  }

  /** Gun `i`'s spade grips in the world (a gunner's hands go there). */
  grips(i: number, l: THREE.Vector3, r: THREE.Vector3) {
    const p = this.parts[i]!;
    p.tilt.updateWorldMatrix(true, false);
    p.tilt.localToWorld(l.set(-0.07, 0.0, 0.34));
    p.tilt.localToWorld(r.set(0.07, 0.0, 0.34));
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
      // The jacket goes from steel to a dull red glow as it heats (yours shows your own count), and steams when hot.
      const heat = i === myGun ? this.local.heat : s.heat;
      p.jacket.emissive.setRGB(heat * heat * 0.55, heat * heat * 0.12, 0);
      p.steamT -= dt;
      if (heat > 0.55 && p.steamT <= 0) {
        p.steamT = 0.5 - heat * 0.3 + Math.random() * 0.15;
        p.tilt.updateWorldMatrix(true, false);
        const at = p.tilt.localToWorld(this.tv.set(0, 0.09, -0.3 - Math.random() * 0.25));
        this.onSteam(at.x, at.y, at.z);
      }
    });
    this.updateCases(dt);
  }

  private updateCases(dt: number) {
    let n = 0;
    for (let k = 0; k < CASES; k++) {
      if (this.cage[k]! >= CASE_LIFE) continue;
      this.cage[k]! += dt;
      const o = k * 3;
      const c = this.cx, v = this.cv;
      v[o + 1]! -= 9.8 * dt;
      c[o]! += v[o]! * dt; c[o + 1]! += v[o + 1]! * dt; c[o + 2]! += v[o + 2]! * dt;
      if (c[o + 1]! < this.cfloor[k]! && v[o + 1]! < 0) {
        // On the bags: a bounce that dies fast, then it lies there.
        c[o + 1] = this.cfloor[k]!;
        v[o + 1] = Math.abs(v[o + 1]!) > 0.8 ? -v[o + 1]! * 0.3 : 0;
        v[o]! *= 0.45; v[o + 2]! *= 0.45;
        for (let a = 0; a < 3; a++) this.cs[o + a]! *= 0.4;
      }
      for (let a = 0; a < 3; a++) this.cr[o + a]! += this.cs[o + a]! * dt;
      // Settled ones lie flat (spin only round their long axis on the way down).
      this.te.set(this.cr[o]!, this.cr[o + 1]!, this.cr[o + 2]!);
      this.tq.setFromEuler(this.te);
      const fade = this.cage[k]! > CASE_LIFE - 0.3 ? Math.max(0.01, (CASE_LIFE - this.cage[k]!) / 0.3) : 1;
      this.tm.compose(this.tv.set(c[o]!, c[o + 1]!, c[o + 2]!), this.tq, this.ts.set(fade, fade, fade));
      this.cases.setMatrixAt(n++, this.tm);
    }
    this.cases.count = n;
    if (n) this.cases.instanceMatrix.needsUpdate = true;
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
 * A water-cooled machine gun on a tripod (forward = −z, the pivot at the origin). The tripod's three feet stand on one
 * level sandbag top (MgPostDef.feet): two forward on the parapet, one back on the nest, each on a foot plate.
 */
function buildGun(post: MgPostDef): MgParts {
  const root = new THREE.Group();
  const base = new Builder();
  const foot = post.feet - post.p[1];
  // Tripod: a head under the pivot with a traversing ring, three legs splayed out to foot plates on the bags.
  base.box('steel', 0.15, 0.1, 0.15, 0, -0.1, 0);
  base.cyl('steelLt', 0.1, 0.03, 0, -0.06, 0, 12);
  const head = new THREE.Vector3(0, -0.13, 0);
  for (const [lx, lz] of [[-0.44, -0.4], [0.44, -0.4], [0, 0.5]] as const) {
    const f = new THREE.Vector3(lx, foot + 0.02, lz);
    base.strut('steelLt', head, f, 0.045);
    // The leg's lower half, a thinner slide-out section (a tripod's adjustable leg).
    base.strut('steel', head.clone().lerp(f, 0.55), f, 0.032);
    base.box('steel', 0.11, 0.018, 0.11, lx, foot + 0.009, lz); // foot plate
  }
  // A cross brace between the front legs.
  base.strut('steel', new THREE.Vector3(-0.27, foot * 0.6 - 0.05, -0.25), new THREE.Vector3(0.27, foot * 0.6 - 0.05, -0.25), 0.025);
  // The legs' clamps (where the slide-out section locks) and a small sandbag weighing down each front foot.
  for (const [lx, lz] of [[-0.44, -0.4], [0.44, -0.4], [0, 0.5]] as const) {
    const c = head.clone().lerp(new THREE.Vector3(lx, foot + 0.02, lz), 0.55);
    base.box('iron', 0.065, 0.05, 0.065, c.x, c.y, c.z);
    base.box('steelLt', 0.02, 0.02, 0.05, c.x + 0.04, c.y, c.z); // its wing nut
  }
  for (const s of [-1, 1]) {
    base.box('bag', 0.24, 0.07, 0.15, s * 0.44, foot + 0.05, -0.4, 0, s * 0.3, 0);
    base.box('bagDk', 0.2, 0.03, 0.12, s * 0.44, foot + 0.095, -0.4, 0, s * 0.3, 0);
  }
  // The traversing dial round the head: a ring with tick marks, and the clamp lever.
  base.tube('iron', 0.125, 0.125, 0.02, 0, -0.085, 0, 'y', 16);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    base.box('pale', 0.006, 0.022, 0.018, Math.sin(a) * 0.126, -0.085, Math.cos(a) * 0.126, 0, a, 0);
  }
  base.box('steelLt', 0.02, 0.02, 0.12, 0.13, -0.1, 0.06, 0, 0.5, 0);
  base.tube('rubber', 0.014, 0.014, 0.04, 0.16, -0.1, 0.12, 'z', 8);
  // A spare ammo box (a carry handle, a hinged lid, a latch, a stencilled band) and the jacket's water can (a handle
  // and a spout) on the bags beside it; a rolled-up spare belt on the can.
  base.box('olive', 0.27, 0.17, 0.13, -0.55, foot + 0.085, 0.25, 0, 0.3, 0);
  base.box('oliveLt', 0.28, 0.025, 0.14, -0.55, foot + 0.18, 0.25, 0, 0.3, 0);
  base.box('steelLt', 0.03, 0.02, 0.11, -0.55, foot + 0.2, 0.25, 0, 0.3, 0);
  base.box('pale', 0.16, 0.035, 0.004, -0.55 + Math.sin(0.3) * -0.067, foot + 0.1, 0.25 - Math.cos(0.3) * 0.067, 0, 0.3, 0);
  base.box('iron', 0.025, 0.04, 0.01, -0.55 + Math.sin(0.3) * -0.068, foot + 0.15, 0.25 - Math.cos(0.3) * 0.068, 0, 0.3, 0);
  base.box('olive', 0.18, 0.26, 0.12, 0.5, foot + 0.13, 0.3, 0, -0.2, 0);
  base.box('oliveLt', 0.19, 0.02, 0.13, 0.5, foot + 0.26, 0.3, 0, -0.2, 0);
  base.box('olive', 0.19, 0.012, 0.13, 0.5, foot + 0.09, 0.3, 0, -0.2, 0); // a pressed rib round it
  base.cyl('steel', 0.022, 0.05, 0.5, foot + 0.28, 0.3);
  base.tube('steelLt', 0.012, 0.012, 0.12, 0.5, foot + 0.3, 0.27, 'x', 8); // the handle
  base.tube('steel', 0.016, 0.01, 0.07, 0.58, foot + 0.21, 0.32, 'x', 8); // the spout
  base.tube('olive', 0.045, 0.045, 0.06, 0.5, foot + 0.31, 0.33, 'x', 12); // the rolled belt
  base.into(root);

  // The gun: it turns (yaw) on the tripod head and tilts (pitch) on its cradle.
  const turn = new THREE.Group();
  root.add(turn);
  const tb = new Builder();
  tb.box('steel', 0.1, 0.08, 0.16, 0, -0.04, 0); // cradle
  tb.into(turn);
  const tilt = new THREE.Group();
  turn.add(tilt);
  const g = new Builder();
  // The receiver: a long box with its side plates, rivets in rows, the feed block on the left where the belt goes in,
  // the fusee spring's case on the left, the crank handle on the right, the hinged top cover.
  g.box('steel', 0.15, 0.17, 0.44, 0, 0.02, 0.06); // receiver
  g.box('steelLt', 0.155, 0.03, 0.4, 0, 0.115, 0.06); // top cover
  g.tube('iron', 0.016, 0.016, 0.16, 0, 0.115, 0.27, 'x', 8); // its hinge at the back
  g.box('steelLt', 0.07, 0.012, 0.18, 0, 0.134, 0.04); // a raised rib down the top cover
  for (const s of [-1, 1]) {
    g.box('steelLt', 0.008, 0.11, 0.34, s * 0.079, 0.02, 0.07); // the side plate
    for (let k = 0; k < 6; k++) for (const y of [-0.03, 0.07]) g.box('iron', 0.01, 0.014, 0.014, s * 0.084, y, -0.08 + k * 0.058);
  }
  g.box('steelLt', 0.02, 0.05, 0.1, 0.087, 0.03, 0.04); // ejection port, right side
  g.box('iron', 0.006, 0.035, 0.08, 0.092, 0.03, 0.04); // (its dark mouth)
  // The crank on the right: a lever along the side, its knob, and the fusee case on the left.
  g.box('steel', 0.02, 0.03, 0.16, 0.1, 0.07, 0.14, 0.25, 0, 0);
  g.tube('rubber', 0.018, 0.018, 0.04, 0.12, 0.09, 0.07, 'x', 8);
  g.box('steelLt', 0.035, 0.06, 0.15, -0.095, -0.02, 0.17);
  g.box('iron', 0.04, 0.012, 0.15, -0.095, 0.015, 0.17);
  // The feed block (left, just ahead of the grips' line) with its pawl cover.
  g.box('steelLt', 0.07, 0.09, 0.09, -0.1, 0.03, 0.03);
  g.box('iron', 0.05, 0.02, 0.07, -0.1, 0.085, 0.03);
  // The jacket's front and back caps, its fluted skin (ribs along it), the steam tube out the side, the filler cap.
  g.tube('steelLt', 0.078, 0.078, 0.04, 0, 0.02, -0.17, 'z', 12);
  g.tube('steelLt', 0.078, 0.07, 0.05, 0, 0.02, -0.71, 'z', 12);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    g.box('steel', 0.012, 0.012, 0.5, Math.sin(a) * 0.069, 0.02 + Math.cos(a) * 0.069, -0.44, 0, 0, -a);
  }
  for (const z of [-0.32, -0.56]) g.tube('steelLt', 0.074, 0.074, 0.025, 0, 0.02, z, 'z', 12); // jacket bands
  g.tube('steelLt', 0.012, 0.012, 0.06, 0, 0.1, -0.56, 'y', 8); // the jacket's filler cap
  g.tube('steelLt', 0.02, 0.02, 0.02, 0, 0.135, -0.56, 'y', 10);
  g.tube('steel', 0.012, 0.012, 0.1, -0.08, 0.0, -0.66, 'x', 8); // the steam tube's union
  g.strut('rubber', new THREE.Vector3(-0.13, 0.0, -0.66), new THREE.Vector3(-0.17, -0.12, -0.6), 0.022);
  g.strut('rubber', new THREE.Vector3(-0.17, -0.12, -0.6), new THREE.Vector3(-0.19, -0.2, -0.48), 0.022);
  // The muzzle: a barrel bearing, a coned flash hider, a front sight on a little blade.
  g.cyl('steel', 0.03, 0.1, 0, 0.02, -0.77);
  g.tube('steelLt', 0.036, 0.036, 0.02, 0, 0.02, -0.75, 'z', 10);
  g.tube('steel', 0.03, 0.05, 0.08, 0, 0.02, -0.84, 'z', 10);
  g.tube('iron', 0.032, 0.032, 0.012, 0, 0.02, -0.876, 'z', 10);
  g.box('steelLt', 0.012, 0.06, 0.03, 0, 0.12, -0.68); // front sight blade
  g.box('steelLt', 0.03, 0.02, 0.05, 0, 0.09, -0.68);
  // The rear sight: a ladder leaf on a hinge, its slide.
  for (const s of [-1, 1]) g.box('steelLt', 0.008, 0.07, 0.012, s * 0.022, 0.17, 0.2, -0.15, 0, 0);
  g.box('steelLt', 0.05, 0.012, 0.016, 0, 0.2, 0.196);
  g.box('iron', 0.06, 0.012, 0.03, 0, 0.138, 0.2);
  // Spade grips at the back (turned wooden handles, steel caps), the thumb trigger between them, the safety catch.
  g.box('steel', 0.2, 0.03, 0.035, 0, 0.055, 0.31);
  g.box('steel', 0.2, 0.025, 0.03, 0, -0.06, 0.31);
  for (const s of [-1, 1]) {
    g.tube('wood', 0.02, 0.02, 0.09, s * 0.085, 0.0, 0.33, 'y', 10);
    for (const y of [0.05, -0.05]) g.tube('steelLt', 0.023, 0.023, 0.012, s * 0.085, y, 0.33, 'y', 10);
  }
  g.box('steelLt', 0.05, 0.04, 0.012, 0, 0.0, 0.325, 0.3, 0, 0); // thumb trigger
  g.box('iron', 0.02, 0.03, 0.02, 0, 0.035, 0.32);
  // A steel shield: two plates with a sighting slot between them and a bar across, a folded lip along the top, a
  // chipped paint patch or two, rivets round its edges, and a lower apron.
  for (const s of [-1, 1]) {
    g.box('olive', 0.25, 0.4, 0.015, s * 0.17, 0.0, -0.26);
    g.box('olive', 0.25, 0.02, 0.04, s * 0.17, 0.2, -0.272, -0.5, 0, 0); // the top lip, turned forward
    for (const y of [-0.17, -0.06, 0.06, 0.17]) g.box('steelLt', 0.018, 0.018, 0.02, s * 0.28, y, -0.265);
    for (const x of [0.08, 0.18]) g.box('steelLt', 0.018, 0.018, 0.02, s * x, 0.18, -0.265);
    g.box('oliveLt', 0.07, 0.05, 0.003, s * 0.2, 0.08 - s * 0.05, -0.269);
    g.box('steelLt', 0.012, 0.36, 0.02, s * 0.052, 0.0, -0.262); // the slot's edging
  }
  g.box('olive', 0.6, 0.08, 0.015, 0, -0.16, -0.26);
  g.box('steelLt', 0.09, 0.02, 0.02, 0, 0.03, -0.262); // the bar across the slot
  g.box('pale', 0.07, 0.02, 0.003, -0.17, -0.16, -0.269); // a stencilled number on the apron
  g.box('pale', 0.03, 0.02, 0.003, -0.1, -0.16, -0.269);
  // The shield's brackets back to the jacket's rear cap.
  for (const s of [-1, 1]) g.strut('steel', new THREE.Vector3(s * 0.12, -0.08, -0.255), new THREE.Vector3(s * 0.05, -0.02, -0.18), 0.02);
  g.into(tilt);
  // The elevating screw: from the tripod's back up to the gun's rear (turns with it, so it lives in `turn`).
  const eb = new Builder();
  eb.tube('steelLt', 0.014, 0.014, 0.14, 0, -0.1, 0.21, 'y', 8);
  eb.tube('iron', 0.03, 0.03, 0.03, 0, -0.17, 0.21, 'y', 10);
  eb.into(turn);
  // The water jacket (its own material: it glows as it heats).
  const jacket = new THREE.MeshLambertMaterial({ color: 0x4a4d40, emissive: 0x000000 });
  const jm = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.56, 10).rotateX(Math.PI / 2), jacket);
  jm.position.set(0, 0.02, -0.44);
  tilt.add(jm);
  // Ammo box on the left and the belt feeding in (shown once it works): brass rounds on a canvas strip.
  const belt: THREE.Object3D[] = [];
  const box = new THREE.Group();
  box.position.set(-0.2, -0.08, 0.05);
  const ab = new Builder();
  ab.box('olive', 0.13, 0.17, 0.27, 0, 0, 0);
  ab.box('oliveLt', 0.135, 0.02, 0.275, 0, 0.09, 0); // its lid
  ab.box('olive', 0.134, 0.012, 0.274, 0, -0.03, 0); // a pressed rib
  ab.box('steelLt', 0.03, 0.015, 0.1, 0, 0.105, 0); // the carry handle
  ab.box('iron', 0.012, 0.04, 0.025, -0.068, 0.06, 0.08); // the latch
  ab.box('pale', 0.003, 0.04, 0.13, -0.067, -0.005, -0.02); // a stencilled band
  ab.into(box);
  tilt.add(box);
  belt.push(box);
  const links = new THREE.Group();
  const lb = new Builder();
  for (let k = 0; k < 8; k++) {
    const x = -0.205 + k * LINK, y = 0.01 + Math.max(0, 3 - k) * -0.014;
    lb.box('olive', 0.02, 0.012, 0.075, x, y - 0.01, 0.04);
    lb.cyl('brass', 0.006, 0.07, x, y, 0.04, 6);
  }
  lb.into(links);
  tilt.add(links);
  belt.push(links);
  // The muzzle flash: a small bright star, shown for a frame or two.
  // The muzzle flash: a small star facing out and two crossed blades along the barrel (a flat square read as a sign
  // from the side), each a diamond (a square turned 45°), shown for a frame or two.
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd38a, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15).rotateZ(Math.PI / 4), flashMat);
  flash.position.set(0, 0.02, MUZZLE_Z - 0.03);
  flash.visible = false;
  for (const rz of [0, Math.PI / 2]) {
    const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.26).rotateX(Math.PI / 2).rotateY(Math.PI / 2).rotateZ(rz), flashMat);
    blade.position.z = -0.1;
    flash.add(blade);
  }
  tilt.add(flash);
  return { root, turn, tilt, belt, links, jacket, flash, flashT: 0, kick: 0, yaw: BROKEN.yaw, pitch: BROKEN.pitch, fed: 0, steamT: 0 };
}

/**
 * The dug-in post round a gun (world space; the gun faces +z): the nest (sandbags filling the fire step's front edge up
 * to the parapet, under the tripod's back leg), low cheek walls of bags either side of the gun and a course under its
 * barrel, and behind it the gunner's timber stand (corner posts, plank facing, a duckboard deck) with steps up to it
 * cut in the earth and revetted like the fire steps (owner 2026-12-18 / 19: walk up, no jumping).
 */
function buildEmplacement(post: MgPostDef): THREE.Group {
  const g = new THREE.Group();
  const b = new Builder();
  let seed = Math.floor(Math.abs(post.p[0]) * 100) + 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  /**
   * One sandbag: a slab with a slightly smaller one on top (a rounded, slumped look), a touch off square. `l` along
   * its length (x, or z when `alongZ`), `h` tall, `d` deep.
   */
  const sandbag = (cx: number, y: number, cz: number, l: number, h: number, d: number, alongZ: boolean) => {
    const mat = rnd() < 0.5 ? 'bag' : 'bagDk';
    const ry = (alongZ ? Math.PI / 2 : 0) + (rnd() - 0.5) * 0.14, rz = (rnd() - 0.5) * 0.05;
    b.box(mat, l, h * 0.8, d, cx, y + h * 0.4, cz, 0, ry, rz);
    b.box(mat, l * 0.86, h * 0.25, d * 0.78, cx, y + h * 0.86, cz, 0, ry, rz);
  };
  /** A course of bags filling [x0, x1] × [z0, z1] at height y, laid along x (or z). */
  const course = (x0: number, x1: number, y: number, z0: number, z1: number, h: number, alongZ: boolean, stagger: boolean) => {
    const len = alongZ ? z1 - z0 : x1 - x0, d = alongZ ? x1 - x0 : z1 - z0;
    const bagL = 0.44;
    const n = Math.max(1, Math.round(len / bagL));
    const w = len / n;
    const off = stagger ? w / 2 : 0;
    for (let k = 0; k < n + (stagger ? 1 : 0); k++) {
      let c0 = k * w - off, c1 = c0 + w;
      c0 = Math.max(0, c0); c1 = Math.min(len, c1);
      if (c1 - c0 < 0.12) continue;
      const c = (c0 + c1) / 2;
      // Rows of bags across the depth when it's deep (the nest), each bag about 0.26 deep.
      const rows = Math.max(1, Math.round(d / 0.28));
      for (let r = 0; r < rows; r++) {
        const dc = (r + 0.5) * (d / rows);
        if (alongZ) sandbag(x0 + dc, y, z0 + c, c1 - c0 - 0.025, h, d / rows - 0.025, true);
        else sandbag(x0 + c, y, z0 + dc, c1 - c0 - 0.025, h, d / rows - 0.025, false);
      }
    }
  };
  // The nest: courses from the fire step up to the parapet's top, staggered.
  const [nx0, ny0, nz0, nx1, ny1, nz1] = post.nest;
  const courses = Math.round((ny1 - ny0) / 0.15);
  const ch = (ny1 - ny0) / courses;
  for (let r = 0; r < courses; r++) course(nx0, nx1, ny0 + r * ch, nz0, nz1, ch, false, r % 2 === 1);
  // Cheek walls either side of the gun (owner, 2026-12-19: much beefier bags, fat and tall, standing on the ground,
  // not floating; the wall itself no higher than it was, so the gun's view stays clear): a course of big bags, two
  // deep, on plain earth that goes down to whatever is under it (the parapet, the fire step, the trench floor); and a
  // course of them under the barrel at the front. Few, big pieces: less detail.
  const x = post.p[0], zf = post.p[2], top = post.feet;
  const BAG_L = 0.55, BAG_H = 0.3, CHEEK_TOP = top + 0.33;
  const bag = (cx: number, y: number, cz: number, l: number, d: number, alongZ: boolean) => {
    const mat = rnd() < 0.5 ? 'bag' : 'bagDk';
    const ry = (alongZ ? Math.PI / 2 : 0) + (rnd() - 0.5) * 0.08;
    b.box(mat, l, BAG_H * 0.82, d, cx, y + BAG_H * 0.41, cz, 0, ry, (rnd() - 0.5) * 0.03);
    b.box(mat, l * 0.9, BAG_H * 0.22, d * 0.84, cx, y + BAG_H * 0.88, cz, 0, ry, 0);
  };
  for (const sgn of [-1, 1]) {
    const z0 = zf - 1.0, z1 = zf + 0.75;
    const n = Math.max(1, Math.round((z1 - z0) / BAG_L));
    const l = (z1 - z0) / n;
    for (const [xi, xo] of [[0.8, 1.08], [1.08, 1.36]] as const) {
      const cx = x + sgn * (xi + xo) / 2, d = xo - xi - 0.02;
      for (let k = 0; k < n; k++) {
        const cz = z0 + (k + 0.5) * l;
        // The lowest ground under this bag (so none of it hangs in the air).
        let g = Infinity;
        for (const dz of [-l / 2 + 0.03, 0, l / 2 - 0.03]) for (const dx of [-d / 2, d / 2]) g = Math.min(g, groundHeight(cx + dx, cz + dz));
        g = Math.max(g, -2);
        // Only the top course is bags (owner, 2026-12-19); under it, plain earth down to the ground, like the trench wall.
        const bagY = CHEEK_TOP - BAG_H;
        if (bagY - g > 0.02) b.box('mud', d + 0.02, bagY - g, l + 0.005, cx, (g + bagY) / 2, cz);
        bag(cx, Math.max(g, bagY), cz, l - 0.03, d, true);
      }
    }
  }
  course(x - 0.8, x + 0.8, top, zf + 0.5, zf + 0.88, 0.26, false, false);
  // The gunner's firing stand: four corner posts, plank facing on the three open sides, a duckboard deck.
  const [px0, py0, pz0, px1, py1, pz1] = post.platform;
  for (const cx of [px0 + 0.05, px1 - 0.05]) for (const cz of [pz0 + 0.05, pz1 - 0.05]) b.box('wood', 0.1, py1 - py0, 0.1, cx, (py0 + py1) / 2, cz);
  const planks = Math.round((py1 - py0) / 0.21);
  const ph = (py1 - py0) / planks;
  for (let k = 0; k < planks; k++) {
    const y = py0 + (k + 0.5) * ph, tint = (k % 3 === 1 ? 'crateDk' : 'plank') as MatKey;
    b.box(tint, px1 - px0 - 0.02, ph - 0.035, 0.04, (px0 + px1) / 2, y, pz0 - 0.005, 0, 0, (rnd() - 0.5) * 0.02); // trench side
    for (const sx of [px0 - 0.005, px1 + 0.005]) b.box(tint, 0.04, ph - 0.035, pz1 - pz0 - 0.12, sx, y, (pz0 + pz1) / 2, (rnd() - 0.5) * 0.02, 0, 0);
  }
  const deck = Math.max(1, Math.round((pz1 - pz0) / 0.16));
  for (let k = 0; k < deck; k++) b.box(k % 2 ? 'plank' : 'crate', px1 - px0 + 0.06, 0.035, (pz1 - pz0) / deck - 0.035, (px0 + px1) / 2, py1 + 0.017, pz0 + (k + 0.5) * ((pz1 - pz0) / deck));
  for (const cx of [px0 + 0.12, px1 - 0.12]) b.box('crateDk', 0.06, 0.03, pz1 - pz0, cx, py1 + 0.045, (pz0 + pz1) / 2); // the deck's battens
  // The steps up to it (owner, 2026-12-19: like the rest of the trench, not a stack of crates): cut in the earth, each
  // riser faced with a revetment plank and pegged, the way the map's fire steps are.
  for (const [sx0, sy0, sz0, sx1, sy1, sz1] of post.steps) {
    const cx = (sx0 + sx1) / 2, cz = (sz0 + sz1) / 2;
    b.box('mud', sx1 - sx0, sy1 - sy0, sz1 - sz0, cx, (sy0 + sy1) / 2, cz);
    const rise = Math.min(0.42, sy1 - sy0);
    b.box('revet', sx1 - sx0 + 0.02, rise, 0.04, cx, sy1 - rise / 2, sz0 - 0.015); // the riser's plank
    b.box('revet', sx1 - sx0 + 0.02, 0.03, 0.06, cx, sy1 - 0.012, sz0 + 0.01); // its top edge
    for (const ex of [sx0 + 0.06, sx1 - 0.06]) b.box('wood', 0.05, rise + 0.06, 0.05, ex, sy1 - rise / 2 + 0.02, sz0 - 0.04); // pegs
  }
  b.into(g);
  return g;
}

/** Rounds per second, for the client's own sound pacing (MG.rpm). */
export const MG_RATE = MG.rpm / 60;
