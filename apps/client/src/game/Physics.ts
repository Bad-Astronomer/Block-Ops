import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { MapDef } from '@blockops/shared';
import { blockMatrix } from '../render/MapBuilder.ts';

export type { RAPIER };

/** Thin wrapper around the Rapier world: static map colliders + helpers. */
export class Physics {
  readonly world: RAPIER.World;
  /** Collider handle → gameplay tag (e.g. target hitboxes). */
  readonly tags = new Map<number, { kind: 'target'; id: number; part: 'head' | 'body' }>();

  private constructor() {
    // Gravity is applied by our own movement code, not by Rapier.
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  }

  static async create(): Promise<Physics> {
    await RAPIER.init();
    return new Physics();
  }

  loadMap(map: MapDef) {
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const b of map.blocks) {
      if (b.noCollide) continue;
      blockMatrix(b, m).decompose(pos, quat, scl);
      const desc = RAPIER.ColliderDesc.cuboid(b.s[0] / 2, b.s[1] / 2, b.s[2] / 2)
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        .setFriction(0);
      this.world.createCollider(desc, body);
    }
  }

  step() {
    this.world.step();
  }
}
