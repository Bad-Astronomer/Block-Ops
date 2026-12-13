/**
 * Grenades (owner decisions 2026-12-13, docs/design/WEAPONS.md → Grenades): slots 4 and 5 hold two different types
 * picked in the loadout, one of each per life. Press = pull the pin (short wind-up), hold = cook (frag / flash; the
 * fuse runs and an overcooked grenade goes off in your hand), release = throw. Once thrown the server owns it: flight,
 * bounces, fuse and the explosion (shared simulation in physics/Grenades.ts).
 */
export type GrenadeType = 'frag' | 'flash' | 'smoke' | 'molotov';

export interface GrenadeDef {
  kind: 'grenade';
  id: GrenadeType;
  name: string;
  /** Fuse in seconds from the pin pull (cookable types) or from the throw. */
  fuse: number;
  /** The fuse starts at the pin pull (frag, flash): holding cooks it, past the fuse it goes off in your hand. */
  cook: boolean;
  /** Seconds between pressing and the earliest possible release (the wind-up). */
  windup: number;
  /** Throw speed (m/s) along the aim, tipped up by `loft` radians. */
  throwSpeed: number;
  loft: number;
  drawTime: number;
  maxSpeed: number;
  /**
   * Frag (owner 2026-12-13: one landing on you should kill): within `killRadius` (m) it kills whatever the room's
   * health is; from there the damage falls linearly to 0 at `radius`, as a share of the room's health. Walls block it.
   */
  killRadius?: number;
  radius?: number;
  /**
   * Smoke / molotov: what it leaves behind (physics/Grenades.ts AreaSim). Smoke = a cloud (radius m, height m) that
   * blocks vision; fire = a patch on the floor (radius m) doing `dps` to its thrower and enemies standing in it.
   */
  area?: { kind: 'smoke' | 'fire'; radius: number; height: number; duration: number; dps?: number };
}

export const FRAG: GrenadeDef = { kind: 'grenade', id: 'frag', name: 'Frag', fuse: 2.5, cook: true, windup: 0.25, throwSpeed: 15, loft: 0.15, drawTime: 0.5, maxSpeed: 245, killRadius: 2, radius: 6 };
export const FLASH: GrenadeDef = { kind: 'grenade', id: 'flash', name: 'Flashbang', fuse: 1.5, cook: true, windup: 0.25, throwSpeed: 15, loft: 0.15, drawTime: 0.5, maxSpeed: 245 };
export const SMOKE: GrenadeDef = { kind: 'grenade', id: 'smoke', name: 'Smoke', fuse: 2, cook: false, windup: 0.25, throwSpeed: 15, loft: 0.15, drawTime: 0.5, maxSpeed: 245, area: { kind: 'smoke', radius: 3.6, height: 2.6, duration: 12 } };
export const MOLOTOV: GrenadeDef = { kind: 'grenade', id: 'molotov', name: 'Molotov', fuse: 2, cook: false, windup: 0.25, throwSpeed: 14, loft: 0.15, drawTime: 0.5, maxSpeed: 245, area: { kind: 'fire', radius: 3.5, height: 1.2, duration: 7, dps: 40 } };

/** Every grenade type, in loadout order. Index = network type id. */
export const GRENADES: GrenadeDef[] = [FRAG, FLASH, SMOKE, MOLOTOV];
export const GRENADE_BY_ID: Record<string, GrenadeDef> = Object.fromEntries(GRENADES.map((g) => [g.id, g]));
/** Types that are built so far (the rest can be picked but stay empty until they land). */
export const GRENADES_READY: GrenadeType[] = ['frag', 'flash', 'smoke', 'molotov'];

/**
 * Flashbang blindness (owner 2026-12-13; server-decided, enemies + the thrower): up to `maxBlind` s looking straight at
 * it within `fullRange` m, less the further you look away (behind you: a short flicker) and the further it is (none past
 * `range`). Walls and smoke block it. The white-out holds, then fades over its last `fade` s.
 */
export const FLASH_BLIND = { maxBlind: 3.2, fullRange: 8, range: 40, minBlind: 0.25, fade: 1.4, behind: 0.12 };

/** A player's two grenade picks (slots 4 and 5): two different types. */
export type GrenadeIds = [GrenadeType, GrenadeType];
export const DEFAULT_GRENADES: GrenadeIds = ['frag', 'smoke'];

export function isValidGrenades(ids: unknown): ids is GrenadeIds {
  return Array.isArray(ids) && ids.length === 2 && ids[0] !== ids[1] && ids.every((id) => typeof id === 'string' && id in GRENADE_BY_ID);
}

/** Grenade physics (shared client / server, physics/Grenades.ts). */
export const GRENADE_PHYS = {
  radius: 0.07,
  gravity: 14,
  /** Bounce: normal speed kept, and tangential speed kept per bounce. */
  restitution: 0.42,
  friction: 0.72,
  /** Below this speed on a floor it comes to rest. */
  restSpeed: 0.7,
  /** Air drag per second (fraction of speed lost). */
  drag: 0.05,
  /** The player's own velocity added to the throw. */
  inherit: 0.6,
};
