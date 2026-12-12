/** Surface texture styles. Each maps to one merged draw call on the client. */
export type Surface = 'tile' | 'brick' | 'concrete' | 'crate' | 'metal' | 'grass';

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
  blocks: Block[];
  spawns: SpawnPoint[];
  targets: TargetDef[];
}
