import type { ReticleShape } from '../render/Reticles.ts';
/**
 * Visual weapon catalog: which model, how long it is in-game, which class (for viewmodel pose),
 * and whether it has a magnified scope (overlay, ADR-0005). Ids match the shared weapon defs
 * (packages/shared/src/weapons/defs.ts); stats live there. Some models here aren't in any loadout.
 */
export type WeaponKind = 'rifle' | 'sniper' | 'shotgun' | 'smg' | 'pistol' | 'knife' | 'grenade';

export interface WeaponVisual {
  id: string;
  name: string;
  file: string;
  /** In-game length in metres. */
  length: number;
  kind: WeaponKind;
  /** Magnified scope: FOV multiplier while aiming (overlay, viewmodel hidden). */
  scope?: { zoom: number };
  /** Per-weapon nudges (metres, viewmodel space; −z = further from the eye) on top of the class pose. */
  pose?: { hip?: [number, number, number]; ads?: [number, number, number] };
  /**
   * Screw-on suppressor model, length in metres. Owner 2026-12-13: Quaternius' expanded pack (scripts/convert-ugp.mjs,
   * 25% chubbier) — Silencer 2 on pistols, Silencer 3 on everything else, at true scale for each gun (the pack shares
   * our guns' units: length = silencer's native length × gun length / gun's native length).
   */
  suppressor?: { file: string; length: number };
  /** Attachment mount points (model space at `length`): optic = top of the receiver rail. */
  /** Attachment points in gun space (metres): optic = bottom of the sight on the rail; underbarrel = top of the grip. */
  mounts?: {
    optic?: [number, number, number];
    underbarrel?: [number, number, number];
    /**
     * Laser / flashlight: clamp point, which side of the gun, a size factor (pistols get smaller ones) and how far
     * each sinks into the gun toward the bore (metres). Owner: lasers deep (close to the barrel = less divergence);
     * flashlights only slightly, so they visibly overlap the gun and read as one model.
     */
    rail?: { at: [number, number, number]; side: 'right' | 'under'; scale?: number; laserInset?: number; lightInset?: number };
  };
  /**
   * Attachment colour set: models from attachments/<attTheme>/ (baked in this gun's colours by
   * scripts/fix-attachments.mjs, THEMES) instead of the default R4-coloured attachments/.
   */
  attTheme?: string;
  /** Optic size on this gun (× the optic's own length), e.g. a bigger Micro Dot on the Hand Cannon. */
  opticScale?: number;
  /** Eye distance behind the optic window when aiming, overriding the optic's own (pistols are held further out). */
  opticEyeRelief?: number;
}

/** How an attachment looks (shared defs in @blockops/shared/attachments.ts hold the gameplay side). */
export interface AttachmentVisual {
  file: string;
  /** Size in metres of the model's longest side, on a rifle. Models keep their own orientation (window faces the shooter). */
  length: number;
  /**
   * Reticle (the models' own reticle parts are removed in the files by scripts/fix-attachments.mjs). 1× sights: crisp HUD reticle at the aim point while fully aimed;
   * magnified: drawn by the lens shader inside the zoomed lens.
   */
  reticle: ReticleShape | 'none';
  /** Magnification inside the lens (1 = see-through, 2 = 2×). The rest of the view isn't zoomed. */
  lensZoom?: number;
  /** Distance from the eye to the rear lens while aiming (m). */
  eyeRelief: number;
  /** Eye height tweak while aiming (m, rifle scale) — camera placement, not a model change. */
  aimY?: number;
  /** Recolour parts: material-name substring → colour (the pack uses flat colours per part, e.g. 'Black_Lighter'). */
  recolor?: Record<string, number>;
}

export const ATT_VISUALS: Record<string, AttachmentVisual> = {
  'holo-b': { file: 'attachments/holo-b', length: 0.075, reticle: 'circle', eyeRelief: 0.16 },
  'holo-a': { file: 'attachments/holo-a', length: 0.075, reticle: 'circle', eyeRelief: 0.16 },
  'reflex-a': { file: 'attachments/reflex-a', length: 0.065, reticle: 'dot', eyeRelief: 0.16, aimY: 0.0065 },
  'reflex-b': { file: 'attachments/reflex-b', length: 0.065, reticle: 'dot', eyeRelief: 0.16 },
  'reddot-b': { file: 'attachments/reddot-b', length: 0.07, reticle: 'dot', eyeRelief: 0.16 },
  'magnified-a': { file: 'attachments/magnified-a', length: 0.12, reticle: 'chevron', lensZoom: 2, eyeRelief: 0.1 },
  'magnified-b': { file: 'attachments/magnified-b', length: 0.12, reticle: 'chevron', lensZoom: 2, eyeRelief: 0.1 },
  // Foregrips (underbarrel; reticle/eyeRelief unused).
  'foregrip-a': { file: 'attachments/foregrip-a', length: 0.085, reticle: 'none', eyeRelief: 0 },
  'foregrip-b': { file: 'attachments/foregrip-b', length: 0.09, reticle: 'none', eyeRelief: 0 },
  // Rail (lasers / flashlights; rifle size — pistols scale them down via mounts.rail.scale).
  'laser-a': { file: 'attachments/laser-a', length: 0.085, reticle: 'none', eyeRelief: 0 },
  'laser-b': { file: 'attachments/laser-b', length: 0.085, reticle: 'none', eyeRelief: 0 },
  'flashlight-a': { file: 'attachments/flashlight-a', length: 0.13, reticle: 'none', eyeRelief: 0 },
  'flashlight-b': { file: 'attachments/flashlight-b', length: 0.11, reticle: 'none', eyeRelief: 0 },
  // The Twins' rail pairs (owner, 2026-12-16): the menu card shows one part; on the guns each part is mounted on its
  // own pistol (RAIL_PAIRS).
  'pair-light-laser': { file: 'attachments/laser-a', length: 0.085, reticle: 'none', eyeRelief: 0 },
  'pair-lasers': { file: 'attachments/laser-a', length: 0.085, reticle: 'none', eyeRelief: 0 },
  'pair-light': { file: 'attachments/flashlight-b', length: 0.11, reticle: 'none', eyeRelief: 0 },
};

/** What a Twins rail pair puts on each pistol (attachment ids with models of their own). */
export const RAIL_PAIRS: Record<string, { left?: string; right?: string }> = {
  'pair-light-laser': { left: 'flashlight-b', right: 'laser-a' },
  'pair-lasers': { left: 'laser-a', right: 'laser-a' },
  'pair-light': { left: 'flashlight-b' },
};

/** Snipers sit further out so the scope isn't clipped by the screen edge / near plane. */
const SNIPER_POSE: WeaponVisual['pose'] = { hip: [0, 0, -0.12], ads: [0, 0, -0.1] };
/** Closer pistol pose (Whisper's): grip sits just off the bottom of the screen. */
const PISTOL_CLOSE: WeaponVisual['pose'] = { hip: [-0.03, 0.03, 0.14], ads: [0, 0, 0.12] };
/** Same, a touch lower so the shorter grips still leave the screen. */
const PISTOL_CLOSE_SMALL: WeaponVisual['pose'] = { hip: [-0.03, 0.022, 0.14], ads: [0, -0.007, 0.12] };

export const CATALOG: WeaponVisual[] = [
  // Rifles
  { id: 'kv47', name: 'KV-47', file: 'assault-rifle-a', length: 0.78, kind: 'rifle', attTheme: 'grey', mounts: { optic: [0, 0.112, 0.05], underbarrel: [0, 0.048, -0.15], rail: { at: [0.022, 0.08, -0.16], side: 'right', laserInset: 0.012, lightInset: 0.004 } }, suppressor: { file: 'attachments/ugp/silencer-3', length: 0.255 } },
  { id: 'r4', name: 'R4 Carbine', file: 'assault-rifle-c', length: 0.76, kind: 'rifle', pose: { hip: [0, 0.01, -0.1] }, mounts: { optic: [0, 0.098, 0.035], underbarrel: [0, 0.04, -0.13], rail: { at: [0.038, 0.068, -0.15], side: 'right', laserInset: 0.022, lightInset: 0.006 } }, suppressor: { file: 'attachments/ugp/silencer-3', length: 0.261 } },
  { id: 'bx', name: 'BX Bullpup', file: 'bullpup', length: 0.68, kind: 'rifle', mounts: { optic: [0, 0.1, 0.0], rail: { at: [0.027, 0.066, -0.17], side: 'right', laserInset: 0.014, lightInset: 0.004 } }, suppressor: { file: 'attachments/ugp/silencer-3', length: 0.23 } },
  // Snipers
  { id: 'longbow', name: 'Longbow', file: 'sniper-c', length: 1.0, kind: 'sniper', scope: { zoom: 0.25 }, pose: SNIPER_POSE, attTheme: 'grey', mounts: { rail: { at: [0.004, 0.006, -0.13], side: 'right', laserInset: 0.01, lightInset: 0.004 } } },
  { id: 'sparrow', name: 'Sparrow', file: 'sniper-d', length: 0.95, kind: 'sniper', scope: { zoom: 0.4 }, pose: SNIPER_POSE, attTheme: 'grey', mounts: { rail: { at: [0.005, 0.02, -0.13], side: 'right', laserInset: 0.01, lightInset: 0.004 } } }, // owner 2026-12-13: back on SniperRifle_1, light grey stock (chunkify-weapons)
  // Shotguns
  { id: 'breacher', name: 'Breacher', file: 'shotgun-b', length: 0.9, kind: 'shotgun', attTheme: 'grey', mounts: { optic: [0, 0.068, 0.07], rail: { at: [0.025, 0.035, -0.3], side: 'right', lightInset: 0.004 } } },
  { id: 'auto12', name: 'Auto-12', file: 'shotgun-short-stock', length: 0.8, kind: 'shotgun', attTheme: 'grey', mounts: { optic: [0, 0.082, 0.09], rail: { at: [0.034, 0.02, -0.25], side: 'right', lightInset: 0.004 } } },
  { id: 'longpump', name: 'Long Pump', file: 'shotgun-a', length: 0.92, kind: 'shotgun' },
  { id: 'sawn', name: 'Sawn-Off', file: 'shotgun-sawed-off', length: 0.55, kind: 'shotgun', pose: { hip: [0, 0, -0.06] } },
  // SMGs
  { id: 'buzz5', name: 'Buzz-5', file: 'smg-a', length: 0.52, kind: 'smg', attTheme: 'grey', mounts: { optic: [0, 0.108, -0.04], underbarrel: [0, 0.046, -0.175], rail: { at: [0.026, 0.075, -0.18], side: 'right', laserInset: 0.012, lightInset: 0.004 } }, suppressor: { file: 'attachments/ugp/silencer-3', length: 0.228 } },
  { id: 'hornet', name: 'Hornet', file: 'smg-b', length: 0.55, kind: 'smg', attTheme: 'grey', mounts: { optic: [0, 0.086, -0.08], rail: { at: [0.028, 0.065, -0.19], side: 'right', laserInset: 0.012, lightInset: 0.004 } }, suppressor: { file: 'attachments/ugp/silencer-3', length: 0.244 } },
  // Pistols
  { id: 'handcannon', name: 'Hand Cannon', file: 'pistol-c', length: 0.25, kind: 'pistol', attTheme: 'grey', mounts: { optic: [0, 0.067, 0.06], rail: { at: [0, 0.006, -0.07], side: 'under', scale: 0.7, laserInset: 0.014, lightInset: 0.004 } }, opticScale: 1.6, opticEyeRelief: 0.27 }, // owner: Micro Dot 60% bigger
  // G-18 / Service: close pose like the Whisper, ~20% smaller (owner tuning).
  { id: 'g18', name: 'G-18', file: 'pistol-b', length: 0.18, kind: 'pistol', pose: PISTOL_CLOSE_SMALL, attTheme: 'grey', mounts: { optic: [0, 0.041, 0.035], rail: { at: [0, 0.027, -0.05], side: 'under', scale: 0.55, laserInset: 0.012, lightInset: 0.004 } }, opticEyeRelief: 0.27, suppressor: { file: 'attachments/ugp/silencer-2', length: 0.164 } },
  // Whisper already looked right: keep its previous on-screen size (closer than the other pistols).
  { id: 'whisper', name: 'Whisper', file: 'pistol-d', length: 0.22, kind: 'pistol', pose: PISTOL_CLOSE, mounts: { optic: [0, 0.034, 0.05], rail: { at: [0, 0.003, -0.05], side: 'under', scale: 0.62, laserInset: 0.014, lightInset: 0.004 } }, opticEyeRelief: 0.27, suppressor: { file: 'attachments/ugp/silencer-2', length: 0.149 } },
  // Twins (owner, 2026-12-16): the Service's model twice, the left one mirrored (Viewmodel / Character).
  { id: 'twins', name: 'Twins', file: 'pistol-a', length: 0.18, kind: 'pistol', attTheme: 'grey', mounts: { rail: { at: [0, 0.014, -0.05], side: 'under', scale: 0.55, laserInset: 0.012, lightInset: 0.004 } }, suppressor: { file: 'attachments/ugp/silencer-2', length: 0.164 } },
  { id: 'service', name: 'Service', file: 'pistol-a', length: 0.18, kind: 'pistol', pose: PISTOL_CLOSE_SMALL, attTheme: 'grey', mounts: { optic: [0, 0.04, 0.035], rail: { at: [0, 0.014, -0.05], side: 'under', scale: 0.55, laserInset: 0.012, lightInset: 0.004 } }, opticEyeRelief: 0.27, suppressor: { file: 'attachments/ugp/silencer-2', length: 0.164 } },
  // Revolvers
  { id: 'sixer', name: 'Sixer', file: 'revolver-c', length: 0.28, kind: 'pistol', attTheme: 'grey', mounts: { optic: [0, 0.036, 0.02], rail: { at: [0, 0.021, -0.08], side: 'under', scale: 0.7, laserInset: 0.014, lightInset: 0.004 } }, opticScale: 1.6, opticEyeRelief: 0.27 }, // owner: Micro Dot 60% bigger, sunk into the frame
  { id: 'rev-a', name: 'Classic', file: 'revolver-a', length: 0.26, kind: 'pistol' },
  { id: 'rev-b', name: 'Snub', file: 'revolver-b', length: 0.24, kind: 'pistol' },
  // Melee
  // Karambit built in code (render/ProcModels.ts; owner: make the knife a lot cooler).
  { id: 'knife', name: 'Karambit', file: 'proc:karambit', length: 0.36, kind: 'knife' },
  // Grenades built in code (render/ProcModels.ts).
  { id: 'frag', name: 'Frag', file: 'proc:frag', length: 0.12, kind: 'grenade' },
  { id: 'smoke', name: 'Smoke', file: 'proc:smoke', length: 0.13, kind: 'grenade' },
  { id: 'flash', name: 'Flashbang', file: 'proc:flash', length: 0.13, kind: 'grenade' },
  { id: 'molotov', name: 'Molotov', file: 'proc:molotov', length: 0.2, kind: 'grenade' },
];

/** Loadout weapon id → catalog model id (same ids except the knife). */
const ALIAS: Record<string, string> = { karambit: 'knife' };

/** Visual for a shared weapon def id. */
export function visualFor(id: string): WeaponVisual {
  const key = ALIAS[id] ?? id;
  return CATALOG.find((v) => v.id === key) ?? CATALOG[0]!;
}

/** Model file of an attachment on a gun: the gun's own colour set when it has one (WeaponVisual.attTheme). */
export function attFile(id: string, theme?: string): string | undefined {
  const v = ATT_VISUALS[id];
  if (!v) return undefined;
  return theme ? v.file.replace('attachments/', 'attachments/' + theme + '/') : v.file;
}

/**
 * Every model file a weapon id can show: the gun, its suppressor and each attachment in the gun's colour set
 * (preloading, docs/design/LOADING.md). `withAttachments: false` = just the gun.
 */
export function modelFilesFor(id: string, withAttachments = true): string[] {
  const v = visualFor(id);
  const out = [v.file];
  if (!withAttachments) return out;
  if (v.suppressor) out.push(v.suppressor.file);
  if (v.mounts) for (const a of Object.keys(ATT_VISUALS)) out.push(attFile(a, v.attTheme)!);
  return out;
}
