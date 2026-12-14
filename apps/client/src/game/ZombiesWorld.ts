import * as THREE from 'three';
import { MAP_GROUPS, MUDLINE_ZOMBIES, RAPIER, USE_RANGE, WEAPONS, gateReach, type GateDef, type ZombiesLayout } from '@blockops/shared';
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
    this.layout.gates.forEach((_, i) => { if (!this.open[i]) this.addBody(i); });
  }

  private addBody(i: number) {
    if (!this.world || this.gateBodies[i]) return;
    const [x0, y0, z0, x1, y1, z1] = this.layout.gates[i]!.box;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setCollisionGroups(MAP_GROUPS),
      body,
    );
    this.gateBodies[i] = body;
  }

  /** 'zstate' [open-gates mask]: knock down opened gates (with a puff of splinters), rebuild closed ones. */
  onState(m: number[]) {
    if (!Array.isArray(m)) return;
    const mask = m[0] ?? 0;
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

  dispose() {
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

/** Same reach as the server's (ZombieTest DOWNED_RANGE). */
const DOWNED_REACH = 1.8;
