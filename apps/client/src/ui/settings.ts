import { DEFAULT_LOADOUT, isValidLoadout, type LoadoutIds } from '@blockops/shared';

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
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } as Settings;
      if (!isValidLoadout(s.loadout)) s.loadout = [...DEFAULT_LOADOUT];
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
