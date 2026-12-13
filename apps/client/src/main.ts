import './style.css';
import './render/DarkDesat.ts'; // darkness desaturation: patches the shared shader chunk before anything compiles
import { MATCH, MAX_PLAYERS, WEAPONS, mapById, sanitizeName } from '@blockops/shared';
import { MapPicker, pickIcons } from './ui/MapPicker.ts';
import { enhanceSelects } from './ui/Dropdown.ts';
import { MenuMusic } from './audio/MenuMusic.ts';
import { Game } from './game/Game.ts';
import { Lobby, type NetSession } from './net/Net.ts';
import { LoadoutPanel } from './ui/LoadoutPanel.ts';
import { Locker } from './ui/Locker.ts';
import { skinStore } from './net/Skins.ts';
import type * as THREE from 'three';
import { loadSettings, saveSettings, type Settings } from './ui/settings.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('game');
const settings = loadSettings();
const game = new Game(canvas, settings);
const lobby = new Lobby();

// ------------------------------------------------------------------ elements
const menu = $('menu');
const screenMain = $('screen-main');
const screenPause = $('screen-pause');
const nameInput = $<HTMLInputElement>('player-name');
const roomList = $('room-list');
const serverStatus = $('server-status');
const newRoomName = $<HTMLInputElement>('new-room-name');
const newRoomMax = $<HTMLSelectElement>('new-room-max');
const newRoomTime = $<HTMLSelectElement>('new-room-time');
const newRoomKills = $<HTMLSelectElement>('new-room-kills');
const newRoomHp = $<HTMLSelectElement>('new-room-hp');
const newRoomBots = $<HTMLSelectElement>('new-room-bots');
const newRoomMode = $<HTMLSelectElement>('new-room-mode');
// Dev builds only: the Zombies test mode (TRD-006). The playtest build never offers it (and its server refuses it).
if (import.meta.env.DEV) $('new-room-mode-wrap').hidden = false;
const matchActions = $('match-actions');
const switchTeamBtn = $<HTMLButtonElement>('switch-team');
const restartBtn = $<HTMLButtonElement>('restart-match');
const createBtn = $<HTMLButtonElement>('create-go');
const createOpenBtn = $<HTMLButtonElement>('create-open');
const joinCode = $<HTMLInputElement>('join-code');
const joinBtn = $<HTMLButtonElement>('join-room');
const practiceBtn = $<HTMLButtonElement>('practice');
const quickBtn = $<HTMLButtonElement>('quick-play');
const menuError = $('menu-error');
const playBtn = $<HTMLButtonElement>('play');
const leaveBtn = $<HTMLButtonElement>('leave');
const pauseRoom = $('pause-room');
const copyBtn = $<HTMLButtonElement>('copy-code');

// ------------------------------------------------------------------ settings form
const sens = $<HTMLInputElement>('sens');
const fov = $<HTMLInputElement>('fov');
const quality = $<HTMLSelectElement>('quality');
const vol = $<HTMLInputElement>('vol');
const musicVol = $<HTMLInputElement>('music');
const showfps = $<HTMLInputElement>('showfps');
const outs = { sens: $('sens-out'), fov: $('fov-out'), vol: $('vol-out'), music: $('music-out') };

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
// The stage renders only while the menu is showing.
new MutationObserver(() => (menu.hidden ? locker.stage.stop() : locker.stage.start())).observe(menu, { attributes: true, attributeFilter: ['hidden'] });

// Settings / help modals.
const createModal = $('create-modal');
const modals = [$('settings-modal'), $('help-modal'), createModal];
const openModal = (m: HTMLElement) => {
  // The settings form may be on the tablet's SETTINGS tab: bring it home first.
  if (m === modals[0] && !m.contains(settingsForm)) m.querySelector('.modal-card')!.append(settingsForm);
  for (const x of modals) x.hidden = x !== m;
};
/** The settings form (sliders, graphics, stats): one copy, shown in the Settings window or on the tablet. */
const settingsForm = document.querySelector<HTMLElement>('#settings-modal .settings')!;
$('settings-btn').addEventListener('click', () => openModal(modals[0]!));
$('help-btn').addEventListener('click', () => openModal(modals[1]!));
$('all-keys').addEventListener('click', () => openModal(modals[1]!));
// Custom dropdowns (tablet style) over every menu <select>; the selects stay the source of truth.
enhanceSelects(document.querySelectorAll<HTMLSelectElement>('#menu select'));
for (const m of modals) {
  m.addEventListener('click', (e) => {
    if (e.target === m || (e.target as HTMLElement).closest('[data-close]')) m.hidden = true;
  });
}
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || menu.hidden) return;
  // Esc closes the innermost thing first: the room settings panel, then the picker / modal.
  const rs = document.getElementById('room-settings');
  if (rs && !rs.hidden) {
    rs.hidden = true;
    document.getElementById('room-settings-btn')?.classList.remove('open');
    return;
  }
  for (const m of modals) m.hidden = true;
});

nameInput.value = settings.playerName;
nameInput.addEventListener('input', () => {
  game.settings.playerName = nameInput.value;
  saveSettings(game.settings);
});
const playerName = () => sanitizeName(nameInput.value, `Player${Math.floor(Math.random() * 900 + 100)}`);

// Invite links: ?room=CODE pre-fills the join box.
const invite = new URLSearchParams(location.search).get('room');
if (invite) joinCode.value = invite.toUpperCase().slice(0, 5);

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
function showMenu() {
  menu.hidden = false;
  const inMatch = game.inMatch;
  screenMain.hidden = inMatch;
  screenPause.hidden = !inMatch;
  const net = game.session;
  pauseRoom.hidden = !net;
  matchActions.hidden = !net;
  if (net) {
    $('pause-room-name').textContent = net.roomName;
    $('pause-room-code').textContent = net.code;
    restartBtn.hidden = !net.isHost;
  }
  leaveBtn.textContent = net ? 'LEAVE ROOM' : 'BACK TO MENU';
  for (const m of modals) m.hidden = true;
  // Your name goes to the room when you join; change it from the main menu.
  nameInput.readOnly = inMatch;
  nameInput.title = inMatch ? 'Change your name from the main menu' : '';
  locker.refreshTeam();
  syncStageWeapon();
}

function showError(msg: string) {
  menuError.textContent = msg;
  menuError.hidden = !msg;
}

let busy = false;
function setBusy(b: boolean) {
  busy = b;
  for (const el of [createBtn, joinBtn, practiceBtn, quickBtn]) el.disabled = b;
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

// ------------------------------------------------------------------ lobby / room list
function renderRooms() {
  const rooms = [...lobby.rooms.values()];
  const players = rooms.reduce((n, r) => n + r.clients, 0);
  $('rooms-count').textContent = rooms.length ? String(rooms.length) : '';
  $('quick-play-sub').textContent = !lobby.connected
    ? 'Game server offline'
    : players > 0
      ? `${players} player${players === 1 ? '' : 's'} on: join the busiest room`
      : 'Nobody on yet: starts a room your friends can join';
  if (!lobby.connected) {
    roomList.innerHTML = '<p class="empty">Game server is offline. Start it with <code>npm run dev</code>.</p>';
    return;
  }
  if (rooms.length === 0) {
    roomList.innerHTML = '<p class="empty">No rooms yet. Create one and share the code!</p>';
    return;
  }
  roomList.replaceChildren(
    ...rooms.map((r) => {
      const el = document.createElement('div');
      const full = r.clients >= r.maxClients;
      el.className = 'room' + (full ? ' full' : '');
      el.innerHTML = `<div><div class="name"></div><div class="meta"></div></div><span class="count"></span><button class="btn tiny">JOIN</button>`;
      el.querySelector('.name')!.textContent = r.metadata?.roomName ?? 'Room';
      const m = r.metadata;
      const meta = el.querySelector('.meta')!;
      // The server lists the map's display name (older code expected an id): accept either.
      const mapName = m?.map ? (mapById(m.map).id === m.map ? mapById(m.map).def.name : m.map) : '';
      meta.textContent = m?.timeLimit
        ? `${m.mode ?? 'TDM'} · ${mapName} · ${m.timeLimit} min · ${m.killLimit} kills${m.maxHp && m.maxHp !== 100 ? ` · ${m.maxHp} HP` : ''}${m.bots ? ` · ${m.bots} bots` : ''} · ${r.roomId}`
        : `${mapName} · ${r.roomId}`;
      if (m?.time) meta.insertAdjacentHTML('afterbegin', pickIcons({ time: m.time === 'night' ? 'night' : 'day', weather: m.weather }));
      el.querySelector('.count')!.textContent = `${r.clients}/${r.maxClients}`;
      if (!full) el.addEventListener('click', () => void enterOnline(() => lobby.join(r.roomId, { playerName: playerName(), loadout: game.settings.loadout, nades: game.settings.nades, att: game.loadoutAtt() })));
      return el;
    }),
  );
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
    showMenu();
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

createBtn.addEventListener('click', () => {
  if (pickerMode === 'practice') return void startPractice();
  createModal.hidden = true;
  const name = playerName();
  const roomName = sanitizeName(newRoomName.value, `${name}'s room`);
  const maxPlayers = Math.min(MAX_PLAYERS, Number(newRoomMax.value) || 8);
  const timeLimit = Number(newRoomTime.value) || MATCH.defaultTimeLimit;
  const killLimit = Number(newRoomKills.value) || MATCH.defaultKillLimit;
  const matchSeconds = Number(new URLSearchParams(location.search).get('matchsecs')) || undefined; // testing
  const maxHp = Number(newRoomHp.value) || MATCH.defaultHp;
  const bots = (['easy', 'normal', 'hard'] as const).find((b) => b === newRoomBots.value); // '' = off (default)
  const mode = import.meta.env.DEV && newRoomMode.value === 'zombies' ? ('zombies' as const) : undefined;
  void enterOnline(() => lobby.create({ roomName, maxPlayers, map: picker.pick.map, time: picker.pick.time, weather: picker.pick.weather, playerName: name, timeLimit, killLimit, maxHp, bots, mode, matchSeconds, loadout: game.settings.loadout, nades: game.settings.nades, att: game.loadoutAtt() }));
});
/** Quick play: the busiest room that has space, or a new room with the default settings. */
quickBtn.addEventListener('click', () => {
  if (!lobby.connected) return showError('Could not reach the game server.');
  const room = [...lobby.rooms.values()].filter((r) => r.clients < r.maxClients).sort((a, b) => b.clients - a.clients)[0];
  const name = playerName();
  if (room) return void enterOnline(() => lobby.join(room.roomId, { playerName: name, loadout: game.settings.loadout, nades: game.settings.nades, att: game.loadoutAtt() }));
  void enterOnline(() =>
    lobby.create({
      roomName: `${name}'s room`, maxPlayers: 8, map: 'saffron', time: 'day', playerName: name,
      timeLimit: MATCH.defaultTimeLimit, killLimit: MATCH.defaultKillLimit, maxHp: MATCH.defaultHp,
      loadout: game.settings.loadout, nades: game.settings.nades, att: game.loadoutAtt(),
    }),
  );
});
joinBtn.addEventListener('click', () => {
  const code = joinCode.value.trim();
  if (code.length < 5) return showError('Enter the 5-character room code.');
  void enterOnline(() => lobby.join(code, { playerName: playerName(), loadout: game.settings.loadout, nades: game.settings.nades, att: game.loadoutAtt() }));
});
joinCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinBtn.click();
});
async function startPractice() {
  if (busy) return;
  setBusy(true);
  showError('');
  createModal.hidden = true;
  await game.startPractice(picker.pick.map, picker.pick.time, picker.pick.weather);
  history.replaceState(null, '', location.pathname);
  setBusy(false);
  showMenu();
  lock();
}

// ── Map picker (create room / practice): one card per map and time of day, room rules behind a settings panel
const roomSettings = $('room-settings');
const roomSettingsSum = $('room-settings-sum');
const roomSettingsBtn = $<HTMLButtonElement>('room-settings-btn');
const createGoText = $('create-go-text');
const createGoMap = $('create-go-map');
let pickerMode: 'create' | 'practice' = 'create';
let heroSize = '';
const heroImg = $<HTMLImageElement>('hero-img');
const heroTime = $('hero-time');
const heroName = $('hero-name');
const heroBlurb = $('hero-blurb');
const heroMeta = $('hero-meta');
const picker = new MapPicker(
  $('map-grid'),
  (v) => {
    createGoMap.innerHTML = pickIcons(v);
    createGoMap.append(` ${v.name}`);
    // The big preview on the left
    heroImg.src = v.thumb;
    heroTime.className = `hero-time t-${v.time}`;
    heroTime.innerHTML = pickIcons(v);
    heroTime.append(`${v.time === 'day' ? 'Day' : 'Night'}${v.weather === 'rain' ? ' · Storm' : ''}`);
    heroName.textContent = v.name;
    heroBlurb.textContent = v.blurb;
    heroSize = `${v.size[0]} × ${v.size[1]} m`;
    syncHeroMeta();
  },
  () => createBtn.click(),
);
const syncRoomSettings = () => {
  const opt = (s: HTMLSelectElement) => s.selectedOptions[0]?.textContent ?? '';
  roomSettingsSum.textContent = `${opt(newRoomTime)} · first to ${opt(newRoomKills)} · ${opt(newRoomHp)} · ${opt(newRoomMax)}${newRoomBots.value ? ` · ${opt(newRoomBots).toLowerCase()} bots` : ''}`;
  syncHeroMeta();
};
/** Under the map name: mode + size, and (creating a room) the room rules, so they're visible without opening the gear. */
function syncHeroMeta() {
  const base = `Team deathmatch · ${heroSize}`;
  heroMeta.textContent = pickerMode === 'create' ? `${base} · ${roomSettingsSum.textContent}` : base;
}
/** Room settings (gear over the preview): shown in the preview's place; the gear (or Esc) toggles back. */
function setRoomSettings(open: boolean) {
  roomSettings.hidden = !open;
  roomSettingsBtn.classList.toggle('open', open);
  roomSettingsBtn.setAttribute('aria-expanded', String(open));
}
for (const s of [newRoomTime, newRoomKills, newRoomHp, newRoomMax, newRoomBots]) s.addEventListener('change', syncRoomSettings);
syncRoomSettings();
function openPicker(mode: 'create' | 'practice') {
  pickerMode = mode;
  $('create-title').textContent = mode === 'create' ? 'Create a room' : 'Practice';
  createGoText.textContent = mode === 'create' ? 'CREATE ROOM' : 'START PRACTICE';
  roomSettingsBtn.hidden = mode !== 'create'; // practice has no room rules
  setRoomSettings(false);
  syncHeroMeta();
  openModal(createModal);
}
createOpenBtn.addEventListener('click', () => openPicker('create'));
practiceBtn.addEventListener('click', () => openPicker('practice'));
roomSettingsBtn.addEventListener('click', () => setRoomSettings(roomSettings.hidden));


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
$('loading').hidden = true;
showMenu();
game.start();
void connectLobby();

// Expose for debugging in the console / automated tests.
(window as unknown as { blockops: Game; blockopsLobby: Lobby }).blockops = game;
(window as unknown as { blockopsLobby: Lobby }).blockopsLobby = lobby;
(window as unknown as { blockopsLocker: Locker }).blockopsLocker = locker;
