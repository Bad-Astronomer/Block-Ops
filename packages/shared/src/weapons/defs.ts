/**
 * Weapon definitions shared by client (prediction, feel) and server (authority).
 *
 * Owner decision (2026-12-12): **feel like Counter-Strike 1.6 / Condition Zero.** Numbers are taken
 * from the CS 1.6 game code (ReGameDLL_CS reverse-engineered source; see docs/design/CS16_REFERENCE.md):
 * damage, armor ratio, range modifier, cycle time, magazine, reload, max speed, the spread formulas,
 * the shots-fired / time-based accuracy and the KickBack recoil parameters. Tunable live with F4 (dev).
 *
 * **Balance pass (owner, 2026-12-12):** blocky heads are big and easy to hit, so headshots are 2.5× (not CS's 4×) except
 * the ground rules, which hold whatever the room's health is: **AWP (Longbow) kills in one hit anywhere, Scout (Sparrow)
 * and the Sixer revolver kill with one headshot.** Weak-vs-armor guns (pistols, SMGs, shotguns) get a higher armor ratio.
 *
 * Units: CS uses inches-ish "units"; we map 1 unit = 0.025 m (72-unit player = 1.8 m), so
 * 500 units (range-modifier step) = 12.5 m, 140 u/s = 3.5 m/s, 250 u/s = 6.25 m/s.
 */

import { DEFAULT_GRENADES, FRAG, GRENADES, GRENADE_BY_ID, type GrenadeDef, type GrenadeIds } from './grenades.ts';
import { DUAL_RAIL, GRIP_SLOT, LIGHT_SLOT, PISTOL_OPTICS, PISTOL_RAIL, RAIL_SLOT, RIFLE_OPTICS, SHOTGUN_OPTICS, SUPPRESSOR_SLOT, type AttSlot } from './attachments.ts';

export type FireMode = 'auto' | 'semi' | 'burst';
/** Fire modes by index (compact wire form: first-person spectating). */
export const FIRE_MODES: readonly FireMode[] = ['auto', 'semi', 'burst'];
export type GunClass = 'rifle' | 'sniper' | 'shotgun' | 'smg' | 'pistol';

/** Spread term `a + b·f`; f = accuracy ('shots'), 1 − accuracy ('time' / 'recover'), or 1 ('fixed'). CS vecSpread (tangent per axis). */
export type SpreadTerm = [number, number];
/** CS KickBack(up_base, lateral_base, up_modifier, lateral_modifier, up_max, lateral_max, direction_change), degrees. */
export type Kick = [number, number, number, number, number, number, number];
export type MoveCond = 'move' | 'air' | 'duck' | 'stand';

/** Shot-count accuracy (rifles/SMGs): acc = shots^pow / div + base, capped. CS m_flAccuracy. */
export interface ShotsAccuracy {
  type: 'shots';
  init: number;
  base: number;
  div: number;
  pow: number;
  cap: number;
  /** CS 1.6 does the division in integers for most rifles (first few bullets stay accurate, then it jumps). */
  intDiv: boolean;
}
/** Pistols: acc −= (recover − time since last shot) · rate, clamped [min, max]; spread uses 1 − acc. */
export interface TimeAccuracy {
  type: 'time';
  init: number;
  recover: number;
  rate: number;
  min: number;
  max: number;
}
/** Time-based accuracy (CS G3SG1/SG550; owner cut both semi-auto snipers 2026-12-12, kept for the framework): acc = min(cap, base + time since last shot · rate); spread uses 1 − acc. */
export interface RecoverAccuracy {
  type: 'recover';
  init: number;
  base: number;
  rate: number;
  cap: number;
}
/** Bolt snipers / shotguns: spread doesn't depend on accuracy (terms are [value, 0]). */
export interface FixedAccuracy {
  type: 'fixed';
  init: number;
}

export interface GunDef {
  kind: 'gun';
  class: GunClass;
  id: string;
  name: string;
  /** The CS weapon this is based on (shown in the loadout screen). */
  cs: string;
  /** CS base damage per bullet (per pellet for shotguns). */
  damage: number;
  /** vs kevlar/helmet: health damage = damage × 0.5 × ratio (≤ 1). Raised above CS for weak guns (balance). */
  armorRatio: number;
  /** Damage × rangeMod^(distance / 12.5 m). Unused for pellets. */
  rangeMod: number;
  /** 60 / CS cycle time. */
  rpm: number;
  magSize: number;
  /** Magazine reload time (s). Ignored when `shellReload` is set. */
  reloadTime: number;
  /** One round at a time (shotguns, Sixer): first round after `start` + `perShell`, then every `perShell`. Firing cancels. */
  shellReload?: { start: number; perShell: number };
  /** Max bullet distance (m). */
  range: number;
  modes: FireMode[];
  /** Burst mode (G-18): `count` rounds, `interval` apart, then `cycle` before the next burst. */
  burst?: { count: number; interval: number; cycle: number; spread: number };
  drawTime: number;
  /** CS max speed (units/s; 250 = knife/pistol) → movement multiplier maxSpeed / 250. */
  maxSpeed: number;
  /** Max speed while scoped (snipers). */
  zoomSpeed?: number;
  accuracy: ShotsAccuracy | TimeAccuracy | RecoverAccuracy | FixedAccuracy;
  /**
   * CS spread branches, checked air → moving (speed > moveSpeed m/s) → walking (speed > walkSpeed) → duck → stand.
   * `unscoped` is added when not aiming (snipers).
   */
  spread: { air: SpreadTerm; move: SpreadTerm; moveSpeed: number; walk?: SpreadTerm; walkSpeed?: number; duck?: SpreadTerm; stand: SpreadTerm; unscoped?: number };
  /** View kick: CS KickBack per movement state (checked in `order`), a fixed punch, or a random punch (snipers/shotguns). */
  kick:
    | { type: 'kickback'; order: MoveCond[]; move: Kick; air: Kick; duck: Kick; stand: Kick }
    | { type: 'punch'; up: number }
    | { type: 'random'; up: [number, number]; airUp: [number, number]; side: number };
  /** Shotguns: pellets per shot; each does `damage × (1 − distance / pelletRange)`. */
  pellets?: number;
  pelletRange?: number;
  /** Bolt-action: drops out of the scope after each shot until the next round is chambered (CS AWP/Scout). */
  unscopeOnShot?: boolean;
  /** Ground rules: 'any' = any hit kills (AWP), 'head' = a headshot kills (Scout, Sixer). Ignores the room's health. */
  oneHit?: 'any' | 'head';
  /**
   * Two guns, one in each hand (the Twins; owner, 2026-12-16): no aiming at all (right-click fires both at once
   * instead: a `volley` of two rounds, then `volleyCycle` s before the next shot), the rounds alternate left / right.
   */
  dual?: { volleyCycle: number };
  /** Our addition (CS has no ADS): FOV multiplier while aiming and a spread multiplier. */
  adsFov: number;
  adsSpreadMul: number;
  /** Per-gun hit-zone multipliers overriding COMBAT. */
  zones?: Partial<Record<'head' | 'chest' | 'stomach' | 'legs', number>>;
  /**
   * Suppressor (barrel attachment): CS M4A1 / USP silenced stats; other guns (owner, 2026-12-12) only lose damage, with
   * range modifier and spread left out = the gun's own. Suppressed shots are quiet, have no tracer or muzzle flash.
   * Guns with one get the barrel slot (`slots.barrel`).
   */
  suppressor?: { damage: number; rangeMod?: number; spread?: GunDef['spread'] };
  /** Fixed attachment slots (Bodycam-style customization) and which attachments fit each. */
  slots?: Partial<Record<AttSlot, string[]>>;
}

export interface MeleeDef {
  kind: 'melee';
  id: string;
  name: string;
  cs: string;
  slash: { damage: number; interval: number; range: number };
  stab: { damage: number; interval: number; range: number };
  /**
   * Hit volume: a swing hits anything within this distance of the aim line (a swept ball, CS's hull trace), so the
   * knife only has to be roughly on target.
   */
  hitPad: number;
  /** Stab from behind (facing dot > 0.8) multiplies damage (CS: ×3). */
  backstabMul: number;
  armorRatio: number;
  drawTime: number;
  maxSpeed: number;
}

export type WeaponDef = GunDef | MeleeDef | GrenadeDef;

// ------------------------------------------------------------------ CS KickBack tables
const K_AK = { move: [1.5, 0.45, 0.225, 0.05, 6.5, 2.5, 7], air: [2.0, 1.0, 0.5, 0.35, 9.0, 6.0, 5], duck: [0.9, 0.35, 0.15, 0.025, 5.5, 1.5, 9], stand: [1.0, 0.375, 0.175, 0.0375, 5.75, 1.75, 8] } as const;
const K_M4 = { move: [1.0, 0.45, 0.28, 0.045, 3.75, 3.0, 7], air: [1.2, 0.5, 0.23, 0.15, 5.5, 3.5, 6], duck: [0.6, 0.3, 0.2, 0.0125, 3.25, 2.0, 7], stand: [0.65, 0.35, 0.25, 0.015, 3.5, 2.25, 7] } as const;
const K_AUG = { move: [1.0, 0.45, 0.275, 0.05, 4.0, 2.5, 7], air: [1.25, 0.45, 0.22, 0.18, 5.5, 4.0, 5], duck: [0.575, 0.325, 0.2, 0.011, 3.25, 2.0, 8], stand: [0.625, 0.375, 0.25, 0.0125, 3.5, 2.25, 8] } as const;
const K_MP5 = { move: [0.5, 0.275, 0.2, 0.03, 3.0, 2.0, 10], air: [0.9, 0.475, 0.35, 0.0425, 5.0, 3.0, 6], duck: [0.225, 0.15, 0.1, 0.015, 2.0, 1.0, 10], stand: [0.25, 0.175, 0.125, 0.02, 2.25, 1.25, 10] } as const;
const K_P90 = { move: [0.45, 0.3, 0.2, 0.0275, 4.0, 2.25, 7], air: [0.9, 0.45, 0.35, 0.04, 5.25, 3.5, 4], duck: [0.275, 0.2, 0.125, 0.02, 3.0, 1.0, 9], stand: [0.3, 0.225, 0.125, 0.02, 3.25, 1.25, 8] } as const;
const kick = (t: { move: readonly number[]; air: readonly number[]; duck: readonly number[]; stand: readonly number[] }, order: MoveCond[] = ['move', 'air', 'duck', 'stand']): GunDef['kick'] => ({
  type: 'kickback',
  order,
  move: [...t.move] as Kick,
  air: [...t.air] as Kick,
  duck: [...t.duck] as Kick,
  stand: [...t.stand] as Kick,
});

// ------------------------------------------------------------------ rifles
const KV47_SPREAD: GunDef['spread'] = { air: [0.04, 0.4], move: [0.04, 0.07], moveSpeed: 3.5, stand: [0, 0.0275] };
/**
 * CS AK-47 (wpn_ak47.cpp). Attachments (owner, 2026-12-12): the R4's optics / grips / rail, its own suppressor.
 * Suppressor = stealth for power: 36 -> 31 damage, no spread change (the R4's M4A1-S accuracy bonus isn't copied: the
 * KV stays the power-vs-control pick). Same spread object, so F4 tuning of the spread applies to both.
 */
export const KV47: GunDef = {
  kind: 'gun', class: 'rifle', id: 'kv47', name: 'KV-47', cs: 'AK-47',
  damage: 36, armorRatio: 1.55, rangeMod: 0.98, rpm: 60 / 0.0955, magSize: 30, reloadTime: 2.45, range: 200,
  modes: ['auto', 'semi'], drawTime: 0.45, maxSpeed: 221,
  accuracy: { type: 'shots', init: 0.2, base: 0.35, div: 200, pow: 3, cap: 1.25, intDiv: true },
  spread: KV47_SPREAD,
  kick: kick(K_AK), adsFov: 0.72, adsSpreadMul: 0.85,
  suppressor: { damage: 31, rangeMod: 0.98, spread: KV47_SPREAD },
  slots: { optic: RIFLE_OPTICS, barrel: SUPPRESSOR_SLOT, underbarrel: GRIP_SLOT, rail: RAIL_SLOT },
};
/** CS M4A1, unsilenced (wpn_m4a1.cpp). */
export const R4: GunDef = {
  kind: 'gun', class: 'rifle', id: 'r4', name: 'R4 Carbine', cs: 'M4A1',
  damage: 32, armorRatio: 1.4, rangeMod: 0.97, rpm: 60 / 0.0875, magSize: 30, reloadTime: 3.05, range: 200,
  modes: ['auto', 'semi'], drawTime: 0.45, maxSpeed: 230,
  accuracy: { type: 'shots', init: 0.2, base: 0.3, div: 220, pow: 3, cap: 1.0, intDiv: true },
  spread: { air: [0.035, 0.4], move: [0.035, 0.07], moveSpeed: 3.5, stand: [0, 0.02] },
  kick: kick(K_M4), adsFov: 0.72, adsSpreadMul: 0.85,
  // Owner rule (2026-12-12): suppressed = a bit less damage, better accuracy (CS's silenced M4A1 was the opposite).
  // 30 dmg (vs 32), same falloff, standing spread 0.016·acc (vs 0.02); attach 2 s (CS).
  suppressor: { damage: 30, rangeMod: 0.97, spread: { air: [0.035, 0.4], move: [0.035, 0.07], moveSpeed: 3.5, stand: [0, 0.016] } },
  slots: { optic: RIFLE_OPTICS, barrel: SUPPRESSOR_SLOT, underbarrel: GRIP_SLOT, rail: RAIL_SLOT },
};
const BX_SPREAD: GunDef['spread'] = { air: [0.035, 0.4], move: [0.035, 0.07], moveSpeed: 3.5, stand: [0, 0.02] };
/**
 * CS AUG (wpn_aug.cpp). CS zooms it; ours aims a bit tighter instead.
 * Attachments (2026-12-12): optics, the R4's suppressor model (damage only, like the KV-47: 32 -> 28), rail. No
 * underbarrel slot: the model has a built-in vertical foregrip.
 */
export const BX: GunDef = {
  kind: 'gun', class: 'rifle', id: 'bx', name: 'BX Bullpup', cs: 'AUG',
  damage: 32, armorRatio: 1.4, rangeMod: 0.96, rpm: 60 / 0.0825, magSize: 30, reloadTime: 3.3, range: 200,
  modes: ['auto', 'semi'], drawTime: 0.45, maxSpeed: 240,
  accuracy: { type: 'shots', init: 0.2, base: 0.3, div: 215, pow: 3, cap: 1.0, intDiv: true },
  spread: BX_SPREAD,
  kick: kick(K_AUG), adsFov: 0.6, adsSpreadMul: 0.8,
  suppressor: { damage: 28, rangeMod: 0.96, spread: BX_SPREAD },
  slots: { optic: RIFLE_OPTICS, barrel: SUPPRESSOR_SLOT, rail: RAIL_SLOT },
};

// ------------------------------------------------------------------ snipers
/** CS AWP (wpn_awp.cpp). Ground rule: one hit kills anywhere. */
export const LONGBOW: GunDef = {
  kind: 'gun', class: 'sniper', id: 'longbow', name: 'Longbow', cs: 'AWP',
  damage: 115, armorRatio: 1.95, rangeMod: 0.99, rpm: 60 / 1.45, magSize: 10, reloadTime: 2.5, range: 250,
  modes: ['semi'], drawTime: 0.8, maxSpeed: 210, zoomSpeed: 150,
  accuracy: { type: 'fixed', init: 1 },
  spread: { air: [0.85, 0], move: [0.25, 0], moveSpeed: 3.5, walk: [0.1, 0], walkSpeed: 0.25, duck: [0, 0], stand: [0.001, 0], unscoped: 0.08 },
  kick: { type: 'punch', up: 2 }, unscopeOnShot: true, oneHit: 'any', adsFov: 0.25, adsSpreadMul: 1,
};
/** CS Scout (wpn_scout.cpp). Ground rule: one headshot kills. */
export const SPARROW: GunDef = {
  kind: 'gun', class: 'sniper', id: 'sparrow', name: 'Sparrow', cs: 'Scout',
  damage: 75, armorRatio: 1.7, rangeMod: 0.98, rpm: 60 / 1.25, magSize: 10, reloadTime: 2.0, range: 250,
  modes: ['semi'], drawTime: 0.6, maxSpeed: 260, zoomSpeed: 220,
  accuracy: { type: 'fixed', init: 1 },
  spread: { air: [0.2, 0], move: [0.075, 0], moveSpeed: 4.25, duck: [0, 0], stand: [0.007, 0], unscoped: 0.025 },
  kick: { type: 'punch', up: 2 }, unscopeOnShot: true, oneHit: 'head', adsFov: 0.4, adsSpreadMul: 1,
};

// ------------------------------------------------------------------ shotguns
/** CS M3 Super 90 (wpn_m3.cpp). Balance: armor ratio 2 (pellets ignore armor) — CS pellets are weak vs kevlar. */
export const BREACHER: GunDef = {
  kind: 'gun', class: 'shotgun', id: 'breacher', name: 'Breacher', cs: 'M3 Super 90',
  damage: 20, armorRatio: 2, rangeMod: 1, rpm: 60 / 0.875, magSize: 8, reloadTime: 4, shellReload: { start: 0.45, perShell: 0.55 }, range: 75,
  modes: ['semi'], drawTime: 0.6, maxSpeed: 230,
  accuracy: { type: 'fixed', init: 1 },
  spread: { air: [0.0675, 0], move: [0.0675, 0], moveSpeed: 99, stand: [0.0675, 0] },
  kick: { type: 'random', up: [4, 6], airUp: [8, 11], side: 0 }, pellets: 9, pelletRange: 75, adsFov: 0.85, adsSpreadMul: 0.9,
};
/** CS XM1014 (wpn_xm1014.cpp). */
export const AUTO12: GunDef = {
  kind: 'gun', class: 'shotgun', id: 'auto12', name: 'Auto-12', cs: 'XM1014',
  damage: 20, armorRatio: 2, rangeMod: 1, rpm: 240, magSize: 7, reloadTime: 4, shellReload: { start: 0.3, perShell: 0.55 }, range: 76,
  modes: ['semi'], drawTime: 0.6, maxSpeed: 240,
  accuracy: { type: 'fixed', init: 1 },
  spread: { air: [0.0725, 0], move: [0.0725, 0], moveSpeed: 99, stand: [0.0725, 0] },
  kick: { type: 'random', up: [3, 5], airUp: [7, 10], side: 0 }, pellets: 6, pelletRange: 76, adsFov: 0.85, adsSpreadMul: 0.9,
};

// ------------------------------------------------------------------ SMGs
/** CS MP5 Navy (wpn_mp5navy.cpp). Balance: armor ratio 1 → 1.55 (~6 body shots). */
export const BUZZ5: GunDef = {
  kind: 'gun', class: 'smg', id: 'buzz5', name: 'Buzz-5', cs: 'MP5 Navy',
  damage: 26, armorRatio: 1.55, rangeMod: 0.84, rpm: 800, magSize: 30, reloadTime: 2.63, range: 150,
  modes: ['auto', 'semi'], drawTime: 0.4, maxSpeed: 250,
  accuracy: { type: 'shots', init: 0, base: 0.45, div: 220.1, pow: 2, cap: 0.75, intDiv: false },
  spread: { air: [0, 0.2], move: [0, 0.04], moveSpeed: 99, stand: [0, 0.04] },
  kick: kick(K_MP5, ['air', 'move', 'duck', 'stand']), adsFov: 0.75, adsSpreadMul: 0.85,
};
/** CS P90 (wpn_p90.cpp). Balance: armor ratio 1.5 → 1.8 (~6 body shots). */
export const HORNET: GunDef = {
  kind: 'gun', class: 'smg', id: 'hornet', name: 'Hornet', cs: 'P90',
  damage: 21, armorRatio: 1.8, rangeMod: 0.885, rpm: 60 / 0.066, magSize: 50, reloadTime: 3.4, range: 150,
  modes: ['auto', 'semi'], drawTime: 0.4, maxSpeed: 245,
  accuracy: { type: 'shots', init: 0.2, base: 0.45, div: 175, pow: 2, cap: 1, intDiv: true },
  spread: { air: [0, 0.3], move: [0, 0.115], moveSpeed: 4.25, stand: [0, 0.045] },
  kick: kick(K_P90, ['air', 'move', 'duck', 'stand']), adsFov: 0.75, adsSpreadMul: 0.85,
};

// ------------------------------------------------------------------ pistols
/** CS P228 (wpn_p228.cpp). Default secondary. Balance: armor ratio 1.25 → 1.5. */
export const SERVICE: GunDef = {
  kind: 'gun', class: 'pistol', id: 'service', name: 'Service', cs: 'P228',
  damage: 32, armorRatio: 1.5, rangeMod: 0.8, rpm: 400, magSize: 13, reloadTime: 2.7, range: 100,
  modes: ['semi'], drawTime: 0.3, maxSpeed: 250,
  accuracy: { type: 'time', init: 0.9, recover: 0.325, rate: 0.3, min: 0.6, max: 0.9 },
  spread: { air: [0, 1.5], move: [0, 0.255], moveSpeed: 0.05, duck: [0, 0.075], stand: [0, 0.15] },
  kick: { type: 'punch', up: 2 }, adsFov: 0.8, adsSpreadMul: 0.85,
};
/** CS USP, unsilenced (wpn_usp.cpp). Balance: armor ratio 1 → 1.4. */
export const WHISPER: GunDef = {
  kind: 'gun', class: 'pistol', id: 'whisper', name: 'Whisper', cs: 'USP .45',
  damage: 34, armorRatio: 1.4, rangeMod: 0.79, rpm: 400, magSize: 12, reloadTime: 2.7, range: 100,
  modes: ['semi'], drawTime: 0.3, maxSpeed: 250,
  accuracy: { type: 'time', init: 0.92, recover: 0.3, rate: 0.275, min: 0.6, max: 0.92 },
  spread: { air: [0, 1.2], move: [0, 0.225], moveSpeed: 0.05, duck: [0, 0.08], stand: [0, 0.1] },
  kick: { type: 'punch', up: 2 }, adsFov: 0.8, adsSpreadMul: 0.85,
  // Owner rule: suppressed = less damage, better accuracy. 30 dmg (vs 34, CS), spread ~10–20% tighter than unsuppressed
  // (air 1.1, moving 0.2, duck 0.065, stand 0.08).
  suppressor: { damage: 30, rangeMod: 0.79, spread: { air: [0, 1.1], move: [0, 0.2], moveSpeed: 0.05, duck: [0, 0.065], stand: [0, 0.08] } },
  slots: { optic: PISTOL_OPTICS, barrel: SUPPRESSOR_SLOT, rail: PISTOL_RAIL },
};
/** CS Glock-18 (wpn_glock18.cpp), semi or 3-round burst. Balance: armor ratio 1.05 → 1.8. */
export const G18: GunDef = {
  kind: 'gun', class: 'pistol', id: 'g18', name: 'G-18', cs: 'Glock-18',
  damage: 25, armorRatio: 1.8, rangeMod: 0.75, rpm: 400, magSize: 20, reloadTime: 2.2, range: 100,
  modes: ['semi', 'burst'], burst: { count: 3, interval: 0.1, cycle: 0.5, spread: 0.05 }, drawTime: 0.3, maxSpeed: 250,
  accuracy: { type: 'time', init: 0.9, recover: 0.325, rate: 0.275, min: 0.6, max: 0.9 },
  spread: { air: [0, 1.0], move: [0, 0.165], moveSpeed: 0.05, duck: [0, 0.075], stand: [0, 0.1] },
  kick: { type: 'punch', up: 0 }, adsFov: 0.8, adsSpreadMul: 0.85,
};
/** CS Desert Eagle (wpn_deagle.cpp). */
export const HANDCANNON: GunDef = {
  kind: 'gun', class: 'pistol', id: 'handcannon', name: 'Hand Cannon', cs: 'Desert Eagle',
  damage: 54, armorRatio: 1.5, rangeMod: 0.81, rpm: 60 / 0.225, magSize: 7, reloadTime: 2.2, range: 100,
  modes: ['semi'], drawTime: 0.4, maxSpeed: 250,
  accuracy: { type: 'time', init: 0.9, recover: 0.4, rate: 0.35, min: 0.55, max: 0.9 },
  spread: { air: [0, 1.5], move: [0, 0.25], moveSpeed: 0.05, duck: [0, 0.115], stand: [0, 0.13] },
  kick: { type: 'punch', up: 2 }, adsFov: 0.8, adsSpreadMul: 0.85,
};
/**
 * Sixer — our revolver (no CS equivalent; owner spec 2026-12-12): slower than the Deagle and harder hitting,
 * one headshot kills (like the Scout), loads one round at a time and firing cancels the reload.
 */
export const SIXER: GunDef = {
  kind: 'gun', class: 'pistol', id: 'sixer', name: 'Sixer', cs: '— (revolver)',
  damage: 80, armorRatio: 1.5, rangeMod: 0.86, rpm: 60 / 0.65, magSize: 6, reloadTime: 3, shellReload: { start: 0.35, perShell: 0.45 }, range: 120,
  modes: ['semi'], drawTime: 0.45, maxSpeed: 240,
  accuracy: { type: 'time', init: 0.92, recover: 0.7, rate: 0.35, min: 0.5, max: 0.92 },
  spread: { air: [0, 1.6], move: [0, 0.3], moveSpeed: 0.05, duck: [0, 0.09], stand: [0, 0.11] },
  kick: { type: 'punch', up: 4 }, oneHit: 'head', adsFov: 0.78, adsSpreadMul: 0.85,
};

/**
 * Twins: a pistol in each hand (owner, 2026-12-16; CS 1.6's dual pistols, wpn_elite.cpp: 36 damage, range modifier
 * 0.75, 30 rounds, time-based accuracy 0.88 → 0.55, spread air 1.3 / moving 0.175 / duck 0.08 / stand 0.1, punch 2).
 * Owner's calls: hold to fire (they alternate), right-click fires both at once (no aiming: the higher rate is paid for
 * in accuracy), a ~3.5 s reload (CS 4.5), and "not too strong in TDM": damage 36 → 30, armor ratio 1.3 (the single
 * pistols' 1.5), about 500 a minute, a slightly slower walk (245), and accuracy that falls apart within six rounds of
 * holding the trigger. Rail: a flashlight on the right gun (DUAL_RAIL); no suppressor.
 */
export const TWINS: GunDef = {
  kind: 'gun', class: 'pistol', id: 'twins', name: 'Twins', cs: 'Dual Elites',
  damage: 30, armorRatio: 1.3, rangeMod: 0.75, rpm: 500, magSize: 30, reloadTime: 3.5, range: 100,
  modes: ['auto'], drawTime: 0.5, maxSpeed: 245,
  accuracy: { type: 'time', init: 0.88, recover: 0.325, rate: 0.275, min: 0.55, max: 0.88 },
  spread: { air: [0, 1.3], move: [0, 0.175], moveSpeed: 0.05, duck: [0, 0.08], stand: [0, 0.1] },
  kick: { type: 'punch', up: 1.5 }, adsFov: 1, adsSpreadMul: 1,
  dual: { volleyCycle: 0.32 },
};

// ------------------------------------------------------------------ melee
/**
 * CS knife (wpn_knife.cpp): backstab ×3. Balance: slash 15 → 40 (owner: 3 slashes).
 * Reach (owner, 2026-12-13: "I need to be inside the enemy"): measured from the eye, so CS's 48 / 32 units
 * (1.2 / 0.8 m) only reached ~0.9 / 0.5 m past the front of a body; now 1.9 / 1.5 m with a 0.35 m hit volume.
 */
export const KARAMBIT: MeleeDef = {
  kind: 'melee', id: 'karambit', name: 'Karambit', cs: 'Knife',
  slash: { damage: 40, interval: 0.4, range: 1.9 },
  stab: { damage: 65, interval: 1.1, range: 1.5 },
  hitPad: 0.35,
  backstabMul: 3, armorRatio: 1.7, drawTime: 0.3, maxSpeed: 250,
};

// ------------------------------------------------------------------ attachments for the rest of the cast
/*
 * Owner, 2026-12-12 (rifles + Whisper are set on their defs above). Suppressors: about −12% damage, nothing else.
 *   Snipers   rail only (scopes built in; no suppressors: the AWP's crack is the price of its one-hit kill, and it
 *             keeps the Scout's one-headshot rule simple)
 *   Shotguns  1× sights + flashlights (no lasers, see LIGHT_SLOT)
 *   SMGs      optics + suppressor + rail; Buzz-5 also grips (the Hornet has a built-in one)
 *   Pistols   Micro Dot + rail under the barrel (lasers + the Compact Light only); suppressor on the Service and G-18 (not the Deagle or the revolver)
 */
LONGBOW.slots = { rail: RAIL_SLOT };
SPARROW.slots = { rail: RAIL_SLOT };
BREACHER.slots = { optic: SHOTGUN_OPTICS, rail: LIGHT_SLOT };
AUTO12.slots = { optic: SHOTGUN_OPTICS, rail: LIGHT_SLOT };
BUZZ5.suppressor = { damage: 23 };
BUZZ5.slots = { optic: RIFLE_OPTICS, barrel: SUPPRESSOR_SLOT, underbarrel: GRIP_SLOT, rail: RAIL_SLOT };
HORNET.suppressor = { damage: 18 };
HORNET.slots = { optic: RIFLE_OPTICS, barrel: SUPPRESSOR_SLOT, rail: RAIL_SLOT };
SERVICE.suppressor = { damage: 28 };
SERVICE.slots = { optic: PISTOL_OPTICS, barrel: SUPPRESSOR_SLOT, rail: PISTOL_RAIL };
G18.suppressor = { damage: 22 };
G18.slots = { optic: PISTOL_OPTICS, barrel: SUPPRESSOR_SLOT, rail: PISTOL_RAIL };
HANDCANNON.slots = { optic: PISTOL_OPTICS, rail: PISTOL_RAIL };
SIXER.slots = { optic: PISTOL_OPTICS, rail: PISTOL_RAIL };
// (Owner, 2026-12-16: no suppressor on the Twins.)
TWINS.slots = { rail: DUAL_RAIL };

// ------------------------------------------------------------------ suppressed variants
const suppressedCache = new WeakMap<GunDef, GunDef>();

/**
 * The gun as fired with its suppressor on: same object for everything else (prototype), with damage,
 * range modifier and spread read live from `def.suppressor` (so F4 tuning of either applies at once).
 */
export function effectiveGun(def: GunDef, suppressed: boolean): GunDef {
  if (!suppressed || !def.suppressor) return def;
  let g = suppressedCache.get(def);
  if (!g) {
    g = Object.create(def) as GunDef;
    Object.defineProperties(g, {
      damage: { get: () => def.suppressor!.damage, enumerable: true },
      rangeMod: { get: () => def.suppressor!.rangeMod ?? def.rangeMod, enumerable: true },
      spread: { get: () => def.suppressor!.spread ?? def.spread, enumerable: true },
    });
    suppressedCache.set(def, g);
  }
  return g;
}

// ------------------------------------------------------------------ loadouts
export const PRIMARIES: GunDef[] = [KV47, R4, BX, LONGBOW, SPARROW, BREACHER, AUTO12, BUZZ5, HORNET];
export const SECONDARIES: GunDef[] = [SERVICE, WHISPER, G18, HANDCANNON, SIXER, TWINS];
export const ALL_WEAPONS: WeaponDef[] = [...PRIMARIES, ...SECONDARIES, KARAMBIT];
/** Every weapon and grenade by id. */
export const WEAPONS: Record<string, WeaponDef> = Object.fromEntries([...ALL_WEAPONS, ...GRENADES].map((w) => [w.id, w]));

/** A player's loadout ids: [primary, secondary] (melee is always the Karambit). */
export type LoadoutIds = [string, string];
export const DEFAULT_LOADOUT: LoadoutIds = ['kv47', 'service'];

export function isValidLoadout(ids: unknown): ids is LoadoutIds {
  return (
    Array.isArray(ids) &&
    ids.length === 2 &&
    PRIMARIES.some((g) => g.id === ids[0]) &&
    SECONDARIES.some((g) => g.id === ids[1])
  );
}

/** Slot 0 = primary, 1 = secondary, 2 = melee, 3 / 4 / 5 = grenades (keys 1–6). */
export function makeLoadout(ids: LoadoutIds, nades: GrenadeIds = DEFAULT_GRENADES): WeaponDef[] {
  return [WEAPONS[ids[0]] ?? KV47, WEAPONS[ids[1]] ?? SERVICE, KARAMBIT, GRENADE_BY_ID[nades[0]] ?? FRAG, GRENADE_BY_ID[nades[1]] ?? FRAG, GRENADE_BY_ID[nades[2]] ?? FRAG];
}

/** Default loadout (kept for code that just needs "a" loadout). */
export const LOADOUT: WeaponDef[] = makeLoadout(DEFAULT_LOADOUT);
export const SLOT = { primary: 0, secondary: 1, melee: 2, grenadeA: 3, grenadeB: 4, grenadeC: 5 } as const;
/** Loadout slots (keys 1–6). */
export const SLOT_COUNT = 6;

/** Movement multiplier for the weapon in hand (CS: speed comes from the weapon; 250 u/s = ×1). Scoped snipers are slower. */
export const speedMulOf = (def: WeaponDef | undefined, ads = 0) => {
  if (!def) return 1;
  const speed = def.kind === 'gun' && def.zoomSpeed && ads > 0.5 ? def.zoomSpeed : def.maxSpeed;
  return speed / 250;
};
