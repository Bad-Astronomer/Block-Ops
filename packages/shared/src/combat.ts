import { PLAYER } from './constants.ts';
import type { Vec3 } from './movement.ts';

/** Combat tuning (docs/design/COMBAT_FEEL.md). Live-tunable via the F4 panel later. */
export const COMBAT = {
  maxHp: 100,
  regenDelay: 3,
  regenRate: 25,
  respawnTime: 3,
  spawnProtection: 2,
  assistDamage: 30,
  assistWindow: 5,
  /** Lag compensation never rewinds further than this (ticks @ 60 Hz). */
  maxRewindTicks: 12,
};

/** Team deathmatch rules (docs/design/GAME_MODES.md). The host picks limits when creating a room. */
export const MATCH = {
  timeLimits: [5, 10, 15, 20, 30] as const,
  killLimits: [25, 50, 75, 100, 150] as const,
  defaultTimeLimit: 15,
  defaultKillLimit: 75,
  /** Seconds the results screen stays up before the next match starts. */
  resultsTime: 10,
};

export const TEAMS = [
  { id: 0, name: 'Orange', color: 0xf08a3c },
  { id: 1, name: 'Teal', color: 0x2ec4c4 },
] as const;

/** Eye position for a player's feet + crouch state (matches eyeHeight()). */
export function eyeOf(x: number, y: number, z: number, crouched: boolean): Vec3 {
  return { x, y: y + (crouched ? PLAYER.crouchEye : PLAYER.standEye), z };
}

/** View direction from yaw/pitch plus a small spread offset in view space (Euler 'YXZ', yaw 0 = −Z). */
export function aimDir(yaw: number, pitch: number, spreadX = 0, spreadY = 0): Vec3 {
  let x = spreadX, y = spreadY, z = -1;
  const l = Math.hypot(x, y, z);
  x /= l; y /= l; z /= l;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const y1 = y * cp - z * sp;
  const z1 = y * sp + z * cp;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  return { x: x * cy + z1 * sy, y: y1, z: -x * sy + z1 * cy };
}

/**
 * Player hitboxes, axis-aligned (rotation-invariant), matching the blocky avatar:
 * body column feet→shoulders, head cube on top. Crouching drops everything by 0.6 m.
 */
const BODY_HALF = 0.3;
const HEAD_HALF = 0.22;
const STAND_SHOULDER = 1.38;

export interface HitboxPose {
  x: number;
  y: number;
  z: number;
  crouched: boolean;
}

function rayBox(o: Vec3, d: Vec3, min: [number, number, number], max: [number, number, number], maxT: number): number | null {
  let t0 = 0, t1 = maxT;
  const od = [o.x, o.y, o.z], dd = [d.x, d.y, d.z];
  for (let i = 0; i < 3; i++) {
    const inv = 1 / dd[i]!;
    let a = (min[i]! - od[i]!) * inv;
    let b = (max[i]! - od[i]!) * inv;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}

/** Ray vs one player's hitboxes. Returns distance + whether the head was hit (nearest box wins). */
export function rayHitPlayer(o: Vec3, d: Vec3, maxT: number, p: HitboxPose, pad = 0): { t: number; head: boolean } | null {
  const drop = p.crouched ? PLAYER.standHeight - PLAYER.crouchHeight : 0;
  const shoulder = p.y + STAND_SHOULDER - drop;
  const bh = BODY_HALF + pad, hh = HEAD_HALF + pad;
  const body = rayBox(o, d, [p.x - bh, p.y, p.z - bh], [p.x + bh, shoulder, p.z + bh], maxT);
  const head = rayBox(o, d, [p.x - hh, shoulder, p.z - hh], [p.x + hh, shoulder + hh * 2, p.z + hh], maxT);
  if (head !== null && (body === null || head <= body)) return { t: head, head: true };
  if (body !== null) return { t: body, head: false };
  return null;
}
