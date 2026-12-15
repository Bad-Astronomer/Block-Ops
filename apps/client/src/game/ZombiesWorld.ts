import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BREACH, FIRE_STEPS, crateCost, MUDLINE, MUDLINE_LIP_WIRE, MUDLINE_LIP_WIRE_BRIDGE, MUDLINE_LIP_WIRE_LOW, MUDLINE_ZOMBIES, RAPIER, USE_RANGE, WEAPONS, addLipWire, addZombieMapPieces, breachToRepair, gateGroups, gateReach, type BreachDef, type GateDef, type WallBuyDef, type ZombiesLayout } from '@blockops/shared';
import { WEAPON_MATERIAL, loadWeaponModel } from '../render/WeaponModels.ts';
import { visualFor } from './WeaponCatalog.ts';
import { enableFlashlights } from '../render/Flashlights.ts';
import type { Effects } from '../render/Effects.ts';

/**
 * Zombies map pieces on the client (TRD-006): gates, wire, sandbags and barricades (drawn, and solid in the client's
 * physics too so movement prediction matches the server), barbed wire along the trench lips, fire steps, boarded
 * breaches, the guns hanging on the walls to buy, and the "E" prompt for whatever's in reach. Server truth comes in
 * 'zstate' (which blockers are open, planks left on each breach).
 */
const WOOD = 0x4a3a2a, WOOD_DARK = 0x33281d;

export class ZombiesWorld {
  readonly group = enableFlashlights(new THREE.Group(), { deep: true });
  readonly layout: ZombiesLayout = MUDLINE_ZOMBIES;
  private gateMeshes: THREE.Group[] = [];
  private gateBodies: (RAPIER.RigidBody | null)[] = [];
  private open: boolean[] = [];
  private world: RAPIER.World | null = null;
  private wireBody: RAPIER.RigidBody | null = null;
  private stepBody: RAPIER.RigidBody | null = null;
  /** Planks shown on each breach (server truth in 'zstate'). */
  private planks: number[] = [];
  private plankMeshes: THREE.Mesh[][] = [];
  /** A red rag on the post of a breach that's been torn open (owner: a broken barricade has to be easy to spot). */
  private rags: THREE.Mesh[] = [];
  /** The guns on the walls: outlined while you aim at one. */
  private wallGuns: WallGun[] = [];
  private aimRay = new THREE.Ray();
  private aimHit = new THREE.Vector3();
  /** Nailing a plank back: which breach, and how far into it (s). */
  private repairB = -1;
  private repairT = 0;
  /** Guns thrown or lying on the ground ('zgun'), by id. */
  private drops = new Map<number, Drop>();
  /** Your free crate refill this wave is still there ('zcrate'). */
  crateFree = true;
  /** A plank went back on (for the knock sound). */
  onPlank: (x: number, y: number, z: number) => void = () => {};

  constructor(private effects: Effects) {
    const wood = new THREE.MeshLambertMaterial({ color: WOOD });
    const dark = new THREE.MeshLambertMaterial({ color: WOOD_DARK });
    const mats = {
      wood,
      dark,
      metal: new THREE.MeshLambertMaterial({ color: 0x3b3d42 }),
      bag: new THREE.MeshLambertMaterial({ color: SANDBAG }),
      bagDark: new THREE.MeshLambertMaterial({ color: SANDBAG_DARK }),
    };
    for (const m of buildWire(MUDLINE_LIP_WIRE, new Set(MUDLINE_LIP_WIRE_LOW), new Set(MUDLINE_LIP_WIRE_BRIDGE), wood, this.layout.breaches)) this.group.add(m);
    // Fire steps: a timber-faced ledge with a duckboard top.
    for (const [x0, y0, z0, x1, y1, z1] of FIRE_STEPS) {
      const face = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), dark);
      face.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      this.group.add(face);
      const n = Math.max(1, Math.round((x1 - x0) / 0.3));
      for (let k = 0; k < n; k++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry((x1 - x0) / n - 0.05, 0.04, z1 - z0 - 0.04), k % 2 ? wood : dark);
        slat.position.set(x0 + (k + 0.5) * ((x1 - x0) / n), y1 + 0.02, (z0 + z1) / 2);
        this.group.add(slat);
      }
    }
    // Breaches: a barricade standing on the lip in a gap in the wire. Two heavy posts and planks nailed across them
    // up to chest height: what the dead have to tear down to get in. Torn from the top; a rag on the post once it's open.
    const plankMat = new THREE.MeshLambertMaterial({ color: 0x6a5238 });
    const rag = new THREE.MeshLambertMaterial({ color: 0x9e2a22 });
    this.layout.breaches.forEach((br) => {
      const zf = br.z + br.ground * 0.14; // on the ground side of the edge, where the wire runs
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.75, 0.16), dark);
        post.position.set(br.x + sx * (BREACH.width / 2 + 0.12), br.y + 0.45, zf);
        post.rotation.z = sx * 0.04;
        this.group.add(post);
      }
      const list: THREE.Mesh[] = [];
      for (let k = 0; k < BREACH.planks; k++) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(BREACH.width + 0.5, 0.2, 0.07), k % 2 ? plankMat : wood);
        p.position.set(br.x + (Math.random() - 0.5) * 0.12, br.y + 0.14 + k * 0.24, zf - br.ground * 0.1);
        p.rotation.z = (Math.random() - 0.5) * 0.12;
        this.group.add(p);
        list.push(p);
      }
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.2), rag);
      flag.position.set(br.x - (BREACH.width / 2 + 0.12), br.y + 1.15, zf - br.ground * 0.12);
      flag.rotation.x = 0.25;
      flag.visible = false;
      this.group.add(flag);
      this.rags.push(flag);
      this.plankMeshes.push(list);
      this.planks.push(BREACH.planks);
    });
    for (const g of this.layout.gates) {
      const gate = buildBlocker(g, mats);
      this.gateMeshes.push(gate);
      this.open.push(false);
      this.gateBodies.push(null);
      this.group.add(gate);
    }
    // Ammo crates: a lidded box against the wall, a pale band so it reads in the dark, and the same soft glow behind.
    const crateMat = new THREE.MeshLambertMaterial({ color: 0x4a4b3c });
    const band = new THREE.MeshLambertMaterial({ color: 0xb8b2a0 });
    for (const c of this.layout.ammoCrates) {
      const g = new THREE.Group();
      g.position.set(c.p[0], c.p[1], c.p[2]);
      g.rotation.y = c.yaw;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.42, 0.36), crateMat);
      box.position.y = 0.21;
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.06, 0.4), dark);
      lid.position.y = 0.45;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.005), band);
      stripe.position.set(0, 0.24, -0.182);
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.3), crateMat); // a second box stacked on, offset
      top.position.set(0.08, 0.63, 0.01);
      top.rotation.y = 0.12;
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.1), glowMaterial());
      glow.rotation.y = Math.PI;
      glow.position.set(0, 0.55, 0.19);
      g.add(box, lid, stripe, top, glow);
      this.group.add(g);
    }
    // Wall-buys: the gun itself hanging on two pegs, clear of the boards and posts on the wall.
    for (const w of this.layout.wallBuys) {
      const g = hangGun(w, dark);
      this.wallGuns.push(g);
      this.group.add(g.holder);
    }
  }

  /** The client's own physics world (movement prediction): closed gates get the same colliders as on the server. */
  attachPhysics(world: RAPIER.World) {
    this.world = world;
    this.wireBody = addLipWire(world, MUDLINE_LIP_WIRE);
    this.stepBody = addZombieMapPieces(world);
    this.layout.gates.forEach((_, i) => { if (!this.open[i]) this.addBody(i); });
  }

  private addBody(i: number) {
    if (!this.world || this.gateBodies[i]) return;
    const [x0, y0, z0, x1, y1, z1] = this.layout.gates[i]!.box;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setCollisionGroups(gateGroups(this.layout.gates[i]!)),
      body,
    );
    this.gateBodies[i] = body;
  }

  /**
   * 'zstate' [open-gates mask, planks per breach...]: knock down opened gates (with a puff of splinters), rebuild
   * closed ones, show the planks left on each breach.
   */
  onState(m: number[]) {
    if (!Array.isArray(m)) return;
    const mask = m[0] ?? 0;
    this.layout.breaches.forEach((br, b) => {
      const n = m[1 + b] ?? BREACH.planks;
      if (n === this.planks[b]) return;
      if (n < this.planks[b]!) this.splinters(br);
      else {
        this.onPlank(br.x, br.y - 0.5, br.z - br.ground * 0.3);
        if (b === this.repairB) this.repairT = 0; // that one's on: start the next
      }
      this.planks[b] = n;
      this.plankMeshes[b]!.forEach((p, k) => (p.visible = k < n));
      this.rags[b]!.visible = n === 0;
    });
    this.layout.gates.forEach((g, i) => {
      const isOpen = (mask & (1 << i)) !== 0;
      if (isOpen === this.open[i]) return;
      this.open[i] = isOpen;
      this.gateMeshes[i]!.visible = !isOpen;
      if (isOpen) {
        const b = this.gateBodies[i];
        if (b && this.world) this.world.removeRigidBody(b);
        this.gateBodies[i] = null;
        const [x0, y0, z0, x1, , z1] = g.box;
        this.effects.cubeBurst(new THREE.Vector3((x0 + x1) / 2, y0, (z0 + z1) / 2), [WOOD, WOOD_DARK, 0x5a4632, WOOD, WOOD_DARK, 0x3a3026], 0.6);
      } else this.addBody(i);
    });
  }

  /**
   * What "E" does where you stand, as the prompt text (null = nothing in reach). Mirrors the server's choice (nearest
   * gate or wall-buy; a downed teammate takes priority while you hold E).
   */
  prompt(feet: { x: number; y: number; z: number }, owned: readonly string[], held: string | null, points: number, downed: { name: string; x: number; y: number; z: number }[]): { key: string; text: string; cost?: number; ok: boolean; progress?: number } | null {
    for (const d of downed) {
      if (Math.hypot(d.x - feet.x, d.y - feet.y, d.z - feet.z) < DOWNED_REACH) return { key: 'Hold E', text: `Pick up ${d.name}`, ok: true };
    }
    if (breachToRepair(this.layout.breaches, this.planks, feet) >= 0) return { key: 'Hold E', text: 'Repair the barricade', ok: true, progress: this.repairB >= 0 ? Math.min(1, this.repairT / BREACH.repair) : -1 };
    // A gun on the ground (same reach and order as the server).
    let lying: Drop | null = null, lyingD = PICKUP_R;
    for (const d of this.drops.values()) {
      if (d.flying || Math.abs(d.y - feet.y) > 1.2) continue;
      const dist = Math.hypot(d.x - feet.x, d.z - feet.z);
      if (dist < lyingD) { lyingD = dist; lying = d; }
    }
    const take = (d: Drop) => ({ key: 'E', text: `Take the ${WEAPONS[d.weapon]?.name ?? 'gun'}`, ok: true });
    if (lying && lyingD < PICKUP_R * 0.75) return take(lying);
    let crateD = USE_RANGE, crate = false;
    for (const c of this.layout.ammoCrates) {
      if (Math.abs(c.p[1] - feet.y) > 1.2) continue;
      const d = Math.hypot(c.p[0] - feet.x, c.p[2] - feet.z);
      if (d < crateD) { crateD = d; crate = true; }
    }
    if (crate) {
      const def = held ? WEAPONS[held] : undefined;
      if (def?.kind !== 'gun' || def.class === 'pistol') return { key: 'E', text: 'Ammo crate: hold your main gun to fill it up', ok: false };
      if (this.crateFree) return { key: 'E', text: `Fill up the ${def.name}, free this wave`, ok: true };
      const cost = crateCost(this.layout, held!);
      return { key: 'E', text: `Fill up the ${def.name}`, cost, ok: points >= cost };
    }
    if (lying) return take(lying);
    let best: { key: string; text: string; cost?: number; ok: boolean } | null = null, bestD = USE_RANGE;
    this.layout.gates.forEach((g, i) => {
      if (this.open[i]) return;
      const d = gateReach(g, feet);
      if (d < bestD) { bestD = d; best = { key: 'E', text: g.prompt, cost: g.cost, ok: points >= g.cost }; }
    });
    for (const w of this.layout.wallBuys) {
      if (Math.abs(w.p[1] - (feet.y + 1)) > 1.6) continue;
      const d = Math.hypot(w.p[0] - feet.x, w.p[2] - feet.z);
      if (d >= bestD) continue;
      const name = WEAPONS[w.weapon]?.name ?? w.weapon;
      const has = owned.includes(w.weapon);
      const cost = has ? Math.round(w.cost / 2) : w.cost;
      bestD = d;
      best = { key: 'E', text: has ? `${name} ammo` : `Buy ${name}`, cost, ok: points >= cost };
    }
    return best;
  }

  /**
   * Per frame: holding E under a breach that's missing planks fills the repair bar (the server nails the plank on its
   * own clock; this only shows the wait). Resets when you let go, move off, or a plank goes on.
   */
  tickRepair(feet: { x: number; y: number; z: number }, holding: boolean, dt: number) {
    const b = holding ? breachToRepair(this.layout.breaches, this.planks, feet) : -1;
    if (b !== this.repairB) { this.repairB = b; this.repairT = 0; }
    if (b >= 0) this.repairT += dt;
  }

  private splinters(br: BreachDef) {
    this.effects.cubeBurst(new THREE.Vector3(br.x, br.y + 0.6, br.z + br.ground * 0.1), [WOOD, WOOD_DARK, 0x6a5238, WOOD, WOOD_DARK, 0x3a3026], 0.6);
  }

  /** Per frame: outline the wall gun you're pointing at (within reach of buying it, a few metres). */
  aimAt(camera: THREE.Camera) {
    camera.getWorldPosition(this.aimRay.origin);
    camera.getWorldDirection(this.aimRay.direction);
    let best: WallGun | null = null, bestD = 4.5;
    for (const g of this.wallGuns) {
      if (!g.box || !this.aimRay.intersectBox(g.box, this.aimHit)) continue;
      const d = this.aimHit.distanceTo(this.aimRay.origin);
      if (d < bestD) { bestD = d; best = g; }
    }
    for (const g of this.wallGuns) if (g.outline) g.outline.visible = g === best;
  }

  /** 'zgun': a gun thrown [0, id, weapon, x, y, z, vx, vy, vz], lying [1, id, weapon, x, y, z], or gone [2, id]. */
  onGun(m: unknown[]) {
    const kind = m[0] as number, id = m[1] as number;
    let d = this.drops.get(id);
    if (kind === 2) {
      if (d) { this.group.remove(d.g); this.drops.delete(id); }
      return;
    }
    const weapon = m[2] as string;
    const x = m[3] as number, y = m[4] as number, z = m[5] as number;
    if (!d) {
      d = { g: droppedGun(weapon), weapon, x, y, z, vx: 0, vy: 0, vz: 0, flying: false, t: Math.random() * 6 };
      this.drops.set(id, d);
      this.group.add(d.g);
    }
    d.x = x; d.y = y; d.z = z;
    d.flying = kind === 0;
    if (d.flying) { d.vx = m[6] as number; d.vy = m[7] as number; d.vz = m[8] as number; }
  }

  /** Per frame: thrown guns fly and tumble; the ones on the ground float, turn and bob (like a dropped item). */
  updateDrops(dt: number) {
    for (const d of this.drops.values()) {
      d.t += dt;
      if (d.flying) {
        d.vy -= GUN_GRAVITY * dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        d.g.position.set(d.x, d.y, d.z);
        d.g.rotation.set(d.t * 9, Math.atan2(d.vx, d.vz), 0);
      } else {
        d.g.position.set(d.x, d.y + 0.35 + Math.sin(d.t * 2.2) * 0.07, d.z);
        d.g.rotation.set(0, d.t * 1.3, 0);
      }
    }
  }

  /** Planks left on each breach, for the HUD's breach markers. */
  get breachPlanks(): readonly number[] {
    return this.planks;
  }

  dispose() {
    if (this.wireBody && this.world) this.world.removeRigidBody(this.wireBody);
    this.wireBody = null;
    if (this.stepBody && this.world) this.world.removeRigidBody(this.stepBody);
    this.stepBody = null;
    for (let i = 0; i < this.gateBodies.length; i++) {
      const b = this.gateBodies[i];
      if (b && this.world) this.world.removeRigidBody(b);
      this.gateBodies[i] = null;
    }
    this.world = null;
  }
}

type Mats = Record<'wood' | 'dark' | 'metal' | 'bag' | 'bagDark', THREE.Material>;

/**
 * A blocker's look, built along the box's long side: timber gate (vertical planks, two braces), barbed-wire coils,
 * a sandbag wall, or a barricade (crossed planks). The box is the collider; the look stays inside it.
 */
function buildBlocker(g: GateDef, m: Mats): THREE.Group {
  const [x0, y0, z0, x1, y1, z1] = g.box;
  const out = new THREE.Group();
  const alongX = x1 - x0 >= z1 - z0;
  const len = alongX ? x1 - x0 : z1 - z0, thick = alongX ? z1 - z0 : x1 - x0, h = y1 - y0;
  out.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
  const inner = new THREE.Group(); // local: x along the blocker, z through it
  if (!alongX) inner.rotation.y = Math.PI / 2;
  out.add(inner);
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rz = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.z = rz;
    inner.add(mesh);
  };
  if (g.kind === 'gate') {
    const n = Math.round(len / 0.22);
    for (let i = 0; i < n; i++) add(new THREE.BoxGeometry(len / n - 0.02, h - Math.random() * 0.15, thick * 0.6), i % 2 ? m.wood : m.dark, -len / 2 + (i + 0.5) * (len / n), h / 2, 0);
    for (const y of [0.35, 0.75]) add(new THREE.BoxGeometry(len, 0.14, thick * 0.4), m.dark, 0, h * y, -thick * 0.35);
  } else if (g.kind === 'barricade') {
    // Planks nailed across at angles, gaps between: you can see through, you can't get through.
    for (let i = 0; i < 6; i++) {
      const y = h * (0.15 + 0.14 * i);
      add(new THREE.BoxGeometry(len * 1.05, 0.2, 0.06), i % 2 ? m.wood : m.dark, 0, y, (i % 2 ? 1 : -1) * 0.04, (Math.random() - 0.5) * 0.35);
    }
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.14, h, 0.14), m.dark, s * (len / 2 - 0.1), h / 2, 0);
  } else if (g.kind === 'sandbags') {
    // Staggered courses of bags up to ground level.
    const bagL = 0.5, bagH = 0.22;
    for (let row = 0, y = 0; y < h - 0.05; row++, y += bagH) {
      const off = row % 2 ? bagL / 2 : 0;
      for (let x = -len / 2 - off; x < len / 2; x += bagL) {
        const a = Math.max(x, -len / 2), b = Math.min(x + bagL, len / 2);
        if (b - a < 0.08) continue;
        add(new THREE.BoxGeometry(b - a - 0.03, bagH - 0.02, Math.max(0.3, thick)), (row + Math.round(x * 2)) % 3 ? m.bag : m.bagDark, (a + b) / 2, y + bagH / 2, 0);
      }
    }
  } else {
    // Wire: two coils stacked across the whole passage (the same coil as along the lips), on a couple of pickets.
    WIRE_COIL ??= coilGeometry();
    for (let r = 0; r < 2; r++) {
      const coil = new THREE.Mesh(WIRE_COIL, m.metal);
      coil.scale.set(len / 2, 1.1, 1.1);
      coil.position.set(0, 0.25 + r * 0.75, r ? 0.1 : -0.1);
      coil.rotation.x = (r ? 0.6 : -0.4);
      inner.add(coil);
    }
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, h, 0.06), m.dark, s * (len / 2 - 0.15), h / 2, 0);
  }
  return out;
}

const SANDBAG = 0x6b5d45, SANDBAG_DARK = 0x574b37;

/**
 * One 2 m length of concertina wire along +X: loops of uneven size leaning along the run (so it reads as a coil, not
 * a spring), with a barb tuft every half loop. Built once; every run is tiles of it.
 */
let WIRE_COIL: THREE.BufferGeometry | null = null;
function coilGeometry(): THREE.BufferGeometry {
  const L = 2, loops = 7, R = 0.4;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const radii = Array.from({ length: loops + 1 }, () => R * (0.82 + rnd() * 0.3));
  const curve = new THREE.CatmullRomCurve3(
    Array.from({ length: loops * 10 + 1 }, (_, k) => {
      const t = k / (loops * 10), a = t * loops * Math.PI * 2;
      const li = Math.min(loops - 1, Math.floor(t * loops));
      const r = radii[li]! + (radii[li + 1]! - radii[li]!) * (t * loops - li);
      // Each loop leans forward a little (x runs ahead at the top): the look of a stretched-out coil.
      return new THREE.Vector3(t * L - L / 2 + Math.sin(a) * 0.09, Math.cos(a) * r + r, Math.sin(a) * r);
    }),
  );
  const parts: THREE.BufferGeometry[] = [new THREE.TubeGeometry(curve, loops * 12, 0.011, 3, false)];
  for (let k = 0; k < loops * 2; k++) {
    const p = curve.getPoint((k + 0.25) / (loops * 2));
    const barb = new THREE.BoxGeometry(0.07, 0.012, 0.012);
    barb.rotateY(rnd() * Math.PI);
    barb.rotateZ(rnd() * Math.PI);
    barb.translate(p.x, p.y, p.z);
    parts.push(barb.toNonIndexed());
  }
  parts[0] = parts[0]!.toNonIndexed();
  return mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; }))!;
}

/** An X-shaped picket (two crossed stakes) holding the coil up, across the run (local +X = along it). */
function picketGeometry(): THREE.BufferGeometry {
  const parts = [-0.5, 0.5].map((lean) => {
    const g = new THREE.BoxGeometry(0.05, 1.15, 0.05);
    g.translate(0, 0.5, 0);
    g.rotateX(lean);
    return g;
  });
  return mergeGeometries(parts)!;
}

/**
 * Barbed wire along the trench lips (MUDLINE_LIP_WIRE), in chunks of about 24 m (so what's off screen is culled):
 * coil tiles with uneven heights and turns, a picket every few metres; over a fire step a low, small coil you can see
 * over; along a bridge a wooden handrail instead (owner: no wire on the bridges).
 */
function buildWire(boxes: readonly number[], low: ReadonlySet<number>, bridge: ReadonlySet<number>, wood: THREE.Material, breaches: readonly BreachDef[]): THREE.Object3D[] {
  const CHUNK = 24;
  type Tile = { x: number; y: number; z: number; len: number; yaw: number; h: number; roll: number };
  const coils = new Map<string, Tile[]>(), pickets = new Map<string, Tile[]>();
  const rails: Tile[] = [];
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const add = (m: Map<string, Tile[]>, t: Tile) => {
    const key = Math.floor(t.x / CHUNK) + ',' + Math.floor(t.z / CHUNK);
    let list = m.get(key);
    if (!list) m.set(key, (list = []));
    list.push(t);
  };
  for (let i = 0; i + 6 <= boxes.length; i += 6) {
    const run = i / 6;
    const x0 = boxes[i]!, y0 = boxes[i + 1]!, z0 = boxes[i + 2]!, x1 = boxes[i + 3]!, z1 = boxes[i + 5]!;
    const alongX = x1 - x0 >= z1 - z0;
    const len = alongX ? x1 - x0 : z1 - z0;
    const yaw = alongX ? 0 : Math.PI / 2;
    const at = (t: number) => ({ x: alongX ? x0 + (x1 - x0) * t : (x0 + x1) / 2, z: alongX ? (z0 + z1) / 2 : z0 + (z1 - z0) * t });
    if (bridge.has(run)) {
      // Handrail: a post every ~1.2 m and a rail on top.
      const n = Math.max(1, Math.round(len / 1.2));
      for (let k = 0; k <= n; k++) { const p = at(k / n); rails.push({ x: p.x, y: y0, z: p.z, len: 0.08, yaw, h: 1, roll: 0 }); }
      const c = at(0.5);
      rails.push({ x: c.x, y: y0 + 0.92, z: c.z, len, yaw, h: 0.08, roll: 0 });
      continue;
    }
    const isLow = low.has(run);
    // Leave the breaches clear: split the run around each barricade (lips run along x there).
    let spans: [number, number][] = [[0, len]];
    if (alongX) {
      const zc = (z0 + z1) / 2;
      for (const br of breaches) {
        if (Math.abs(zc - br.z) > 0.8) continue;
        const c0 = br.x - BREACH.width / 2 - 0.3 - x0, c1 = br.x + BREACH.width / 2 + 0.3 - x0;
        spans = spans.flatMap(([a, b]): [number, number][] => (c1 <= a || c0 >= b ? [[a, b]] : [[a, Math.max(a, c0)], [Math.min(b, c1), b]].filter(([p, q]) => q - p > 0.3) as [number, number][]));
      }
    }
    for (const [a, b] of spans) {
      const sl = b - a;
      const n = Math.max(1, Math.round(sl / 2));
      for (let k = 0; k < n; k++) {
        const p = at((a + (k + 0.5) * (sl / n)) / len);
        const h = isLow ? 0.32 + rnd() * 0.06 : 0.8 + rnd() * 0.32;
        add(coils, { x: p.x, y: y0 - 0.02, z: p.z, len: (sl / n) * 1.04, yaw: yaw + (rnd() - 0.5) * 0.08, h, roll: (rnd() - 0.5) * 0.25 });
      }
    }
    if (!isLow) for (let k = 0; k <= Math.floor(len / 3); k++) { const p = at(Math.min(1, (k * 3 + 0.3) / len)); add(pickets, { x: p.x, y: y0 - 0.05, z: p.z, len: 1, yaw, h: 0.9 + rnd() * 0.2, roll: (rnd() - 0.5) * 0.3 }); }
  }
  const metal = new THREE.MeshLambertMaterial({ color: 0x4b4d52 });
  const stake = new THREE.MeshLambertMaterial({ color: 0x2b231b });
  const coilGeo = coilGeometry(), picketGeo = picketGeometry();
  const out: THREE.Object3D[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, tiles: Tile[], scale: (t: Tile) => [number, number, number]) => {
    const mesh = new THREE.InstancedMesh(geo, mat, tiles.length);
    tiles.forEach((t, k) => {
      e.set(t.roll, t.yaw, 0, 'YXZ');
      q.setFromEuler(e);
      const [sx, sy, sz] = scale(t);
      m.compose(pos.set(t.x, t.y, t.z), q, sc.set(sx, sy, sz));
      mesh.setMatrixAt(k, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    out.push(mesh);
  };
  // The coil is 2 m long and ~0.8 m tall at scale 1: stretch to the tile, squash to its height.
  for (const tiles of coils.values()) instanced(coilGeo, metal, tiles, (t) => [t.len / 2, t.h / 0.8, t.h / 0.8]);
  for (const tiles of pickets.values()) instanced(picketGeo, stake, tiles, (t) => [1, t.h, 1]);
  if (rails.length) instanced(new THREE.BoxGeometry(1, 1, 0.08).translate(0, 0.5, 0), wood, rails, (t) => [t.len, t.h, 1]);
  return out;
}

/**
 * A wall-buy: the gun on two pegs on the trench wall, its side to you. Pushed out just past whatever sticks out of the
 * wall there (revetment boards, posts), measured from the map's blocks (some are drawn only, with no collider).
 */
function hangGun(w: WallBuyDef, wood: THREE.Material): WallGun {
  const holder = new THREE.Group();
  const out: WallGun = { holder, outline: null, box: null };
  const fx = -Math.sin(w.yaw), fz = -Math.cos(w.yaw); // out of the wall, into the trench
  const tx = Math.cos(w.yaw), tz = -Math.sin(w.yaw); // along the wall
  const v = visualFor(w.weapon);
  const len = v.length * (v.kind === 'pistol' ? 3.3 : 2.4); // well over in-hand size (1.2-1.5x there): it has to read on a wall at night
  // How far things stand out of the wall over the gun's footprint (its length along the wall, ±0.3 m in height).
  let stand = 0;
  for (const b of MUDLINE.blocks) {
    const hy = b.s[1] / 2;
    if (b.p[1] + hy < w.p[1] - 0.3 || b.p[1] - hy > w.p[1] + 0.3) continue;
    const r = b.r ? Math.hypot(b.s[0], b.s[2]) / 2 : 0;
    const hx = r || b.s[0] / 2, hz = r || b.s[2] / 2;
    let along0 = Infinity, along1 = -Infinity, depth = -Infinity;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cx = b.p[0] + sx * hx - w.p[0], cz = b.p[2] + sz * hz - w.p[2];
      const a = cx * tx + cz * tz, d = cx * fx + cz * fz;
      along0 = Math.min(along0, a); along1 = Math.max(along1, a); depth = Math.max(depth, d);
    }
    if (along1 < -len / 2 - 0.1 || along0 > len / 2 + 0.1) continue; // not behind the gun
    if (depth > 0.6) continue; // that's something standing in the trench, not the wall
    stand = Math.max(stand, depth);
  }
  holder.position.set(w.p[0] + fx * stand, w.p[1], w.p[2] + fz * stand);
  holder.rotation.y = w.yaw;
  // Pegs (local −Z = into the trench).
  for (const px of [-len * 0.28, len * 0.22]) {
    const peg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.2), wood);
    peg.position.set(px, -0.12, -0.1);
    holder.add(peg);
  }
  // A soft warm glow on the wall behind it (drawn, no light: cheap), so it shows up in the dark.
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(len * 1.5, Math.max(0.7, len * 0.55)), glowMaterial());
  glow.rotation.y = Math.PI; // face the trench (local −Z)
  glow.position.set(0, 0, -0.015);
  holder.add(glow);
  void loadWeaponModel(v.file, len).then((wm) => {
    const gun = new THREE.Mesh(wm.geometry, WEAPON_MATERIAL) // plain and dark (owner): the glow behind is what shows it;
    gun.rotation.y = Math.PI / 2; // barrel along the wall, its side facing the trench
    const thick = (wm.box.max.x - wm.box.min.x) / 2;
    gun.position.set(0, 0, -(thick + 0.04)); // sitting on the pegs, just off the wall
    holder.add(gun);
    // Outline: the same gun, back faces only, pushed out along smoothed normals (shown while you aim at it).
    const hull = mergeVertices(new THREE.BufferGeometry().setAttribute('position', wm.geometry.getAttribute('position').clone()), 1e-4);
    hull.computeVertexNormals();
    const outline = new THREE.Mesh(hull, OUTLINE_MATERIAL);
    outline.rotation.copy(gun.rotation);
    outline.position.copy(gun.position);
    outline.visible = false;
    holder.add(outline);
    out.outline = outline;
    holder.updateMatrixWorld(true);
    out.box = new THREE.Box3().setFromObject(gun).expandByScalar(0.08);
  });
  return out;
}

interface WallGun { holder: THREE.Group; outline: THREE.Mesh | null; box: THREE.Box3 | null }

interface Drop { g: THREE.Group; weapon: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; flying: boolean; t: number }
/** Same as the server (GunDrops): how fast a thrown gun falls, and how close you need to be to take one. */
const GUN_GRAVITY = 20;
const PICKUP_R = 1.6;

/** A gun lying about: the model a bit over in-hand size with a small soft glow under it so it's found in the dark. */
function droppedGun(weapon: string): THREE.Group {
  const g = new THREE.Group();
  const v = visualFor(weapon);
  const len = v.length * 1.6;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMaterial().map, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8 }));
  glow.scale.set(len * 1.4, len * 0.8, 1);
  g.add(glow);
  void loadWeaponModel(v.file, len).then((wm) => {
    const gun = new THREE.Mesh(wm.geometry, WEAPON_MATERIAL);
    gun.position.copy(wm.box.getCenter(new THREE.Vector3()).negate()); // turn about its middle
    g.add(gun);
  });
  return g;
}

/** Soft off-white hull for the aimed-at wall gun (red is kept for danger). */
const OUTLINE_MATERIAL = (() => {
  const m = new THREE.MeshBasicMaterial({ color: 0xecebe8, side: THREE.BackSide, fog: false });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3( position ) + normal * 0.022;');
  };
  return m;
})();

let GLOW: THREE.MeshBasicMaterial | null = null;
/** A warm radial glow, additive, drawn once. */
function glowMaterial(): THREE.MeshBasicMaterial {
  if (GLOW) return GLOW;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,214,160,0.55)');
  grad.addColorStop(0.5, 'rgba(255,190,130,0.18)');
  grad.addColorStop(1, 'rgba(255,170,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  GLOW = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
  return GLOW;
}

/** Same reach as the server's (ZombieTest DOWNED_RANGE). */
const DOWNED_REACH = 1.8;
