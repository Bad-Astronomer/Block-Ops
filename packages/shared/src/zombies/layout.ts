import type { LoadoutIds } from '../weapons/defs.ts';
import type { MoveInput } from '../movement.ts';
import type { WeaponInput } from '../weapons/WeaponState.ts';

/**
 * Zombies on Mudline: the interactive layout (ZOMBIES.md → The map; TRD-006 §4.2) shared by the server (rules,
 * colliders) and the client (visuals, prompts, prediction). Positions are metres, the south half (players start in
 * the south spawn trench, the "Home Trench", y = −2).
 *
 * Z1 covers the Home Trench and the three communication trenches: one timber gate in each, and five wall-buys.
 */

export interface GateDef {
  id: string;
  name: string;
  cost: number;
  /** The gate's box: [x0, y0, z0, x1, y1, z1] (fills the trench: floor to ground, wall to wall). */
  box: [number, number, number, number, number, number];
  /** Where you stand to open it (the Home Trench side). */
  use: [number, number, number];
}

export interface WallBuyDef {
  weapon: string;
  /** Price of the gun; ammo for it costs half. */
  cost: number;
  /** The board's centre on the trench wall, and the way it faces (into the trench). */
  p: [number, number, number];
  yaw: number;
}

export interface ZombiesLayout {
  gates: GateDef[];
  wallBuys: WallBuyDef[];
}

/** Comm trenches: west edges at x = −14, −1, 12 (2 m wide), from the Home Trench (z 36) north to the front line. */
const gate = (id: string, name: string, x0: number): GateDef => ({
  id,
  name,
  cost: 750,
  box: [x0, -2, 35.35, x0 + 2, 0, 35.65],
  use: [x0 + 1, -2, 36.4],
});

export const MUDLINE_ZOMBIES: ZombiesLayout = {
  gates: [gate('west', 'west trench', -14), gate('mid', 'middle trench', -1), gate('east', 'east trench', 12)],
  wallBuys: [
    // Home Trench, on the back wall between the dugouts.
    { weapon: 'service', cost: 500, p: [-7, -0.9, 40.98], yaw: 0 },
    { weapon: 'buzz5', cost: 1000, p: [7, -0.9, 40.98], yaw: 0 },
    // One in each comm trench, on its east wall under the roof.
    { weapon: 'breacher', cost: 1000, p: [-12.02, -0.9, 31.5], yaw: Math.PI / 2 },
    { weapon: 'kv47', cost: 1200, p: [0.98, -0.9, 31.5], yaw: Math.PI / 2 },
    { weapon: 'sparrow', cost: 1100, p: [13.98, -0.9, 31.5], yaw: Math.PI / 2 },
  ],
};

/** Everyone starts with the knife in slot 1 (until they buy a gun) and a Service pistol in slot 2. */
export const ZOMBIES_START_LOADOUT: LoadoutIds = ['karambit', 'service'];
/** Spare magazines a gun comes with in Zombies (pistols fewer). */
export const ZOMBIES_SPARE_MAGS = { pistol: 3, other: 4 } as const;

/** Going down (ZOMBIES.md → the loop): crawl at this share of normal speed, pistol only, 30 s to be picked up. */
export const DOWNED = { speedMul: 0.35, slot: 1, bleedOut: 30, reviveTime: 3, selfRevive: 4 } as const;
/** How close (m) you need to be to use something or revive someone. */
export const USE_RANGE = 1.8;

/** The same input changes on client (prediction) and server while you're down. */
export function applyDowned(move: MoveInput, weapon: WeaponInput) {
  move.crouch = true;
  move.sprint = false;
  move.jump = false;
  move.speedMul = (move.speedMul ?? 1) * DOWNED.speedMul;
  weapon.slot = DOWNED.slot;
}
