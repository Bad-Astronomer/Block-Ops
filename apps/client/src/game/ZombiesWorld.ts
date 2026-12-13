import * as THREE from 'three';
import { MAP_GROUPS, MUDLINE_ZOMBIES, RAPIER, USE_RANGE, WEAPONS, type ZombiesLayout } from '@blockops/shared';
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
    // Gates: vertical planks with two cross braces and a bit of wire.
    for (const g of this.layout.gates) {
      const [x0, y0, z0, x1, y1, z1] = g.box;
      const gate = new THREE.Group();
      const w = x1 - x0, h = y1 - y0, d = z1 - z0;
      const n = Math.round(w / 0.22);
      for (let i = 0; i < n; i++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(w / n - 0.02, h - Math.random() * 0.15, d * 0.6), i % 2 ? wood : dark);
        plank.position.set(x0 + (i + 0.5) * (w / n), y0 + h / 2, (z0 + z1) / 2);
        gate.add(plank);
      }
      for (const y of [0.35, 0.75]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d * 0.4), dark);
        brace.position.set((x0 + x1) / 2, y0 + h * y, z0 + d * 0.15);
        gate.add(brace);
      }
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
      const d = Math.hypot(g.use[0] - feet.x, (g.use[1] - feet.y) * 0.5, g.use[2] - feet.z);
      if (d < bestD) { bestD = d; best = { key: 'E', text: `Open the ${g.name}`, cost: g.cost, ok: points >= g.cost }; }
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

/** Same reach as the server's (ZombieTest DOWNED_RANGE). */
const DOWNED_REACH = 1.8;
