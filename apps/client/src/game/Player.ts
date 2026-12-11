import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  PLAYER,
  createMoveState,
  eyeHeight,
  stepMovement,
  type MoveInput,
  type MoveState,
  type SpawnPoint,
} from '@blockops/shared';
import type { Physics } from './Physics.ts';

/** Max ledge height the player walks up without jumping (stairs are 0.4 m). */
const STEP_HEIGHT = 0.45;

/**
 * Local player: shared movement math (packages/shared) + Rapier kinematic
 * character controller for collision, stairs and slopes.
 *
 * `feet` is the authoritative position (bottom of the capsule). Previous-tick
 * values are kept so rendering can interpolate between fixed 60 Hz ticks.
 */
export class Player {
  readonly move: MoveState = createMoveState();
  readonly feet = new THREE.Vector3();
  readonly prevFeet = new THREE.Vector3();
  eye: number = PLAYER.standEye;
  prevEye: number = PLAYER.standEye;
  yaw = 0;
  pitch = 0;
  /** Set on the tick the player lands (value = fall speed) for camera dip / sound. */
  landed = 0;

  private body: RAPIER.RigidBody;
  private collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private height: number = PLAYER.standHeight;
  private wasGrounded = false;

  constructor(private readonly physics: Physics) {
    const w = physics.world;
    this.body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.collider = w.createCollider(this.capsuleDesc(PLAYER.standHeight), this.body);
    this.controller = w.createCharacterController(0.02);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.enableSnapToGround(0.35);
    this.controller.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(50));
    this.controller.setMinSlopeSlideAngle(THREE.MathUtils.degToRad(55));
    this.controller.setSlideEnabled(true);
  }

  get colliderHandle(): RAPIER.Collider {
    return this.collider;
  }

  private capsuleDesc(height: number) {
    const halfCyl = (height - PLAYER.radius * 2) / 2;
    return RAPIER.ColliderDesc.capsule(halfCyl, PLAYER.radius);
  }

  spawn(sp: SpawnPoint) {
    this.feet.set(...sp.p);
    this.prevFeet.copy(this.feet);
    this.yaw = THREE.MathUtils.degToRad(sp.yaw);
    this.pitch = 0;
    this.move.vel = { x: 0, y: 0, z: 0 };
    this.syncBody(true);
  }

  private syncBody(teleport = false) {
    const c = { x: this.feet.x, y: this.feet.y + this.height / 2, z: this.feet.z };
    if (teleport) this.body.setTranslation(c, true);
    this.body.setNextKinematicTranslation(c);
  }

  private setHeight(h: number) {
    if (h === this.height) return;
    this.height = h;
    // Move the body first: a new collider takes the body's pose at creation time,
    // and the character controller reads collider poses before the next world.step().
    this.physics.world.removeCollider(this.collider, false);
    this.body.setTranslation({ x: this.feet.x, y: this.feet.y + h / 2, z: this.feet.z }, true);
    this.collider = this.physics.world.createCollider(this.capsuleDesc(h), this.body);
  }

  /** Is there room to stand up? Ray from current head up to standing height. */
  private canStand(): boolean {
    const extra = PLAYER.standHeight - this.height + 0.05;
    const origin = { x: this.feet.x, y: this.feet.y + this.height - PLAYER.radius, z: this.feet.z };
    const hit = this.physics.world.castShape(
      origin,
      { x: 0, y: 0, z: 0, w: 1 },
      { x: 0, y: 1, z: 0 },
      new RAPIER.Ball(PLAYER.radius * 0.9),
      0,
      extra,
      true,
      undefined,
      undefined,
      this.collider,
    );
    return hit === null;
  }

  tick(input: MoveInput, jumpPressed: boolean, dt: number) {
    this.prevFeet.copy(this.feet);
    this.prevEye = this.eye;
    this.landed = 0;
    input.yaw = this.yaw;

    // Crouch / uncrouch (with ceiling check).
    if (input.crouch && !this.move.crouched) {
      this.move.crouched = true;
      this.setHeight(PLAYER.crouchHeight);
    } else if (!input.crouch && this.move.crouched && this.canStand()) {
      this.move.crouched = false;
      this.setHeight(PLAYER.standHeight);
    }

    stepMovement(this.move, input, dt, jumpPressed);

    const v = this.move.vel;
    const desired = { x: v.x * dt, y: v.y * dt, z: v.z * dt };
    this.controller.computeColliderMovement(this.collider, desired);
    let moved = this.controller.computedMovement();
    let grounded = this.controller.computedGrounded();

    // Rapier quirk: the small downward "stick to ground" push occasionally makes the
    // controller treat the floor itself as an obstacle and cancel the whole move.
    // If we were blocked horizontally and every contact was floor-like, retry flat.
    if (desired.y < 0 && this.move.grounded && Math.hypot(moved.x, moved.z) < Math.hypot(desired.x, desired.z) * 0.9 && this.onlyFloorContacts()) {
      this.controller.computeColliderMovement(this.collider, { x: desired.x, y: 0, z: desired.z });
      moved = this.controller.computedMovement();
      grounded = true;
    }

    // Stairs: if we were on the ground and got blocked horizontally, try stepping up.
    const wantH = Math.hypot(desired.x, desired.z);
    const gotH = Math.hypot(moved.x, moved.z);
    let stepped = false;
    if (this.wasGrounded && !this.move.jumped && wantH > 1e-4 && gotH < wantH * 0.9) {
      const step = this.tryStepUp(desired.x, desired.z, gotH);
      if (step) {
        moved.x = step.x;
        moved.y = step.y;
        moved.z = step.z;
        grounded = true;
        stepped = true;
        // Smooth the camera over the step instead of snapping up.
        this.eye -= step.y;
      }
    }

    this.feet.x += moved.x;
    this.feet.y += moved.y;
    this.feet.z += moved.z;

    // Clip velocity against what we actually hit.
    if (!stepped) {
      if (Math.abs(moved.x) < Math.abs(desired.x) - 1e-4) v.x = moved.x / dt;
      if (Math.abs(moved.z) < Math.abs(desired.z) - 1e-4) v.z = moved.z / dt;
    }
    if (desired.y > 0 && moved.y < desired.y * 0.5) v.y = 0; // bonked head

    if (grounded && !this.wasGrounded && v.y < -4) this.landed = -v.y;
    this.move.grounded = grounded && !this.move.jumped;
    if (this.move.grounded && v.y < 0) v.y = 0;
    this.wasGrounded = this.move.grounded;

    // Fell out of the world? Respawn handled by Game.
    this.syncBody();

    // Smooth eye height for crouch transitions.
    const targetEye = eyeHeight(this.move);
    this.eye += (targetEye - this.eye) * Math.min(1, dt * 18);
  }

  private onlyFloorContacts(): boolean {
    const n = this.controller.numComputedCollisions();
    if (n === 0) return false;
    for (let i = 0; i < n; i++) {
      const c = this.controller.computedCollision(i);
      if (!c || c.normal1.y < 0.7) return false;
    }
    return true;
  }

  /**
   * Manual step-up (Rapier's autostep proved unreliable on our box maps):
   * sweep the capsule up by STEP_HEIGHT, forward by the desired move, then down
   * onto the step. Accepts only if it lands on something and gets further than
   * the blocked move did. Pure shape-casts → deterministic, server-reusable.
   */
  private tryStepUp(dx: number, dz: number, blockedDist: number): { x: number; y: number; z: number } | null {
    const w = this.physics.world;
    const shape = this.collider.shape;
    const rot = { x: 0, y: 0, z: 0, w: 1 };
    const skin = 0.01;
    const c = { x: this.feet.x, y: this.feet.y + this.height / 2, z: this.feet.z };
    const cast = (from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, dist: number) =>
      // stopAtPenetration=false: ignore overlaps we are moving out of (e.g. sunk 1 cm into the floor).
      w.castShape(from, rot, dir, shape, skin, dist, false, undefined, undefined, this.collider);

    const upHit = cast(c, { x: 0, y: 1, z: 0 }, STEP_HEIGHT);
    const up = upHit ? upHit.time_of_impact : STEP_HEIGHT;
    if (up < 0.05) return null;

    const len = Math.hypot(dx, dz);
    const dir = { x: dx / len, y: 0, z: dz / len };
    const raised = { x: c.x, y: c.y + up, z: c.z };
    const fwdHit = cast(raised, dir, len);
    const fwd = fwdHit ? fwdHit.time_of_impact : len;
    if (fwd <= blockedDist + 1e-3) return null;

    const ahead = { x: raised.x + dir.x * fwd, y: raised.y, z: raised.z + dir.z * fwd };
    const downHit = cast(ahead, { x: 0, y: -1, z: 0 }, up + 0.05);
    if (!downHit) return null;
    // Must land on a walkable surface (normal on the hit collider points up).
    if (downHit.normal1.y < 0.2) return null; // landing on a step edge gives a slanted normal — that is fine
    const rise = up - downHit.time_of_impact;
    if (rise < 0.02) return null; // not a step, just a wall — let the normal slide handle it
    return { x: ahead.x - c.x, y: rise, z: ahead.z - c.z };
  }

  /** Interpolated eye position for rendering. */
  eyePosition(alpha: number, out: THREE.Vector3): THREE.Vector3 {
    out.lerpVectors(this.prevFeet, this.feet, alpha);
    out.y += this.prevEye + (this.eye - this.prevEye) * alpha;
    return out;
  }

  /** Current (non-interpolated) eye position — used for hitscan on the sim tick. */
  eyeNow(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.feet.x, this.feet.y + this.eye, this.feet.z);
  }

  get horizontalSpeed(): number {
    return Math.hypot(this.move.vel.x, this.move.vel.z);
  }
}
