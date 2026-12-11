import './style.css';
import { Game } from './game/Game.ts';
import { loadSettings, saveSettings, type Settings } from './ui/settings.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function boot() {
  const canvas = $<HTMLCanvasElement>('game');
  const settings = loadSettings();
  const game = await Game.create(canvas, settings);

  // --- Menu wiring ---
  const menu = $('menu');
  const sens = $<HTMLInputElement>('sens');
  const fov = $<HTMLInputElement>('fov');
  const quality = $<HTMLSelectElement>('quality');
  const vol = $<HTMLInputElement>('vol');
  const showfps = $<HTMLInputElement>('showfps');
  const outs = { sens: $('sens-out'), fov: $('fov-out'), vol: $('vol-out') };

  const syncForm = (s: Settings) => {
    sens.value = String(s.sensitivity);
    fov.value = String(s.fov);
    quality.value = s.quality;
    vol.value = String(s.volume);
    showfps.checked = s.showStats;
    outs.sens.textContent = s.sensitivity.toFixed(2);
    outs.fov.textContent = `${s.fov}°`;
    outs.vol.textContent = `${Math.round(s.volume * 100)}%`;
  };
  const onChange = () => {
    const s: Settings = {
      sensitivity: Number(sens.value),
      fov: Number(fov.value),
      quality: quality.value as Settings['quality'],
      volume: Number(vol.value),
      showStats: showfps.checked,
    };
    saveSettings(s);
    syncForm(s);
    game.applySettings(s);
  };
  for (const el of [sens, fov, quality, vol, showfps]) el.addEventListener('input', onChange);
  syncForm(settings);

  const play = () => {
    game.sfx.unlock();
    void game.input.lock();
  };
  $('play').addEventListener('click', play);
  canvas.addEventListener('click', () => {
    if (!game.input.locked) play();
  });

  game.input.onLockChange = (locked) => {
    menu.hidden = locked;
    game.setPaused(!locked);
    if (!locked) {
      syncForm(game.settings);
      saveSettings(game.settings);
    }
  };

  $('loading').hidden = true;
  menu.hidden = false;
  game.start();

  // Expose for debugging in the console / automated tests.
  (window as unknown as { blockops: Game }).blockops = game;
}

boot().catch((err) => {
  console.error(err);
  $('loading').textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
});
