export type Quality = 'auto' | 'high' | 'medium' | 'low';

export interface Settings {
  sensitivity: number;
  fov: number;
  quality: Quality;
  volume: number;
  showStats: boolean;
  playerName: string;
}

const KEY = 'blockops.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1.6,
  fov: 90,
  quality: 'auto',
  volume: 0.6,
  showStats: false,
  playerName: '',
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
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
