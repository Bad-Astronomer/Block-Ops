import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GENERATOR, FRONT_BELT, exitGates, groundHeight, useDistance, AIRDROP, BREACH, CRATE, FIRE_STEPS, crateCost, aimedWallBuy, wallGunCentre, MUDLINE, MUDLINE_LIP_WIRE, MUDLINE_LIP_WIRE_BRIDGE, MUDLINE_LIP_WIRE_LOW, MUDLINE_ZOMBIES, RAPIER, USE_RANGE, WEAPONS, addLipWire, addZombieMapPieces, breachToRepair, gateGroups, type BreachDef, type GateDef, type WallBuyDef, type ZombiesLayout } from '@blockops/shared';
import { WEAPON_MATERIAL, loadWeaponModel } from '../render/WeaponModels.ts';
import { visualFor } from './WeaponCatalog.ts';
import { enableFlashlights, pointLights } from '../render/Flashlights.ts';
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
  /** Where each wall gun hangs, and the one you're looking at (−1 = none). */
  private buyCentres = MUDLINE_ZOMBIES.wallBuys.map((w) => wallGunCentre(w, MUDLINE.blocks));
  private aimedBuy = -1;
  /** Exit gates (owner, 2026-12-15): gate indices; bought / open / strands per exit (from 'zstate'); their frames. */
  private exitIdx: number[] = exitGates(MUDLINE_ZOMBIES);
  private exitBought = new Uint8Array(this.exitIdx.length);
  private exitOpen = new Uint8Array(this.exitIdx.length);
  private knifeRests: KnifeRest[] = [];
  /** Nailing a plank back: which breach, and how far into it (s). */
  private repairB = -1;
  private repairT = 0;
  /** Guns thrown or lying on the ground ('zgun'), by id. */
  private drops = new Map<number, Drop>();
  /** Your one free crate refill is still there ('zcrate'). */
  crateFree = true;
  /** The crate's spot this game ('zcrate' [free, spot]); only that one is drawn. */
  private crateSpot = 0;
  private crateMeshes: THREE.Group[] = [];
  /** An airdrop's plane starts its pass ('zair' 0): over (x, z), heading `bearing`. For the sound. */
  onPlane: (x: number, z: number, bearing: number) => void = () => {};
  /** The airdrop crate hit the ground. */
  onCrateLand: (x: number, y: number, z: number) => void = () => {};
  /** The airdrop in progress: the plane (time into its pass) and the crate (falling until it lands, then waiting). */
  private plane: { g: THREE.Group; x: number; z: number; dx: number; dz: number; t: number } | null = null;
  private airCrate: { g: THREE.Group; chute: THREE.Object3D; x: number; y: number; z: number; t: number; landed: boolean } | null = null;
  /** A way opened (gate / wire / sandbags / barricade), at its middle: for the sound. */
  onGateOpen: (kind: string, x: number, y: number, z: number) => void = () => {};
  /** A plank was torn off (for the crack). */
  onTear: (x: number, y: number, z: number) => void = () => {};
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
    // Exit gates: a wire-wrapped timber frame (a knife rest), shown once the wire's cut and the gate's set. Each exit
    // also gets a frame of its own that stands out from the wire around it (owner: they looked like more fencing):
    // tall pale posts, a board with an arrow pointing up and out, and a small lamp.
    for (const gi of this.exitIdx) {
      const k = buildKnifeRest(this.layout.gates[gi]!, mats);
      k.g.visible = false;
      this.knifeRests.push(k);
      this.group.add(k.g);
      this.group.add(buildExitFrame(this.layout.gates[gi]!, mats));
    }
    // The generator in the side room by the bunker's door, with its work lamp (owner, 2026-12-15).
    this.group.add(buildGenerator(mats));
    // The fortress front line: a second wire belt out in front of the parapet (solid for players, like the lip wire).
    for (const m of buildWire(FRONT_BELT, new Set(), new Set(), wood, [])) this.group.add(m);
    // The ammo crate: a lidded box against the wall, a pale band so it reads in the dark, and the same soft glow behind.
    // Built at every spot; only this game's spot is shown (setCrateSpot).
    const crateMat = new THREE.MeshLambertMaterial({ color: 0x4a4b3c });
    const band = new THREE.MeshLambertMaterial({ color: 0xb8b2a0 });
    for (const c of this.layout.ammoCrates) {
      const g = new THREE.Group();
      g.position.set(c.p[0], c.p[1], c.p[2]);
      g.rotation.y = c.yaw;
      g.scale.setScalar(CRATE.scale);
      g.visible = this.crateMeshes.length === this.crateSpot;
      this.crateMeshes.push(g);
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

  /** This game's crate spot (from 'zcrate'). */
  setCrateSpot(i: number) {
    if (i === this.crateSpot || !this.crateMeshes[i]) return;
    this.crateSpot = i;
    this.crateMeshes.forEach((g, k) => { g.visible = k === i; });
  }

  /** The client's own physics world (movement prediction): closed gates get the same colliders as on the server. */
  attachPhysics(world: RAPIER.World) {
    this.world = world;
    this.wireBody = addLipWire(world, MUDLINE_LIP_WIRE);
    this.beltBody = addLipWire(world, FRONT_BELT);
    this.stepBody = addZombieMapPieces(world);
    this.layout.gates.forEach((_, i) => { if (this.solid(i)) this.addBody(i); });
  }

  private beltBody: RAPIER.RigidBody | null = null;

  /** Is gate i solid for players right now? (Exit gates: wired shut, or closed with wire left on it.) */
  private solid(i: number): boolean {
    const e = this.exitIdx.indexOf(i);
    if (e < 0) return !this.open[i];
    return !this.exitBought[e] || !this.exitOpen[e];
  }

  private removeBody(i: number) {
    const b = this.gateBodies[i];
    if (b && this.world) this.world.removeRigidBody(b);
    this.gateBodies[i] = null;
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
    const nb = this.layout.breaches.length;
    const openMask = m[1 + nb] ?? 0;
    this.exitIdx.forEach((gi, e) => {
      const g = this.layout.gates[gi]!;
      const bought = (mask & (1 << gi)) !== 0 ? 1 : 0, open = (openMask & (1 << e)) !== 0 ? 1 : 0;
      const cx = (g.box[0] + g.box[3]) / 2, cy = (g.box[1] + g.box[4]) / 2, cz = (g.box[2] + g.box[5]) / 2;
      if (bought && !this.exitBought[e]) {
        this.onGateOpen('wire', cx, cy, cz);
        this.effects.cubeBurst(new THREE.Vector3(cx, g.box[1] + 0.4, cz), [0x3b3d42, WOOD, 0x2a2c30, WOOD_DARK, 0x3b3d42, WOOD], 0.5);
      } else if (bought && open !== this.exitOpen[e]) this.onPlank(cx, cy, cz); // the frame dragged round: a knock
      this.exitBought[e] = bought;
      this.exitOpen[e] = open;
      this.open[gi] = !!bought;
      this.gateMeshes[gi]!.visible = !bought;
      poseKnifeRest(this.knifeRests[e]!, !!bought, !!open);
      if (this.solid(gi)) this.addBody(gi);
      else this.removeBody(gi);
    });
    this.layout.breaches.forEach((br, b) => {
      const n = m[1 + b] ?? BREACH.planks;
      if (n === this.planks[b]) return;
      if (n < this.planks[b]!) {
        this.splinters(br);
        this.onTear(br.x, br.y + 0.5, br.z);
      }
      else {
        this.onPlank(br.x, br.y - 0.5, br.z - br.ground * 0.3);
        if (b === this.repairB) this.repairT = 0; // that one's on: start the next
      }
      this.planks[b] = n;
      this.plankMeshes[b]!.forEach((p, k) => (p.visible = k < n));
      this.rags[b]!.visible = n === 0;
    });
    this.layout.gates.forEach((g, i) => {
      if (g.kind === 'exit') return; // (above)
      const isOpen = (mask & (1 << i)) !== 0;
      if (isOpen === this.open[i]) return;
      this.open[i] = isOpen;
      this.gateMeshes[i]!.visible = !isOpen;
      if (isOpen) {
        this.onGateOpen(g.kind, (g.box[0] + g.box[3]) / 2, (g.box[1] + g.box[4]) / 2, (g.box[2] + g.box[5]) / 2);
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
  prompt(feet: { x: number; y: number; z: number }, owned: readonly string[], held: string | null, points: number, downed: { name: string; x: number; y: number; z: number }[]): Prompt | null {
    for (const d of downed) {
      if (Math.hypot(d.x - feet.x, d.y - feet.y, d.z - feet.z) < DOWNED_REACH) return { key: 'Hold E', text: `Pick up ${d.name}`, ok: true };
    }
    const repairing = this.repairB >= 0 ? Math.min(1, this.repairT / BREACH.repair) : -1;
    if (breachToRepair(this.layout.breaches, this.planks, feet) >= 0) return { key: 'Hold E', text: 'Repair the barricade', ok: true, progress: repairing };
    // Same order as the server's useTarget: the airdrop, the wall gun you look at, guns lying close, the crate, gates.
    const ac0 = this.airCrate;
    if (ac0?.landed && Math.hypot(ac0.x - feet.x, ac0.z - feet.z) <= AIRDROP.reach && Math.abs(ac0.y - feet.y) <= 1.5) return { key: 'E', text: 'Grab the supplies', ok: true };
    const aimed = this.layout.wallBuys[this.aimedBuy];
    if (aimed) {
      const name = WEAPONS[aimed.weapon]?.name ?? aimed.weapon;
      const has = owned.includes(aimed.weapon);
      const cost = has ? Math.round(aimed.cost / 2) : aimed.cost;
      return { key: 'Hold E', text: has ? `${name} ammo` : `Buy the ${name}`, cost, ok: points >= cost, hold: true };
    }
    // A gun on the ground (same reach and order as the server).
    let lying: Drop | null = null, lyingD = PICKUP_R;
    for (const d of this.drops.values()) {
      if (d.flying || Math.abs(d.y - feet.y) > 1.2) continue;
      const dist = Math.hypot(d.x - feet.x, d.z - feet.z);
      if (dist < lyingD) { lyingD = dist; lying = d; }
    }
    const take = (d: Drop) => ({ key: 'E', text: `Take the ${WEAPONS[d.weapon]?.name ?? 'gun'}`, ok: true });
    if (lying && lyingD < PICKUP_R * 0.75) return take(lying);
    const c = this.layout.ammoCrates[this.crateSpot];
    if (c && Math.abs(c.p[1] - feet.y) <= 1.2 && Math.hypot(c.p[0] - feet.x, c.p[2] - feet.z) < USE_RANGE) {
      const def = held ? WEAPONS[held] : undefined;
      if (def?.kind !== 'gun' || def.class === 'pistol') return { key: 'E', text: 'Ammo crate: hold your main gun to fill it up', ok: false };
      if (this.crateFree) return { key: 'Hold E', text: `Fill up the ${def.name}, first one's free`, ok: true, hold: true };
      const cost = crateCost(this.layout, held!);
      return { key: 'Hold E', text: `Fill up the ${def.name}`, cost, ok: points >= cost, hold: true };
    }
    if (lying) return take(lying);
    let gate = -1, bestD = USE_RANGE;
    this.layout.gates.forEach((g, i) => {
      if (g.fixed || (g.kind !== 'exit' && this.open[i])) return;
      const e = this.exitIdx.indexOf(i);
      const d = useDistance(g, feet, e >= 0 && !!this.exitBought[e]);
      if (d < bestD) { bestD = d; gate = i; }
    });
    if (gate < 0) return null;
    const g = this.layout.gates[gate]!;
    const e = this.exitIdx.indexOf(gate);
    if (e >= 0 && this.exitBought[e]) return { key: 'E', text: this.exitOpen[e] ? 'Close the gate' : 'Open the gate', ok: true };
    return { key: 'Hold E', text: g.prompt, cost: g.cost, ok: points >= g.cost, hold: true };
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

  /** Per frame: the wall gun you're looking at (close enough to buy), outlined; E buys only that one. */
  aimAt(camera: THREE.Camera) {
    camera.getWorldPosition(this.aimRay.origin);
    camera.getWorldDirection(this.aimRay.direction);
    this.aimedBuy = aimedWallBuy(this.layout.wallBuys, this.buyCentres, this.aimRay.origin, this.aimRay.direction);
    this.wallGuns.forEach((g, i) => { if (g.outline) g.outline.visible = i === this.aimedBuy; });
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
  /** 'zair': [0, x, y, z, bearing] a plane passes over · [1, x, y, z] the crate drops · [4, x, y, z] it's on the ground · [2] gone. */
  onAir(m: number[]) {
    const [kind = 2, x = 0, y = 0, z = 0, bearing = 0] = m;
    if (kind === 0) {
      if (this.plane) this.group.remove(this.plane.g);
      const g = planeModel();
      g.rotation.y = bearing + Math.PI; // nose along the way it flies
      this.plane = { g, x, z, dx: Math.sin(bearing), dz: Math.cos(bearing), t: 0 };
      this.group.add(g);
      this.onPlane(x, z, bearing);
      return;
    }
    if (this.airCrate) { this.group.remove(this.airCrate.g); this.airCrate = null; }
    if (kind === 1 || kind === 4) {
      const g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), new THREE.MeshLambertMaterial({ color: 0x4d4a36 }));
      box.position.y = 0.35;
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.92), new THREE.MeshLambertMaterial({ color: 0xb8b2a0 }));
      band.position.y = 0.4;
      const chute = new THREE.Group();
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2.4), new THREE.MeshLambertMaterial({ color: 0x8c8672, side: THREE.DoubleSide }));
      canopy.position.y = 4.2;
      chute.add(canopy);
      const flare = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff3a22, fog: false }));
      flare.position.set(0.3, 0.8, 0.3);
      g.add(box, band, chute, flare);
      this.airCrate = { g, chute, x, y, z, t: kind === 4 ? AIRDROP.fall : 0, landed: kind === 4 };
      g.position.set(x, kind === 4 ? y : y + AIRDROP.drop, z);
      chute.visible = kind !== 4;
      this.group.add(g);
    }
  }

  /** The plane crossing and the crate drifting down (and its red flare, the only light out there). */
  private updateAir(dt: number) {
    const p = this.plane;
    if (p) {
      p.t += dt;
      const u = p.t / AIRDROP.plane - 0.5; // 0 = right over the drop spot
      const d = u * 1000; // a 1 km pass
      p.g.position.set(p.x + p.dx * d, AIRDROP.alt, p.z + p.dz * d);
      if (p.t >= AIRDROP.plane) { this.group.remove(p.g); this.plane = null; }
    }
    const c = this.airCrate;
    if (!c) return;
    if (!c.landed) {
      c.t += dt;
      const k = Math.min(1, c.t / AIRDROP.fall);
      c.g.position.y = c.y + AIRDROP.drop * (1 - k);
      c.g.rotation.z = Math.sin(c.t * 1.3) * 0.12; // swinging under the canopy
      if (k >= 1) {
        c.landed = true;
        c.g.rotation.z = 0;
        c.chute.visible = false;
        this.onCrateLand(c.x, c.y, c.z);
      }
    }
    pointLights.steady('airdrop', c.x, c.g.position.y + 1, c.z, 0xff3a22, c.landed ? 1.6 : 2.2, c.landed ? 7 : 12);
  }

  updateDrops(dt: number) {
    this.updateAir(dt);
    // The generator's work lamp: always on, so you find the side room by the bunker door.
    const [lx, ly, lz] = GENERATOR.lamp;
    pointLights.steady('generator', lx, ly, lz, 0xffc27a, 1.6, 7);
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

  /** The exit gates that have been set, open or shut, for their markers (above the gate). */
  gateMarks(out: { x: number; y: number; z: number; open: boolean }[]): number {
    let k = 0;
    this.exitIdx.forEach((gi, e) => {
      if (!this.exitBought[e] || k >= out.length) return;
      const b = this.layout.gates[gi]!.box;
      const o = out[k++]!;
      o.x = (b[0] + b[3]) / 2; o.y = b[4] + 0.7; o.z = (b[2] + b[5]) / 2; o.open = !!this.exitOpen[e];
    });
    return k;
  }

  /** The airdrop crate once it's down (for its marker), or null. */
  get airdropAt(): { x: number; y: number; z: number } | null {
    const c = this.airCrate;
    return c?.landed ? c : null;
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
    if (this.beltBody && this.world) this.world.removeRigidBody(this.beltBody);
    this.beltBody = null;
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
    // Trim the ends back to solid ground (a run's last half metre often hangs past a trench's corner: owner, nothing
    // floating). Drawn only; the collider keeps the full run.
    const onGround = (t: number) => { const p = at(Math.min(1, Math.max(0, t / len))); return groundHeight(p.x, p.z) > y0 - 0.3; };
    let t0 = 0, t1 = len;
    while (t0 < len && !onGround(t0 + 0.1)) t0 += 0.125;
    while (t1 > t0 && !onGround(t1 - 0.1)) t1 -= 0.125;
    if (t1 - t0 < 0.3) continue;
    // Leave the breaches clear: split the run around each barricade. Lips run along x there; the short runs along z
    // (the lip's corners at a traverse, an exit or the tunnel) that cross a barricade get cut too, or their coils and
    // stakes go right through the planks (owner, round 7).
    let spans: [number, number][] = [[t0, t1]];
    const cut = (c0: number, c1: number) => {
      spans = spans.flatMap(([a, b]): [number, number][] => (c1 <= a || c0 >= b ? [[a, b]] : [[a, Math.max(a, c0)], [Math.min(b, c1), b]].filter(([p, q]) => q - p > 0.3) as [number, number][]));
    };
    for (const br of breaches) {
      if (alongX) {
        if (Math.abs((z0 + z1) / 2 - br.z) > 0.8) continue;
        cut(br.x - BREACH.width / 2 - 0.3 - x0, br.x + BREACH.width / 2 + 0.3 - x0);
      } else {
        if (Math.abs((x0 + x1) / 2 - br.x) > BREACH.width / 2 + 0.3) continue;
        cut(br.z - 0.9 - z0, br.z + 0.9 - z0);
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
    if (!isLow) for (let k = 0; k <= Math.floor(len / 3); k++) {
      const t = Math.min(len, k * 3 + 0.3);
      if (!spans.some(([a, b]) => t >= a && t <= b)) continue; // no stake inside a barricade's gap
      const p = at(t / len);
      add(pickets, { x: p.x, y: y0 - 0.05, z: p.z, len: 1, yaw, h: 0.9 + rnd() * 0.2, roll: (rnd() - 0.5) * 0.3 });
    }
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
  const v = visualFor(w.weapon);
  const len = v.length * (v.kind === 'pistol' ? 3.3 : 2.4); // well over in-hand size (1.2-1.5x there): it has to read on a wall at night
  // Pushed out past whatever sticks out of the wall there (shared: the server's aim test uses the same spot).
  const [cx, cy, cz] = wallGunCentre(w, MUDLINE.blocks, len / 2);
  holder.position.set(cx, cy, cz);
  holder.rotation.y = w.yaw;
  // A gun rack (owner, round 8; local −Z = into the trench): a backboard on two uprights, a rail under the gun with
  // a hook at each end, and a top rail. Free-standing: the uprights go down into the floor, on splayed feet.
  const board = new THREE.Mesh(new THREE.BoxGeometry(len * 1.12, 0.62, 0.035), wood);
  board.position.set(0, 0.02, -0.018);
  holder.add(board);
  const free = w.floor !== undefined;
  for (const sx of [-1, 1]) {
    const lo = free ? w.floor! - cy : -0.35, hi = 0.39;
    const up = new THREE.Mesh(new THREE.BoxGeometry(0.08, hi - lo, 0.06), rackDark());
    up.position.set(sx * len * 0.5, (hi + lo) / 2, -0.06);
    holder.add(up);
    if (free) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.62), rackDark());
      foot.position.set(sx * len * 0.5, lo + 0.035, -0.06);
      holder.add(foot);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.5), rackDark());
      brace.position.set(sx * len * 0.5, lo + 0.32, 0.1);
      brace.rotation.x = -0.75;
      holder.add(brace);
    }
    const hook = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.05), rackDark());
    hook.position.set(sx * len * 0.3, -0.12, -0.2);
    holder.add(hook);
  }
  for (const [y, d] of [[-0.19, 0.2], [0.27, 0.08]] as const) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len * 0.98, 0.05, d), rackDark());
    rail.position.set(0, y, -0.035 - d / 2);
    holder.add(rail);
  }
  // A soft warm glow on the board behind it (drawn, no light: cheap), so it shows up in the dark.
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(len * 1.3, Math.max(0.6, len * 0.45)), glowMaterial());
  glow.rotation.y = Math.PI; // face the trench (local −Z)
  glow.position.set(0, 0, -0.037);
  holder.add(glow);
  void loadWeaponModel(v.file, len).then((wm) => {
    const gun = new THREE.Mesh(wm.geometry, WEAPON_MATERIAL) // plain and dark (owner): the glow behind is what shows it;
    gun.rotation.y = Math.PI / 2; // barrel along the wall, its side facing the trench
    const thick = (wm.box.max.x - wm.box.min.x) / 2;
    gun.position.set(0, 0, -(thick + 0.1)); // resting on the hooks, clear of the board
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

let RACK: THREE.MeshLambertMaterial | null = null;
/** Darker timber for the rack's uprights, rails and hooks. */
function rackDark(): THREE.MeshLambertMaterial {
  return (RACK ??= new THREE.MeshLambertMaterial({ color: 0x2e261f }));
}

/** What E does where you stand (the HUD prompt). `hold`: a buy-style hold (the HUD fills a bar while you hold E). */
export interface Prompt { key: string; text: string; cost?: number; ok: boolean; progress?: number; hold?: boolean }

/**
 * An exit gate's frame (owner, 2026-12-15): two crossed-timber trestles with a rail between, wrapped in wire strands.
 * Closed: across the gateway. Open: swung back on its hinge into the trench. Torn down: tipped over.
 */
interface KnifeRest { g: THREE.Group; frame: THREE.Group; strands: THREE.Mesh[]; len: number; alongX: boolean; side: number }

function buildKnifeRest(gate: GateDef, m: Mats): KnifeRest {
  const [x0, y0, z0, x1, , z1] = gate.box;
  const alongX = x1 - x0 >= z1 - z0;
  const len = alongX ? x1 - x0 : z1 - z0;
  // Which way the trench is, across the gateway (south exits: +z; north: −z; the MG nests' along x).
  const side = alongX ? Math.sign(z0 + z1) || 1 : Math.sign(x0 + x1) || 1;
  const g = new THREE.Group();
  // Hinge at one end of the gateway, on the floor of the stairs there.
  const hx = alongX ? x0 : (x0 + x1) / 2, hz = alongX ? (z0 + z1) / 2 : z0;
  g.position.set(hx, y0 + 0.25, hz);
  if (!alongX) g.rotation.y = -Math.PI / 2;
  const frame = new THREE.Group(); // local: x along the gate from the hinge, z across it
  g.add(frame);
  const beam = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0, rx = 0, mat: THREE.Material = m.dark) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    b.position.set(x, y, z);
    b.rotation.set(rx, 0, rz);
    frame.add(b);
    return b;
  };
  for (const x of [0.15, len - 0.15]) {
    beam(0.1, 1.5, 0.1, x, 0.62, 0, 0, 0.55, paleWood());
    beam(0.1, 1.5, 0.1, x, 0.62, 0, 0, -0.55, paleWood());
  }
  beam(len, 0.11, 0.11, len / 2, 1.15, 0, 0, 0, paleWood());
  beam(len, 0.09, 0.09, len / 2, 0.3, 0.32, 0, 0, paleWood());
  beam(len, 0.09, 0.09, len / 2, 0.3, -0.32, 0, 0, paleWood());
  const strands: THREE.Mesh[] = [];
  const wireMat = m.metal;
  for (let k = 0; k < 5; k++) {
    const y = 0.35 + k * 0.2, zz = (k % 2 ? 1 : -1) * (0.16 + 0.05 * (k % 3));
    strands.push(beam(len - 0.1, 0.025, 0.025, len / 2, y, zz, (k % 2 ? 1 : -1) * 0.05, 0, wireMat));
  }
  return { g, frame, strands, len, alongX, side };
}

function poseKnifeRest(k: KnifeRest, bought: boolean, open: boolean) {
  k.g.visible = bought;
  if (!bought) return;
  // Closed: across the gateway. Open: swung 80° on its hinge into the trench.
  k.frame.rotation.set(0, open ? -(k.alongX ? k.side : -k.side) * 1.4 : 0, 0);
}

let PALE: THREE.MeshLambertMaterial | null = null;
/** Pale, weathered timber: the exit frames and the generator's housing stand out against the dark trench wood. */
function paleWood(): THREE.MeshLambertMaterial {
  return (PALE ??= new THREE.MeshLambertMaterial({ color: 0x9c8466 }));
}

/**
 * An exit's frame (always there, gate or not): two tall pale posts either side of the gateway up past the lip, a top
 * beam, a board on it with an arrow pointing up and out, and a small lamp glow on one post. Visual only.
 */
function buildExitFrame(gate: GateDef, m: Mats): THREE.Group {
  const [x0, y0, z0, x1, , z1] = gate.box;
  const alongX = x1 - x0 >= z1 - z0;
  const len = alongX ? x1 - x0 : z1 - z0;
  const side = alongX ? Math.sign(z0 + z1) || 1 : Math.sign(x0 + x1) || 1; // the trench side, across the gateway
  const g = new THREE.Group();
  g.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
  if (!alongX) g.rotation.y = Math.PI / 2;
  const pale = paleWood();
  const top = 3.1; // from the box bottom (−1.4) up to ~1.7 above the ground
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, top, 0.16), pale);
    post.position.set(s * (len / 2 + 0.12), top / 2, 0);
    g.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(len + 0.5, 0.16, 0.18), pale);
  beam.position.set(0, top - 0.08, 0);
  g.add(beam);
  // The board faces the trench (local −z is the trench side when side > 0 for an x-run gate... flip to face it).
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), exitBoardMaterial());
  board.position.set(0, top - 0.48, (alongX ? side : -side) * 0.1);
  board.rotation.y = (alongX ? side : -side) > 0 ? 0 : Math.PI;
  g.add(board);
  const backing = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.6, 0.05), m.dark);
  backing.position.set(0, top - 0.48, 0);
  g.add(backing);
  const glow = new THREE.Sprite(lampGlowMaterial());
  glow.scale.setScalar(1.1);
  glow.position.set(-(len / 2 + 0.12), top + 0.15, 0);
  g.add(glow);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.12), new THREE.MeshBasicMaterial({ color: 0xffc27a }));
  lamp.position.copy(glow.position);
  g.add(lamp);
  return g;
}

let EXIT_BOARD: THREE.MeshBasicMaterial | null = null;
/** A pale board with a dark arrow pointing up (drawn once). Unlit so it reads at night under a flashlight or not. */
function exitBoardMaterial(): THREE.MeshBasicMaterial {
  if (EXIT_BOARD) return EXIT_BOARD;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 80;
  const x = c.getContext('2d')!;
  x.fillStyle = '#b8ad97';
  x.fillRect(0, 0, 128, 80);
  x.fillStyle = 'rgba(60,45,30,.25)';
  for (let i = 0; i < 6; i++) x.fillRect(0, 6 + i * 13, 128, 2); // planks
  x.fillStyle = '#2a211a';
  x.beginPath();
  x.moveTo(64, 10); x.lineTo(92, 40); x.lineTo(74, 40); x.lineTo(74, 70); x.lineTo(54, 70); x.lineTo(54, 40); x.lineTo(36, 40);
  x.closePath();
  x.fill();
  EXIT_BOARD = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0x8a8478 }); // dimmed: a board, not a screen
  return EXIT_BOARD;
}

let LAMP_GLOW: THREE.SpriteMaterial | null = null;
function lampGlowMaterial(): THREE.SpriteMaterial {
  if (LAMP_GLOW) return LAMP_GLOW;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,214,160,0.9)');
  gr.addColorStop(0.3, 'rgba(255,190,120,0.35)');
  gr.addColorStop(1, 'rgba(255,170,100,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  LAMP_GLOW = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  return LAMP_GLOW;
}

/** The generator: a squat engine on skids with a fuel tank, a flywheel and an exhaust, and a caged work lamp above. */
function buildGenerator(m: Mats): THREE.Group {
  const [x0, y0, z0, x1, y1, z1] = GENERATOR.box;
  const g = new THREE.Group();
  g.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
  const w = x1 - x0, h = y1 - y0, d = z1 - z0;
  const steel = new THREE.MeshLambertMaterial({ color: 0x4a4f48 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x23262a });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(w, 0.1, 0.12), paleWood(), 0, 0.05, s * (d / 2 - 0.1)); // skids
  add(new THREE.BoxGeometry(w * 0.8, h * 0.55, d * 0.75), steel, 0, 0.1 + h * 0.275, 0); // engine block
  add(new THREE.CylinderGeometry(0.2, 0.2, d * 0.7, 12).rotateX(Math.PI / 2), m.metal, 0, 0.1 + h * 0.7, 0); // fuel tank
  const fly = add(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 14).rotateZ(Math.PI / 2), dark, -w / 2 + 0.02, 0.1 + h * 0.32, d * 0.18); // flywheel, facing the tunnel
  fly.rotation.x = 0.3;
  add(new THREE.CylinderGeometry(0.045, 0.045, 0.7, 8), dark, w * 0.25, 0.1 + h * 0.55 + 0.35, -d * 0.3); // exhaust
  // The work lamp: a caged bulb on a bracket over it (the light itself is GENERATOR.lamp, lit every frame).
  const [lx, ly, lz] = GENERATOR.lamp;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  bulb.position.set(lx - g.position.x, ly - g.position.y, lz - g.position.z);
  g.add(bulb);
  const cage = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.18), new THREE.MeshLambertMaterial({ color: 0x2a2c30, wireframe: true }));
  cage.position.copy(bulb.position);
  g.add(cage);
  const glow = new THREE.Sprite(lampGlowMaterial());
  glow.scale.setScalar(0.9);
  glow.position.copy(bulb.position);
  g.add(glow);
  return g;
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

/** The supply plane: a dark silhouette against the sky (a biplane-era transport, blocky). Nose along −Z. */
function planeModel(): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: 0x15161a, fog: false });
  const part = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    g.add(b);
  };
  part(1.6, 1.6, 11, 0, 0, 0); // fuselage
  part(19, 0.3, 2.4, 0, 0.3, -1); // wings
  part(6, 0.25, 1.4, 0, 0.4, 5); // tailplane
  part(0.25, 2, 1.6, 0, 1.3, 5); // fin
  for (const x of [-4, 4]) part(1.1, 1.1, 2, x, 0, -1.8); // engines
  const nav = new THREE.Mesh(new THREE.SphereGeometry(0.25, 6, 4), new THREE.MeshBasicMaterial({ color: 0xc23a2a, fog: false }));
  nav.position.set(-9.5, 0.3, -1);
  g.add(nav);
  return g;
}
