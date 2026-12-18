/** Surface texture styles. Each maps to one merged draw call on the client. */
export type Surface =
  | 'tile' | 'brick' | 'concrete' | 'crate' | 'metal' | 'grass'
  // Added for the toon look (the pixel look draws them with the nearest of the six above):
  | 'sand' | 'plaster' | 'stone' | 'wood' | 'flat'
  // Added for Mudline (trenches):
  | 'mud' | 'sandbag';

export interface Block {
  /** Centre position (m). */
  p: [number, number, number];
  /** Full size (m). */
  s: [number, number, number];
  /** Optional Euler rotation in degrees (XYZ order) — use for ramps. */
  r?: [number, number, number];
  surface: Surface;
  /** Hex tint, e.g. 0xd8c9a3. */
  color: number;
  /** Purely visual (no collider). */
  noCollide?: boolean;
  /** Collider only (not drawn): the shape under a model prop. */
  hidden?: boolean;
  /** A barbed-wire collider (hidden; the map's `wires` draw it). Zombies lets bullets through it (throughMapWire). */
  wire?: boolean;
  /**
   * Faces that can never be seen (bit `1 << f`, faces in LM_FACES order: +X −X +Y −Y +Z −Z). They are not drawn and
   * get one lightmap texel. When set, it replaces the default guess (undersides at or below the ground are hidden).
   */
  buried?: number;
}

/** A decorative model. Visual only: give it a `hidden` block if it should block players and bullets. */
export interface PropDef {
  /** Path under /models/props/ without the extension, e.g. 'pirate/barrel'. */
  model: string;
  /** Position of the model's base (m). */
  p: [number, number, number];
  /** Degrees around +Y. */
  yaw?: number;
  scale?: number;
}

export interface SpawnPoint {
  p: [number, number, number];
  /** Degrees. 0 = facing -Z. */
  yaw: number;
  /** Team id (see TEAMS) this spawn belongs to. Omitted = anyone. */
  team?: number;
}

export interface TargetDef {
  p: [number, number, number];
  yaw: number;
  /** Optional strafe path: moves along local X by ±range metres. */
  strafe?: { range: number; speed: number };
}

export type TimeOfDay = 'day' | 'night';
export type Weather = 'clear' | 'rain';

/**
 * A thunderstorm a map can be played in (its own card in the map picker). Rain around the player, kept off
 * anything under a roof; lightning that lights the open sky side of everything for a moment (docs/design/WEATHER.md).
 */
export interface StormDef {
  /** Seconds between lightning strikes (random in this range). */
  every: [number, number];
  /** How bright a flash makes fully open ground (same scale as the baked light). */
  flash: number;
  /** Colour of the flash. */
  color: number;
  /** Rain streaks drawn around the player. */
  drops: number;
  /** Fog while it rains. */
  fog: { near: number; far: number };
}

/** A lamp: a fixed light that is baked into the lightmap. Only lit in times of day that say so. */
export interface LightDef {
  p: [number, number, number];
  color: number;
  /** Brightness 1 m away (same scale as the sun's light on a surface). */
  intensity: number;
  /** Metres at which it has faded to nothing. */
  range: number;
  /**
   * Baked only: no glowing halo drawn at it and no live light for players and guns (Zombies' faint glows behind its
   * objects, owner 2026-12-18).
   */
  bakedOnly?: boolean;
}

/** The parts of a map that change with the time of day. */
export interface MapMood {
  sky: { top: number; horizon: number; bottom: number };
  fog: { color: number; near: number; far: number };
  /** The sun, or the moon at night. */
  sun: { dir: [number, number, number]; color: number; intensity: number };
  ambient: { sky: number; ground: number; intensity: number };
}

/** Barbed wire along a straight line on the ground (drawn by the client; the map adds its collider as a hidden block). */
export interface WireDef {
  a: [number, number];
  b: [number, number];
  /** Height of the posts (m). */
  h: number;
  /** Boundary fence: taller posts, more strands. Otherwise a low entanglement with a coil. */
  fence?: boolean;
}

/** Scenery forest around the outside of the map: bare trunks fading into the fog. Not collidable, not baked. */
export interface ForestDef {
  /** Gap between the map edge and the first trees (m). */
  margin: number;
  /** How far out the trees go (m). Past the fog's far distance they cost draws but show nothing. */
  depth: number;
  /** Average distance between trees (m). */
  spacing: number;
  height: [number, number];
  color: number;
  /** Colour of the ground the forest stands on. */
  ground: number;
}

export interface MapDef {
  name: string;
  size: [number, number];
  sky: { top: number; horizon: number; bottom: number };
  fog: { color: number; near: number; far: number };
  sun: { dir: [number, number, number]; color: number; intensity: number };
  ambient: { sky: number; ground: number; intensity: number };
  /** 'pixel' (default) = textured Krunker blocks. 'toon' = flat colours with banded shading, to sit with model props. */
  look?: 'pixel' | 'toon';
  /**
   * Baked lighting (see lightmap.ts + scripts/bake-lightmap.ts). `file` = name under /maps/, `density` = texels per metre.
   * The map is then drawn unlit × lightmap and the realtime sun shadow is switched off.
   */
  lightmap?: { file: string; density: number };
  /** Lamps. Off by day; a time of day turns them on with `lampsOn` (see `night`). */
  lights?: LightDef[];
  /**
   * Night version of this map: its own sky, moon, ambient and baked lightmap, with the lamps lit.
   * Same blocks and props as the day map, so collision and layout are identical. Resolve with `mapAt()`.
   */
  night?: MapMood & { lightmapFile: string };
  /**
   * Set by `mapAt()`: which time of day this resolved definition is, and whether its lamps are lit.
   * A map that is ALWAYS dark (Mudline) sets `time: 'night', lampsOn: true` on itself and has no `night`.
   */
  time?: TimeOfDay;
  lampsOn?: boolean;
  /** Multiplies every prop's colours (Kenney's palette is bright; a muddy map darkens and greys it). */
  propTint?: number;
  /** The map can also be played in a thunderstorm (resolve with `mapAt(def, time, 'rain')`). */
  storm?: StormDef;
  /** Set by `mapAt()`: the weather of this resolved definition. */
  weather?: Weather;
  /** Night sky without moon or stars. */
  overcast?: boolean;
  wires?: WireDef[];
  forest?: ForestDef;
  blocks: Block[];
  props?: PropDef[];
  spawns: SpawnPoint[];
  targets: TargetDef[];
}
