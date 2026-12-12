import { PLAYER } from './constants.ts';

/**
 * Movement tuning — deliberately simple, "CS/Valorant-lite" movement:
 * walk, sprint (Shift), jump, crouch and a sprint-slide. No bunny-hopping or
 * air-strafe speed gain: in the air you can steer, but never go faster than
 * you were going when you left the ground.
 * Pure math, no engine deps: the same code will run on the authoritative server in M2.
 */
export const MOVE = {
  gravity: 22,
  jumpVelocity: 7.2,
  /** CS: 250 units/s with a knife/pistol (= 6.25 m/s); scaled by the held weapon's speed. */
  walkSpeed: 6.25,
  /** Our addition (CS has no sprint): ~1.35× the run speed. */
  sprintSpeed: 8.45,
  crouchSpeed: 2.2,
  adsSpeedMul: 0.65,
  groundAccel: 10,
  /** Air steering strength (no speed gain, see clamp in stepMovement). */
  airAccel: 3,
  friction: 7,
  stopSpeed: 2.2,
  /** Jump pressed slightly before landing still counts (s). */
  jumpBuffer: 0.12,
  /** Jump still allowed briefly after walking off a ledge (s). */
  coyoteTime: 0.1,
  slide: {
    /** Must be at least this fast (and sprinting) to start a slide. */
    minSpeed: 6.5,
    boost: 1.25,
    maxSpeed: 10.5,
    friction: 1.8,
    duration: 0.7,
    cooldown: 1.0,
  },
  maxHorizontalSpeed: 14,
}; // mutable: dev F4 tuning edits it in place (tuning.ts)

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MoveInput {
  /** -1..1 (W = +1) */
  forward: number;
  /** -1..1 (D = +1) */
  right: number;
  /** Jump key held. A jump only starts on press (see `jumpPressed`). */
  jump: boolean;
  crouch: boolean;
  sprint: boolean;
  ads: boolean;
  /** Radians. 0 = looking towards -Z. */
  yaw: number;
  /**
   * Held-weapon speed multiplier (CS max speed / 250). Not sent over the wire: client and server both
   * derive it from the weapon slot before the movement step, so prediction matches.
   */
  speedMul?: number;
}

export interface MoveState {
  vel: Vec3;
  grounded: boolean;
  crouched: boolean;
  slideTime: number;
  slideCooldown: number;
  /** True on the tick a jump started (for audio/animation). */
  jumped: boolean;
  /** True on the tick a slide started. */
  slid: boolean;
  sprinting: boolean;
  jumpBuffer: number;
  coyote: number;
  /** Horizontal speed limit while airborne (= speed at take-off, at least walk speed). */
  airSpeedCap: number;
  crouchHeld: boolean;
}

export function createMoveState(): MoveState {
  return {
    vel: { x: 0, y: 0, z: 0 },
    grounded: false,
    crouched: false,
    slideTime: 0,
    slideCooldown: 0,
    jumped: false,
    slid: false,
    sprinting: false,
    jumpBuffer: 0,
    coyote: 0,
    airSpeedCap: 0,
    crouchHeld: false,
  };
}

export function eyeHeight(state: MoveState): number {
  return state.crouched ? PLAYER.crouchEye : PLAYER.standEye;
}

function accelerate(vel: Vec3, wx: number, wz: number, wishSpeed: number, accel: number, cap: number, dt: number) {
  const capped = Math.min(wishSpeed, cap);
  const current = vel.x * wx + vel.z * wz;
  const add = capped - current;
  if (add <= 0) return;
  const accelSpeed = Math.min(accel * wishSpeed * dt, add);
  vel.x += accelSpeed * wx;
  vel.z += accelSpeed * wz;
}

function applyFriction(vel: Vec3, friction: number, dt: number) {
  const speed = Math.hypot(vel.x, vel.z);
  if (speed < 0.01) {
    vel.x = 0;
    vel.z = 0;
    return;
  }
  const control = Math.max(speed, MOVE.stopSpeed);
  const drop = control * friction * dt;
  const scale = Math.max(speed - drop, 0) / speed;
  vel.x *= scale;
  vel.z *= scale;
}

/**
 * Advance velocity for one tick. Collision resolution is done by the caller
 * (Rapier character controller), which then writes back `grounded` and clips velocity.
 * Actual crouch state (with ceiling check) is resolved by the caller before this runs.
 */
export function stepMovement(s: MoveState, input: MoveInput, dt: number, jumpPressed: boolean): void {
  s.jumped = false;
  s.slid = false;
  s.slideCooldown = Math.max(0, s.slideCooldown - dt);
  s.jumpBuffer = jumpPressed ? MOVE.jumpBuffer : Math.max(0, s.jumpBuffer - dt);
  s.coyote = s.grounded ? MOVE.coyoteTime : Math.max(0, s.coyote - dt);
  const crouchPressed = input.crouch && !s.crouchHeld;
  s.crouchHeld = input.crouch;

  // Wish direction from yaw.
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  let wx = -sin * input.forward + cos * input.right;
  let wz = -cos * input.forward - sin * input.right;
  const len = Math.hypot(wx, wz);
  const hasWish = len > 1e-5;
  if (hasWish) {
    wx /= len;
    wz /= len;
  }

  // Sprint: Shift + moving forward, not crouched/aiming. Keeps its state through a jump.
  if (s.grounded) s.sprinting = input.sprint && input.forward > 0 && !s.crouched && !input.ads;

  let wishSpeed: number = s.crouched ? MOVE.crouchSpeed : s.sprinting ? MOVE.sprintSpeed : MOVE.walkSpeed;
  if (input.ads) wishSpeed *= MOVE.adsSpeedMul;
  wishSpeed *= input.speedMul ?? 1; // CS: held weapon sets the speed (AK 221/250, knife 250/250)
  if (!hasWish) wishSpeed = 0;

  const horizSpeed = Math.hypot(s.vel.x, s.vel.z);
  const canJump = s.jumpBuffer > 0 && (s.grounded || s.coyote > 0) && !s.jumped;

  if (s.grounded) {
    // Slide: press crouch while sprinting fast on the ground.
    if (crouchPressed && s.crouched && s.slideCooldown <= 0 && horizSpeed >= MOVE.slide.minSpeed && input.forward > 0) {
      const target = Math.min(horizSpeed * MOVE.slide.boost, MOVE.slide.maxSpeed);
      const k = target / horizSpeed;
      s.vel.x *= k;
      s.vel.z *= k;
      s.slideTime = MOVE.slide.duration;
      s.slideCooldown = MOVE.slide.cooldown + MOVE.slide.duration;
      s.slid = true;
    }
    if (!s.crouched) s.slideTime = 0;

    if (s.slideTime > 0) {
      s.slideTime -= dt;
      applyFriction(s.vel, MOVE.slide.friction, dt);
    } else {
      applyFriction(s.vel, MOVE.friction, dt);
      accelerate(s.vel, wx, wz, wishSpeed, MOVE.groundAccel, Infinity, dt);
    }
  } else {
    s.slideTime = 0;
    // Air steering: can redirect, can't gain speed beyond take-off speed.
    accelerate(s.vel, wx, wz, wishSpeed, MOVE.airAccel, Infinity, dt);
    const h = Math.hypot(s.vel.x, s.vel.z);
    if (h > s.airSpeedCap && h > 1e-5) {
      const k = s.airSpeedCap / h;
      s.vel.x *= k;
      s.vel.z *= k;
    }
  }

  if (canJump) {
    s.vel.y = MOVE.jumpVelocity;
    s.grounded = false;
    s.jumped = true;
    s.jumpBuffer = 0;
    s.coyote = 0;
    s.slideTime = 0;
  }

  // Remember how fast we were going when we left the ground.
  if (s.grounded || s.jumped) s.airSpeedCap = Math.max(Math.hypot(s.vel.x, s.vel.z), MOVE.walkSpeed);

  if (!s.grounded) s.vel.y -= MOVE.gravity * dt;
  else s.vel.y = -2; // keep pressed onto ground / slopes

  const h = Math.hypot(s.vel.x, s.vel.z);
  if (h > MOVE.maxHorizontalSpeed) {
    const k = MOVE.maxHorizontalSpeed / h;
    s.vel.x *= k;
    s.vel.z *= k;
  }
}
