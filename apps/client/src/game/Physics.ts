import type { MapDef, RAPIER } from '@blockops/shared';
import { createMapWorld, initPhysics } from '@blockops/shared';

/** Client wrapper around the shared map world + gameplay tags for hitboxes. */
export class Physics {
  readonly world: RAPIER.World;
  /** Collider handle → gameplay tag (e.g. target hitboxes). */
  readonly tags = new Map<number, { kind: 'target'; id: number; part: 'head' | 'body' }>();

  private constructor(map: MapDef) {
    this.world = createMapWorld(map);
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
