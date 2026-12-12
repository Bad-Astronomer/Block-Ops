/**
 * Weapon definitions shared by client (prediction, feel) and server (authority).
 * Numbers follow docs/design/WEAPONS.md and are meant to be tuned live with the F4 panel.
 */

export type FireMode = 'auto' | 'semi';

export interface GunDef {
  kind: 'gun';
  id: string;
  name: string;
  damage: number;
  headMul: number;
  rpm: number;
  magSize: number;
  reloadTime: number;
  range: number;
  modes: FireMode[];
  drawTime: number;
  /** Spread cone half-angles in radians. */
  spread: { base: number; move: number; air: number; adsMul: number; crouchMul: number; perShot: number; maxBloom: number; bloomDecay: number };
  /**
   * Learnable spray pattern: per-shot view kick [pitch, yaw] in radians (pitch up = +, yaw left = +).
   * Shots past the end repeat the last 8 entries. `jitter` = random fraction added per step (seeded).
   */
  recoil: { pattern: [number, number][]; scale: number; jitter: number; recover: number; adsMul: number };
  adsFov: number;
}

export interface MeleeDef {
  kind: 'melee';
  id: string;
  name: string;
  slash: { damage: number; interval: number; range: number };
  stab: { damage: number; interval: number; range: number };
  /** A stab from behind always kills. */
  backstabKills: boolean;
  drawTime: number;
}

export type WeaponDef = GunDef | MeleeDef;

/** AK-style spray: steep climb for ~10 shots, then a right-then-left sway, then small wobble. */
const AK_PATTERN: [number, number][] = [
  [0.0075, 0], [0.0095, 0.0005], [0.0115, -0.0005], [0.0125, 0.001], [0.012, 0.0015],
  [0.0115, 0.002], [0.0105, 0.0015], [0.0095, 0.001], [0.0085, -0.0005], [0.0065, -0.002],
  [0.004, -0.006], [0.0035, -0.007], [0.003, -0.0075], [0.003, -0.007], [0.0025, -0.006],
  [0.0025, 0.007], [0.002, 0.008], [0.002, 0.0085], [0.002, 0.008], [0.0015, 0.007],
  [0.0015, -0.005], [0.0015, -0.006], [0.001, -0.005], [0.001, 0.005], [0.001, 0.006],
  [0.001, 0.005], [0.001, -0.004], [0.001, -0.005], [0.001, 0.004], [0.001, 0.004],
];

export const KV47: GunDef = {
  kind: 'gun',
  id: 'kv47',
  name: 'KV-47',
  damage: 31,
  headMul: 2.5,
  rpm: 600,
  magSize: 30,
  reloadTime: 1.8,
  range: 250,
  modes: ['auto', 'semi'],
  drawTime: 0.45,
  spread: { base: 0.004, move: 0.028, air: 0.07, adsMul: 0.25, crouchMul: 0.7, perShot: 0.003, maxBloom: 0.025, bloomDecay: 0.09 },
  recoil: { pattern: AK_PATTERN, scale: 0.85, jitter: 0.12, recover: 0.25, adsMul: 0.7 },
  adsFov: 0.72,
};

/** Small kick per shot, mostly up; semi-auto pistols reset between taps. */
const PISTOL_PATTERN: [number, number][] = [
  [0.014, 0], [0.016, 0.0015], [0.016, -0.0015], [0.015, 0.002], [0.015, -0.002], [0.014, 0.0015],
];

/** Default secondary: a plain semi-auto service pistol (4 body / 2 head shots). Tune with F4 later. */
export const SERVICE: GunDef = {
  kind: 'gun',
  id: 'service',
  name: 'Service',
  damage: 28,
  headMul: 2.5,
  rpm: 400,
  magSize: 12,
  reloadTime: 1.4,
  range: 150,
  modes: ['semi'],
  drawTime: 0.3,
  spread: { base: 0.005, move: 0.02, air: 0.05, adsMul: 0.35, crouchMul: 0.75, perShot: 0.01, maxBloom: 0.03, bloomDecay: 0.12 },
  recoil: { pattern: PISTOL_PATTERN, scale: 1, jitter: 0.15, recover: 0.35, adsMul: 0.7 },
  adsFov: 0.8,
};

export const KARAMBIT: MeleeDef = {
  kind: 'melee',
  id: 'karambit',
  name: 'Karambit',
  slash: { damage: 40, interval: 0.4, range: 1.9 },
  stab: { damage: 70, interval: 1.0, range: 1.7 },
  backstabKills: true,
  drawTime: 0.3,
};

/** M3 loadout: slot 0 = primary, 1 = secondary, 2 = melee (keys 1 / 2 / 3). Real loadouts arrive in M4. */
export const LOADOUT: WeaponDef[] = [KV47, SERVICE, KARAMBIT];
export const SLOT = { primary: 0, secondary: 1, melee: 2 } as const;
