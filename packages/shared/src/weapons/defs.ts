/**
 * Weapon definitions shared by client (prediction, feel) and server (authority).
 *
 * Owner decision (2026-12-12): **feel like Counter-Strike 1.6 / Condition Zero.** Numbers are taken
 * from the CS 1.6 game code (ReGameDLL_CS reverse-engineered source; see docs/design/CS16_REFERENCE.md):
 * damage, armor ratio, range modifier, cycle time, magazine, reload, max speed, the spread formulas,
 * the shots-fired / time-based accuracy and the KickBack recoil parameters. Tunable live with F4 (dev).
 *
 * **Balance pass (owner, 2026-12-12):** blocky heads are big and easy to hit, so headshots are 2.5× (not CS's 4×) except
 * the ground rules: AWP kills in one hit anywhere, Scout kills with one headshot. Weak-vs-armor guns (pistols, SMGs) get a
 * higher armor ratio so they need ~5–7 body shots. Per-gun overrides live in `zones` / `armorRatio`.
 *
 * Units: CS uses inches-ish "units"; we map 1 unit = 0.025 m (72-unit player = 1.8 m), so
 * 500 units (range-modifier step) = 12.5 m, 140 u/s = 3.5 m/s, 250 u/s = 6.25 m/s.
 */

export type FireMode = 'auto' | 'semi';

/** Spread term `a + b·f`, f = accuracy (shot-count weapons) or 1 − accuracy (pistols). CS vecSpread units (tangent per axis). */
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
  /** CS 1.6 does the division in integers for most rifles (first ~5 bullets stay accurate, then it jumps). */
  intDiv: boolean;
}
/** Time-based accuracy (pistols): acc -= (recover − time since last shot) · rate, clamped [min, max]. */
export interface TimeAccuracy {
  type: 'time';
  init: number;
  recover: number;
  rate: number;
  min: number;
  max: number;
}

export interface GunDef {
  kind: 'gun';
  id: string;
  name: string;
  /** CS base damage per bullet. */
  damage: number;
  /** CS weapon armor ratio: vs kevlar/helmet, health damage = damage × 0.5 × ratio (capped at 1). 1 when CS has no entry. */
  armorRatio: number;
  /** Damage × rangeMod^(distance / 12.5 m). */
  rangeMod: number;
  /** 60 / CS cycle time. */
  rpm: number;
  magSize: number;
  reloadTime: number;
  /** Max bullet distance (m). */
  range: number;
  modes: FireMode[];
  drawTime: number;
  /** CS max speed (units/s; 250 = knife/pistol) → movement multiplier maxSpeed / 250. */
  maxSpeed: number;
  accuracy: ShotsAccuracy | TimeAccuracy;
  /** CS spread branches, checked in the order air → moving (speed > moveSpeed m/s) → duck → stand. */
  spread: { air: SpreadTerm; move: SpreadTerm; moveSpeed: number; duck?: SpreadTerm; stand: SpreadTerm };
  /** View kick: CS KickBack per movement state (checked in `order`), or a fixed upward punch (pistols). */
  kick: { type: 'kickback'; order: MoveCond[]; move: Kick; air: Kick; duck: Kick; stand: Kick } | { type: 'punch'; up: number };
  /** Our addition (CS has no ADS): FOV multiplier while aiming and a spread multiplier. */
  adsFov: number;
  adsSpreadMul: number;
  /** Per-gun hit-zone multipliers overriding COMBAT (e.g. Scout head ×4, AWP legs ×1 so it kills anywhere). */
  zones?: Partial<Record<'head' | 'chest' | 'stomach' | 'legs', number>>;
}

export interface MeleeDef {
  kind: 'melee';
  id: string;
  name: string;
  slash: { damage: number; interval: number; range: number };
  stab: { damage: number; interval: number; range: number };
  /** Stab from behind (facing dot > 0.8) multiplies damage (CS: ×3). */
  backstabMul: number;
  armorRatio: number;
  drawTime: number;
  maxSpeed: number;
}

export type WeaponDef = GunDef | MeleeDef;

/** CS AK-47 (wpn_ak47.cpp). */
export const KV47: GunDef = {
  kind: 'gun',
  id: 'kv47',
  name: 'KV-47',
  damage: 36,
  armorRatio: 1.55,
  rangeMod: 0.98,
  rpm: 60 / 0.0955,
  magSize: 30,
  reloadTime: 2.45,
  range: 200,
  modes: ['auto', 'semi'],
  drawTime: 0.45,
  maxSpeed: 221,
  accuracy: { type: 'shots', init: 0.2, base: 0.35, div: 200, pow: 3, cap: 1.25, intDiv: true },
  spread: { air: [0.04, 0.4], move: [0.04, 0.07], moveSpeed: 3.5, stand: [0, 0.0275] },
  kick: {
    type: 'kickback',
    order: ['move', 'air', 'duck', 'stand'],
    move: [1.5, 0.45, 0.225, 0.05, 6.5, 2.5, 7],
    air: [2.0, 1.0, 0.5, 0.35, 9.0, 6.0, 5],
    duck: [0.9, 0.35, 0.15, 0.025, 5.5, 1.5, 9],
    stand: [1.0, 0.375, 0.175, 0.0375, 5.75, 1.75, 8],
  },
  adsFov: 0.72,
  adsSpreadMul: 0.85,
};

/** CS P228 (wpn_p228.cpp). Default secondary. Balance: armor ratio 1.25 → 1.5 (≈5–6 body shots instead of 7). */
export const SERVICE: GunDef = {
  kind: 'gun',
  id: 'service',
  name: 'Service',
  damage: 32,
  armorRatio: 1.5,
  rangeMod: 0.8,
  rpm: 400,
  magSize: 13,
  reloadTime: 2.7,
  range: 100,
  modes: ['semi'],
  drawTime: 0.3,
  maxSpeed: 250,
  accuracy: { type: 'time', init: 0.9, recover: 0.325, rate: 0.3, min: 0.6, max: 0.9 },
  spread: { air: [0, 1.5], move: [0, 0.255], moveSpeed: 0.05, duck: [0, 0.075], stand: [0, 0.15] },
  kick: { type: 'punch', up: 2 },
  adsFov: 0.8,
  adsSpreadMul: 0.85,
};

/** CS knife (wpn_knife.cpp): 48-unit swing, 32-unit stab, backstab ×3. Balance: slash 15 → 40 (owner: 3 slashes). */
export const KARAMBIT: MeleeDef = {
  kind: 'melee',
  id: 'karambit',
  name: 'Karambit',
  slash: { damage: 40, interval: 0.4, range: 1.2 },
  stab: { damage: 65, interval: 1.1, range: 0.8 },
  backstabMul: 3,
  armorRatio: 1.7,
  drawTime: 0.3,
  maxSpeed: 250,
};

/** M3 loadout: slot 0 = primary, 1 = secondary, 2 = melee (keys 1 / 2 / 3). Real loadouts arrive in M4. */
export const LOADOUT: WeaponDef[] = [KV47, SERVICE, KARAMBIT];
export const SLOT = { primary: 0, secondary: 1, melee: 2 } as const;

/** Movement multiplier for the weapon in hand (CS: speed comes from the weapon; 250 u/s = ×1). */
export const speedMulOf = (def: WeaponDef | undefined) => (def ? def.maxSpeed / 250 : 1);
