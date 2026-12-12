/** Surface texture styles. Each maps to one merged draw call on the client. */
export type Surface =
  | 'tile' | 'brick' | 'concrete' | 'crate' | 'metal' | 'grass'
  // Added for the toon look (the pixel look draws them with the nearest of the six above):
  | 'sand' | 'plaster' | 'stone' | 'wood' | 'flat';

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
  blocks: Block[];
  props?: PropDef[];
  spawns: SpawnPoint[];
  targets: TargetDef[];
}
