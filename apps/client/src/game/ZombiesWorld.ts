import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STIMS, atMedPack, MG_WIRE_GAP, MG_FLANK_RUBBLE, NORTH_FLANKS, NORTH_BRIDGE_BLOCKS, MG, MG_POSTS, mgAt, gateCost, CROSSING, atGenerator, POWER_DEAD, POWER_READY, POWER_ON, GENERATOR, FRONT_BELT, exitGates, groundHeight, useDistance, AIRDROP, BREACH, CRATE, BUNKER_CRATE, FIRE_STEPS, zombieKit, crateCost, aimedWallBuy, wallGunCentre, MUDLINE, MUDLINE_LIP_WIRE, MUDLINE_LIP_WIRE_BRIDGE, MUDLINE_LIP_WIRE_LOW, MUDLINE_ZOMBIES, RAPIER, USE_RANGE, WEAPONS, addLipWire, addZombieMapPieces, breachToRepair, gateGroups, type BreachDef, type GateDef, type WallBuyDef, type ZombiesLayout } from '@blockops/shared';
import { WEAPON_MATERIAL, loadWeaponModel } from '../render/WeaponModels.ts';
import { visualFor } from './WeaponCatalog.ts';
import { enableFlashlights, pointLights } from '../render/Flashlights.ts';
import { gasFx } from '../render/GasFx.ts';
import type { Effects } from '../render/Effects.ts';
import { MachineGuns } from './MachineGuns.ts';
import { ModelBuilder } from '../render/ModelBuilder.ts';
import { propMesh } from '../render/MapBuilder.ts';
import { mountGrip, mountOptic, mountRail } from '../render/Optics.ts';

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
  /** The generator (owner, 2026-12-16): dead / ready / running ('zstate'), its moving parts, and the iron doors. */
  private power = POWER_DEAD;
  /** The bunker's generator is running. */
  get powerOn(): boolean {
    return this.power === POWER_ON;
  }
  private gen: GeneratorParts | null = null;
  private ironDoors = new Map<number, IronDoor>();
  /**
   * The Crossing's gas (owner, 2026-12-16): 0 none, 1 rolling in, 2 the south sealed; where its front is (drawn,
   * easing towards the server's), and the gas wall itself.
   */
  fogState = 0;
  fogFront: number = CROSSING.from + 4;
  private fogTarget: number = CROSSING.from + 4;
  private fog: GasWall | null = null;
  /** Between waves (set by Game): the exits stay shut (owner, 2026-12-16). */
  between = true;
  /** When the end-of-wave barrage lands (performance.now() ms; 0: none coming): the exits work as in a wave till then. */
  barrageUntil = 0;
  /** The north's machine guns (owner, 2026-12-16). */
  readonly mgs = new MachineGuns();
  /** Your stims and whether you've taken yours from the medical supplies ('zstim'); the supplies' model. */
  stims = 0;
  medTaken = false;
  private med: { g: THREE.Group; mine: THREE.Object3D } | null = null;
  /** The finale's pieces (second generator, telephone, helicopter), for their prompts (set by Game). */
  finale: { prompt(feet: { x: number; y: number; z: number }): Prompt | null } | null = null;
  /** Your player id (set by Game): whether you're on a gun. */
  myId = 0;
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
  /** The airdrop crate hit the ground (`hard`: the helicopter's, dropped without a parachute). */
  onCrateLand: (x: number, y: number, z: number, hard: boolean) => void = () => {};
  /** The airdrop in progress: the plane (time into its pass) and the crate (falling until it lands, then waiting). */
  private plane: { g: THREE.Group; x: number; z: number; dx: number; dz: number; t: number } | null = null;
  private airCrate: { g: THREE.Group; chute: THREE.Object3D | null; x: number; y: number; z: number; t: number; landed: boolean; heli?: { y: number; vy: number; spin: number } } | null = null;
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
    for (const m of buildWire(MUDLINE_LIP_WIRE, new Set(MUDLINE_LIP_WIRE_LOW), new Set(MUDLINE_LIP_WIRE_BRIDGE), wood, this.layout.breaches, MG_GAPS)) this.group.add(m);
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
    // The north front line's flanks (owner, 2026-12-17): a sandbag wall with wire strung on pickets along its top.
    const strand = new THREE.MeshLambertMaterial({ color: 0x2e2f33 });
    for (const [x0, y0, z0, x1, y1, z1] of NORTH_FLANKS) {
      const len = x1 - x0, zc = (z0 + z1) / 2, wallTop = y1 - 0.5;
      for (let r = 0, y = y0; y < wallTop - 0.01; r++, y += 0.25) {
        const n = Math.ceil(len / 0.7);
        for (let k = 0; k < n; k++) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(len / n - 0.04, 0.24, z1 - z0 - (r % 2) * 0.06), (k + r) % 2 ? mats.bag : mats.bagDark);
          b.position.set(x0 + (k + 0.5 + (r % 2) * 0.25) * (len / n) - (r % 2) * 0.1, y + 0.12, zc);
          b.rotation.y = ((k * 5 + r * 3) % 7 - 3) * 0.012;
          this.group.add(b);
        }
      }
      for (let x = x0 + 0.3; x < x1; x += 1.2) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, y1 - wallTop + 0.15, 0.07), dark);
        post.position.set(x, wallTop + (y1 - wallTop) / 2 - 0.05, zc);
        post.rotation.z = (Math.round(x * 7) % 3 - 1) * 0.06;
        this.group.add(post);
      }
      for (const [h, dz] of [[0.12, -0.12], [0.3, 0.1], [0.46, 0]] as const) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(len, 0.015, 0.015), strand);
        w.position.set((x0 + x1) / 2, wallTop + h, zc + dz);
        this.group.add(w);
      }
    }
    // Knife rests across the north bridges: two timber X-frames, a ridge pole, wire wound between.
    for (const [x0, y0, z0, x1, , z1] of NORTH_BRIDGE_BLOCKS) {
      // (Drawn 1.05 m tall, under a gunner's eye line next to it; the block itself stays 1.5 m: only the dead go there.)
      const y1 = y0 + 1.05;
      const zc = (z0 + z1) / 2, h = y1 - y0, legLen = Math.hypot(h, z1 - z0 + 0.4);
      const ends = [x0 + 0.12, x1 - 0.12];
      for (const x of ends) {
        for (const s of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, legLen, 0.08), dark);
          leg.position.set(x, y0 + h / 2, zc);
          leg.rotation.x = s * Math.atan2(z1 - z0 + 0.4, h);
          this.group.add(leg);
        }
      }
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.08, 0.08), wood);
      ridge.position.set((x0 + x1) / 2, y0 + h * 0.62, zc);
      this.group.add(ridge);
      for (let k = 0; k < 7; k++) {
        const t = k / 6;
        const w = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 - 0.1, 0.015, 0.015), strand);
        w.position.set((x0 + x1) / 2, y0 + 0.15 + t * (h - 0.3), zc + Math.sin(t * Math.PI * 2.5) * 0.28 * (1 - Math.abs(t - 0.62)));
        w.rotation.x = Math.sin(k * 1.7) * 0.3;
        this.group.add(w);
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
      if (g.kind === 'iron') {
        const d = buildIronDoor(g);
        this.ironDoors.set(this.gateMeshes.length, d);
        this.gateMeshes.push(d.g);
        this.open.push(false);
        this.gateBodies.push(null);
        this.group.add(d.g);
        continue;
      }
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
    this.gen = buildGenerator();
    selfLitTree(this.gen.g, 0.2);
    this.group.add(this.gen.g);
    // White chalk arrows on the tunnel walls pointing the way to the bunker door (owner, 2026-12-16).
    this.group.add(buildChalkArrows());
    this.group.add(this.mgs.group);
    // Poison gas cubes (the Crossing's front; the Gassers' clouds too).
    gasFx.clear();
    this.group.add(gasFx.group);
    // The fortress front line: a second wire belt out in front of the parapet (solid for players, like the lip wire).
    for (const m of buildWire(FRONT_BELT, new Set(), new Set(), wood, [], MG_GAPS)) this.group.add(m);
    // …and the rubble either side of the north guns (MG_FLANK_RUBBLE: the dead can't get through there).
    this.group.add(buildFlankRubble());
    // The ammo crates (buildAmmoCrate): one fixed spot on each front line, both always there (their light is baked);
    // the one in use is this game's spot (setCrateSpot).
    for (const c of this.layout.ammoCrates) {
      const { g } = buildAmmoCrate(false);
      g.position.set(c.p[0], c.p[1], c.p[2]);
      g.rotation.y = c.yaw;
      this.crateMeshes.push(g);
      this.group.add(g);
    }
    // The bunker's crate by the rubble (owner, 2026-12-18): chained shut until the telephone gets through.
    const bc = buildAmmoCrate(true);
    bc.g.position.set(...BUNKER_CRATE.p);
    bc.g.rotation.y = BUNKER_CRATE.yaw;
    this.group.add(bc.g);
    this.bunkerCrate = bc;
    // Wall-buys: the gun itself hanging on two pegs, clear of the boards and posts on the wall.
    for (const w of this.layout.wallBuys) {
      const g = hangGun(w, dark);
      this.wallGuns.push(g);
      this.group.add(g.holder);
    }
  }

  private bunkerCrate: AmmoCrate | null = null;
  /** The bunker's crate is open (the finale from the telephone on: Finale's stage ≥ FIN_QUIET). */
  bunkerCrateOpen = false;
  setBunkerCrate(open: boolean) {
    if (open === this.bunkerCrateOpen) return;
    this.bunkerCrateOpen = open;
    const c = this.bunkerCrate;
    if (!c) return;
    c.open.visible = open;
    c.shut.visible = !open;
  }

  /** This game's crate spot (from 'zcrate'). */
  setCrateSpot(i: number) {
    if (i === this.crateSpot || !this.crateMeshes[i]) return;
    this.crateSpot = i;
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
    this.power = m[2 + nb] ?? POWER_DEAD;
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
      const iron = this.ironDoors.get(i);
      if (iron) {
        // The iron door rolls up into the roof (animated in updateDrops); a new game shuts it again.
        iron.target = isOpen ? 1 : 0;
        if (!isOpen) { iron.t = 0; iron.slab.position.y = 0; iron.slab.visible = true; }
        if (isOpen) this.onGateOpen('iron', (g.box[0] + g.box[3]) / 2, (g.box[1] + g.box[4]) / 2, (g.box[2] + g.box[5]) / 2);
        if (isOpen) this.removeBody(i);
        else this.addBody(i);
        return;
      }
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
    // On a machine gun: E gets you off, nothing else.
    if (this.mgs.gunOf(this.myId) >= 0) return { key: 'E', text: 'Get off the machine gun', ok: true, kind: 'use', sub: 'Machine gun' };
    for (const d of downed) {
      if (Math.hypot(d.x - feet.x, d.y - feet.y, d.z - feet.z) < DOWNED_REACH) return { key: 'Hold E', text: `Pick up ${d.name}`, ok: true, kind: 'revive' };
    }
    const repairing = this.repairB >= 0 ? Math.min(1, this.repairT / BREACH.repair) : -1;
    if (breachToRepair(this.layout.breaches, this.planks, feet, this.lookYaw) >= 0) return { key: 'Hold E', text: 'Repair the barricade', ok: true, progress: repairing, kind: 'repair' };
    // Same order as the server's useTarget: the airdrop, the wall gun you look at, guns lying close, the crate, gates.
    const ac0 = this.airCrate;
    if (ac0?.landed && Math.hypot(ac0.x - feet.x, ac0.z - feet.z) <= AIRDROP.reach && Math.abs(ac0.y - feet.y) <= 1.5) return { key: 'E', text: ac0.heli ? 'Grab the ammo' : 'Grab the supplies', ok: true, kind: 'supplies' };
    const aimed = this.layout.wallBuys[this.aimedBuy];
    if (aimed) {
      const name = WEAPONS[aimed.weapon]?.name ?? aimed.weapon;
      const has = owned.includes(aimed.weapon);
      // Pistols never run dry (the Twins: owner, 2026-12-17): once it's yours there's nothing to buy (as the server).
      if (has && isPistol(aimed.weapon)) return { key: '', text: `You have the ${name}`, ok: false, kind: 'ammo', sub: 'Endless ammo' };
      const cost = has ? Math.round(aimed.cost / 2) : aimed.cost;
      if (!has && cost === 0) return { key: 'E', text: `Take the ${name}`, ok: true, kind: 'weapon', tag: 'FREE' };
      return { key: 'Hold E', text: has ? `${name} ammo` : `Buy the ${name}`, cost, ok: points >= cost, hold: true, kind: has ? 'ammo' : 'weapon', sub: has ? 'Ammo refill' : undefined };
    }
    // A gun on the ground (same reach and order as the server).
    let lying: Drop | null = null, lyingD = PICKUP_R;
    for (const d of this.drops.values()) {
      if (d.flying || Math.abs(d.y - feet.y) > 1.2) continue;
      const dist = Math.hypot(d.x - feet.x, d.z - feet.z);
      if (dist < lyingD) { lyingD = dist; lying = d; }
    }
    const take = (d: Drop): Prompt => ({ key: 'E', text: `Take the ${WEAPONS[d.weapon]?.name ?? 'gun'}`, ok: true, kind: 'use', sub: 'Pick up' });
    if (lying && lyingD < PICKUP_R * 0.75) return take(lying);
    // The medical supplies under the Twins: one stim each (owner, 2026-12-17).
    if (atMedPack(feet)) {
      if (this.medTaken) return { key: '', text: 'You took your stim', ok: false, kind: 'use', sub: 'One each' };
      if (this.stims >= STIMS.max) return { key: '', text: `You can carry ${STIMS.max} stims`, ok: false, kind: 'use', sub: 'Medical supplies' };
      return { key: 'E', text: 'Take a stim', ok: true, kind: 'supplies', tag: 'MEDICAL SUPPLIES', sub: 'Down? Hold E to use it' };
    }
    // A machine gun you're stood behind (same order as the server: before the crate): repair it, or get on it.
    const mi = mgAt(feet, this.lookYaw);
    if (mi >= 0) {
      const st = this.mgs.state[mi]!;
      if (!st.ok) {
        if (!this.mgs.armed) return { key: '', text: 'The machine gun is broken', ok: false, kind: 'use', sub: `It can be fixed from wave ${MG.fromWave}` };
        return { key: 'Hold E', text: 'Repair the machine gun', cost: MG.repairCost, ok: points >= MG.repairCost, hold: true, holdTime: MG.repairHold, kind: 'weapon', tag: 'MACHINE GUN' };
      }
      if (st.gunner) return { key: '', text: 'Someone is on the machine gun', ok: false, kind: 'use', sub: 'Machine gun' };
      return { key: 'E', text: 'Use the machine gun', ok: true, kind: 'weapon', tag: 'MACHINE GUN' };
    }
    const c = this.layout.ammoCrates[this.crateSpot];
    if (c && Math.abs(c.p[1] - feet.y) <= 1.2 && Math.hypot(c.p[0] - feet.x, c.p[2] - feet.z) < USE_RANGE) {
      const def = held ? WEAPONS[held] : undefined;
      if (def?.kind !== 'gun' || def.class === 'pistol') return { key: '', text: 'Hold your main gun to fill it up', ok: false, kind: 'ammo', sub: 'Ammo crate' };
      if (this.crateFree) return { key: 'Hold E', text: `Fill up the ${def.name}, first one's free`, ok: true, hold: true, kind: 'ammo', sub: 'Ammo crate' };
      const cost = crateCost(this.layout, held!);
      return { key: 'Hold E', text: `Fill up the ${def.name}`, cost, ok: points >= cost, hold: true, kind: 'ammo', sub: 'Ammo crate' };
    }
    const bc = BUNKER_CRATE.p;
    if (Math.abs(bc[1] - feet.y) <= 1.2 && Math.hypot(bc[0] - feet.x, bc[2] - feet.z) < USE_RANGE) {
      if (!this.bunkerCrateOpen) return { key: '', text: 'Chained shut', ok: false, kind: 'ammo', sub: 'Ammo crate' };
      const def = held ? WEAPONS[held] : undefined;
      if (def?.kind !== 'gun' || def.class === 'pistol') return { key: '', text: 'Hold your main gun to fill it up', ok: false, kind: 'ammo', sub: 'Ammo crate' };
      if (this.crateFree) return { key: 'Hold E', text: `Fill up the ${def.name}, first one's free`, ok: true, hold: true, kind: 'ammo', sub: 'Ammo crate' };
      const cost = crateCost(this.layout, held!);
      return { key: 'Hold E', text: `Fill up the ${def.name}`, cost, ok: points >= cost, hold: true, kind: 'ammo', sub: 'Ammo crate' };
    }
    if (lying) return take(lying);
    const fp = this.finale?.prompt(feet);
    if (fp) return fp;
    // The generator: dead until wave 5 is over, then a long hold starts it.
    // The generator: up close (once it can be started) a hold starts it; looked at, it says how it is.
    const nearGen = atGenerator(feet);
    if (nearGen && this.power === POWER_READY) return { key: 'Hold E', text: 'Start the generator', ok: true, hold: true, holdTime: GENERATOR.hold, kind: 'power' };
    if (this.aimedGen || nearGen) {
      if (this.power === POWER_DEAD) return { key: '', text: 'The generator is broken', ok: false, kind: 'use', sub: `Hold out until wave ${GENERATOR.fromWave} is over` };
      if (this.power === POWER_READY) return { key: '', text: 'The generator', ok: true, kind: 'use', sub: 'Get up close and hold E to start it' };
      return { key: '', text: 'The generator is running', ok: true, kind: 'use', sub: 'The bunker doors are open' };
    }
    let gate = -1, bestD = USE_RANGE;
    this.layout.gates.forEach((g, i) => {
      if (g.fixed || g.kind === 'iron' || (g.kind !== 'exit' && this.open[i])) return;
      const e = this.exitIdx.indexOf(i);
      const d = useDistance(g, feet, e >= 0 && !!this.exitBought[e]);
      if (d < bestD) { bestD = d; gate = i; }
    });
    if (gate < 0) return null;
    const g = this.layout.gates[gate]!;
    const e = this.exitIdx.indexOf(gate);
    if (e >= 0 && this.exitBought[e] && this.between && !this.exitOpen[e] && performance.now() >= this.barrageUntil) return { key: '', text: 'The way up stays shut between waves', ok: false, kind: 'use', sub: 'Exit gate' };
    if (e >= 0 && this.exitBought[e]) return { key: 'E', text: this.exitOpen[e] ? 'Close the gate' : 'Open the gate', ok: true, kind: 'use', sub: 'Exit gate' };
    const cost = gateCost(this.layout, gate, (j) => !!this.open[j]); // (the north's doors get dearer each time)
    return { key: 'Hold E', text: g.prompt, cost, ok: points >= cost, hold: true, kind: 'area', tag: e >= 0 ? 'WAY OUT' : 'NEW AREA' };
  }

  /**
   * Per frame: holding E under a breach that's missing planks fills the repair bar (the server nails the plank on its
   * own clock; this only shows the wait). Resets when you let go, move off, or a plank goes on.
   */
  tickRepair(feet: { x: number; y: number; z: number }, holding: boolean, dt: number) {
    const b = holding ? breachToRepair(this.layout.breaches, this.planks, feet, this.lookYaw) : -1;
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
    this.lookYaw = Math.atan2(-this.aimRay.direction.x, -this.aimRay.direction.z);
    this.aimedBuy = aimedWallBuy(this.layout.wallBuys, this.buyCentres, this.aimRay.origin, this.aimRay.direction);
    this.wallGuns.forEach((g, i) => { if (g.outline) g.outline.visible = i === this.aimedBuy; });
    // The generator, when you look at it from close enough (owner, 2026-12-16): outlined, and the prompt says how it is.
    const hit = this.aimedBuy < 0 ? this.aimRay.intersectBox(GEN_AIM_BOX, this.aimHit) : null;
    const aimed = !!hit && hit.distanceTo(this.aimRay.origin) < GEN_AIM_RANGE;
    if (aimed !== this.aimedGen && this.gen) for (const o of this.gen.outline) o.visible = aimed;
    this.aimedGen = aimed;
  }
  private aimedGen = false;
  /** Where you look (yaw, 0 = −z), for the barricade you can repair (it has to be on screen). */
  private lookYaw = 0;
  private aimHit = new THREE.Vector3();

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
  /**
   * 'zair': [0, x, y, z, bearing] a plane passes over · [1, x, y, z] the crate drops · [4, x, y, z] it's on the ground ·
   * [5, x, y, z, from y] the helicopter's ammo drop falls · [6, x, y, z] that one's on the ground · [2] gone.
   */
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
    if (kind === 5 || kind === 6) {
      // The helicopter's: pushed out of the door, no parachute, straight down.
      const g = buildHeliCrate();
      const from = kind === 5 ? (m[4] ?? y + 10) : y;
      g.position.set(x, from, z);
      g.rotation.y = Math.random() * Math.PI * 2;
      this.airCrate = { g, chute: null, x, y, z, t: 0, landed: kind === 6, heli: { y: from, vy: 0, spin: (Math.random() - 0.5) * 1.6 } };
      this.group.add(g);
      return;
    }
    if (kind === 1 || kind === 4) {
      const { g, chute } = buildSupplyCrate();
      this.airCrate = { g, chute, x, y, z, t: kind === 4 ? AIRDROP.fall : 0, landed: kind === 4 };
      g.position.set(x, kind === 4 ? y : y + AIRDROP.drop, z);
      chute.visible = kind !== 4;
      const heap = g.getObjectByName('heap');
      if (heap) heap.visible = kind === 4;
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
    if (c.heli) {
      // Falling free: a slow tumble, then down flat with a thud.
      if (c.landed) return;
      const h = c.heli;
      h.vy -= 9.8 * dt;
      h.y += h.vy * dt;
      c.g.rotation.x += h.spin * dt;
      c.g.rotation.z += h.spin * 0.6 * dt;
      if (h.y <= c.y) {
        c.landed = true;
        c.g.position.y = c.y;
        c.g.rotation.x = 0;
        c.g.rotation.z = 0;
        this.onCrateLand(c.x, c.y, c.z, true);
      } else c.g.position.y = h.y;
      return;
    }
    if (!c.landed) {
      c.t += dt;
      const k = Math.min(1, c.t / AIRDROP.fall);
      c.g.position.y = c.y + AIRDROP.drop * (1 - k);
      c.g.rotation.z = Math.sin(c.t * 1.3) * 0.12; // swinging under the canopy
      if (k >= 1) {
        c.landed = true;
        c.g.rotation.z = 0;
        if (c.chute) c.chute.visible = false;
        const heap = c.g.getObjectByName('heap');
        if (heap) heap.visible = true;
        this.onCrateLand(c.x, c.y, c.z, false);
      }
    }
    pointLights.steady('airdrop', c.x, c.g.position.y + 1, c.z, 0xff3a22, c.landed ? 1.6 : 2.2, c.landed ? 7 : 12);
  }

  updateDrops(dt: number, cam?: THREE.Vector3) {
    this.updateAir(dt);
    this.updateFog(dt, cam);
    gasFx.update(dt);
    // (No live lights for things that stay put, owner 2026-12-18: the generator's lamp and the bunker's lights are
    // baked (ZOMBIE_LAMPS / the map's lanterns); the ammo crate has its glow and a little light of its own.)
    const on = this.power === POWER_ON;
    const gen = this.gen;
    if (gen) {
      gen.t += dt;
      if (on) {
        gen.fly.rotation.x += dt * 14;
        gen.body.position.y = Math.sin(gen.t * 60) * 0.004; // running: a fine shake
      }
      const blink = this.power === POWER_READY ? (Math.sin(gen.t * 6) > 0 ? 1 : 0.25) : 1;
      gen.bulb.color.setHex(on ? 0x7fe08a : this.power === POWER_READY ? 0xffb340 : 0x3a2a20).multiplyScalar(blink);
    }
    for (const d of this.ironDoors.values()) {
      if (d.t !== d.target) {
        d.t = d.target > d.t ? Math.min(d.target, d.t + dt / 2.2) : 0;
        const k = d.t * d.t * (3 - 2 * d.t);
        d.slab.position.y = k * d.h;
        d.slab.visible = d.t < 1;
      }
      d.lamp.color.setHex(on ? 0xffd9a0 : 0x6a1a14);
    }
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
      if (this.fogState === 2 && b[2] > 0) return; // (the south is sealed)
      const o = out[k++]!;
      o.x = (b[0] + b[3]) / 2; o.y = b[4] + 0.7; o.z = (b[2] + b[5]) / 2; o.open = !!this.exitOpen[e];
    });
    return k;
  }

  /** 'zfog': the gas rolling in over the south, or the south sealed, or none (a new game). */
  /** 'zstim' [carried, taken yours]: the supplies show one injector fewer once you've taken yours. */
  onStims(m: number[]) {
    this.stims = m[0] ?? 0;
    this.medTaken = m[1] === 1;
    if (!this.med) {
      this.med = buildMedPack();
      selfLitTree(this.med.g, 0.55); // (brighter itself, the glow behind it as it was: owner, 2026-12-19)
      this.group.add(this.med.g);
    }
    this.med.mine.visible = !this.medTaken;
  }

  onFog(m: number[]) {
    const [st = 0, z = CROSSING.from] = m;
    const was = this.fogState;
    this.fogState = st;
    // (3: the finale's telephone cleared it: it rolls back south and thins away.)
    this.fogTarget = st === 1 ? z : st === 2 ? CROSSING.to : CROSSING.from + 4;
    if (st === 0 || was === 0) this.fogFront = st === 1 ? Math.max(z, CROSSING.from) : st === 3 ? CROSSING.from + 4 : this.fogTarget;
    if (st !== 0 && !this.fog) {
      this.fog = buildGasWall();
      this.group.add(this.fog.g);
    }
    if (this.fog) this.fog.g.visible = st !== 0;
    gasFx.setFront(st === 0 ? null : this.fogFront, CROSSING.from);
  }

  /** Per frame: the gas wall eases to where the server says its front is, and churns. */
  private updateFog(dt: number, cam?: THREE.Vector3) {
    const f = this.fog;
    if (!f || !f.g.visible) return;
    // From inside it, the screen itself goes sick (Game); the haze box would only show hard edges round the walls.
    f.body.visible = !cam || cam.z < this.fogFront;
    if (this.fogState === 3) {
      // Rolling back, quickly (owner, 2026-12-18: none of it left by the time the Major's fight starts, ~8 s at the soonest).
      this.fogFront = Math.min(this.fogTarget, this.fogFront + dt * 6.5);
      if (this.fogFront >= this.fogTarget - 0.01) {
        f.g.visible = false;
        gasFx.setFront(null, CROSSING.from);
        return;
      }
    } else this.fogFront += (this.fogTarget - this.fogFront) * Math.min(1, dt * 2);
    f.t += dt;
    placeGasWall(f, this.fogFront, f.t);
    gasFx.setFront(this.fogFront, CROSSING.from);
  }

  /** While the gas is coming: the north door (where to go), for its marker. */
  get crossingMark(): { x: number; y: number; z: number } | null {
    return this.fogState === 1 ? { x: 0, y: -1.9, z: -6.5 } : null;
  }

  /** The generator, while it's waiting to be started (its marker), or null. */
  /**
   * The machine guns worth pointing out (owner, 2026-12-16): on the north side, each gun nobody's on, over its shield,
   * broken (needs fixing) or ready. Fills `out`; returns how many.
   */
  mgMarks(out: { x: number; y: number; z: number; ready: boolean }[]): number {
    if (this.fogState !== 2) return 0;
    let n = 0;
    MG_POSTS.forEach((post, i) => {
      const s = this.mgs.state[i]!;
      if (s.gunner || n >= out.length) return;
      const o = out[n++]!;
      o.x = post.p[0]; o.y = post.p[1] + 0.75; o.z = post.p[2];
      o.ready = s.ok;
    });
    return n;
  }

  get generatorMark(): { x: number; y: number; z: number } | null {
    if (this.power !== POWER_READY) return null;
    const b = GENERATOR.box;
    return { x: (b[0] + b[3]) / 2, y: b[4] + 0.9, z: (b[2] + b[5]) / 2 };
  }

  /** The airdrop crate once it's down (for its marker), or null. `heli`: the helicopter's ammo drop. */
  get airdropAt(): { x: number; y: number; z: number; heli: boolean } | null {
    const c = this.airCrate;
    return c?.landed ? { x: c.x, y: c.y, z: c.z, heli: !!c.heli } : null;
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
  if (g.id === 'collapse') {
    // The bunker's collapse, covered over: timber beams laid across the hole, sandbags weighing them down.
    const across = alongX ? z1 - z0 : x1 - x0;
    for (let x = -len / 2 + 0.17, k = 0; x < len / 2; x += 0.34, k++) {
      add(new THREE.BoxGeometry(0.28, 0.16, across + 0.5), k % 3 ? m.dark : m.wood, x, h - 0.08 + (k % 2) * 0.02, 0, (k % 2 ? 1 : -1) * 0.02);
    }
    for (let x = -len / 2 + 0.4, k = 0; x < len / 2 - 0.2; x += 0.55 + (k % 3) * 0.2, k++) {
      add(new THREE.BoxGeometry(0.5, 0.2, 0.34), k % 2 ? m.bag : m.bagDark, x, h + 0.1, ((k * 7) % 5 - 2) * 0.25, (k % 2 ? 1 : -1) * 0.05);
    }
  } else if (g.kind === 'gate') {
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
/**
 * The coils cut away in front of each machine gun (owner, 2026-12-17: a clear view from the gun): along the line
 * within MG_WIRE_GAP m of the gun, from its parapet out past the front belt. Drawn only: the lip wire's collider stays,
 * so nobody climbs out over the gun.
 */
const MG_GAPS = MG_POSTS.map((p) => ({ x: p.p[0], z0: p.p[2] - 0.6, z1: p.p[2] + 3.5 }));

function buildWire(boxes: readonly number[], low: ReadonlySet<number>, bridge: ReadonlySet<number>, wood: THREE.Material, breaches: readonly BreachDef[], gaps: readonly { x: number; z0: number; z1: number }[] = []): THREE.Object3D[] {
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
      // (Not round the collapse in the bunker's roof, owner 2026-12-19: its edges aren't a bridge. Its collider stays:
      // it keeps the Major from walking into the hole.)
      if (Math.max(Math.abs(x0), Math.abs(x1)) < 4.6 && Math.max(Math.abs(z0), Math.abs(z1)) < 1.6) continue;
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
    for (const gp of gaps) {
      const zc = (z0 + z1) / 2, xc = (x0 + x1) / 2;
      if (alongX && zc > gp.z0 && zc < gp.z1) cut(gp.x - MG_WIRE_GAP - x0, gp.x + MG_WIRE_GAP - x0);
      // The short runs out towards no-man's-land (a traverse's or the tunnel landing's corner) inside the gap go too.
      if (!alongX && Math.abs(xc - gp.x) < MG_WIRE_GAP && z1 > gp.z0 && z0 < gp.z1) cut(-1, len + 1);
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
  void wood;
  const board = new THREE.Mesh(new THREE.BoxGeometry(len * 1.12, 0.62, 0.035), (RACK_BOARD ??= selfLit(new THREE.MeshLambertMaterial({ color: 0x4a3a2a }), 0.18)));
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
  // A soft warm glow on the board behind it, like the ammo crate's but fainter (owner, 2026-12-18), so it shows up in
  // the dark (a faint baked light on the wall too: ZOMBIE_LAMPS).
  // (The ammo crate's glow: owner, 2026-12-18, the one that looked good.)
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(len * 1.4, Math.max(0.7, len * 0.5)), glowMaterial());
  glow.rotation.y = Math.PI; // face the trench (local −Z)
  glow.position.set(0, 0, -0.037);
  holder.add(glow);
  void loadWeaponModel(v.file, len).then((wm) => {
    const gun = new THREE.Mesh(wm.geometry, (WALL_GUN_MAT ??= selfLit(WEAPON_MATERIAL.clone(), 0.6))) // plain and dark (owner): the glow behind is what shows it;
    gun.rotation.y = Math.PI / 2; // barrel along the wall, its side facing the trench
    const thick = (wm.box.max.x - wm.box.min.x) / 2;
    gun.position.set(0, 0, -(thick + 0.1)); // resting on the hooks, clear of the board
    holder.add(gun);
    // With the kit it comes with in Zombies (owner, 2026-12-19: the same fixed attachments as in your hands).
    const def = WEAPONS[w.weapon];
    const kit = def?.kind === 'gun' ? zombieKit(def.slots) : {};
    const k = len / v.length, m = v.mounts;
    // (Lit like the gun, owner 2026-12-19: they looked unlit beside it.)
    if (kit.optic && m?.optic) void mountOptic(kit.optic, m.optic, k, false, v.attTheme).then((o) => { if (o) gun.add(litAttachment(o.group)); });
    if (kit.underbarrel && m?.underbarrel) void mountGrip(kit.underbarrel, m.underbarrel, k, v.attTheme).then((g) => { if (g) gun.add(litAttachment(g)); });
    if (kit.rail && m?.rail) void mountRail(kit.rail, m.rail, k, v.attTheme).then((r) => { if (r) gun.add(litAttachment(r.group)); });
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
  return (RACK ??= selfLit(new THREE.MeshLambertMaterial({ color: 0x2e261f }), 0.18));
}

/** What E does where you stand (the HUD prompt). `hold`: a buy-style hold (the HUD fills a bar while you hold E). */
export interface Prompt {
  key: string; text: string; cost?: number; ok: boolean; progress?: number; hold?: boolean;
  /** Seconds to hold (default BUY_HOLD). */
  holdTime?: number;
  /**
   * How much it matters (owner, 2026-12-16: opening an area or fixing a barricade has to look different from topping
   * up ammo, at a glance). area / repair / power / revive / weapon / supplies get a card and a tag over the text;
   * ammo and use are plain, smaller, with a quiet line under them.
   */
  kind?: 'area' | 'repair' | 'power' | 'revive' | 'weapon' | 'supplies' | 'ammo' | 'use';
  /** The card's tag (major kinds; defaults by kind). */
  tag?: string;
  /** The quiet line under a minor prompt. */
  sub?: string;
}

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
  // The lamp (owner, 2026-12-18: the map's own chunky lantern, not a dangling one): sitting on a little plank cap on
  // top of the post, its glow round it.
  const px = -(len / 2 + 0.12);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.32), pale);
  cap.position.set(px, top + 0.025, 0);
  g.add(cap);
  addLantern(g, px, top + 0.05, 0, 1.05);
  const glow = new THREE.Sprite(lampGlowMaterial());
  glow.scale.setScalar(1.1);
  glow.position.set(px, top + 0.27, 0);
  g.add(glow);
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

/** The map's chunky lantern (props/lamps/lantern-candle) at (x, y, z) in `parent`, once it has loaded. */
function addLantern(parent: THREE.Object3D, x: number, y: number, z: number, scale: number) {
  void propMesh('lamps/lantern-candle', scale).then((m) => {
    m.position.set(x, y, z);
    selfLit(m.material as THREE.Material, 0.3);
    parent.add(enableFlashlights(m));
  });
}

/**
 * Lit a little by itself (owner, 2026-12-18: the glowing things readable without your torch; they sit by one of the
 * baked ZOMBIE_LAMPS): `k` of the surface's own colour added as emission. One shader line, no light. Idempotent.
 */
function selfLit<T extends THREE.Material>(mat: T, k = 0.3): T {
  if (mat.userData.selfLit !== undefined) return mat;
  mat.userData.selfLit = k;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    // Shaped, not flat (owner, 2026-12-18: a flat glow read as a cut-out): as if a soft light came from over your
    // shoulder (view space, up and to the right), so its faces shade and it keeps its form.
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * ${k.toFixed(3)} * (0.2 + 0.8 * max(dot(normalize(normal), vec3(0.33, 0.52, 0.79)), 0.0));`);
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + '|sl' + k;
  mat.needsUpdate = true;
  return mat;
}
/** selfLit on every mesh material under `root`. */
export function selfLitTree(root: THREE.Object3D, k = 0.3) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m || !(o as THREE.Mesh).isMesh) return;
    for (const mm of Array.isArray(m) ? m : [m]) if (!(mm as THREE.MeshBasicMaterial).transparent) selfLit(mm, k);
  });
}
let WALL_GUN_MAT: THREE.Material | null = null;
const ATT_MATS = new Map<THREE.Material, THREE.Material>();
/**
 * A wall gun's attachment lit like the gun (selfLit 0.6): each of its materials swapped for a copy made
 * once (the attachments in your hands use the same materials, and their own light rig).
 */
function litAttachment<T extends THREE.Object3D>(root: T): T {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (mm: THREE.Material): THREE.Material => {
      if ((mm as THREE.MeshBasicMaterial).transparent || (mm as THREE.MeshBasicMaterial).isMeshBasicMaterial) return mm; // (lenses, reticles, glow)
      let c = ATT_MATS.get(mm);
      if (!c) ATT_MATS.set(mm, (c = selfLit(mm.clone(), 0.6)));
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  return root; // (the world group already gives everything under it the flashlights)
}
let RACK_BOARD: THREE.MeshLambertMaterial | null = null;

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

/** The generator's moving parts: the body (shakes when running), the flywheel, the status bulb (dead, ready, on). */
export interface GeneratorParts { g: THREE.Group; body: THREE.Group; fly: THREE.Object3D; bulb: THREE.MeshBasicMaterial; t: number; outline: THREE.Object3D[] }

/**
 * Where a generator stands: its box, its work lamp, which way its control panel faces (0: −x, π: +x), its cable's
 * floor run (x, z corners) and the riser at the end of it ([x, z, height]), and what the lamp hangs from (the bunker
 * side room's roof, or a timber gallows in an open trench).
 */
export interface GeneratorSpec {
  box: readonly number[];
  lamp: readonly number[];
  yaw?: number;
  cable: [number, number][];
  riser: [number, number, number];
  hang: 'roof' | 'post';
  /** 'roof': how high the roof is above the floor (m; default the bunker side room's 2.4). */
  roof?: number;
}
const GEN1: GeneratorSpec = { box: GENERATOR.box, lamp: GENERATOR.lamp, cable: [], riser: [0.78, 6.85, 1.9], hang: 'roof' };

/**
 * The generator (owner, 2026-12-16: low poly, but it has to look like a machine): an olive-drab engine on a steel
 * skid, a radiator grille at one end, a fuel tank strapped on top, a control panel with two gauges and a status bulb
 * facing the tunnel, a spoked flywheel, an exhaust with a muffler, a caged work lamp hanging over it, and a cable run
 * along the floor to the bunker's iron door (what it powers).
 */
export function buildGenerator(spec: GeneratorSpec = GEN1): GeneratorParts {
  const [x0, y0, z0, x1, , z1] = spec.box as [number, number, number, number, number, number];
  const g = new THREE.Group();
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  g.position.set(cx, y0, cz);
  const body = new THREE.Group();
  body.rotation.y = spec.yaw ?? 0;
  g.add(body);
  const olive = new THREE.MeshLambertMaterial({ color: 0x545a40 });
  const oliveLt = new THREE.MeshLambertMaterial({ color: 0x666d4c });
  const steel = new THREE.MeshLambertMaterial({ color: 0x2c2f33 });
  const pale = new THREE.MeshLambertMaterial({ color: 0xb3aa8c });
  const box = (parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const cyl = (parent: THREE.Object3D, r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', seg = 10) => {
    const geo = new THREE.CylinderGeometry(r, r, len, seg);
    if (axis === 'x') geo.rotateZ(Math.PI / 2);
    if (axis === 'z') geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  // Skid: two rails and three cross members.
  for (const s of [-1, 1]) box(body, 0.09, 0.1, 1.38, steel, s * 0.38, 0.05, 0);
  for (const z of [-0.55, 0, 0.55]) box(body, 0.84, 0.05, 0.08, steel, 0, 0.12, z);
  // Engine block, a pale band round its foot, the radiator at the +z end.
  box(body, 0.74, 0.5, 0.92, olive, 0, 0.4, -0.12);
  box(body, 0.76, 0.06, 0.94, pale, 0, 0.19, -0.12);
  box(body, 0.8, 0.58, 0.1, steel, 0, 0.43, 0.42);
  for (let k = 0; k < 6; k++) box(body, 0.68, 0.025, 0.03, oliveLt, 0, 0.2 + k * 0.08, 0.485);
  // Fuel tank on top: strapped, with a filler cap.
  cyl(body, 0.19, 0.9, oliveLt, 0, 0.86, -0.12, 'z', 12);
  for (const z of [-0.42, 0.18]) cyl(body, 0.198, 0.05, steel, 0, 0.86, z, 'z', 12);
  cyl(body, 0.05, 0.08, steel, 0.06, 1.07, -0.3, 'y', 8);
  // Control panel on the side facing the tunnel (−x): two gauges and the status bulb.
  box(body, 0.05, 0.36, 0.46, steel, -0.395, 0.44, -0.3);
  const gaugeFace = new THREE.MeshBasicMaterial({ color: 0x8f8a78 });
  for (const z of [-0.42, -0.24]) {
    cyl(body, 0.065, 0.02, gaugeFace, -0.425, 0.5, z, 'x', 12);
    box(body, 0.012, 0.045, 0.008, steel, -0.437, 0.515, z + 0.01).rotation.x = 0.6; // the needle
  }
  const bulb = new THREE.MeshBasicMaterial({ color: 0x3a2a20 });
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), bulb);
  b.position.set(-0.43, 0.36, -0.12);
  body.add(b);
  box(body, 0.03, 0.03, 0.1, pale, -0.43, 0.36, -0.42); // the start switch
  // Flywheel with spokes (turns when it's running), behind a guard.
  const fly = new THREE.Group();
  fly.position.set(-0.43, 0.42, 0.24);
  body.add(fly);
  cyl(fly, 0.22, 0.06, steel, 0, 0, 0, 'x', 14);
  for (let k = 0; k < 3; k++) box(fly, 0.075, 0.4, 0.035, pale, -0.005, 0, 0).rotation.x = (k * Math.PI) / 3;
  cyl(fly, 0.05, 0.08, oliveLt, -0.01, 0, 0, 'x', 8);
  // Exhaust: up from the block, a muffler, a bend towards the wall.
  cyl(body, 0.04, 0.45, steel, 0.22, 0.85, 0.2, 'y', 8);
  cyl(body, 0.075, 0.28, steel, 0.22, 1.12, 0.2, 'y', 10);
  cyl(body, 0.035, 0.22, steel, 0.33, 1.28, 0.2, 'x', 8);
  // Its lamp (owner, 2026-12-18: the map's own chunky lantern, not a dangling work lamp): stood on top of the fuel
  // tank, shaking with the engine (the light itself is GENERATOR.lamp / FINALE.gen.lamp, lit per frame).
  addLantern(body, 0, 1.04, -0.32, 1.1);
  const glow = new THREE.Sprite(lampGlowMaterial());
  glow.scale.setScalar(0.9);
  glow.position.set(0, 1.27, -0.32);
  body.add(glow);
  // The cable to the bunker door: out of the panel, along the floor to the tunnel, down it to the door, up the wall.
  const cable = new THREE.MeshLambertMaterial({ color: 0x141517 });
  const pts: [number, number][] = spec.cable.length ? spec.cable : [[x0 - 0.06, cz - 0.3], [0.78, cz - 0.3], [0.78, 6.85]];
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k]!, [bx, bz] = pts[k + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const seg = box(g, Math.abs(bx - ax) > 0.01 ? len + 0.04 : 0.04, 0.035, Math.abs(bz - az) > 0.01 ? len + 0.04 : 0.04, cable, (ax + bx) / 2 - cx, 0.018, (az + bz) / 2 - cz);
    seg.rotation.y = 0;
  }
  box(g, 0.04, spec.riser[2], 0.04, cable, spec.riser[0] - cx, spec.riser[2] / 2, spec.riser[1] - cz); // up the wall beside the door (or the table's leg)
  // Its outline while you look at it (like the wall guns): each part again, back faces pushed out.
  const outline: THREE.Object3D[] = [];
  body.updateMatrixWorld(true);
  const parts: THREE.Mesh[] = [];
  body.traverse((o) => { if (o instanceof THREE.Mesh && o.material !== bulb) parts.push(o); });
  for (const p of parts) {
    const o = new THREE.Mesh(p.geometry, OUTLINE_MATERIAL);
    o.position.copy(p.position);
    o.rotation.copy(p.rotation);
    o.scale.copy(p.scale);
    o.visible = false;
    p.parent!.add(o);
    outline.push(o);
  }
  return { g, body, fly, bulb, t: 0, outline };
}

/** An iron door: the slab (rolls up into the roof), its travel (m), how far it's gone (0..1, target), and its lamp. */
interface IronDoor { g: THREE.Group; slab: THREE.Group; lamp: THREE.MeshBasicMaterial; h: number; t: number; target: number }

/**
 * The bunker's iron door (owner, 2026-12-16): a steel frame in the tunnel mouth, a riveted slab with ribs and a
 * handwheel, a pale hazard band at its foot, and a lamp over it (dim red without power, warm once the generator runs).
 * Opening, the slab rolls up into the roof.
 */
function buildIronDoor(gate: GateDef): IronDoor {
  const [x0, y0, z0, x1, y1, z1] = gate.box;
  const g = new THREE.Group();
  g.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
  const w = x1 - x0, h = y1 - y0;
  const side = Math.sign(z0 + z1) || 1; // the tunnel side (+z for the south door)
  const iron = new THREE.MeshLambertMaterial({ color: 0x3d4145 });
  const ironDk = new THREE.MeshLambertMaterial({ color: 0x26292c });
  const band = new THREE.MeshLambertMaterial({ color: 0x8a7d55 });
  const box = (parent: THREE.Object3D, bw: number, bh: number, bd: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  // Frame: jambs and a lintel, proud of the earth on the tunnel side.
  for (const s of [-1, 1]) box(g, 0.14, h, 0.36, ironDk, s * (w / 2 - 0.07), h / 2, 0);
  box(g, w, 0.2, 0.36, ironDk, 0, h - 0.1, 0);
  // The slab.
  const slab = new THREE.Group();
  g.add(slab);
  const sw = w - 0.2, sh = h - 0.2;
  box(slab, sw, sh, 0.12, iron, 0, sh / 2, 0);
  for (const f of [-1, 1]) {
    for (const y of [0.45, sh / 2, sh - 0.45]) box(slab, sw - 0.1, 0.1, 0.05, ironDk, 0, y, f * 0.08);
    // Rivets down both edges.
    for (let k = 0; k < 9; k++) for (const s of [-1, 1]) box(slab, 0.035, 0.035, 0.02, ironDk, s * (sw / 2 - 0.08), 0.15 + k * ((sh - 0.3) / 8), f * 0.07);
    // A hazard band along the foot.
    for (let k = 0; k < 6; k++) {
      const stripe = box(slab, 0.14, 0.22, 0.012, band, -sw / 2 + 0.16 + k * ((sw - 0.32) / 5), 0.16, f * 0.066);
      stripe.rotation.z = 0.6;
    }
  }
  // Handwheel on the tunnel side.
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 6, 14), ironDk);
  wheel.position.set(0, sh * 0.48, side * 0.13);
  slab.add(wheel);
  for (let k = 0; k < 2; k++) box(slab, 0.34, 0.025, 0.025, ironDk, 0, sh * 0.48, side * 0.13).rotation.z = k * Math.PI / 2;
  // The lamp over the door, on the tunnel side.
  const lamp = new THREE.MeshBasicMaterial({ color: 0x6a1a14 });
  box(g, 0.24, 0.12, 0.1, ironDk, 0, h - 0.1, side * 0.22);
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.04), lamp);
  bulb.position.set(0, h - 0.13, side * 0.28);
  g.add(bulb);
  return { g, slab, lamp, h: h * 0.72, t: 0, target: 0 };
}

/**
 * White chalk arrows (owner, 2026-12-16: hand drawn, not a perfect sign; sparse, one where each tunnel starts) pointing
 * the way to the bunker door, and one on the tunnel floor pointing into the generator's room. Unlit (dimmed) so they
 * read in the dark, the way chalk catches what little light there is.
 */
function buildChalkArrows(): THREE.Group {
  const out = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ map: chalkTexture(), color: 0xa9a7a0, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  const geo = new THREE.PlaneGeometry(0.95, 0.48);
  const put = (x: number, y: number, z: number, yaw: number, flip: boolean, tilt: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(0, yaw, tilt);
    if (flip) m.scale.x = -1;
    out.add(m);
  };
  // Middle tunnel (x −1…1, south of the bunker), where you come down into it: on its west wall, facing +x; the arrow's
  // right is −z (to the door).
  put(-0.985, -2.75, 17.2, Math.PI / 2, false, 0.05);
  // The north tunnel (the Crossing): just out of the bunker's north door; −z is the way out.
  put(-0.985, -2.75, -7.8, Math.PI / 2, false, 0.03);
  // Cross tunnel (z 14…16), at each end: on its north wall (z 16), facing −z; the arrow's right is −x, so the west end's
  // is flipped.
  put(20.6, -2.75, 15.985, Math.PI, false, 0.05);
  put(-20.6, -2.75, 15.985, Math.PI, true, -0.05);
  // On the floor of the middle tunnel by the side room, pointing in at the generator (+x).
  const floor = new THREE.Mesh(geo, mat);
  floor.position.set(-0.05, -3.985, (GENERATOR.box[2] + GENERATOR.box[5]) / 2);
  floor.rotation.set(-Math.PI / 2, 0, 0.06);
  floor.scale.setScalar(1.25);
  out.add(floor);
  return out;
}

let CHALK: THREE.CanvasTexture | null = null;
/** A rough chalk arrow pointing right: a few wobbly passes per stroke, then rubbed out in specks. */
function chalkTexture(): THREE.CanvasTexture {
  if (CHALK) return CHALK;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const x = c.getContext('2d')!;
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  x.lineCap = 'round';
  x.lineJoin = 'round';
  const stroke = (pts: [number, number][]) => {
    for (let pass = 0; pass < 4; pass++) {
      x.strokeStyle = `rgba(240,238,230,${0.35 + rnd() * 0.25})`;
      x.lineWidth = 5 + rnd() * 4;
      x.beginPath();
      pts.forEach(([px, py], k) => {
        const jx = px + (rnd() - 0.5) * 5, jy = py + (rnd() - 0.5) * 5;
        if (k === 0) x.moveTo(jx, jy);
        else x.lineTo(jx, jy);
      });
      x.stroke();
    }
  };
  stroke([[22, 70], [90, 66], [160, 64], [214, 62]]); // the shaft, a little uneven
  stroke([[176, 26], [200, 46], [218, 62]]); // the head
  stroke([[218, 62], [196, 84], [172, 104]]);
  // Chalk doesn't cover: rub out specks all over.
  x.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 900; k++) {
    x.fillStyle = `rgba(0,0,0,${0.3 + rnd() * 0.6})`;
    x.fillRect(rnd() * 256, rnd() * 128, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  CHALK = new THREE.CanvasTexture(c);
  CHALK.colorSpace = THREE.SRGBColorSpace;
  return CHALK;
}

/**
 * The airdrop (owner, 2026-12-16: better looking, still low poly): a wooden crate on a pallet with dark edge
 * battens, two steel straps and a stencilled band; under a parachute of alternating gores with its rigging lines down
 * to the crate; a red flare burning on top. Once down, the canopy lies collapsed beside it ('heap').
 */
function buildSupplyCrate(): { g: THREE.Group; chute: THREE.Group } {
  const g = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x5f5a40 });
  const edge = new THREE.MeshLambertMaterial({ color: 0x34301f });
  const strap = new THREE.MeshLambertMaterial({ color: 0x1e1f21 });
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  // Pallet: three runners and the deck.
  for (const x of [-0.42, 0, 0.42]) box(0.1, 0.1, 1.0, edge, x, 0.05, 0);
  box(1.0, 0.04, 1.0, wood, 0, 0.12, 0);
  // The crate and its edge battens.
  const W = 0.9, H = 0.72, y0 = 0.14;
  box(W, H, W, wood, 0, y0 + H / 2, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.07, H + 0.02, 0.07, edge, sx * W / 2, y0 + H / 2, sz * W / 2);
  for (const y of [y0, y0 + H]) for (const s of [-1, 1]) {
    box(W + 0.06, 0.07, 0.07, edge, 0, y, s * W / 2);
    box(0.07, 0.07, W + 0.06, edge, s * W / 2, y, 0);
  }
  // Straps over the top and down the sides.
  for (const x of [-0.22, 0.22]) {
    box(0.06, 0.02, W + 0.04, strap, x, y0 + H + 0.01, 0);
    for (const s of [-1, 1]) box(0.06, H, 0.02, strap, x, y0 + H / 2, s * (W / 2 + 0.012));
  }
  // A stencilled band on two sides.
  const sten = new THREE.MeshBasicMaterial({ map: stencilTexture(), transparent: true, color: 0x9d9784 });
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.2), sten);
    p.position.set(s * (W / 2 + 0.002), y0 + H * 0.55, 0);
    p.rotation.y = s * Math.PI / 2;
    g.add(p);
  }
  // The flare on top: a stick and a red glow.
  box(0.05, 0.16, 0.05, strap, 0.3, y0 + H + 0.08, 0.3);
  const flare = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff3a22, fog: false }));
  flare.position.set(0.3, y0 + H + 0.2, 0.3);
  g.add(flare);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampGlowMaterial().map, color: 0xff5a3a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  halo.scale.setScalar(1.2);
  halo.position.copy(flare.position);
  g.add(halo);
  // The parachute: gores in two colours, rigging lines from its rim to the crate's corners.
  const chute = new THREE.Group();
  const R = 2.3, top = 4.4;
  const canopyGeo = new THREE.SphereGeometry(R, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2.3).toNonIndexed();
  const pos = canopyGeo.getAttribute('position');
  const cols = new Float32Array(pos.count * 3);
  const ca = new THREE.Color(0x8f8a73), cb = new THREE.Color(0x5f6448);
  for (let v = 0; v < pos.count; v += 3) {
    const mx = (pos.getX(v) + pos.getX(v + 1) + pos.getX(v + 2)) / 3, mz = (pos.getZ(v) + pos.getZ(v + 1) + pos.getZ(v + 2)) / 3;
    const seg = Math.floor(((Math.atan2(mz, mx) + Math.PI) / (Math.PI * 2)) * 12);
    const c = seg % 2 ? ca : cb;
    for (let k = 0; k < 3; k++) cols.set([c.r, c.g, c.b], (v + k) * 3);
  }
  canopyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const canopy = new THREE.Mesh(canopyGeo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true }));
  canopy.position.y = top - R * Math.cos(Math.PI / 2.3);
  canopy.scale.y = 0.7;
  chute.add(canopy);
  const rimY = canopy.position.y + R * Math.cos(Math.PI / 2.3) * 0.7, rimR = R * Math.sin(Math.PI / 2.3);
  const line: number[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const cx = Math.sign(Math.cos(a)) * W / 2 * (Math.abs(Math.cos(a)) > 0.3 ? 1 : 0), cz = Math.sign(Math.sin(a)) * W / 2 * (Math.abs(Math.sin(a)) > 0.3 ? 1 : 0);
    line.push(Math.cos(a) * rimR, rimY, Math.sin(a) * rimR, cx, y0 + H, cz);
  }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3)), new THREE.LineBasicMaterial({ color: 0x6f6b5c }));
  chute.add(lines);
  g.add(chute);
  // Collapsed on the ground beside it, once it's down.
  // (a few crumpled folds of the two cloths, low and dark, trailing off one side)
  const heap = new THREE.Group();
  heap.name = 'heap';
  heap.visible = false;
  const fold = (r: number, x: number, z: number, sx: number, sy: number, sz: number, c: number, ry: number) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
    m.position.set(x, r * sy * 0.45, z);
    m.scale.set(sx, sy, sz);
    m.rotation.y = ry;
    heap.add(m);
  };
  fold(0.45, 0.85, 0.2, 1.4, 0.2, 1.0, 0x5c5949, 0.4);
  fold(0.38, 1.4, -0.15, 1.3, 0.17, 0.85, 0x43473a, 1.1);
  fold(0.32, 1.85, 0.3, 1.2, 0.15, 0.95, 0x5c5949, 2.0);
  g.add(heap);
  return { g, chute };
}

/**
 * The helicopter's ammo drop (owner, 2026-12-19: not the airdrop's crate, ammo only, no parachute): steel ammo cans
 * stacked two high on a pallet, lashed down with webbing straps, a red chemlight taped on top so it's seen in the dark
 * (its glow only, no light of its own). Merged per material: a handful of draw calls.
 */
function buildHeliCrate(): THREE.Group {
  const M = (HELI_CRATE_MATS ??= {
    wood: selfLit(new THREE.MeshLambertMaterial({ color: 0x5a5338 }), 0.2),
    woodDk: selfLit(new THREE.MeshLambertMaterial({ color: 0x38341f }), 0.2),
    can: selfLit(new THREE.MeshLambertMaterial({ color: 0x4a5439 }), 0.25),
    canDk: selfLit(new THREE.MeshLambertMaterial({ color: 0x343c29 }), 0.25),
    steel: selfLit(new THREE.MeshLambertMaterial({ color: 0x5a5d60 }), 0.2),
    web: selfLit(new THREE.MeshLambertMaterial({ color: 0x8a7c58 }), 0.25),
    ink: selfLit(new THREE.MeshLambertMaterial({ color: 0xc8c0a0 }), 0.3),
    chem: new THREE.MeshBasicMaterial({ color: 0xff3a22, fog: false }),
  });
  const g = new THREE.Group();
  const b = new ModelBuilder();
  // The pallet: three runners, five deck slats.
  for (const x of [-0.42, 0, 0.42]) b.box(M.woodDk, 0.09, 0.1, 0.8, x, 0.05, 0);
  for (let k = 0; k < 5; k++) b.box(M.wood, 0.98, 0.03, 0.13, 0, 0.115, -0.32 + k * 0.16);
  // The cans: 2 x 4 a layer, two layers; lids, latches and handles on the top ones.
  const CW = 0.42, CD = 0.17, CH = 0.24, y0 = 0.13;
  for (let layer = 0; layer < 2; layer++) {
    for (const x of [-0.22, 0.22]) for (let r = 0; r < 4; r++) {
      const z = -0.27 + r * 0.18, y = y0 + layer * (CH + 0.01);
      b.box((r + layer) % 2 ? M.can : M.canDk, CW, CH, CD, x, y + CH / 2, z);
      b.box(M.canDk, CW + 0.01, 0.03, CD + 0.01, x, y + CH - 0.02, z); // the lid's rim
      if (layer === 1) {
        b.box(M.steel, 0.05, 0.05, 0.03, x + CW / 2 - 0.05, y + CH - 0.02, z - CD / 2 - 0.01); // the latch
        b.box(M.steel, 0.16, 0.015, 0.025, x, y + CH + 0.012, z); // the handle, folded flat
        b.box(M.ink, 0.2, 0.06, 0.002, x - 0.04, y + CH * 0.5, z - CD / 2 - 0.002); // the stencilled marking
      }
    }
  }
  // Webbing: two straps over the stack front to back, one round it side to side, buckles.
  const top = y0 + 2 * CH + 0.02, wide = 0.9, deep = 0.74;
  for (const x of [-0.25, 0.25]) {
    b.box(M.web, 0.06, 0.012, deep, x, top, 0);
    for (const s of [-1, 1]) b.box(M.web, 0.06, top - 0.1, 0.012, x, 0.1 + (top - 0.1) / 2, s * (deep / 2));
    b.box(M.steel, 0.075, 0.04, 0.02, x, top - 0.12, -deep / 2 - 0.01);
  }
  b.box(M.web, wide, 0.06, 0.012, 0, y0 + CH, -deep / 2 - 0.004);
  b.box(M.web, wide, 0.06, 0.012, 0, y0 + CH, deep / 2 + 0.004);
  for (const s of [-1, 1]) b.box(M.web, 0.012, 0.06, deep, s * (wide / 2), y0 + CH, 0);
  // The chemlight, taped under a strap on top.
  b.cyl(M.chem, 0.018, 0.018, 0.16, 0.25, top + 0.02, 0.12, 'z', 6);
  b.into(g);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampGlowMaterial().map, color: 0xff4a2a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8 }));
  halo.scale.setScalar(0.9);
  halo.position.set(0.25, top + 0.05, 0.12);
  g.add(halo);
  return g;
}
let HELI_CRATE_MATS: Record<string, THREE.Material> | null = null;

/**
 * The rubble either side of the north guns (MG_FLANK_RUBBLE; owner, 2026-12-19: not more wire): low heaps of sandbags,
 * a fallen beam with a broken-off end, splintered stakes, a smashed ammo crate, a mound of spoil with stones in it. Each
 * fills its solid box. Merged per material.
 */
function buildFlankRubble(): THREE.Group {
  const g = new THREE.Group();
  const M = {
    bag: new THREE.MeshLambertMaterial({ color: 0x6b5d43 }),
    bagDk: new THREE.MeshLambertMaterial({ color: 0x544a36 }),
    wood: new THREE.MeshLambertMaterial({ color: 0x4a3c2c }),
    woodDk: new THREE.MeshLambertMaterial({ color: 0x2f261c }),
    crate: new THREE.MeshLambertMaterial({ color: 0x4f5338 }),
    mud: new THREE.MeshLambertMaterial({ color: 0x3a3128, flatShading: true }),
    stone: new THREE.MeshLambertMaterial({ color: 0x55534e, flatShading: true }),
  };
  const b = new ModelBuilder();
  for (const r of MG_FLANK_RUBBLE) {
    const [x0, y0, z0, x1, y1, z1] = r.box;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, h = y1 - y0, d = z1 - z0, y = y0 + 0.05;
    let seed = r.seed * 7919 + 13;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    if (r.kind === 'bags') {
      // Two rows of bags lying along it, a couple more on top, a bit askew.
      const n = Math.max(2, Math.round(w / 0.52));
      for (let row = 0; row < 2; row++) for (let k = 0; k < n; k++) {
        const bx = x0 + (k + 0.5) * (w / n), bz = cz + (row - 0.5) * d * 0.48;
        b.rbox(rnd() < 0.5 ? M.bag : M.bagDk, w / n - 0.04, 0.24, d * 0.46, 0.06, bx, y + 0.12, bz, 0, (rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.08);
      }
      for (let k = 0; k < n - 1; k++) b.rbox(rnd() < 0.5 ? M.bag : M.bagDk, w / n - 0.06, 0.22, d * 0.44, 0.06, x0 + (k + 1) * (w / n), y + 0.35, cz + (rnd() - 0.5) * 0.15, 0, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.12);
    } else if (r.kind === 'beam') {
      // A fallen timber, one end up on a lump of spoil, its far end splintered off.
      b.box(M.wood, w * 0.92, 0.24, 0.24, cx - w * 0.03, y + 0.16, cz, 0, (rnd() - 0.5) * 0.3, 0.12);
      b.box(M.woodDk, 0.3, 0.18, 0.2, x1 - 0.12, y + 0.1, cz + 0.08, 0.3, 0.5, -0.4);
      b.sphere(M.mud, 0.3, x0 + 0.25, y, cz, 1.3, 0.55, 1.1, 5);
    } else if (r.kind === 'post') {
      // A splintered stake leaning over, a stub beside it, a bit of wire still round it.
      b.box(M.woodDk, 0.12, h, 0.12, cx, y + h / 2 - 0.05, cz, (rnd() - 0.5) * 0.4, 0, 0.35);
      b.box(M.wood, 0.1, 0.35, 0.1, cx + 0.15, y + 0.15, cz - 0.08, 0, 0, -0.2);
    } else if (r.kind === 'crate') {
      // A smashed ammo crate on its side: the box, a stove-in lid, a plank off it lying by.
      b.box(M.crate, w * 0.9, h * 0.85, d * 0.9, cx, y + h * 0.42, cz, 0.05, rnd() * 0.6, 0.08);
      b.box(M.woodDk, w * 0.95, 0.04, 0.12, cx, y + h * 0.86, cz - d * 0.2, 0.3, 0, 0);
      b.box(M.crate, 0.9, 0.04, 0.14, cx + w * 0.55, y + 0.03, cz + d * 0.2, 0, 0.8, 0);
    } else {
      // A mound of spoil with stones in it.
      b.sphere(M.mud, 0.5, cx, y, cz, w / 1.0, h / 0.5 * 0.9, d / 1.0, 6);
      for (let k = 0; k < 3; k++) b.sphere(M.stone, 0.12 + rnd() * 0.08, cx + (rnd() - 0.5) * w * 0.7, y + h * 0.55, cz + (rnd() - 0.5) * d * 0.6, 1, 0.7, 1, 4);
    }
  }
  b.into(g);
  return g;
}

let STENCIL: THREE.CanvasTexture | null = null;
/** "SUPPLIES" sprayed through a stencil (gaps in the letters), with a bar under it. */
function stencilTexture(): THREE.CanvasTexture {
  if (STENCIL) return STENCIL;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 80;
  const x = c.getContext('2d')!;
  x.fillStyle = '#e8e2cc';
  x.font = '900 44px Impact, "Arial Black", sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('SUPPLIES', 128, 34);
  x.fillRect(30, 64, 196, 6);
  // The stencil's bridges: thin gaps through every letter.
  x.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 9; k++) x.fillRect(22 + k * 26, 30, 4, 8);
  STENCIL = new THREE.CanvasTexture(c);
  STENCIL.colorSpace = THREE.SRGBColorSpace;
  return STENCIL;
}

/** The Crossing's gas (owner, 2026-12-16): a body of sickly haze over the south, and churning banks at its front. */
interface GasWall { g: THREE.Group; body: THREE.Mesh; banks: THREE.Mesh[]; t: number }

/**
 * The gas: a tinted haze filling everything south of its front (trenches, tunnels and all), not dimmed by the night fog
 * (it has to be seen coming). The rolling cubes at its front are GasFx.
 */
function buildGasWall(): GasWall {
  const g = new THREE.Group();
  // Thick near the ground, thinning to nothing ~5 m up (an alpha ramp on the sides); no lid, so no hard top edge.
  const haze = new THREE.MeshBasicMaterial({ color: 0x4a5426, transparent: true, opacity: 0.35, alphaMap: rampTexture(), depthWrite: false, side: THREE.DoubleSide, fog: false });
  const none = new THREE.MeshBasicMaterial({ visible: false });
  const body = new THREE.Mesh(new THREE.BoxGeometry(70, 12, 1), [haze, haze, none, none, haze, haze]);
  body.renderOrder = 2;
  g.add(body);
  // (The churning front is cubes now: render/GasFx.ts.)
  const banks: THREE.Mesh[] = [];
  return { g, body, banks, t: 0 };
}

function placeGasWall(f: GasWall, front: number, t: number) {
  const back = CROSSING.from + 2;
  const len = Math.max(0.1, back - front);
  f.body.scale.z = len;
  f.body.position.set(0, 0.5, front + len / 2);
  f.banks.forEach((m, k) => {
    m.position.set(0, -0.2 + k * 0.4, front + 0.3 + k * 1.3 + Math.sin(t * 0.7 + k) * 0.25);
    (m.material as THREE.MeshBasicMaterial).map!.offset.x = t * (0.012 + k * 0.007) * (k % 2 ? -1 : 1);
  });
}

let RAMP: THREE.CanvasTexture | null = null;
/** Alpha up a 12 m box from y −5.5: full to just over the ground, gone by ~5 m up. */
function rampTexture(): THREE.CanvasTexture {
  if (RAMP) return RAMP;
  const c = document.createElement('canvas');
  c.width = 4; c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 128, 0, 0); // canvas bottom = v 0 = the bottom of the box
  g.addColorStop(0, '#fff');
  g.addColorStop(0.55, '#fff');
  g.addColorStop(0.9, '#000');
  g.addColorStop(1, '#000');
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 128);
  RAMP = new THREE.CanvasTexture(c);
  return RAMP;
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

/** Looking at the generator: its box (a little bigger) and how far away it still counts. */
const GEN_AIM_BOX = new THREE.Box3(new THREE.Vector3(GENERATOR.box[0] - 0.1, GENERATOR.box[1], GENERATOR.box[2] - 0.1), new THREE.Vector3(GENERATOR.box[3] + 0.1, GENERATOR.box[4] + 0.45, GENERATOR.box[5] + 0.1));
const GEN_AIM_RANGE = 6;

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

/** Pistols have endless ammo in Zombies (MatchRoom.zFillAmmo). */
function isPistol(id: string): boolean {
  const d = WEAPONS[id];
  return d?.kind === 'gun' && d.class === 'pistol';
}

/**
 * The medical supplies (owner, 2026-12-17; rebuilt 2026-12-18: "move it to the right of the Twins and make it look a lot
 * better"): a field medical cabinet on the bunker's north wall beside the Twins, at the same height. Pressed steel
 * painted pale, on a mounting rail with bolts, a stencilled plate over it; the door swung open to the right with a red
 * cross on it and a latch (and on its inside); inside, three shelves: bandage rolls and brown bottles, a clip rack of stim injectors (olive
 * bodies, red caps, steel needles; the nearest one is yours and goes once you've taken it: `mine`), tins and a folded
 * field dressing. The inside is a shade lighter so it reads from across the bunker. Merged per material.
 */
function buildMedPack(): { g: THREE.Group; mine: THREE.Object3D } {
  const [px, py] = STIMS.med.p;
  const g = new THREE.Group();
  // On the wall (z −6), its middle 1.25 m up.
  g.position.set(px, py + 1.25, -5.98);
  const M = {
    shell: new THREE.MeshLambertMaterial({ color: 0xbfb8a2, emissive: 0x141310 }),
    inner: new THREE.MeshLambertMaterial({ color: 0xd6d0bd, emissive: 0x24221d }),
    edge: new THREE.MeshLambertMaterial({ color: 0x8e8875 }),
    red: new THREE.MeshLambertMaterial({ color: 0xb0261d, emissive: 0x2a0503 }),
    iron: new THREE.MeshLambertMaterial({ color: 0x2c2e32 }),
    steel: new THREE.MeshLambertMaterial({ color: 0x9aa0a4, emissive: 0x111314 }),
    cloth: new THREE.MeshLambertMaterial({ color: 0xe2dccb, emissive: 0x16150f }),
    glass: new THREE.MeshLambertMaterial({ color: 0x5a3416, emissive: 0x140802 }),
    cork: new THREE.MeshLambertMaterial({ color: 0x8a6a44 }),
    olive: new THREE.MeshLambertMaterial({ color: 0x5c6844, emissive: 0x0c0e08 }),
    tin: new THREE.MeshLambertMaterial({ color: 0x7e817c }),
    khaki: new THREE.MeshLambertMaterial({ color: 0x8c7d5a }),
    plate: new THREE.MeshLambertMaterial({ color: 0x3a3c36 }),
  };
  const W = 0.56, H = 0.74, D = 0.2, T = 0.018;
  const b = new ModelBuilder();
  // The mounting rail behind it, bolted to the wall.
  b.box(M.iron, W + 0.16, 0.05, 0.02, 0, H / 2 - 0.08, 0.01);
  b.box(M.iron, W + 0.16, 0.05, 0.02, 0, -H / 2 + 0.08, 0.01);
  for (const sx of [-1, 1]) for (const y of [H / 2 - 0.08, -H / 2 + 0.08]) b.cyl(M.steel, 0.012, 0.012, 0.02, sx * (W / 2 + 0.05), y, 0.028, 'z', 8);
  // The shell: back, sides, top and bottom (pressed steel, a rolled lip round the front), the inside lighter.
  const z0 = 0.02;
  b.box(M.shell, W, H, T, 0, 0, z0 + T / 2);
  b.box(M.inner, W - 2 * T, H - 2 * T, 0.004, 0, 0, z0 + T + 0.002);
  for (const sx of [-1, 1]) b.box(M.shell, T, H, D, sx * (W / 2 - T / 2), 0, z0 + D / 2);
  for (const sy of [-1, 1]) b.box(M.shell, W, T, D, 0, sy * (H / 2 - T / 2), z0 + D / 2);
  for (const sx of [-1, 1]) b.box(M.edge, 0.012, H + 0.008, 0.012, sx * (W / 2), 0, z0 + D);
  for (const sy of [-1, 1]) b.box(M.edge, W + 0.008, 0.012, 0.012, 0, sy * (H / 2), z0 + D);
  // A slanted cap on top (sheds the drips), and the stencilled plate over it.
  b.box(M.shell, W + 0.03, 0.02, D + 0.03, 0, H / 2 + 0.012, z0 + D / 2, 0.12, 0, 0);
  b.box(M.plate, 0.22, 0.08, 0.006, 0, H / 2 + 0.075, 0.015);
  b.box(M.cloth, 0.2, 0.064, 0.002, 0, H / 2 + 0.075, 0.019);
  b.box(M.red, 0.056, 0.016, 0.002, 0, H / 2 + 0.075, 0.021);
  b.box(M.red, 0.016, 0.056, 0.002, 0, H / 2 + 0.075, 0.021);
  // Shelves (two, each with a lip).
  const sy = [H / 2 - 0.24, -H / 2 + 0.24];
  for (const y of sy) {
    b.box(M.shell, W - 2 * T, 0.012, D - 0.02, 0, y, z0 + D / 2);
    b.box(M.edge, W - 2 * T, 0.03, 0.006, 0, y + 0.015, z0 + D - 0.012);
  }
  // Top shelf: bandage rolls stacked, two brown bottles with corks and paper labels.
  const top = sy[0]! + 0.006;
  for (let k = 0; k < 3; k++) b.cyl(M.cloth, 0.034, 0.034, 0.08, -0.18 + k * 0.075, top + 0.034, z0 + 0.09, 'x', 12);
  b.cyl(M.cloth, 0.034, 0.034, 0.08, -0.14, top + 0.098, z0 + 0.09, 'x', 12);
  for (const [x, h] of [[0.08, 0.13], [0.17, 0.1]] as const) {
    b.cyl(M.glass, 0.032, 0.032, h, x, top + h / 2, z0 + 0.1, 'y', 12);
    b.cyl(M.glass, 0.014, 0.018, 0.03, x, top + h + 0.015, z0 + 0.1, 'y', 8);
    b.cyl(M.cork, 0.012, 0.012, 0.022, x, top + h + 0.04, z0 + 0.1, 'y', 8);
    b.box(M.cloth, 0.04, h * 0.45, 0.003, x, top + h * 0.45, z0 + 0.133);
  }
  // Middle: the injector rack: a steel bar with spring clips, four stims standing in it.
  const mid = sy[1]! + 0.006;
  const rackY = mid + 0.13;
  b.box(M.steel, W - 0.08, 0.02, 0.012, 0, rackY, z0 + 0.04);
  b.box(M.steel, W - 0.08, 0.012, 0.03, 0, mid + 0.006, z0 + 0.07); // the cup rail they stand in
  const injector = (mb: ModelBuilder, x: number) => {
    const z = z0 + 0.075;
    mb.cyl(M.olive, 0.017, 0.017, 0.15, x, mid + 0.09, z, 'y', 10);
    mb.cyl(M.red, 0.02, 0.02, 0.035, x, mid + 0.18, z, 'y', 10);
    mb.cyl(M.steel, 0.006, 0.006, 0.02, x, mid + 0.006, z, 'y', 6);
    mb.box(M.cloth, 0.036, 0.06, 0.003, x, mid + 0.09, z + 0.018); // the label band
    mb.box(M.steel, 0.04, 0.014, 0.03, x, rackY, z0 + 0.055); // its clip
  };
  for (const x of [-0.06, 0.06, 0.18]) injector(b, x);
  // Bottom: tins and a folded field dressing.
  const bot = -H / 2 + T;
  b.cyl(M.tin, 0.04, 0.04, 0.07, -0.16, bot + 0.035, z0 + 0.09, 'y', 12);
  b.box(M.red, 0.05, 0.016, 0.002, -0.16, bot + 0.04, z0 + 0.131);
  b.cyl(M.tin, 0.035, 0.035, 0.05, -0.07, bot + 0.025, z0 + 0.1, 'y', 12);
  b.box(M.khaki, 0.16, 0.05, 0.12, 0.12, bot + 0.025, z0 + 0.09);
  b.box(M.khaki, 0.15, 0.03, 0.11, 0.12, bot + 0.065, z0 + 0.09, 0, 0.1, 0);
  b.into(g);
  const mine = new THREE.Group();
  g.add(mine);
  const mb = new ModelBuilder();
  injector(mb, -0.18);
  mb.into(mine);
  // The door: hinged on the right, swung open about 110°, a red cross on its face, a latch, a bandage roll tucked in
  // a strap on its inside.
  const door = new THREE.Group();
  door.position.set(W / 2, 0, z0 + D);
  door.rotation.y = -1.9;
  g.add(door);
  const db = new ModelBuilder();
  db.box(M.shell, W, H, 0.016, -W / 2, 0, 0.008);
  db.box(M.edge, W - 0.04, H - 0.04, 0.004, -W / 2, 0, 0.018);
  db.box(M.shell, W - 0.06, H - 0.06, 0.004, -W / 2, 0, 0.02);
  db.box(M.red, 0.2, 0.06, 0.004, -W / 2, 0.04, 0.024);
  db.box(M.red, 0.06, 0.2, 0.004, -W / 2, 0.04, 0.024);
  db.box(M.iron, 0.03, 0.1, 0.02, -W + 0.04, -0.02, 0.03); // the latch
  for (const y of [H / 2 - 0.1, -H / 2 + 0.1]) db.cyl(M.iron, 0.012, 0.012, 0.08, 0, y, 0.008, 'y', 8); // the hinges
  // Its inside (what you see with it open): a pale panel and the red cross again.
  db.box(M.inner, W - 0.06, H - 0.06, 0.004, -W / 2, 0, -0.002);
  db.box(M.red, 0.2, 0.06, 0.004, -W / 2, 0.04, -0.006);
  db.box(M.red, 0.06, 0.2, 0.004, -W / 2, 0.04, -0.006);
  db.into(door);
  // A faint glow on the wall behind it, like the ammo crate's (owner, 2026-12-18).
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.5), glowMaterial());
  glow.position.set(0, 0, 0.004);
  g.add(glow);
  return { g, mine };
}

interface AmmoCrate {
  g: THREE.Group;
  /** Its lid thrown back, the clips inside, a belt hanging over the front. */
  open: THREE.Group;
  /** Its lid shut, two chains round it and a padlock (the bunker's, until the telephone). */
  shut: THREE.Group;
}

let CRATE_MATS: Record<string, THREE.MeshLambertMaterial> | null = null;

/**
 * The ammo crate (owner, 2026-12-18: as good as the rest): a big olive-painted ammunition chest against the wall, its
 * plank seams and corner battens, iron straps and hinges, rope handles, a stencilled band; the lid thrown back on the
 * wall side with the rows of brass clips inside and a belt hanging out over the front edge; two steel ammo cans
 * stacked beside it; a soft glow behind it so it reads in the dark. `locked`: shut, two chains round it and a padlock
 * (the bunker's, until the telephone: setBunkerCrate). Local: front −z, back (+z) to the wall, scaled by CRATE.scale.
 */
function buildAmmoCrateSource(): { g: THREE.Group; open: THREE.Group; shut: THREE.Group } {
  const M = (CRATE_MATS ??= {
    wood: new THREE.MeshLambertMaterial({ color: 0x4f5338 }),
    woodDk: new THREE.MeshLambertMaterial({ color: 0x363929 }),
    inside: new THREE.MeshLambertMaterial({ color: 0x5c4d35 }),
    iron: new THREE.MeshLambertMaterial({ color: 0x26272a }),
    steel: new THREE.MeshLambertMaterial({ color: 0x5d6064 }),
    brass: new THREE.MeshLambertMaterial({ color: 0xb48c3e, emissive: 0x2c1e06 }),
    tip: new THREE.MeshLambertMaterial({ color: 0x8e5a32, emissive: 0x1a0c04 }),
    pale: new THREE.MeshLambertMaterial({ color: 0xc4bda2, emissive: 0x1a1914 }),
    ink: new THREE.MeshLambertMaterial({ color: 0x2a2a22 }),
    rope: new THREE.MeshLambertMaterial({ color: 0x8c7a55 }),
    can: new THREE.MeshLambertMaterial({ color: 0x48523a }),
    canLt: new THREE.MeshLambertMaterial({ color: 0x5c6748 }),
    canvas: new THREE.MeshLambertMaterial({ color: 0x7d7154 }),
  });
  const g = new THREE.Group();
  const W = 0.9, H = 0.4, D = 0.36, R = 0.03; // the chest; R: its rim's height over the contents
  const b = new ModelBuilder();
  // Skids under it, the body (a shade under the rim so the clips sit inside), plank seams, corner battens.
  for (const z of [-0.12, 0.12]) b.box(M.woodDk, W - 0.06, 0.035, 0.06, 0, 0.0175, z);
  b.box(M.wood, W, H - 0.035 - R, D, 0, 0.035 + (H - 0.035 - R) / 2, 0);
  for (const sx of [-1, 1]) b.box(M.wood, 0.03, R, D, sx * (W / 2 - 0.015), H - R / 2, 0); // the rim
  for (const sz of [-1, 1]) b.box(M.wood, W, R, 0.03, 0, H - R / 2, sz * (D / 2 - 0.015));
  for (const y of [0.15, 0.27]) b.box(M.woodDk, W - 0.02, 0.007, 0.004, 0, y, -D / 2 - 0.001); // plank seams
  for (const y of [0.15, 0.27]) for (const sx of [-1, 1]) b.box(M.woodDk, 0.004, 0.007, D - 0.02, sx * (W / 2 + 0.001), y, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(M.woodDk, 0.045, H - 0.03, 0.045, sx * (W / 2 - 0.012), 0.035 + (H - 0.035) / 2, sz * (D / 2 - 0.012));
  // Iron straps round it, near each end, with nail heads.
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 - 0.13);
    b.box(M.iron, 0.04, H - 0.03, 0.006, x, 0.035 + (H - 0.035) / 2, -D / 2 - 0.004);
    for (const y of [0.09, 0.2, 0.31]) b.box(M.steel, 0.012, 0.012, 0.006, x, y, -D / 2 - 0.008);
  }
  // Rope handles on the ends, through wooden cleats.
  for (const sx of [-1, 1]) {
    for (const z of [-0.09, 0.09]) b.box(M.woodDk, 0.03, 0.05, 0.04, sx * (W / 2 + 0.015), 0.27, z);
    b.cyl(M.rope, 0.013, 0.013, 0.2, sx * (W / 2 + 0.035), 0.25, 0, 'z', 8);
  }
  // The front: a stencilled band with a calibre and a lot number, an arrow mark, and the hasp.
  b.box(M.pale, 0.42, 0.1, 0.004, -0.05, 0.21, -D / 2 - 0.004);
  for (let k = 0; k < 6; k++) b.box(M.ink, 0.026, 0.05, 0.003, -0.22 + k * 0.042 + (k > 2 ? 0.03 : 0), 0.225, -D / 2 - 0.0065);
  b.box(M.ink, 0.28, 0.008, 0.003, -0.05, 0.185, -D / 2 - 0.0065);
  b.box(M.pale, 0.012, 0.05, 0.004, 0.3, 0.19, -D / 2 - 0.004);
  b.box(M.pale, 0.03, 0.012, 0.004, 0.3, 0.215, -D / 2 - 0.004, 0, 0, 0.6);
  b.box(M.pale, 0.03, 0.012, 0.004, 0.3, 0.215, -D / 2 - 0.004, 0, 0, -0.6);
  b.box(M.iron, 0.05, 0.07, 0.012, 0, H - 0.05, -D / 2 - 0.006);
  // The hinges at the back.
  for (const sx of [-1, 1]) b.cyl(M.iron, 0.014, 0.014, 0.08, sx * 0.28, H, D / 2 - 0.005, 'x', 8);
  // Two steel ammo cans stacked beside it (on the left as you face it), lids, handles, latches, stencils.
  const can = (x: number, y: number, z: number, ry: number) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
    b.box(M.can, 0.16, 0.2, 0.3, x, y + 0.1, z, 0, ry, 0);
    b.box(M.canLt, 0.17, 0.025, 0.31, x, y + 0.2, z, 0, ry, 0);
    b.box(M.can, 0.165, 0.012, 0.305, x, y + 0.07, z, 0, ry, 0); // a pressed rib
    const [hx, hz] = at(0, 0);
    b.box(M.steel, 0.025, 0.018, 0.12, hx, y + 0.225, hz, 0, ry, 0); // the handle
    const [lx, lz] = at(0, -0.155);
    b.box(M.iron, 0.03, 0.05, 0.012, lx, y + 0.16, lz, 0, ry, 0); // the latch
    const [sx2, sz2] = at(0, -0.152);
    b.box(M.pale, 0.12, 0.03, 0.004, sx2, y + 0.09, sz2, 0, ry, 0);
  };
  can(-W / 2 - 0.13, 0, -0.03, 0.08);
  can(-W / 2 - 0.12, 0.225, -0.01, -0.12);
  b.into(g);
  // Open: the lid thrown back against the wall, the inside of it, the rows of clips, a belt out over the front.
  const open = new THREE.Group();
  const ob = new ModelBuilder();
  const lid = new THREE.Group();
  lid.position.set(0, H, D / 2);
  lid.rotation.x = 1.85;
  const lb = new ModelBuilder();
  lb.box(M.wood, W + 0.02, 0.035, D + 0.02, 0, 0.0175, -D / 2);
  lb.box(M.inside, W - 0.04, 0.004, D - 0.04, 0, -0.002, -D / 2); // its inside
  for (const sx of [-1, 1]) lb.box(M.woodDk, 0.05, 0.02, D + 0.02, sx * (W / 2 - 0.12), 0.045, -D / 2); // battens on top
  lb.box(M.pale, 0.3, 0.004, 0.1, 0, -0.005, -D / 2); // a paper inventory pasted inside
  for (let k = 0; k < 4; k++) lb.box(M.ink, 0.22, 0.003, 0.006, 0, -0.007, -D / 2 - 0.035 + k * 0.022);
  lb.into(lid);
  open.add(lid);
  ob.box(M.inside, W - 0.06, 0.004, D - 0.06, 0, H - R + 0.002, 0);
  // Clips of rounds in rows: each a brass block with its five tips.
  const cy = H - R + 0.004;
  for (let row = 0; row < 4; row++) {
    for (let k = 0; k < 9; k++) {
      if ((row === 1 && k === 3) || (row === 2 && k === 6)) continue; // two taken
      const x = -W / 2 + 0.08 + k * 0.093, z = -D / 2 + 0.07 + row * 0.072;
      const tilt = ((row * 7 + k * 3) % 5 - 2) * 0.03;
      ob.box(M.brass, 0.075, 0.034, 0.016, x, cy + 0.017, z, tilt, 0, 0);
      ob.box(M.tip, 0.07, 0.014, 0.012, x, cy + 0.04, z, tilt, 0, 0);
    }
  }
  // The belt: a canvas strip with brass rounds, out of the chest and down over its front edge.
  const belt: [number, number, number, number][] = [];
  for (let k = 0; k < 5; k++) belt.push([0.18, H + 0.01, -D / 2 + 0.12 - k * 0.03, 0]);
  for (let k = 0; k < 7; k++) belt.push([0.18, H - 0.01 - k * 0.032, -D / 2 - 0.02, Math.PI / 2]);
  for (const [x, y, z, rx] of belt) {
    ob.box(M.canvas, 0.11, 0.008, 0.026, x, y, z, rx, 0, 0);
    ob.cyl(M.brass, 0.007, 0.007, 0.08, x, y + (rx ? 0 : 0.007), z - (rx ? 0.008 : 0), 'x', 6);
    ob.box(M.tip, 0.014, 0.012, 0.012, x + 0.045, y + (rx ? 0 : 0.007), z - (rx ? 0.008 : 0));
  }
  ob.into(open);
  g.add(open);
  // Shut: the lid down, two chains round it (links across the top and down the front), a padlock on the hasp.
  const shut = new THREE.Group();
  const sb = new ModelBuilder();
  sb.box(M.wood, W + 0.02, 0.035, D + 0.02, 0, H + 0.0175, 0);
  for (const sx of [-1, 1]) sb.box(M.woodDk, 0.05, 0.02, D + 0.02, sx * (W / 2 - 0.12), H + 0.045, 0);
  for (const cx of [-0.24, 0.24]) {
    for (let k = 0; k < 7; k++) sb.box(M.steel, 0.026, 0.012, 0.05, cx, H + 0.06, -D / 2 + 0.03 + k * 0.05, 0, k % 2 ? Math.PI / 2 : 0, 0);
    for (let k = 0; k < 8; k++) sb.box(M.steel, 0.026, 0.05, 0.012, cx, H + 0.02 - k * 0.05, -D / 2 - 0.02, 0, k % 2 ? Math.PI / 2 : 0, 0);
  }
  sb.box(M.iron, 0.07, 0.065, 0.03, 0, H - 0.1, -D / 2 - 0.03); // the padlock
  sb.box(M.steel, 0.012, 0.05, 0.012, -0.022, H - 0.05, -D / 2 - 0.03);
  sb.box(M.steel, 0.012, 0.05, 0.012, 0.022, H - 0.05, -D / 2 - 0.03);
  sb.box(M.steel, 0.056, 0.012, 0.012, 0, H - 0.025, -D / 2 - 0.03);
  sb.box(M.brass, 0.012, 0.02, 0.004, 0, H - 0.105, -D / 2 - 0.046); // its keyhole plate
  sb.into(shut);
  g.add(shut);
  return { g, open, shut };
}

/**
 * The crate, optimised (owner, 2026-12-18: "an optimized asset"): its hundreds of parts are built once, then baked into
 * three geometries (the chest, its open parts, its shut parts) with the colours in the vertices, so every crate is
 * three meshes sharing one material and the same geometry: two draw calls for one in view (plus the glow), nothing
 * new per crate. ~3k triangles.
 */
let CRATE_BAKED: { body: THREE.BufferGeometry; open: THREE.BufferGeometry; shut: THREE.BufferGeometry; mat: THREE.MeshLambertMaterial } | null = null;
function bakedCrate() {
  if (CRATE_BAKED) return CRATE_BAKED;
  const src = buildAmmoCrateSource();
  src.g.updateMatrixWorld(true);
  const bake = (meshes: THREE.Mesh[]): THREE.BufferGeometry => {
    const c = new THREE.Color();
    const parts = meshes.map((m) => {
      const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
      const mat = m.material as THREE.MeshLambertMaterial;
      c.copy(mat.color).add(mat.emissive); // (the bright bits keep a little of their glow in their colour)
      const n = geo.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) col.set([c.r, c.g, c.b], k * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return geo;
    });
    const out = mergeGeometries(parts)!;
    for (const p of parts) p.dispose();
    out.computeBoundingSphere();
    return out;
  };
  const meshesIn = (o: THREE.Object3D) => {
    const list: THREE.Mesh[] = [];
    o.traverse((m) => { if ((m as THREE.Mesh).isMesh) list.push(m as THREE.Mesh); });
    return list;
  };
  const body = bake(src.g.children.filter((m): m is THREE.Mesh => (m as THREE.Mesh).isMesh));
  const open = bake(meshesIn(src.open));
  const shut = bake(meshesIn(src.shut));
  src.g.traverse((m) => { if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).geometry.dispose(); });
  return (CRATE_BAKED = { body, open, shut, mat: selfLit(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.4) });
}

/** An ammo crate (shut and chained when `locked`): the baked crate's meshes, the glow behind it. */
function buildAmmoCrate(locked: boolean): AmmoCrate {
  const k = bakedCrate();
  const g = new THREE.Group();
  g.scale.setScalar(CRATE.scale);
  g.add(new THREE.Mesh(k.body, k.mat));
  const open = new THREE.Group();
  open.add(new THREE.Mesh(k.open, k.mat));
  const shut = new THREE.Group();
  shut.add(new THREE.Mesh(k.shut, k.mat));
  g.add(open, shut);
  open.visible = !locked;
  shut.visible = locked;
  // The soft glow behind it so it reads in the dark.
  // (The light round it is baked: ZOMBIE_LAMPS, owner 2026-12-19. This is just its soft glow on the wall.)
  const glow = new THREE.Mesh((CRATE_GLOW ??= new THREE.PlaneGeometry(1.15, 0.8)), glowMaterial());
  glow.rotation.y = Math.PI;
  glow.position.set(-0.1, 0.45, 0.2);
  g.add(glow);
  return { g, open, shut };
}
let CRATE_GLOW: THREE.PlaneGeometry | null = null;
/** The baked crate's triangles (body, open, shut), for checking its cost. */
export function crateTriangles(): number[] {
  const k = bakedCrate();
  return [k.body, k.open, k.shut].map((g) => g.getAttribute('position').count / 3);
}
