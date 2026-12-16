import RAPIER from '@dimforge/rapier3d-compat';
import { PLAYER } from '../constants.ts';
import { createMoveState, stepMovement, type MoveInput, type MoveState } from '../movement.ts';
import { PLAYER_BODY_FILTER, PLAYER_GROUPS } from './world.ts';

/** Max ledge height the player walks up without jumping (stairs are 0.4 m). */
export const STEP_HEIGHT = 0.45;
/**
 * A contact under the capsule counts as ground if its normal points at least this much up. Block maps only have flat
 * floors and vertical walls; slanted normals come from standing on an edge (e.g. right after stepping onto a stair),
 * which must count. Walls can't fake ground: the probe casts straight down and only runs while not rising.
 */
const MIN_FLOOR_NY = 0.2;
/** Ground probe reach below the feet (the controller keeps a 0.02 m skin above the floor). */
const GROUND_PROBE = 0.06;
/**
 * A step-up moves at least this far forward, so the capsule's rounded base ends up on the step instead of balanced
 * on its edge (where it would slide back off). Still limited by the forward cast, so it never passes through walls.
 */
const STEP_MIN_FORWARD = 0.2;
/**
 * Flying lands (Minecraft: only by moving down onto a block) when sinking faster than FLY_LAND_VY (m/s) onto a floor
 * under the middle of you: the contact on the capsule's round bottom at most ~0.15 m from its centre (normal 0.9).
 * Owner bug 2026-12-16: grazing a roof / awning rim while flying forward ended flight, and you walked off the edge.
 */
const FLY_LAND_NY = 0.9;
const FLY_LAND_VY = 0.5;
/** Walking off a ledge / down stairs this high keeps you on the ground (our snap-to-ground). */
const SNAP_DOWN = STEP_HEIGHT;

type V3 = { x: number; y: number; z: number };

/** Everything needed to reproduce a player's simulation exactly (sent server → owner for reconciliation). */
export interface BodyState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Bit flags: 1 grounded, 2 crouched, 4 sprinting, 8 crouchHeld, 16 wasGrounded, 32 flying */
  f: number;
  slide: number;
  slideCd: number;
  jumpBuf: number;
  coyote: number;
  airCap: number;
  /** Double-tap window for flight (s); omitted = 0. */
  flyTap?: number;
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
  /** Contact normal (y) of the last ground probe hit. */
  private probeNy = 1;
  private body: RAPIER.RigidBody;
  private col: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private readonly world: RAPIER.World;
  /** Cheats (ALLOW CHEATS rooms): /fly allowed, /speed multiplier. Set by the server and mirrored by the owner. */
  canFly = false;
  speedScale = 1;

  constructor(world: RAPIER.World) {
    this.world = world;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.col = world.createCollider(this.capsuleDesc(PLAYER.standHeight), this.body);
    this.controller = world.createCharacterController(0.02);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    // Snap-to-ground and the grounded flag are ours (groundProbe): Rapier's grounded flag can turn true mid-air
    // beside a wall, which killed jumps next to crates and snapped the player down (docs/adr/0002).
    this.controller.disableSnapToGround();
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
    m.flying = false;
    m.flyTap = 0;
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
      PLAYER_BODY_FILTER,
      this.col,
    );
    return hit === null;
  }

  /** Advance one fixed tick. `input.yaw` must be set by the caller. */
  tick(input: MoveInput, jumpPressed: boolean, dt: number): TickEvents {
    const ev: TickEvents = { landed: 0, stepped: 0 };
    input.canFly = this.canFly;
    input.speedScale = this.speedScale;

    // Flying: the crouch key sinks instead of crouching (Minecraft), so stand up if there's room.
    const crouch = input.crouch && !this.move.flying;
    if (crouch && !this.move.crouched) {
      this.move.crouched = true;
      this.setHeight(PLAYER.crouchHeight);
    } else if (!crouch && this.move.crouched && this.canStand()) {
      this.move.crouched = false;
      this.setHeight(PLAYER.standHeight);
    }

    stepMovement(this.move, input, dt, jumpPressed);

    const v = this.move.vel;
    const desired = { x: v.x * dt, y: v.y * dt, z: v.z * dt };
    this.controller.computeColliderMovement(this.col, desired, undefined, PLAYER_BODY_FILTER);
    let moved = this.controller.computedMovement();

    // Rapier quirk: the downward "stick to ground" push occasionally makes the controller
    // treat the floor itself as an obstacle. If blocked and every contact was floor-like, retry flat.
    if (desired.y < 0 && this.move.grounded && Math.hypot(moved.x, moved.z) < Math.hypot(desired.x, desired.z) * 0.9 && this.onlyFloorContacts()) {
      this.controller.computeColliderMovement(this.col, { x: desired.x, y: 0, z: desired.z }, undefined, PLAYER_BODY_FILTER);
      moved = this.controller.computedMovement();
    }

    // Rapier quirk #2: moving up or down while pressed against some walls cancels the WHOLE move, vertical included,
    // with only wall contacts (no ceiling / floor): jumps died against crates and players hung on walls mid-fall.
    // Redo it in two parts: straight up / down first, then sideways from the new height.
    const vBlocked =
      desired.y > 0
        ? moved.y < desired.y * 0.5 && !this.ceilingContact()
        : desired.y < 0 && !this.wasGrounded // on the ground, desired.y is just the stick-to-ground push
          ? moved.y > desired.y * 0.5 && !this.floorContact()
          : false;
    if (vBlocked) {
      this.controller.computeColliderMovement(this.col, { x: 0, y: desired.y, z: 0 }, undefined, PLAYER_BODY_FILTER);
      const upY = this.controller.computedMovement().y;
      if (Math.abs(upY) > Math.abs(moved.y)) {
        const c = this.col.translation();
        this.col.setTranslation({ x: c.x, y: c.y + upY, z: c.z });
        this.controller.computeColliderMovement(this.col, { x: desired.x, y: 0, z: desired.z }, undefined, PLAYER_BODY_FILTER);
        const side = this.controller.computedMovement();
        moved = { x: side.x, y: upY, z: side.z } as typeof moved;
        this.col.setTranslation(c); // sync() below puts it at the final position
      }
    }

    // Stairs: blocked horizontally while on the ground → try stepping up.
    const wantH = Math.hypot(desired.x, desired.z);
    const gotH = Math.hypot(moved.x, moved.z);
    let stepped = false;
    if (this.wasGrounded && !this.move.jumped && desired.y <= 0 && wantH > 1e-4 && gotH < wantH * 0.9) {
      const step = this.tryStepUp(desired.x, desired.z, gotH);
      if (step) {
        moved = { x: step.x, y: step.y, z: step.z } as typeof moved;
        stepped = true;
        ev.stepped = step.y;
      }
    }

    this.feet.x += moved.x;
    this.feet.y += moved.y;
    this.feet.z += moved.z;
    this.sync();

    // Ground: only when not rising, and only on a walkable floor right under us. If we were on the ground last tick
    // and walked off a step / down a ramp, snap down to it (stairs down, slopes) instead of falling.
    let grounded = false;
    if (desired.y <= 0) {
      const gap = this.groundProbe(this.wasGrounded && !this.move.jumped ? SNAP_DOWN : GROUND_PROBE);
      if (gap !== null && (gap <= GROUND_PROBE || this.wasGrounded)) {
        if (gap > GROUND_PROBE) {
          this.feet.y -= gap - 0.02; // snap, keeping the controller's skin
          moved = { x: moved.x, y: moved.y - (gap - 0.02), z: moved.z } as typeof moved;
        }
        grounded = true;
      }
    }

    if (!stepped) {
      if (Math.abs(moved.x) < Math.abs(desired.x) - 1e-4) v.x = moved.x / dt;
      if (Math.abs(moved.z) < Math.abs(desired.z) - 1e-4) v.z = moved.z / dt;
    }
    if (desired.y > 0 && moved.y < desired.y * 0.5) v.y = 0; // bonked head

    if (grounded && this.move.flying) {
      // Sinking onto a floor ends flight (Minecraft); grazing an edge or hovering just over one keeps you flying.
      if (this.probeNy >= FLY_LAND_NY && desired.y < -FLY_LAND_VY * dt) this.move.flying = false;
      else grounded = false;
    }
    if (grounded && !this.wasGrounded && v.y < -4) ev.landed = -v.y;
    this.move.grounded = grounded && !this.move.jumped;
    if (this.move.grounded && v.y < 0) v.y = 0;
    this.wasGrounded = this.move.grounded;

    this.sync();
    return ev;
  }

  /**
   * Distance from the capsule down to a walkable floor within `reach` (null if none). Casts the capsule itself, so
   * standing on an edge with the feet overhanging still counts while the floor contact is walkable.
   */
  private groundProbe(reach: number): number | null {
    const c = { x: this.feet.x, y: this.feet.y + this.height / 2, z: this.feet.z };
    const cast = (stopAtPenetration: boolean) =>
      this.world.castShape(c, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: -1, z: 0 }, this.col.shape, 0, reach, stopAtPenetration, undefined, PLAYER_BODY_FILTER, this.col);
    // First count a contact we're already touching (resting on a stair edge right after a step-up); if that contact
    // isn't floor-like (touching a wall), look past it for a floor further down.
    let hit = cast(true);
    if (hit && hit.normal1.y < MIN_FLOOR_NY) hit = cast(false);
    if (!hit || hit.normal1.y < MIN_FLOOR_NY) return null;
    // On the capsule's side (normal2 points out of it): straight down when the floor is under us, tilted when its
    // round bottom rests on an edge. (normal1 is the block's face normal, flat even at the edge.)
    this.probeNy = -hit.normal2.y;
    return hit.time_of_impact;
  }

  /** Did the last computed move touch something above us (a real ceiling, not a wall)? */
  private ceilingContact(): boolean {
    const n = this.controller.numComputedCollisions();
    for (let i = 0; i < n; i++) {
      const c = this.controller.computedCollision(i);
      if (c && c.normal1.y < -0.7) return true;
    }
    return false;
  }

  /** Did the last computed move touch a floor-like surface under us? */
  private floorContact(): boolean {
    const n = this.controller.numComputedCollisions();
    for (let i = 0; i < n; i++) {
      const c = this.controller.computedCollision(i);
      if (c && c.normal1.y > 0.7) return true;
    }
    return false;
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
      this.world.castShape(from, rot, dir, shape, 0.01, dist, false, undefined, PLAYER_BODY_FILTER, this.col);

    const upHit = cast(c, { x: 0, y: 1, z: 0 }, STEP_HEIGHT);
    const up = upHit ? upHit.time_of_impact : STEP_HEIGHT;
    if (up < 0.05) return null;

    const want = Math.hypot(dx, dz);
    const dir = { x: dx / want, y: 0, z: dz / want };
    const len = Math.max(want, STEP_MIN_FORWARD);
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
      f: (m.grounded ? 1 : 0) | (m.crouched ? 2 : 0) | (m.sprinting ? 4 : 0) | (m.crouchHeld ? 8 : 0) | (this.wasGrounded ? 16 : 0) | (m.flying ? 32 : 0),
      slide: m.slideTime,
      slideCd: m.slideCooldown,
      jumpBuf: m.jumpBuffer,
      coyote: m.coyote,
      airCap: m.airSpeedCap,
      ...(m.flyTap > 0 ? { flyTap: m.flyTap } : {}),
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
    m.flying = (s.f & 32) !== 0;
    m.flyTap = s.flyTap ?? 0;
    if (crouched !== m.crouched) {
      m.crouched = crouched;
      this.setHeight(crouched ? PLAYER.crouchHeight : PLAYER.standHeight);
    }
    this.sync(true);
  }
}
