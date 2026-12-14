import './style.css';
import './render/DarkDesat.ts'; // darkness desaturation: patches the shared shader chunk before anything compiles
import { MATCH, MAX_PLAYERS, WEAPONS, sanitizeName } from '@blockops/shared';
import { PlayTablet, type HostOptions, type ModeId } from './ui/PlayTablet.ts';
import type { MapPick } from './ui/MapPicker.ts';
import { enhanceSelects } from './ui/Dropdown.ts';
import { MenuMusic } from './audio/MenuMusic.ts';
import { Game } from './game/Game.ts';
import { Lobby, type NetSession } from './net/Net.ts';
import { LoadoutPanel } from './ui/LoadoutPanel.ts';
import { Locker } from './ui/Locker.ts';
import { skinStore } from './net/Skins.ts';
import type * as THREE from 'three';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from './ui/settings.ts';
import { segSlider } from './ui/Segments.ts';
import { UiSfx } from './audio/UiSfx.ts';
import { TabletNav } from './ui/TabletNav.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** The loading tablet (plain HTML in index.html): real steps once the game code runs. */
const loading = (window as unknown as { blockopsLoading?: { step(v: number, text?: string): void; done(): void } }).blockopsLoading;
loading?.step(0.82, 'Setting up');

const canvas = $<HTMLCanvasElement>('game');
const settings = loadSettings();
const game = new Game(canvas, settings);
const lobby = new Lobby();

// ------------------------------------------------------------------ elements
const menu = $('menu');
const nameInput = $<HTMLInputElement>('player-name');
const serverStatus = $('server-status');
const switchTeamBtn = $<HTMLButtonElement>('switch-team');
const restartBtn = $<HTMLButtonElement>('restart-match');
const playBtn = $<HTMLButtonElement>('play');
const leaveBtn = $<HTMLButtonElement>('leave');
const copyBtn = $<HTMLButtonElement>('copy-code');

// ------------------------------------------------------------------ settings form
const sens = $<HTMLInputElement>('sens');
const fov = $<HTMLInputElement>('fov');
const quality = $<HTMLSelectElement>('quality');
const vol = $<HTMLInputElement>('vol');
const musicVol = $<HTMLInputElement>('music');
const showfps = $<HTMLInputElement>('showfps');
const outs = { sens: $('sens-out'), fov: $('fov-out'), vol: $('vol-out'), music: $('music-out') };
// Sliders as rows of blocks (owner: segmented bars everywhere); the range inputs stay underneath.
const segSync = [sens, fov, vol, musicVol].map((el) => segSlider(el, 20));
// Graphics: four buttons instead of a dropdown; the hidden select stays the source of truth.
const qualityChoice = $('quality-choice');
const qualityNote = $('quality-note');
const QUALITY_NOTE: Record<Settings['quality'], string> = {
  auto: 'Turns detail down on its own to stay smooth',
  high: 'Everything on: shadows, rain, the works',
  medium: 'Fewer shadows and effects',
  low: 'For older laptops: smooth over pretty',
};
qualityChoice.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-v]');
  if (!b || quality.value === b.dataset.v) return;
  quality.value = b.dataset.v!;
  quality.dispatchEvent(new Event('input'));
});
$('settings-reset').addEventListener('click', () => {
  const d = DEFAULT_SETTINGS;
  sens.value = String(d.sensitivity);
  fov.value = String(d.fov);
  quality.value = d.quality;
  vol.value = String(d.volume);
  musicVol.value = String(d.musicVolume);
  showfps.checked = d.showStats;
  onSettingsChange();
});

function syncForm(s: Settings) {
  sens.value = String(s.sensitivity);
  fov.value = String(s.fov);
  quality.value = s.quality;
  vol.value = String(s.volume);
  musicVol.value = String(s.musicVolume);
  showfps.checked = s.showStats;
  outs.sens.textContent = s.sensitivity.toFixed(2);
  outs.fov.textContent = `${s.fov}°`;
  outs.vol.textContent = `${Math.round(s.volume * 100)}%`;
  outs.music.textContent = s.musicVolume > 0 ? `${Math.round(s.musicVolume * 100)}%` : 'Off';
  for (const sync of segSync) sync();
  for (const b of qualityChoice.querySelectorAll<HTMLElement>('button')) b.classList.toggle('on', b.dataset.v === s.quality);
  qualityNote.textContent = QUALITY_NOTE[s.quality];
}
function onSettingsChange() {
  const s: Settings = {
    ...game.settings,
    sensitivity: Number(sens.value),
    fov: Number(fov.value),
    quality: quality.value as Settings['quality'],
    volume: Number(vol.value),
    musicVolume: Number(musicVol.value),
    showStats: showfps.checked,
  };
  saveSettings(s);
  syncForm(s);
  game.applySettings(s);
  menuMusic.setVolume(s.musicVolume);
  syncMusic();
}
for (const el of [sens, fov, quality, vol, musicVol, showfps]) el.addEventListener('input', onSettingsChange);
syncForm(settings);

// ------------------------------------------------------------------ character (locker + stage)
const locker = new Locker(
  {
    settings: game.settings,
    save: () => saveSettings(game.settings),
    team: () => {
      const net = game.session;
      return net ? (net.roster.get(net.myId)?.team ?? null) : null;
    },
    onChange: (choice) => game.session?.sendSkin(choice),
  },
  $('skin-grid'),
  $('stage'),
  $('skin-arms'),
  $('locker-msg'),
  $<HTMLInputElement>('skin-file'),
  menu,
);
// First-person arms wear your look: the locker's choice offline; online what the room has for you (your skin as the
// server echoed it, or your team's outfit). Recomputed only when something changes (no per-frame allocation).
let armsLook: { tex: THREE.Texture; slim: boolean } | null = null;
let armsKey = [-1, -1, -1, null as unknown];
game.armsLook = () => {
  const net = game.session;
  const team = net ? (net.roster.get(net.myId)?.team ?? 0) : -1;
  const id = net ? net.myId : -1;
  if (armsKey[0] !== skinStore.version || armsKey[1] !== team || armsKey[2] !== id || armsKey[3] !== locker.current) {
    armsKey = [skinStore.version, team, id, locker.current];
    armsLook = net ? skinStore.look(id, team) : locker.current;
  }
  return armsLook;
};
const stageLoadoutText = $('stage-loadout-text');
function syncStageWeapon() {
  const [p, sec] = game.settings.loadout;
  locker.stage.setWeapon(p);
  stageLoadoutText.textContent = `${WEAPONS[p]?.name ?? p} · ${WEAPONS[sec]?.name ?? sec}`;
}
syncStageWeapon();
// (The stage renders only while the tablet's CHARACTER tab is showing: see the menu tablet below.)

// Settings / help modals.
const modals = [$('settings-modal'), $('help-modal')];
const openModal = (m: HTMLElement) => {
  // The settings form may be on the tablet's SETTINGS tab: bring it home first.
  if (m === modals[0] && !m.contains(settingsForm)) m.querySelector('.modal-card')!.append(settingsForm);
  for (const x of modals) x.hidden = x !== m;
};
/** The settings form (sliders, graphics, stats): one copy, shown in the Settings window or on the tablet. */
const settingsForm = document.querySelector<HTMLElement>('#settings-modal .settings')!;
void openModal; // the settings / help windows now live on the tablet's tabs
// Custom dropdowns (tablet style) over every menu <select>; the selects stay the source of truth.
enhanceSelects(document.querySelectorAll<HTMLSelectElement>('#menu select:not(#quality)'));
for (const m of modals) {
  m.addEventListener('click', (e) => {
    if (e.target === m || (e.target as HTMLElement).closest('[data-close]')) m.hidden = true;
  });
}

nameInput.value = settings.playerName;
nameInput.addEventListener('input', () => {
  game.settings.playerName = nameInput.value;
  saveSettings(game.settings);
});
const playerName = () => sanitizeName(nameInput.value, `Player${Math.floor(Math.random() * 900 + 100)}`);

// Invite links: ?room=CODE pre-fills the join box on the PLAY tab.
const invite = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().slice(0, 5);

// ------------------------------------------------------------------ menu music
// The 8-bit theme plays on the main menu (not the pause screen, not in a match). Browsers only allow audio after a
// click or key press, so the first one anywhere unlocks it.
const menuMusic = new MenuMusic(() => game.sfx.musicOut());
menuMusic.setVolume(settings.musicVolume);
function syncMusic() {
  menuMusic.setPlaying(!menu.hidden && !game.inMatch && game.settings.musicVolume > 0);
}
const unlockAudio = () => {
  game.sfx.unlock();
  // resume() is async: try again a moment later if the context wasn't running yet
  syncMusic();
  setTimeout(syncMusic, 150);
};
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);
new MutationObserver(syncMusic).observe(menu, { attributes: true, attributeFilter: ['hidden'] });
setInterval(syncMusic, 1000); // catches match start / leave without hooking every path

// ------------------------------------------------------------------ menu screens
/**
 * Back to the main menu: the tablet, on its PLAY tab (owner, 2026-12-14: everything is on the tablet). In a match the
 * tablet opens on MATCH from the Esc path instead, so this does nothing there.
 */
function showMenu() {
  if (game.inMatch) return;
  menu.hidden = false;
  nameInput.readOnly = false;
  nameInput.title = '';
  locker.refreshTeam();
  syncStageWeapon();
  playTablet.refresh();
  loadoutPanel.openTab(loadoutPanel.open ? loadoutPanel.tab : 'play');
}

function showError(msg: string) {
  playTablet.setError(msg);
  if (msg && loadoutPanel.open && !game.inMatch) loadoutPanel.showTab('play');
}

let busy = false;
function setBusy(b: boolean) {
  busy = b;
  playTablet.root.classList.toggle('busy', b);
}

const lock = () => {
  game.sfx.unlock();
  void game.input.lock();
};

// Safety net for browsers without Keyboard Lock (and before the first click): Ctrl+W during a match asks
// "Leave site?" instead of closing the tab. Skipped for the dev server's own full reloads.
let devReload = false;
import.meta.hot?.on('vite:beforeFullReload', () => (devReload = true));
window.addEventListener('beforeunload', (e) => {
  if (!game.inMatch || devReload) return;
  e.preventDefault();
  e.returnValue = '';
});

/** DEV-only F4 tuning panel (see bottom of file); null in production builds. */
let devPanel: { open: boolean; setOpen(v: boolean): void } | null = null;

/** Loadout picker (B / death screen). Takes the mouse like the tuning panel; the game keeps running behind it. */
const loadoutPanel = new LoadoutPanel({
  current: () => game.loadoutIds,
  onPick: (ids) => game.pickLoadout(ids),
  nades: () => game.nadeIds,
  onPickNades: (ids) => game.pickNades(ids),
  state: () => game.loadoutState(),
  maxHp: () => game.roomMaxHp,
  attachments: (gunId) => game.attachmentsFor(gunId),
  pickAttachment: (gunId, slot, attId) => game.pickAttachment(gunId, slot, attId),
  reticle: (opticId) => game.reticleFor(opticId),
  pickReticle: (opticId, r) => game.pickReticle(opticId, r),
  enabled: () => true,
  board: () => (game.inMatch ? game.scoreboard() : null),
  practice: () => (game.inMatch ? game.practiceInfo() : null),
  match: () => {
    if (!game.inMatch) return null;
    const net = game.session;
    return { online: !!net, roomName: net?.roomName ?? '', code: net?.code ?? '', isHost: !!net?.isHost };
  },
  matchAction: (a) => {
    if (a === 'resume') loadoutPanel.toggle();
    else if (a === 'leave') {
      loadoutPanel.setOpen(false);
      leaveBtn.click();
    } else if (a === 'team') {
      game.session?.switchTeam();
      loadoutPanel.toggle();
    } else if (a === 'restart') {
      game.session?.restartMatch();
      loadoutPanel.toggle();
    } else if (a === 'invite') copyBtn.click();
  },
  settingsForm: () => {
    syncForm(game.settings);
    return settingsForm;
  },
  menu: () => !game.inMatch,
  noLoadout: () => game.inZombies,
  menuBack: () => {
    if (playTablet.atHome) return false;
    playTablet.back();
    return true;
  },
  unlock: () => {
    if (game.inMatch) menu.hidden = true;
    if (document.pointerLockElement) document.exitPointerLock();
  },
  relock: () => {
    saveSettings(game.settings);
    if (!game.inMatch) return syncStageWeapon();
    if (game.inResults) return; // the results tablet keeps the mouse
    lock();
    window.setTimeout(() => {
      if (!game.input.locked && !loadoutPanel.open && !devPanel?.open && game.inMatch && !game.inResults) {
        game.setPaused(true);
        loadoutPanel.openTab('match');
      }
    }, 300);
  },
});
// Tablet feel (owner): every control reachable by keyboard (arrows, Enter, Q / E for tabs) and a sound for each action.
const uiSfx = new UiSfx(() => game.sfx.musicOut());
new TabletNav($('loadout'), uiSfx, () => loadoutPanel.open);
game.onLoadoutChanged = () => {
  saveSettings(game.settings);
  syncStageWeapon();
  if (loadoutPanel.open) loadoutPanel.refresh();
  // The server may answer a moment later ("Equipping…" → "In your hands now.").
  window.setTimeout(() => loadoutPanel.open && loadoutPanel.refresh(), 400);
};

game.input.onLockChange = (locked) => {
  if (locked) {
    menu.hidden = true;
    game.setPaused(false);
    devPanel?.setOpen(false);
    if (loadoutPanel.open) loadoutPanel.setOpen(false);
  } else if (devPanel?.open || loadoutPanel.open) {
    // An overlay took the mouse: keep the game running and visible behind it.
  } else if (game.inMatch && game.inResults) {
    // Between matches: the mouse is free for the results tablet (map vote); nothing else opens.
  } else if (game.inMatch) {
    // Esc in a match: the tablet on its MATCH tab (resume, invite, team, leave) + LOADOUT + SETTINGS.
    game.setPaused(true);
    saveSettings(game.settings);
    loadoutPanel.openTab('match');
  } else {
    game.setPaused(true);
    saveSettings(game.settings);
    syncForm(game.settings);
    showMenu();
  }
};

// Results between matches: free the mouse for the results tablet; when the next match starts, the Esc tablet offers
// RESUME (taking the mouse back needs a click).
game.onResultsPhase = (on) => {
  if (on) {
    // The one tablet opens on RESULTS (MAP VOTE next to it; MATCH / LOADOUT / SETTINGS still there).
    loadoutPanel.openTab('results');
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (!game.input.locked && game.inMatch) {
    game.setPaused(true);
    loadoutPanel.openTab('match');
  }
};

// Map vote moved the room: rejoin the same code on the new map, keeping your team and the host role. The results
// tablet stays up ("MOVING TO …") until we're in, then the Esc tablet offers RESUME (the mouse needs a click).
loadoutPanel.attachResults(game.hud.results);

game.onMigrate = async (m) => {
  const opts = { playerName: playerName(), loadout: game.settings.loadout, nades: game.settings.nades, att: game.loadoutAtt(), team: m.team, wasHost: m.wasHost };
  await game.leave(true); // keep the results tablet ("MOVING TO …") up while we reconnect
  menu.hidden = true;
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 900 : 600)); // the old room closes, then the new one opens
    try {
      const net = await lobby.join(m.code, opts);
      await game.startOnline(net);
      net.sendSkin(locker.choice());
      history.replaceState(null, '', `?room=${net.code}`);
      game.hud.hideResults();
      game.setPaused(true);
      loadoutPanel.openTab('match');
      return;
    } catch {
      /* not open yet: try again */
    }
  }
  game.hud.hideResults();
  showMenu();
  showError('Could not move to the next map. Try joining the room again.');
};

game.onDisconnected = (reason) => {
  if (document.pointerLockElement) document.exitPointerLock();
  showMenu();
  showError(reason);
};

// ------------------------------------------------------------------ lobby: the PLAY tablet (modes, then maps)
function renderRooms() {
  const rooms = [...lobby.rooms.values()];
  const players = rooms.reduce((n, r) => n + r.clients, 0);
  $('play-sub').textContent = !lobby.connected ? 'Game server offline' : players ? `${players} playing right now` : 'Pick a mode and a map';
  playTablet.refresh();
}
lobby.onChange = renderRooms;

async function connectLobby() {
  try {
    await lobby.connect();
    serverStatus.textContent = 'online';
    serverStatus.className = 'status ok';
  } catch {
    serverStatus.textContent = 'offline, retrying…';
    serverStatus.className = 'status bad';
    setTimeout(connectLobby, 3000);
  }
  renderRooms();
}

async function enterOnline(open: () => Promise<NetSession>) {
  if (busy) return;
  setBusy(true);
  showError('');
  try {
    const net = await open();
    await game.startOnline(net);
    net.sendSkin(locker.choice());
    history.replaceState(null, '', `?room=${net.code}`);
    loadoutPanel.setOpen(false); // in a game now: the menu tablet goes away (Esc brings it back on MATCH)
    lock();
  } catch (err) {
    showError(friendlyError(err));
  } finally {
    setBusy(false);
  }
}

function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/not found|invalid|no rooms/i.test(msg)) return 'Room not found. Check the code?';
  if (/full|locked/i.test(msg)) return 'That room is full.';
  if (/fetch|network|connect|ECONNREFUSED|Failed/i.test(msg)) return 'Could not reach the game server.';
  return msg;
}

const joinOpts = () => ({ playerName: playerName(), loadout: game.settings.loadout, nades: game.settings.nades, att: game.loadoutAtt() });
/** Matchmaking defaults per mode (owner: no room picking; matchmade TDM fills with bots so it's never empty). */
const MATCHMADE: Record<ModeId, { maxPlayers: number; bots?: 'normal' }> = { tdm: { maxPlayers: 8, bots: 'normal' }, zombies: { maxPlayers: 4 } };
const playTablet = new PlayTablet({
  rooms: () => [...lobby.rooms.values()],
  connected: () => lobby.connected,
  playerName: () => playerName(),
  findMatch(mode: ModeId, pick: MapPick | null) {
    if (!lobby.connected) return showError('Could not reach the game server.');
    const meta = mode === 'zombies' ? 'Zombies' : 'TDM';
    const fits = (r: (typeof lobby.rooms extends Map<string, infer R> ? R : never)) => {
      const m = r.metadata;
      if (!m || m.hosted || m.mode !== meta || r.clients >= r.maxClients) return false;
      return !pick || ((m.mapId ?? '') === pick.map && (m.time ?? 'day') === pick.time && (m.weather ?? 'clear') === pick.weather);
    };
    const room = [...lobby.rooms.values()].filter(fits).sort((a, b) => b.clients - a.clients)[0];
    if (room) return void enterOnline(() => lobby.join(room.roomId, joinOpts()));
    // Nobody to join: start one with the usual rules on that map (any map: a random one from this mode).
    const maps = playTablet.mapsOf(mode);
    const p = pick ?? maps[Math.floor(Math.random() * maps.length)]!;
    const d = MATCHMADE[mode];
    void enterOnline(() =>
      lobby.create({
        roomName: mode === 'zombies' ? 'Zombies' : 'Team Deathmatch', maxPlayers: d.maxPlayers, map: p.map, time: p.time, weather: p.weather,
        timeLimit: MATCH.defaultTimeLimit, killLimit: MATCH.defaultKillLimit, maxHp: MATCH.defaultHp, bots: d.bots,
        mode: mode === 'zombies' ? 'zombies' : undefined, ...joinOpts(),
      }),
    );
  },
  host(o: HostOptions) {
    const matchSeconds = Number(new URLSearchParams(location.search).get('matchsecs')) || undefined; // testing
    void enterOnline(() =>
      lobby.create({
        roomName: sanitizeName(o.roomName, `${playerName()}'s game`), maxPlayers: Math.min(MAX_PLAYERS, o.maxPlayers), map: o.pick.map, time: o.pick.time, weather: o.pick.weather,
        timeLimit: o.timeLimit, killLimit: o.killLimit, maxHp: o.maxHp, bots: o.mode === 'zombies' ? undefined : o.bots, mode: o.mode === 'zombies' ? 'zombies' : undefined,
        hosted: true, matchSeconds, ...joinOpts(),
      }),
    );
  },
  join(roomId: string) {
    void enterOnline(() => lobby.join(roomId, joinOpts()));
  },
  practice(pick: MapPick) {
    void startPractice(pick);
  },
  joinCode(code: string) {
    void enterOnline(() => lobby.join(code, joinOpts()));
  },
}, invite);

// ── The tablet is the menu: PLAY, LOADOUT, CHARACTER, SETTINGS, HOW TO PLAY on one device (owner, 2026-12-14).
loadoutPanel.attachView('play', playTablet.root, () => playTablet.refresh());
{
  // CHARACTER: you on the pedestal (drag to turn), your name, your guns; the outfits beside you.
  const view = document.createElement('div');
  view.className = 'tab-char';
  const stageCol = document.createElement('div');
  stageCol.className = 'tab-char-stage';
  // (No loadout chip under you here: guns are on the LOADOUT tab, owner.)
  stageCol.append($('stage'), document.querySelector('.nameplate')!, document.querySelector('.stage-hint')!);
  const side = document.createElement('div');
  side.className = 'tab-char-side';
  const lockerCard = $('locker');
  lockerCard.querySelector('h2')?.remove();
  side.append(...lockerCard.childNodes);
  view.append(stageCol, side);
  loadoutPanel.attachView('character', view, () => locker.stage.start(), () => locker.stage.stop());
  $('stage-loadout').addEventListener('click', (e) => {
    e.stopImmediatePropagation();
    loadoutPanel.showTab('loadout');
  }, true);
  // HOW TO PLAY: the help text and the keys.
  const help = document.createElement('div');
  help.className = 'tab-help';
  help.append(document.querySelector('#help-modal .help')!);
  loadoutPanel.attachView('help', help);
}
async function startPractice(pick: MapPick) {
  if (busy) return;
  setBusy(true);
  showError('');
  await game.startPractice(pick.map, pick.time, pick.weather);
  history.replaceState(null, '', location.pathname);
  setBusy(false);
  loadoutPanel.setOpen(false);
  lock();
}

playBtn.addEventListener('click', lock);
canvas.addEventListener('click', () => {
  if (game.inMatch && !game.input.locked) lock();
});
leaveBtn.addEventListener('click', async () => {
  await game.leave();
  history.replaceState(null, '', location.pathname);
  showMenu();
});
copyBtn.addEventListener('click', async () => {
  const code = game.session?.code;
  if (!code) return;
  const link = `${location.origin}${location.pathname}?room=${code}`;
  copyBtn.textContent = (await copyText(link)) ? 'COPIED LINK' : code;
  setTimeout(() => (copyBtn.textContent = 'COPY'), 1500);
});

$('open-loadout').addEventListener('click', () => loadoutPanel.toggle());
$('stage-loadout').addEventListener('click', () => loadoutPanel.toggle());
switchTeamBtn.addEventListener('click', () => {
  game.session?.switchTeam();
  lock();
});
restartBtn.addEventListener('click', () => {
  game.session?.restartMatch();
  lock();
});

/**
 * Clipboard that also works on plain-http LAN addresses (navigator.clipboard needs a secure
 * context, so http://192.168.x.x falls back to the old execCommand path).
 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0;left:0;top:0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

// ------------------------------------------------------------------ dev tuning (F4 / `)
// Only in `npm run dev` builds: the dynamic import is dropped from production bundles.
if (import.meta.env.DEV) {
  void import('./ui/TuningPanel.ts').then(({ TuningPanel }) => {
    const panel = new TuningPanel({
      send: (m) => {
        const net = game.session;
        if (!net) return false;
        net.sendTune(m);
        return true;
      },
      unlock: () => {
        if (game.inMatch) menu.hidden = true;
        if (loadoutPanel.open) loadoutPanel.setOpen(false);
        if (document.pointerLockElement) document.exitPointerLock();
      },
      relock: () => {
        if (!game.inMatch) return;
        lock();
        // Pointer lock can be refused (e.g. closed with Esc): fall back to the pause menu.
        window.setTimeout(() => {
          if (!game.input.locked && !panel.open && !loadoutPanel.open) {
            game.setPaused(true);
            showMenu();
          }
        }, 300);
      },
      online: () => game.session !== null,
    });
    devPanel = panel;
    game.onTuning = (o) => panel.sync(o);
  });
}

// ------------------------------------------------------------------ boot
loading?.step(0.94, 'Almost there');
showMenu();
game.start();
void connectLobby();
// Close the loading tablet once the menu tablet has drawn (same size and place: it just swaps).
requestAnimationFrame(() => requestAnimationFrame(() => loading?.done()));

// Expose for debugging in the console / automated tests.
(window as unknown as { blockops: Game; blockopsLobby: Lobby }).blockops = game;
(window as unknown as { blockopsLobby: Lobby }).blockopsLobby = lobby;
(window as unknown as { blockopsLocker: Locker }).blockopsLocker = locker;
