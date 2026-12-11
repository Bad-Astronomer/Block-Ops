import RAPIER from '@dimforge/rapier3d-compat';
import { PLAYER } from '../constants.ts';
import { createMoveState, stepMovement, type MoveInput, type MoveState } from '../movement.ts';
import { PLAYER_GROUPS, PLAYER_MOVE_FILTER } from './world.ts';

/** Max ledge height the player walks up without jumping (stairs are 0.4 m). */
export const STEP_HEIGHT = 0.45;

type V3 = { x: number; y: number; z: number };

/** Everything needed to reproduce a player's simulation exactly (sent server → owner for reconciliation). */
export interface BodyState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Bit flags: 1 grounded, 2 crouched, 4 sprinting, 8 crouchHeld, 16 wasGrounded */
  f: number;
  slide: number;
  slideCd: number;
  jumpBuf: number;
  coyote: number;
  airCap: number;
}

export interface TickEvents {
  /** Fall speed on the tick we landed (0 otherwise). */
  landed: number;
  /** Height climbed by a step-up this tick (0 otherwise). */
  stepped: number;
}

/**
 * Deterministic player physics shared by client (prediction) and server (authority):
 * shared movement math + Rapier kinematic character controller, crouch with ceiling
 * check, manual step-up (ADR-0002). No three.js / DOM.
 *
 * Positions are kept on BOTH the body (for world.step) and the collider (set directly)
 * so consecutive ticks can run without a world.step in between — needed to replay
 * inputs during client reconciliation.
 */
export class PlayerBody {
  readonly move: MoveState = createMoveState();
  readonly feet: V3 = { x: 0, y: 0, z: 0 };
  private height: number = PLAYER.standHeight;
  private wasGrounded = false;
  private body: RAPIER.RigidBody;
  private col: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private readonly world: RAPIER.World;

  constructor(world: RAPIER.World) {
    this.world = world;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.col = world.createCollider(this.capsuleDesc(PLAYER.standHeight), this.body);
    this.controller = world.createCharacterController(0.02);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.enableSnapToGround(0.35);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((55 * Math.PI) / 180);
    this.controller.setSlideEnabled(true);
  }

  get collider(): RAPIER.Collider {
    return this.col;
  }

  get currentHeight(): number {
    return this.height;
  }

  dispose() {
    this.world.removeCharacterController(this.controller);
    this.world.removeRigidBody(this.body);
  }

  private capsuleDesc(height: number) {
    const halfCyl = (height - PLAYER.radius * 2) / 2;
    return RAPIER.ColliderDesc.capsule(halfCyl, PLAYER.radius).setCollisionGroups(PLAYER_GROUPS);
  }

  /** Place the body (feet position) and reset motion. */
  teleport(x: number, y: number, z: number) {
    this.feet.x = x;
    this.feet.y = y;
    this.feet.z = z;
    const m = this.move;
    m.vel = { x: 0, y: 0, z: 0 };
    m.grounded = false;
    m.slideTime = 0;
    m.jumpBuffer = 0;
    m.coyote = 0;
    if (m.crouched) {
      m.crouched = false;
      this.setHeight(PLAYER.standHeight);
    }
    this.wasGrounded = false;
    this.sync(true);
  }

  private sync(teleport = false) {
    const c = { x: this.feet.x, y: this.feet.y + this.height / 2, z: this.feet.z };
    if (teleport) this.body.setTranslation(c, true);
    this.body.setNextKinematicTranslation(c);
    this.col.setTranslation(c);
  }

  private setHeight(h: number) {
    if (h === this.height) return;
    this.height = h;
    this.world.removeCollider(this.col, false);
    this.body.setTranslation({ x: this.feet.x, y: this.feet.y + h / 2, z: this.feet.z }, true);
    this.col = this.world.createCollider(this.capsuleDesc(h), this.body);
    this.sync();
  }

  private canStand(): boolean {
    const extra = PLAYER.standHeight - this.height + 0.05;
    const origin = { x: this.feet.x, y: this.feet.y + this.height - PLAYER.radius, z: this.feet.z };
    const hit = this.world.castShape(
      origin,
      { x: 0, y: 0, z: 0, w: 1 },
      { x: 0, y: 1, z: 0 },
      new RAPIER.Ball(PLAYER.radius * 0.9),
      0,
      extra,
      true,
      undefined,
      PLAYER_MOVE_FILTER,
      this.col,
    );
    return hit === null;
  }

  /** Advance one fixed tick. `input.yaw` must be set by the caller. */
  tick(input: MoveInput, jumpPressed: boolean, dt: number): TickEvents {
    const ev: TickEvents = { landed: 0, stepped: 0 };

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
    this.controller.computeColliderMovement(this.col, desired, undefined, PLAYER_MOVE_FILTER);
    let moved = this.controller.computedMovement();
    let grounded = this.controller.computedGrounded();

    // Rapier quirk: the downward "stick to ground" push occasionally makes the controller
    // treat the floor itself as an obstacle. If blocked and every contact was floor-like, retry flat.
    if (desired.y < 0 && this.move.grounded && Math.hypot(moved.x, moved.z) < Math.hypot(desired.x, desired.z) * 0.9 && this.onlyFloorContacts()) {
      this.controller.computeColliderMovement(this.col, { x: desired.x, y: 0, z: desired.z }, undefined, PLAYER_MOVE_FILTER);
      moved = this.controller.computedMovement();
      grounded = true;
    }

    // Stairs: blocked horizontally while on the ground → try stepping up.
    const wantH = Math.hypot(desired.x, desired.z);
    const gotH = Math.hypot(moved.x, moved.z);
    let stepped = false;
    if (this.wasGrounded && !this.move.jumped && wantH > 1e-4 && gotH < wantH * 0.9) {
      const step = this.tryStepUp(desired.x, desired.z, gotH);
      if (step) {
        moved = { x: step.x, y: step.y, z: step.z } as typeof moved;
        grounded = true;
        stepped = true;
        ev.stepped = step.y;
      }
    }

    this.feet.x += moved.x;
    this.feet.y += moved.y;
    this.feet.z += moved.z;

    if (!stepped) {
      if (Math.abs(moved.x) < Math.abs(desired.x) - 1e-4) v.x = moved.x / dt;
      if (Math.abs(moved.z) < Math.abs(desired.z) - 1e-4) v.z = moved.z / dt;
    }
    if (desired.y > 0 && moved.y < desired.y * 0.5) v.y = 0; // bonked head

    if (grounded && !this.wasGrounded && v.y < -4) ev.landed = -v.y;
    this.move.grounded = grounded && !this.move.jumped;
    if (this.move.grounded && v.y < 0) v.y = 0;
    this.wasGrounded = this.move.grounded;

    this.sync();
    return ev;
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

  /** Manual step-up via shape casts (see ADR-0002). */
  private tryStepUp(dx: number, dz: number, blockedDist: number): V3 | null {
    const shape = this.col.shape;
    const rot = { x: 0, y: 0, z: 0, w: 1 };
    const c = { x: this.feet.x, y: this.feet.y + this.height / 2, z: this.feet.z };
    const cast = (from: V3, dir: V3, dist: number) =>
      // stopAtPenetration=false: ignore overlaps we are moving out of (e.g. sunk 1 cm into the floor).
      this.world.castShape(from, rot, dir, shape, 0.01, dist, false, undefined, PLAYER_MOVE_FILTER, this.col);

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
    if (downHit.normal1.y < 0.2) return null; // step edges give slanted normals — fine
    const rise = up - downHit.time_of_impact;
    if (rise < 0.02) return null;
    return { x: ahead.x - c.x, y: rise, z: ahead.z - c.z };
  }

  getState(): BodyState {
    const m = this.move;
    return {
      x: this.feet.x,
      y: this.feet.y,
      z: this.feet.z,
      vx: m.vel.x,
      vy: m.vel.y,
      vz: m.vel.z,
      f: (m.grounded ? 1 : 0) | (m.crouched ? 2 : 0) | (m.sprinting ? 4 : 0) | (m.crouchHeld ? 8 : 0) | (this.wasGrounded ? 16 : 0),
      slide: m.slideTime,
      slideCd: m.slideCooldown,
      jumpBuf: m.jumpBuffer,
      coyote: m.coyote,
      airCap: m.airSpeedCap,
    };
  }

  setState(s: BodyState) {
    const m = this.move;
    const crouched = (s.f & 2) !== 0;
    this.feet.x = s.x;
    this.feet.y = s.y;
    this.feet.z = s.z;
    m.vel = { x: s.vx, y: s.vy, z: s.vz };
    m.grounded = (s.f & 1) !== 0;
    m.sprinting = (s.f & 4) !== 0;
    m.crouchHeld = (s.f & 8) !== 0;
    this.wasGrounded = (s.f & 16) !== 0;
    m.slideTime = s.slide;
    m.slideCooldown = s.slideCd;
    m.jumpBuffer = s.jumpBuf;
    m.coyote = s.coyote;
    m.airSpeedCap = s.airCap;
    if (crouched !== m.crouched) {
      m.crouched = crouched;
      this.setHeight(crouched ? PLAYER.crouchHeight : PLAYER.standHeight);
    }
    this.sync(true);
  }
}
