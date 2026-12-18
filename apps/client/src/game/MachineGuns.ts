import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MG, MG_POSTS, mgStep, type MgHeat, type MgPostDef } from '@blockops/shared';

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
  // A spare ammo box and the water can for the jacket on the bags beside it.
  base.box('olive', 0.27, 0.17, 0.13, -0.55, foot + 0.085, 0.25, 0, 0.3, 0);
  base.box('steelLt', 0.03, 0.02, 0.11, -0.55, foot + 0.18, 0.25, 0, 0.3, 0);
  base.box('olive', 0.18, 0.26, 0.12, 0.5, foot + 0.13, 0.3, 0, -0.2, 0);
  base.cyl('steel', 0.022, 0.05, 0.5, foot + 0.28, 0.3);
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
  g.box('steel', 0.15, 0.17, 0.44, 0, 0.02, 0.06); // receiver
  g.box('steelLt', 0.155, 0.03, 0.4, 0, 0.115, 0.06); // top cover
  g.box('steelLt', 0.02, 0.05, 0.1, 0.085, 0.03, 0.04); // ejection port, right side
  g.box('steel', 0.03, 0.03, 0.08, -0.09, 0.06, 0.14); // cocking handle
  for (const z of [-0.2, -0.68]) g.cyl('steelLt', 0.074, 0.035, 0, 0.02, z, 10); // jacket bands
  g.cyl('steel', 0.028, 0.14, 0, 0.02, -0.78); // muzzle
  g.cyl('steelLt', 0.04, 0.05, 0, 0.02, -0.84); // flash cone
  g.cyl('steelLt', 0.012, 0.06, 0, 0.1, -0.56); // the jacket's filler cap
  g.box('steelLt', 0.03, 0.06, 0.03, 0, 0.13, -0.66); // front sight
  g.box('steelLt', 0.05, 0.05, 0.02, 0, 0.15, 0.2); // rear sight
  // Spade grips at the back, the trigger between them.
  for (const s of [-1, 1]) g.box('wood', 0.035, 0.12, 0.035, s * 0.07, 0.0, 0.33);
  g.box('steel', 0.17, 0.03, 0.03, 0, 0.055, 0.31);
  g.box('steelLt', 0.03, 0.05, 0.02, 0, -0.005, 0.31);
  // A steel shield with a sighting slot (two plates and a bar across), rivets along its edges.
  for (const s of [-1, 1]) {
    g.box('olive', 0.25, 0.4, 0.015, s * 0.17, 0.0, -0.26);
    for (const y of [-0.17, 0.17]) g.box('steelLt', 0.018, 0.018, 0.02, s * 0.27, y, -0.265);
  }
  g.box('olive', 0.6, 0.08, 0.015, 0, -0.16, -0.26);
  g.into(tilt);
  // The water jacket (its own material: it glows as it heats).
  const jacket = new THREE.MeshLambertMaterial({ color: 0x4a4d40, emissive: 0x000000 });
  const jm = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.56, 10).rotateX(Math.PI / 2), jacket);
  jm.position.set(0, 0.02, -0.44);
  tilt.add(jm);
  // Ammo box on the left and the belt feeding in (shown once it works): brass rounds on a canvas strip.
  const belt: THREE.Object3D[] = [];
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.27), MAT.olive);
  box.position.set(-0.2, -0.08, 0.05);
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
 * barrel, and behind it the gunner's timber stand (corner posts, plank facing, a duckboard deck) with a stair of ammo
 * crates up to it (owner 2026-12-18: walk up, no jumping; the trench dug wider behind it for them).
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
  // Cheek walls on the bags either side of the gun: three low courses stepping in (the barrel swings over them), and a
  // course under the barrel at the front.
  const x = post.p[0], zf = post.p[2], top = post.feet;
  for (const sgn of [-1, 1]) {
    for (let r = 0; r < 3; r++) {
      const inset = r * 0.04;
      const xi = x + sgn * 0.84, xo = x + sgn * 1.12;
      course(Math.min(xi, xo) + inset, Math.max(xi, xo) - inset, top + r * 0.12, zf - 0.6 + inset * 2, zf + 0.55 - inset * 2, 0.12, true, r % 2 === 1);
    }
  }
  course(x - 0.7, x + 0.7, top, zf + 0.5, zf + 0.78, 0.12, false, false);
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
  // The steps up to it: ammo crates stacked in a stair, two side by side on each step (battens, lids, stencils).
  for (const [sx0, sy0, sz0, sx1, sy1, sz1] of post.steps) {
    for (const [cx0, cx1] of [[sx0, (sx0 + sx1) / 2], [(sx0 + sx1) / 2, sx1]] as const) {
      const cx = (cx0 + cx1) / 2, cy = (sy0 + sy1) / 2, cz = (sz0 + sz1) / 2;
      b.box(rnd() < 0.5 ? 'crate' : 'plank', cx1 - cx0 - 0.03, sy1 - sy0 - 0.02, sz1 - sz0 - 0.03, cx, cy, cz, 0, (rnd() - 0.5) * 0.04, 0);
      for (const ex of [cx0 + 0.035, cx1 - 0.035]) b.box('crateDk', 0.04, sy1 - sy0, sz1 - sz0, ex, cy, cz);
      b.box('crateDk', cx1 - cx0, 0.035, sz1 - sz0, cx, sy1 - 0.017, cz); // lid
      b.box('stencil', 0.07, 0.06, 0.006, cx - 0.04, sy1 - 0.12, sz0 - 0.003);
      b.box('stencil', 0.04, 0.06, 0.006, cx + 0.05, sy1 - 0.12, sz0 - 0.003);
    }
  }
  b.into(g);
  return g;
}

/** Rounds per second, for the client's own sound pacing (MG.rpm). */
export const MG_RATE = MG.rpm / 60;
