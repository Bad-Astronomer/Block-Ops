import { COMBAT } from './combat.ts';
import { MOVE } from './movement.ts';
import { KARAMBIT, KV47, SERVICE } from './weapons/defs.ts';

/**
 * Dev-only live tuning (F4 panel, TRD-003 FR-17). A whitelist of numeric fields on the shared
 * definition objects, mutated in place on the server and on every client so prediction stays exact.
 * Paths look like `KV47.recoil.scale`. Never enabled in production builds/servers.
 */
export interface Tunable {
  path: string;
  group: string;
  label: string;
  min: number;
  max: number;
  step: number;
  /** Shown as a checkbox (0/1). */
  bool?: boolean;
}

const ROOTS: Record<string, object> = { COMBAT, MOVE, KV47, SERVICE, KARAMBIT };

const gun = (id: 'KV47' | 'SERVICE', group: string): Tunable[] => [
  { path: `${id}.damage`, group, label: 'Damage per bullet', min: 1, max: 150, step: 1 },
  { path: `${id}.headMul`, group, label: 'Headshot multiplier', min: 1, max: 5, step: 0.1 },
  { path: `${id}.rpm`, group, label: 'Fire rate (RPM)', min: 60, max: 1200, step: 10 },
  { path: `${id}.magSize`, group, label: 'Magazine size', min: 1, max: 100, step: 1 },
  { path: `${id}.reloadTime`, group, label: 'Reload time (s)', min: 0.3, max: 5, step: 0.05 },
  { path: `${id}.drawTime`, group, label: 'Draw time (s)', min: 0, max: 2, step: 0.05 },
  { path: `${id}.recoil.scale`, group, label: 'Recoil strength', min: 0, max: 3, step: 0.05 },
  { path: `${id}.recoil.jitter`, group, label: 'Recoil randomness', min: 0, max: 1, step: 0.01 },
  { path: `${id}.recoil.recover`, group, label: 'Recoil recovery speed', min: 0, max: 2, step: 0.05 },
  { path: `${id}.recoil.adsMul`, group, label: 'Recoil while aiming (×)', min: 0, max: 1.5, step: 0.05 },
  { path: `${id}.spread.base`, group, label: 'Spread standing (rad)', min: 0, max: 0.05, step: 0.0005 },
  { path: `${id}.spread.move`, group, label: 'Spread moving (rad)', min: 0, max: 0.15, step: 0.001 },
  { path: `${id}.spread.air`, group, label: 'Spread in the air (rad)', min: 0, max: 0.3, step: 0.005 },
  { path: `${id}.spread.adsMul`, group, label: 'Spread while aiming (×)', min: 0, max: 1, step: 0.05 },
  { path: `${id}.spread.crouchMul`, group, label: 'Spread crouched (×)', min: 0, max: 1, step: 0.05 },
  { path: `${id}.spread.perShot`, group, label: 'Bloom per shot (rad)', min: 0, max: 0.05, step: 0.0005 },
  { path: `${id}.spread.maxBloom`, group, label: 'Max bloom (rad)', min: 0, max: 0.15, step: 0.001 },
  { path: `${id}.spread.bloomDecay`, group, label: 'Bloom recovery (rad/s)', min: 0, max: 0.5, step: 0.005 },
  { path: `${id}.adsFov`, group, label: 'Aim zoom (FOV ×)', min: 0.3, max: 1, step: 0.01 },
];

export const TUNABLES: Tunable[] = [
  { path: 'COMBAT.maxHp', group: 'Combat', label: 'Max health', min: 50, max: 250, step: 5 },
  { path: 'COMBAT.regenDelay', group: 'Combat', label: 'Regen delay (s)', min: 0, max: 10, step: 0.5 },
  { path: 'COMBAT.regenRate', group: 'Combat', label: 'Regen speed (HP/s)', min: 0, max: 100, step: 5 },
  { path: 'COMBAT.respawnTime', group: 'Combat', label: 'Respawn time (s)', min: 0.5, max: 10, step: 0.5 },
  { path: 'COMBAT.spawnProtection', group: 'Combat', label: 'Spawn protection (s)', min: 0, max: 5, step: 0.25 },
  { path: 'COMBAT.assistDamage', group: 'Combat', label: 'Assist damage needed', min: 5, max: 100, step: 5 },
  ...gun('KV47', 'KV-47'),
  ...gun('SERVICE', 'Service pistol'),
  { path: 'KARAMBIT.slash.damage', group: 'Karambit', label: 'Slash damage', min: 1, max: 150, step: 1 },
  { path: 'KARAMBIT.slash.interval', group: 'Karambit', label: 'Slash interval (s)', min: 0.1, max: 2, step: 0.05 },
  { path: 'KARAMBIT.slash.range', group: 'Karambit', label: 'Slash reach (m)', min: 0.5, max: 4, step: 0.1 },
  { path: 'KARAMBIT.stab.damage', group: 'Karambit', label: 'Stab damage', min: 1, max: 150, step: 1 },
  { path: 'KARAMBIT.stab.interval', group: 'Karambit', label: 'Stab interval (s)', min: 0.1, max: 3, step: 0.05 },
  { path: 'KARAMBIT.stab.range', group: 'Karambit', label: 'Stab reach (m)', min: 0.5, max: 4, step: 0.1 },
  { path: 'KARAMBIT.backstabKills', group: 'Karambit', label: 'Backstab kills instantly', min: 0, max: 1, step: 1, bool: true },
  { path: 'MOVE.walkSpeed', group: 'Movement', label: 'Walk speed (m/s)', min: 1, max: 15, step: 0.1 },
  { path: 'MOVE.sprintSpeed', group: 'Movement', label: 'Sprint speed (m/s)', min: 1, max: 20, step: 0.1 },
  { path: 'MOVE.crouchSpeed', group: 'Movement', label: 'Crouch speed (m/s)', min: 0.5, max: 10, step: 0.1 },
  { path: 'MOVE.adsSpeedMul', group: 'Movement', label: 'Speed while aiming (×)', min: 0.1, max: 1.5, step: 0.05 },
  { path: 'MOVE.jumpVelocity', group: 'Movement', label: 'Jump strength', min: 2, max: 15, step: 0.1 },
  { path: 'MOVE.gravity', group: 'Movement', label: 'Gravity', min: 5, max: 50, step: 0.5 },
  { path: 'MOVE.groundAccel', group: 'Movement', label: 'Ground acceleration', min: 1, max: 40, step: 0.5 },
  { path: 'MOVE.airAccel', group: 'Movement', label: 'Air control', min: 0, max: 20, step: 0.5 },
  { path: 'MOVE.friction', group: 'Movement', label: 'Friction', min: 0, max: 20, step: 0.5 },
  { path: 'MOVE.maxHorizontalSpeed', group: 'Movement', label: 'Max speed cap (m/s)', min: 5, max: 30, step: 0.5 },
  { path: 'MOVE.slide.boost', group: 'Movement', label: 'Slide boost (×)', min: 1, max: 2, step: 0.05 },
  { path: 'MOVE.slide.duration', group: 'Movement', label: 'Slide duration (s)', min: 0.1, max: 3, step: 0.05 },
  { path: 'MOVE.slide.cooldown', group: 'Movement', label: 'Slide cooldown (s)', min: 0, max: 5, step: 0.1 },
  { path: 'MOVE.slide.minSpeed', group: 'Movement', label: 'Slide min speed (m/s)', min: 0, max: 15, step: 0.1 },
  { path: 'MOVE.slide.maxSpeed', group: 'Movement', label: 'Slide max speed (m/s)', min: 1, max: 25, step: 0.5 },
];

const BY_PATH = new Map(TUNABLES.map((t) => [t.path, t]));

function locate(path: string): { obj: Record<string, unknown>; key: string } | null {
  const parts = path.split('.');
  let obj = ROOTS[parts[0]!] as Record<string, unknown> | undefined;
  for (let i = 1; obj && i < parts.length - 1; i++) obj = obj[parts[i]!] as Record<string, unknown> | undefined;
  const key = parts[parts.length - 1]!;
  return obj && key in obj ? { obj, key } : null;
}

export function getTune(path: string): number {
  const l = locate(path);
  if (!l) return 0;
  const v = l.obj[l.key];
  return typeof v === 'boolean' ? (v ? 1 : 0) : Number(v);
}

function setRaw(path: string, v: number) {
  const l = locate(path);
  if (!l) return;
  l.obj[l.key] = typeof l.obj[l.key] === 'boolean' ? v >= 0.5 : v;
}

/** Original values, captured at import (before any tuning). */
const DEFAULTS = new Map(TUNABLES.map((t) => [t.path, getTune(t.path)]));

export function defaultTune(path: string): number {
  return DEFAULTS.get(path) ?? 0;
}

/** Clamp + whitelist; returns the applied value or null if the path isn't tunable. */
export function sanitizeTune(path: unknown, value: unknown): { path: string; value: number } | null {
  if (typeof path !== 'string') return null;
  const t = BY_PATH.get(path);
  const n = Number(value);
  if (!t || !Number.isFinite(n)) return null;
  let v = Math.min(t.max, Math.max(t.min, n));
  if (t.bool) v = v >= 0.5 ? 1 : 0;
  return { path, value: v };
}

/** Reset everything to defaults, then apply `overrides` (path → value). Same call on server and clients. */
export function applyTuning(overrides: Record<string, number>) {
  for (const [path, v] of DEFAULTS) setRaw(path, v);
  for (const [path, value] of Object.entries(overrides)) {
    const s = sanitizeTune(path, value);
    if (s) setRaw(s.path, s.value);
  }
}
