import { DEFAULT_GRENADES, DEFAULT_LOADOUT, SKIN_PRESETS, isValidGrenades, isValidLoadout, type AttachmentSet, type GrenadeIds, type LoadoutIds } from '@blockops/shared';
import { isReticleColor, isReticleShape, type ReticleChoice } from '../render/Reticles.ts';

export type Quality = 'auto' | 'high' | 'medium' | 'low';

export interface Settings {
  sensitivity: number;
  fov: number;
  quality: Quality;
  volume: number;
  /** Menu music level (0 = off), on top of the main volume. */
  musicVolume: number;
  showStats: boolean;
  playerName: string;
  /** Chosen [primary, secondary] (remembered between matches). */
  loadout: LoadoutIds;
  /** Grenades on keys 4 / 5 (two different types). */
  nades: GrenadeIds;
  /** Attachments per gun id (each gun remembers its own customization, like Bodycam). */
  attachments: Record<string, AttachmentSet>;
  /** Reticle per optic id (shape + colour; cosmetic). */
  reticles: Record<string, ReticleChoice>;
  /** What you wear (docs/design/CHARACTERS.md): your team's outfit, one of our skins, or one of your uploads. */
  skin: SkinSetting;
  /** Your uploaded skins (newest first, at most MAX_UPLOADS): canonical 64 × 64 PNG as a data URL. */
  skinUploads: SkinUpload[];
}

export type SkinSetting = { kind: 'team' } | { kind: 'preset'; id: string } | { kind: 'upload'; index: number };
export interface SkinUpload {
  png: string;
  slim: boolean;
  name: string;
}
export const MAX_UPLOADS = 6;

const KEY = 'blockops.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1.6,
  fov: 90,
  quality: 'auto',
  volume: 0.6,
  musicVolume: 0.5,
  showStats: false,
  playerName: '',
  loadout: [...DEFAULT_LOADOUT],
  nades: [...DEFAULT_GRENADES],
  attachments: {},
  reticles: {},
  skin: { kind: 'team' },
  skinUploads: [],
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } as Settings;
      if (!isValidLoadout(s.loadout)) s.loadout = [...DEFAULT_LOADOUT];
      if (!isValidGrenades(s.nades)) s.nades = [...DEFAULT_GRENADES];
      if (!s.attachments || typeof s.attachments !== 'object') s.attachments = {};
      if (!s.reticles || typeof s.reticles !== 'object') s.reticles = {};
      for (const [k, r] of Object.entries(s.reticles)) if (!isReticleShape(r?.shape) || !isReticleColor(r?.color)) delete s.reticles[k];
      if (!Array.isArray(s.skinUploads)) s.skinUploads = [];
      s.skinUploads = s.skinUploads
        .filter((u) => u && typeof u.png === 'string' && u.png.startsWith('data:image/png;base64,'))
        .map((u) => ({ png: u.png, slim: u.slim === true, name: String(u.name ?? 'Skin').slice(0, 32) }))
        .slice(0, MAX_UPLOADS);
      const k = s.skin as SkinSetting | undefined;
      const ok =
        k?.kind === 'team' ||
        (k?.kind === 'preset' && (SKIN_PRESETS as readonly string[]).includes(k.id)) ||
        (k?.kind === 'upload' && Number.isInteger(k.index) && k.index >= 0 && k.index < s.skinUploads.length);
      if (!ok) s.skin = { kind: 'team' };
      return s;
    }
  } catch {
    /* storage unavailable — use defaults */
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}
