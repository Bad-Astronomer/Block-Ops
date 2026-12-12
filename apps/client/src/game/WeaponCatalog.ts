/**
 * Visual weapon catalog: which model, how long it is in-game, which class (for viewmodel pose),
 * and whether it has a magnified scope (overlay, ADR-0005). Ids match the shared weapon defs
 * (packages/shared/src/weapons/defs.ts); stats live there. Some models here aren't in any loadout.
 */
export type WeaponKind = 'rifle' | 'sniper' | 'shotgun' | 'smg' | 'pistol' | 'knife';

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
   * Screw-on suppressor model (Pichuliru attachments, CC0): file under /models/weapons/, length in metres,
   * `thick` = extra girth so it matches our chunkified guns.
   */
  suppressor?: { file: string; length: number; thick?: number };
  /** Attachment mount points (model space at `length`): optic = top of the receiver rail. */
  mounts?: { optic?: [number, number, number] };
}

/** How an attachment looks (shared defs in @blockops/shared/attachments.ts hold the gameplay side). */
export interface AttachmentVisual {
  file: string;
  /** Size in metres of the model's longest side, on a rifle. Models keep their own orientation (window faces the shooter). */
  length: number;
  /**
   * Reticle (the models' own reticle parts are stripped). 1× sights: crisp HUD reticle at the aim point while fully aimed;
   * magnified: drawn by the lens shader inside the zoomed lens.
   */
  reticle: 'dot' | 'holo' | 'chevron' | 'none';
  /** Magnification inside the lens (1 = see-through, 2 = 2×). The rest of the view isn't zoomed. */
  lensZoom?: number;
  /** Distance from the eye to the rear lens while aiming (m). */
  eyeRelief: number;
  /** Materials to strip everywhere (a built-in reticle outside the glass). */
  stripAll?: string[];
  /** Raise/lower the eye (m, rifle scale) when the model's glass isn't where its open window is. */
  aimY?: number;
  /** Extra scale [x, y, z] (e.g. narrow a sight that's too wide for the rail). */
  scale?: [number, number, number];
  /** Recolour parts: material-name substring → colour (the pack uses flat colours per part, e.g. 'Black_Lighter'). */
  recolor?: Record<string, number>;
}

export const ATT_VISUALS: Record<string, AttachmentVisual> = {
  'holo-b': { file: 'attachments/holo-b', length: 0.075, reticle: 'holo', eyeRelief: 0.16 },
  'holo-a': { file: 'attachments/holo-a', length: 0.075, reticle: 'holo', eyeRelief: 0.16, aimY: 0.024, stripAll: ['Red'] },
  'reflex-a': { file: 'attachments/reflex-a', length: 0.065, reticle: 'dot', eyeRelief: 0.16, aimY: 0.0065 },
  'reflex-b': { file: 'attachments/reflex-b', length: 0.065, reticle: 'dot', eyeRelief: 0.16, scale: [0.72, 1, 1] },
  'reddot-a': { file: 'attachments/reddot-a', length: 0.085, reticle: 'dot', eyeRelief: 0.12 },
  'reddot-b': { file: 'attachments/reddot-b', length: 0.05, reticle: 'dot', eyeRelief: 0.16 },
  'magnified-a': { file: 'attachments/magnified-a', length: 0.12, reticle: 'chevron', lensZoom: 2, eyeRelief: 0.1 },
  'magnified-b': { file: 'attachments/magnified-b', length: 0.12, reticle: 'chevron', lensZoom: 2, eyeRelief: 0.1 },
};

/** Snipers sit further out so the scope isn't clipped by the screen edge / near plane. */
const SNIPER_POSE: WeaponVisual['pose'] = { hip: [0, 0, -0.12], ads: [0, 0, -0.1] };
/** Closer pistol pose (Whisper's): grip sits just off the bottom of the screen. */
const PISTOL_CLOSE: WeaponVisual['pose'] = { hip: [-0.03, 0.03, 0.14], ads: [0, 0, 0.12] };
/** Same, a touch lower so the shorter grips still leave the screen. */
const PISTOL_CLOSE_SMALL: WeaponVisual['pose'] = { hip: [-0.03, 0.022, 0.14], ads: [0, -0.007, 0.12] };

export const CATALOG: WeaponVisual[] = [
  // Rifles
  { id: 'kv47', name: 'KV-47', file: 'assault-rifle-a', length: 0.78, kind: 'rifle' },
  { id: 'r4', name: 'R4 Carbine', file: 'assault-rifle-c', length: 0.76, kind: 'rifle', pose: { hip: [0, 0.01, -0.1] }, mounts: { optic: [0, 0.098, 0.035] }, suppressor: { file: 'attachments/suppressor-a', length: 0.22, thick: 1.2 } },
  { id: 'kv47s', name: 'KV-47 Folder', file: 'assault-rifle-b', length: 0.74, kind: 'rifle' },
  { id: 'bx', name: 'BX Bullpup', file: 'bullpup', length: 0.68, kind: 'rifle' },
  // Snipers
  { id: 'longbow', name: 'Longbow', file: 'sniper-c', length: 1.0, kind: 'sniper', scope: { zoom: 0.25 }, pose: SNIPER_POSE },
  { id: 'sparrow', name: 'Sparrow', file: 'sniper-d', length: 0.95, kind: 'sniper', scope: { zoom: 0.4 }, pose: SNIPER_POSE },
  { id: 'hunter', name: 'Hunter', file: 'sniper-a', length: 0.95, kind: 'sniper', scope: { zoom: 0.4 }, pose: SNIPER_POSE },
  { id: 'tactical', name: 'Tactical', file: 'sniper-b', length: 1.0, kind: 'sniper', scope: { zoom: 0.3 }, pose: SNIPER_POSE },
  // Shotguns
  { id: 'breacher', name: 'Breacher', file: 'shotgun-b', length: 0.9, kind: 'shotgun' },
  { id: 'auto12', name: 'Auto-12', file: 'shotgun-short-stock', length: 0.8, kind: 'shotgun' },
  { id: 'longpump', name: 'Long Pump', file: 'shotgun-a', length: 0.92, kind: 'shotgun' },
  { id: 'sawn', name: 'Sawn-Off', file: 'shotgun-sawed-off', length: 0.55, kind: 'shotgun', pose: { hip: [0, 0, -0.06] } },
  // SMGs
  { id: 'buzz5', name: 'Buzz-5', file: 'smg-a', length: 0.52, kind: 'smg' },
  { id: 'hornet', name: 'Hornet', file: 'smg-b', length: 0.55, kind: 'smg' },
  // Pistols
  { id: 'handcannon', name: 'Hand Cannon', file: 'pistol-c', length: 0.25, kind: 'pistol' },
  // G-18 / Service: close pose like the Whisper, ~20% smaller (owner tuning).
  { id: 'g18', name: 'G-18', file: 'pistol-b', length: 0.18, kind: 'pistol', pose: PISTOL_CLOSE_SMALL },
  // Whisper already looked right: keep its previous on-screen size (closer than the other pistols).
  { id: 'whisper', name: 'Whisper', file: 'pistol-d', length: 0.22, kind: 'pistol', pose: PISTOL_CLOSE, suppressor: { file: 'attachments/suppressor-b', length: 0.17, thick: 0.85 } },
  { id: 'service', name: 'Service', file: 'pistol-a', length: 0.18, kind: 'pistol', pose: PISTOL_CLOSE_SMALL },
  // Revolvers
  { id: 'sixer', name: 'Sixer', file: 'revolver-c', length: 0.28, kind: 'pistol' },
  { id: 'rev-a', name: 'Classic', file: 'revolver-a', length: 0.26, kind: 'pistol' },
  { id: 'rev-b', name: 'Snub', file: 'revolver-b', length: 0.24, kind: 'pistol' },
  // Melee
  { id: 'knife', name: 'Knife', file: 'att-bayonet', length: 0.3, kind: 'knife' },
];

/** Loadout weapon id → catalog model id (same ids except the knife). */
const ALIAS: Record<string, string> = { karambit: 'knife' };

/** Visual for a shared weapon def id. */
export function visualFor(id: string): WeaponVisual {
  const key = ALIAS[id] ?? id;
  return CATALOG.find((v) => v.id === key) ?? CATALOG[0]!;
}
