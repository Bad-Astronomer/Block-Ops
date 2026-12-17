import type { MapDef, Surface } from '@blockops/shared';
import { RAPIER, createMapWorld, initPhysics } from '@blockops/shared';

/** Client wrapper around the shared map world + gameplay tags for hitboxes. */
export class Physics {
  readonly world: RAPIER.World;
  /** Collider handle → gameplay tag (e.g. target hitboxes). */
  readonly tags = new Map<number, { kind: 'target'; id: number; part: 'head' | 'body' }>();

  /** Map collider handle → its block's surface (footstep sounds). */
  private surfaces = new Map<number, Surface>();
  /** Thin visual floors laid over the ground (Saffron's paving, the bazaar floor): [x0, x1, z0, z1, top, surface]. */
  private overlays: [number, number, number, number, number, Surface][] = [];
  private downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  private isMap = (c: RAPIER.Collider) => this.surfaces.has(c.handle);
  /** Zombies: shots go through the map's barbed wire (shared throughMapWire); undefined otherwise. */
  shotPass: ((c: RAPIER.Collider) => boolean) | undefined;

  private constructor(map: MapDef) {
    this.world = createMapWorld(map);
    // createMapWorld makes one collider per collidable block, in order, before anything else exists
    const solid = map.blocks.filter((b) => !b.noCollide);
    let i = 0;
    this.world.forEachCollider((c) => {
      const b = solid[i++];
      if (b) this.surfaces.set(c.handle, b.hidden ? (b.surface === 'flat' ? 'flat' : 'wood') : b.surface);
    });
    for (const b of map.blocks)
      if (b.noCollide && !b.r && b.s[1] <= 0.1 && b.s[0] >= 2 && b.s[2] >= 2)
        this.overlays.push([b.p[0] - b.s[0] / 2, b.p[0] + b.s[0] / 2, b.p[2] - b.s[2] / 2, b.p[2] + b.s[2] / 2, b.p[1] + b.s[1] / 2, b.surface]);
  }

  /** Surface of the map just below (x, y, z), e.g. under the player's feet. Undefined if nothing is close. */
  surfaceBelow(x: number, y: number, z: number, exclude?: RAPIER.Collider): Surface | undefined {
    const r = this.downRay;
    r.origin.x = x; r.origin.y = y + 0.15; r.origin.z = z;
    // Map geometry only (not the player, not the dummies' hitboxes)
    const hit = this.world.castRay(r, 0.6, true, undefined, undefined, exclude, undefined, this.isMap);
    if (!hit) return undefined;
    // A thin floor laid over the ground here is what you're actually walking on
    const top = y + 0.15 - hit.timeOfImpact;
    for (const o of this.overlays) if (x >= o[0] && x <= o[1] && z >= o[2] && z <= o[3] && Math.abs(o[4] - top) < 0.12) return o[5];
    return this.surfaces.get(hit.collider.handle);
  }

  static async create(map: MapDef): Promise<Physics> {
    await initPhysics();
    return new Physics(map);
  }

  step() {
    this.world.step();
  }

  dispose() {
    this.world.free();
  }
}
