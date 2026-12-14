import * as THREE from 'three';
import { BREACH, FIRE_STEPS, MUDLINE_LIP_WIRE, MUDLINE_LIP_WIRE_LOW, MUDLINE_ZOMBIES, RAPIER, USE_RANGE, WEAPONS, addLipWire, addZombieMapPieces, breachToRepair, gateGroups, gateReach, type BreachDef, type GateDef, type ZombiesLayout } from '@blockops/shared';
import { weaponSilhouette } from '../ui/WeaponIcons.ts';
import { enableFlashlights } from '../render/Flashlights.ts';
import type { Effects } from '../render/Effects.ts';

/**
 * Zombies map pieces on the client (TRD-006 Z1): timber gates in the comm trenches (drawn, and solid in the client's
 * physics too so movement prediction matches the server), wall-buy boards with the gun chalked on, and the "E" prompt
 * for whatever's in reach. Server truth comes in 'zstate' (which gates are open).
 */
const WOOD = 0x4a3a2a, WOOD_DARK = 0x33281d, CHALK = 0xcfc8b4;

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
    this.group.add(buildLipWire(MUDLINE_LIP_WIRE, new Set(MUDLINE_LIP_WIRE_LOW)));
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
    // Breaches: planks nailed across the trench-side face of the lip.
    this.layout.breaches.forEach((br) => {
      const list: THREE.Mesh[] = [];
      for (let k = 0; k < BREACH.planks; k++) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(BREACH.width + 0.15, 0.2, 0.06), k % 2 ? wood : dark);
        p.position.set(br.x + (Math.random() - 0.5) * 0.1, br.y - 0.95 + k * 0.27, br.z - br.ground * 0.06);
        p.rotation.z = (Math.random() - 0.5) * 0.16;
        this.group.add(p);
        list.push(p);
      }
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
    // Wall-buys: a dark board on the trench wall, the gun chalked on it.
    for (const b of this.layout.wallBuys) {
      const board = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.62, 0.05), dark);
      board.add(plate);
      const chalk = new THREE.MeshLambertMaterial({ color: CHALK, transparent: true, alphaTest: 0.4 });
      const sil = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.5), chalk);
      // The board's front (local −Z, like a character facing yaw) looks into the trench; the chalk sits on it.
      sil.position.z = -0.03;
      sil.rotation.y = Math.PI;
      board.add(sil);
      void weaponSilhouette(b.weapon).then((url) => {
        new THREE.TextureLoader().load(url, (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          chalk.map = t;
          chalk.needsUpdate = true;
        });
      });
      board.position.set(b.p[0], b.p[1], b.p[2]);
      board.rotation.y = b.yaw;
      this.group.add(board);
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
      this.planks[b] = n;
      this.plankMeshes[b]!.forEach((p, k) => (p.visible = k < n));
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
  prompt(feet: { x: number; y: number; z: number }, owned: readonly string[], points: number, downed: { name: string; x: number; y: number; z: number }[]): { key: string; text: string; cost?: number; ok: boolean } | null {
    for (const d of downed) {
      if (Math.hypot(d.x - feet.x, d.y - feet.y, d.z - feet.z) < DOWNED_REACH) return { key: 'Hold E', text: `Pick up ${d.name}`, ok: true };
    }
    if (breachToRepair(this.layout.breaches, this.planks, feet) >= 0) return { key: 'Hold E', text: 'Repair the barricade', ok: true };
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

  private splinters(br: BreachDef) {
    this.effects.cubeBurst(new THREE.Vector3(br.x, br.y - 0.3, br.z - br.ground * 0.2), [WOOD, WOOD_DARK, 0x5a4632, WOOD, WOOD_DARK, 0x3a3026], 0.45);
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
    // Wire: coils of thin dark rings with a couple of pickets, across the whole passage.
    const ring = new THREE.TorusGeometry(0.42, 0.012, 3, 14);
    const rings = Math.max(4, Math.round(len / 0.16));
    for (let r = 0; r < 2; r++) {
      for (let i = 0; i < rings; i++) {
        const mesh = new THREE.Mesh(ring, m.metal);
        mesh.position.set(-len / 2 + (i + 0.5) * (len / rings), 0.5 + r * 0.7, (r ? 0.12 : -0.12) + (Math.random() - 0.5) * 0.08);
        mesh.rotation.set((Math.random() - 0.5) * 0.4, Math.PI / 2 + (Math.random() - 0.5) * 0.5, 0);
        inner.add(mesh);
      }
    }
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, h, 0.06), m.dark, s * (len / 2 - 0.15), h / 2, 0);
  }
  return out;
}

const SANDBAG = 0x6b5d45, SANDBAG_DARK = 0x574b37;

/** A coil of barbed wire seen from the side, drawn once: overlapping loops with barbs, on a clear background. */
function wireTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#2c2e33';
  g.lineWidth = 2.2;
  for (let i = -1; i < 9; i++) {
    g.beginPath();
    g.ellipse(i * 30 + 15, 70, 26, 50, 0.25, 0, Math.PI * 2);
    g.stroke();
  }
  g.lineWidth = 2;
  for (let k = 0; k < 70; k++) {
    // Barbs: little crossed ticks scattered along the loops.
    const x = (k * 37) % 256, y = 22 + ((k * 53) % 96);
    g.beginPath();
    g.moveTo(x - 4, y - 3); g.lineTo(x + 4, y + 3);
    g.moveTo(x - 4, y + 3); g.lineTo(x + 4, y - 3);
    g.stroke();
  }
  // Top strand.
  g.beginPath();
  g.moveTo(0, 22); g.lineTo(256, 20);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/**
 * The lip wire: tiles of about a metre along each run, two crossed alpha-tested planes per tile (one upright, one
 * leaning out), in one instanced draw. ~1400 quads for the whole map.
 */
function buildLipWire(boxes: readonly number[], low: ReadonlySet<number>): THREE.InstancedMesh {
  const tiles: { x: number; y: number; z: number; len: number; yaw: number; low: boolean }[] = [];
  for (let i = 0; i + 6 <= boxes.length; i += 6) {
    const isLow = low.has(i / 6); // over a fire step: a low strand you can see over
    const x0 = boxes[i]!, y0 = boxes[i + 1]!, z0 = boxes[i + 2]!, x1 = boxes[i + 3]!, z1 = boxes[i + 5]!;
    const alongX = x1 - x0 >= z1 - z0;
    const len = alongX ? x1 - x0 : z1 - z0;
    const n = Math.max(1, Math.round(len));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      tiles.push({ x: alongX ? x0 + (x1 - x0) * t : (x0 + x1) / 2, y: y0, z: alongX ? (z0 + z1) / 2 : z0 + (z1 - z0) * t, len: len / n, yaw: alongX ? 0 : Math.PI / 2, low: isLow });
    }
  }
  const geo = new THREE.PlaneGeometry(1, 1.25);
  geo.translate(0, 0.62, 0);
  const mat = new THREE.MeshLambertMaterial({ map: wireTexture(), transparent: false, alphaTest: 0.4, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, tiles.length * 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  let j = 0;
  tiles.forEach((tl, i) => {
    for (const lean of [0, 0.5]) {
      e.set(tl.low ? 1.2 : lean, tl.yaw, 0, 'YXZ');
      q.setFromEuler(e);
      p.set(tl.x, tl.y, tl.z);
      // A little overlap so the runs look continuous; over a fire step the coil lies low along the lip instead.
      s.set(tl.len * 1.08, tl.low ? 0.45 : lean ? 0.8 : 1, 1);
      m.compose(p, q, s);
      mesh.setMatrixAt(j++, m);
    }
    void i;
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** Same reach as the server's (ZombieTest DOWNED_RANGE). */
const DOWNED_REACH = 1.8;
