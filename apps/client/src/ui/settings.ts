import { DEFAULT_LOADOUT, isValidLoadout, type AttachmentSet, type LoadoutIds } from '@blockops/shared';
import { isReticleColor, isReticleShape, type ReticleChoice } from '../render/Reticles.ts';

export type Quality = 'auto' | 'high' | 'medium' | 'low';

export interface Settings {
  sensitivity: number;
  fov: number;
  quality: Quality;
  volume: number;
  showStats: boolean;
  playerName: string;
  /** Chosen [primary, secondary] (remembered between matches). */
  loadout: LoadoutIds;
  /** Attachments per gun id (each gun remembers its own customization, like Bodycam). */
  attachments: Record<string, AttachmentSet>;
  /** Reticle per optic id (shape + colour; cosmetic). */
  reticles: Record<string, ReticleChoice>;
}

const KEY = 'blockops.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1.6,
  fov: 90,
  quality: 'auto',
  volume: 0.6,
  showStats: false,
  playerName: '',
  loadout: [...DEFAULT_LOADOUT],
  attachments: {},
  reticles: {},
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } as Settings;
      if (!isValidLoadout(s.loadout)) s.loadout = [...DEFAULT_LOADOUT];
      if (!s.attachments || typeof s.attachments !== 'object') s.attachments = {};
      if (!s.reticles || typeof s.reticles !== 'object') s.reticles = {};
      for (const [k, r] of Object.entries(s.reticles)) if (!isReticleShape(r?.shape) || !isReticleColor(r?.color)) delete s.reticles[k];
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
