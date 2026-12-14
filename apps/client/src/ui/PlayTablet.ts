import { MATCH } from '@blockops/shared';
import type { RoomInfo } from '../net/Net.ts';
import { mapVariants, pickIcons, type MapPick, type MapVariant } from './MapPicker.ts';
import { enhanceSelects } from './Dropdown.ts';

/**
 * The PLAY tablet (owner, 2026-12-14: "like Bodycam's locked and loaded tablet"): pick a mode first, then a map in it.
 *   home     two big mode cards (Team Deathmatch, Zombies [beta]) + practice
 *   mode     maps for that mode (or any map), FIND MATCH (matchmaking: no room picking), HOST A GAME, hosted games
 *   host     every rule for your own game, shared by code
 *   practice a map, straw dummies
 * Uses the loadout tablet's shell (.tab / .tab-screen / .tab-bar) so the two look like the same device.
 */
export type ModeId = 'tdm' | 'zombies';

export interface HostOptions {
  mode: ModeId;
  pick: MapPick;
  roomName: string;
  maxPlayers: number;
  timeLimit: number;
  killLimit: number;
  maxHp: number;
  bots?: 'easy' | 'normal' | 'hard';
}

export interface PlayHost {
  rooms(): RoomInfo[];
  connected(): boolean;
  playerName(): string;
  /** Matchmaking in a mode: `pick` null = any map. */
  findMatch(mode: ModeId, pick: MapPick | null): void;
  host(opts: HostOptions): void;
  join(roomId: string): void;
  practice(pick: MapPick): void;
}

interface ModeDef {
  id: ModeId;
  name: string;
  blurb: string;
  art: string;
  beta?: boolean;
  /** Which map cards this mode plays on. */
  maps: (v: MapVariant) => boolean;
  /** The room list's name for it. */
  meta: 'TDM' | 'Zombies';
}

const MODES: ModeDef[] = [
  { id: 'tdm', name: 'TEAM DEATHMATCH', blurb: 'Two teams. First to the kill limit takes it.', art: '/maps/thumbs/saffron-day.jpg', maps: () => true, meta: 'TDM' },
  { id: 'zombies', name: 'ZOMBIES', blurb: 'Hold the trenches with your squad and see how long the line holds.', art: '/maps/thumbs/mudline-night.jpg', beta: true, maps: (v) => v.map === 'mudline', meta: 'Zombies' },
];

const ICON = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  people: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 13.9c2.4.2 4 1.7 4.5 4.6"/></svg>',
  find: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="M15.5 15.5L20 20"/></svg>',
  host: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M9 20h6M12 16v4"/></svg>',
  target: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.8"/></svg>',
  any: '<svg viewBox="0 0 24 24"><path d="M4 7h3l10 10h3M4 17h3l3-3M14 10l3-3h3M17 4l3 3-3 3M17 14l3 3-3 3"/></svg>',
};

type Screen = 'home' | 'mode' | 'host' | 'practice';
const STORE = 'blockops.play';

export class PlayTablet {
  readonly root: HTMLDivElement;
  private screen!: HTMLDivElement;
  private title!: HTMLElement;
  private backBtn!: HTMLButtonElement;
  private body!: HTMLDivElement;
  private view: Screen = 'home';
  private mode: ModeDef = MODES[0]!;
  private readonly variants = mapVariants();
  /** Map choice per mode ('any' or a variant id), remembered in this browser. */
  private chosen: Record<string, string> = {};

  constructor(private host: PlayHost) {
    try {
      this.chosen = JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {};
    } catch {
      this.chosen = {};
    }
    this.root = document.createElement('div');
    this.root.id = 'play';
    this.root.hidden = true;
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.setOpen(false);
    });
    this.build();
    document.body.append(this.root);
  }

  get open() {
    return !this.root.hidden;
  }

  setOpen(on: boolean, screen: Screen = 'home', mode?: ModeId) {
    this.root.hidden = !on;
    if (!on) return;
    if (mode) this.mode = MODES.find((m) => m.id === mode) ?? this.mode;
    this.show(screen);
  }

  /** The map cards a mode plays on. */
  mapsOf(mode: ModeId): MapVariant[] {
    return this.mapsFor(MODES.find((m) => m.id === mode) ?? MODES[0]!);
  }

  /** The lobby changed (rooms, player counts): redraw what's showing. */
  refresh() {
    if (this.open) this.show(this.view, false);
  }

  /** Esc: one screen back, or close from home. */
  back() {
    if (this.view === 'home') this.setOpen(false);
    else this.show(this.view === 'host' ? 'mode' : 'home');
  }

  // ------------------------------------------------------------------ shell
  private build() {
    const tab = document.createElement('div');
    tab.className = 'tab pt';
    tab.innerHTML = '<i class="tab-cam"></i><i class="tab-screw s1"></i><i class="tab-screw s2"></i><i class="tab-screw s3"></i><i class="tab-screw s4"></i>';
    this.screen = document.createElement('div');
    this.screen.className = 'tab-screen';
    const bar = document.createElement('div');
    bar.className = 'tab-bar';
    bar.innerHTML = `<button class="tab-back" title="Back">${ICON.back}</button><b class="pt-title"></b><span class="tab-bar-r"><button class="tab-x" title="Close">${ICON.close}</button></span>`;
    this.backBtn = bar.querySelector('.tab-back')!;
    this.backBtn.addEventListener('click', () => this.back());
    bar.querySelector('.tab-x')!.addEventListener('click', () => this.setOpen(false));
    this.title = bar.querySelector('.pt-title')!;
    this.body = document.createElement('div');
    this.body.className = 'pt-body';
    this.screen.append(bar, this.body);
    tab.append(this.screen);
    this.root.append(tab);
  }

  private show(view: Screen, boot = true) {
    const changed = view !== this.view;
    this.view = view;
    this.backBtn.hidden = view === 'home';
    if (changed && boot) {
      this.screen.classList.remove('boot');
      void this.screen.offsetWidth;
      this.screen.classList.add('boot');
    }
    const beta = this.mode.beta ? ' <span class="pt-beta">BETA</span>' : '';
    if (view === 'home') { this.title.textContent = 'PLAY'; this.renderHome(); }
    else if (view === 'mode') { this.title.innerHTML = this.mode.name + beta; this.renderMode(); }
    else if (view === 'host') { this.title.innerHTML = `HOST A GAME <small>${this.mode.name}</small>${beta}`; this.renderHost(); }
    else { this.title.textContent = 'PRACTICE'; this.renderPractice(); }
  }

  // ------------------------------------------------------------------ helpers
  private playing(mode: ModeDef, mapId?: string): number {
    return this.host.rooms().filter((r) => r.metadata?.mode === mode.meta && (!mapId || this.variantOf(r)?.id === mapId)).reduce((n, r) => n + r.clients, 0);
  }

  private variantOf(r: RoomInfo): MapVariant | undefined {
    const m = r.metadata;
    if (!m) return undefined;
    return this.variants.find((v) => (v.map === m.mapId || v.name === m.map) && v.time === (m.time ?? 'day') && v.weather === (m.weather ?? 'clear'));
  }

  private mapsFor(mode: ModeDef) {
    return this.variants.filter(mode.maps);
  }

  private choice(mode: ModeDef, allowAny: boolean): MapVariant | null {
    const id = this.chosen[mode.id];
    const maps = this.mapsFor(mode);
    if (id === 'any') return allowAny ? null : maps[0]!;
    return maps.find((v) => v.id === id) ?? (allowAny ? null : maps[0]!);
  }

  private choose(mode: ModeDef, id: string) {
    this.chosen[mode.id] = id;
    try {
      localStorage.setItem(STORE, JSON.stringify(this.chosen));
    } catch {
      /* not remembered: fine */
    }
  }

  private live(n: number) {
    return `<span class="pt-live${n ? ' on' : ''}">${ICON.people}${n ? `${n} playing` : 'Nobody on yet'}</span>`;
  }

  /** A column of map rows; `any` adds an "Any map" row on top. */
  private mapList(mode: ModeDef, allowAny: boolean, onPick: () => void): HTMLElement {
    const list = document.createElement('div');
    list.className = 'pt-maps';
    const cur = this.choice(mode, allowAny);
    const row = (id: string, html: string, on: boolean) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pt-map' + (on ? ' on' : '');
      b.innerHTML = html;
      b.addEventListener('click', () => {
        this.choose(mode, id);
        onPick();
      });
      list.append(b);
      return b;
    };
    if (allowAny) {
      const n = this.playing(mode);
      row('any', `<span class="pt-map-img any">${ICON.any}</span><span class="pt-map-info"><b>Any map</b><small>Fastest way into a game</small></span><span class="pt-map-n">${n || ''}</span>`, cur === null);
    }
    for (const v of this.mapsFor(mode)) {
      const n = this.playing(mode, v.id);
      const b = row(v.id, `<span class="pt-map-img"><img alt="" src="${v.thumb}"></span><span class="pt-map-info"><b></b><small></small></span><span class="pt-map-t">${pickIcons(v)}</span><span class="pt-map-n">${n || ''}</span>`, cur?.id === v.id);
      b.querySelector('b')!.textContent = v.name;
      b.querySelector('small')!.textContent = v.blurb || `${v.size[0]} × ${v.size[1]} m`;
    }
    return list;
  }

  // ------------------------------------------------------------------ screens
  private renderHome() {
    const home = document.createElement('div');
    home.className = 'pt-home';
    const modes = document.createElement('div');
    modes.className = 'pt-modes';
    for (const m of MODES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'pt-mode' + (m.id === 'zombies' ? ' dark-art' : '');
      card.innerHTML = `<img class="pt-mode-art" alt="" src="${m.art}"><span class="pt-mode-shade"></span>${m.beta ? '<span class="pt-beta big">BETA</span>' : ''}
        <span class="pt-mode-info"><b>${m.name}</b><small></small>${this.live(this.playing(m))}</span>`;
      card.querySelector('small')!.textContent = m.blurb;
      card.addEventListener('click', () => {
        this.mode = m;
        this.show('mode');
      });
      modes.append(card);
    }
    const practice = document.createElement('button');
    practice.type = 'button';
    practice.className = 'pt-practice';
    practice.innerHTML = `${ICON.target}<span><b>PRACTICE</b><small>Try the guns on straw dummies, on your own</small></span>`;
    practice.addEventListener('click', () => this.show('practice'));
    const off = this.host.connected() ? '' : '<p class="pt-off">The game server is offline. Matches come back when it does.</p>';
    home.append(modes, practice);
    if (off) home.insertAdjacentHTML('beforeend', off);
    this.body.replaceChildren(home);
  }

  private renderMode() {
    const m = this.mode;
    const page = document.createElement('div');
    page.className = 'pt-page';
    const left = document.createElement('div');
    left.className = 'pt-col';
    left.innerHTML = '<div class="pt-label">MAP</div>';
    left.append(this.mapList(m, true, () => this.show('mode', false)));
    const right = document.createElement('div');
    right.className = 'pt-col pt-side';
    const pick = this.choice(m, true);
    const total = this.playing(m);
    const find = document.createElement('button');
    find.type = 'button';
    find.className = 'pt-find';
    find.disabled = !this.host.connected();
    find.innerHTML = `${ICON.find}<span><b>FIND MATCH</b><small>${pick ? pick.name : 'Any map'} · ${total ? 'joins a game in progress' : 'starts a game others can join'}</small></span>`;
    find.addEventListener('click', () => this.host.findMatch(m.id, pick));
    const hostBtn = document.createElement('button');
    hostBtn.type = 'button';
    hostBtn.className = 'pt-hostbtn';
    hostBtn.disabled = !this.host.connected();
    hostBtn.innerHTML = `${ICON.host}<span><b>HOST A GAME</b><small>Your rules, your map. Friends join with the code</small></span>`;
    hostBtn.addEventListener('click', () => this.show('host'));
    right.append(find, hostBtn);
    // Hosted games in this mode.
    const hosted = this.host.rooms().filter((r) => r.metadata?.hosted && r.metadata.mode === m.meta);
    const lab = document.createElement('div');
    lab.className = 'pt-label';
    lab.textContent = 'HOSTED GAMES';
    const list = document.createElement('div');
    list.className = 'pt-hosted';
    if (!hosted.length) list.innerHTML = '<p class="pt-empty">Nobody is hosting right now.</p>';
    for (const r of hosted) {
      const full = r.clients >= r.maxClients;
      const v = this.variantOf(r);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pt-room' + (full ? ' full' : '');
      el.disabled = full;
      el.innerHTML = `<span class="pt-room-info"><b></b><small></small></span><span class="pt-room-n">${r.clients}/${r.maxClients}</span>`;
      el.querySelector('b')!.textContent = r.metadata?.roomName ?? 'Game';
      el.querySelector('small')!.innerHTML = (v ? pickIcons(v) : '') + ' ';
      el.querySelector('small')!.append(`${v?.name ?? r.metadata?.map ?? ''} · ${r.roomId}`);
      el.addEventListener('click', () => this.host.join(r.roomId));
      list.append(el);
    }
    right.append(lab, list);
    page.append(left, right);
    this.body.replaceChildren(page);
  }

  private renderHost() {
    const m = this.mode;
    const page = document.createElement('div');
    page.className = 'pt-page';
    const left = document.createElement('div');
    left.className = 'pt-col';
    left.innerHTML = '<div class="pt-label">MAP</div>';
    left.append(this.mapList(m, false, () => this.show('host', false)));
    const right = document.createElement('div');
    right.className = 'pt-col pt-side';
    const zombies = m.id === 'zombies';
    const opt = (vals: [string, string][], sel: string) => vals.map(([v, t]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${t}</option>`).join('');
    right.innerHTML = `<div class="pt-label">RULES</div><div class="pt-form">
      <label class="wide">Game name<input name="name" maxlength="16" autocomplete="off" spellcheck="false"></label>
      <label>Players<select name="max">${opt(zombies ? [['2', '2'], ['4', '4'], ['6', '6'], ['8', '8']] : [['4', '4'], ['8', '8'], ['12', '12'], ['16', '16']], zombies ? '4' : '8')}</select></label>
      <label>Health<select name="hp">${opt(MATCH.hpOptions.map((h) => [String(h), `${h} HP`]), String(MATCH.defaultHp))}</select></label>
      ${zombies ? '' : `<label>Time limit<select name="time">${opt(MATCH.timeLimits.map((t) => [String(t), `${t} min`]), String(MATCH.defaultTimeLimit))}</select></label>
      <label>First to<select name="kills">${opt(MATCH.killLimits.map((k) => [String(k), `${k} kills`]), String(MATCH.defaultKillLimit))}</select></label>
      <label class="wide" title="Bots fill the empty slots up to the player count; each person who joins takes a bot's place">Bots<select name="bots">${opt([['', 'Off'], ['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], '')}</select></label>`}
    </div>`;
    const form = right.querySelector<HTMLElement>('.pt-form')!;
    const nameIn = form.querySelector<HTMLInputElement>('input[name=name]')!;
    nameIn.placeholder = `${this.host.playerName()}'s game`;
    enhanceSelects(form.querySelectorAll('select'));
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'pt-find';
    go.disabled = !this.host.connected();
    const pick = this.choice(m, false)!;
    go.innerHTML = `${ICON.host}<span><b>START HOSTING</b><small></small></span>`;
    go.querySelector('small')!.innerHTML = pickIcons(pick) + ' ';
    go.querySelector('small')!.append(`${pick.name} · you get a code to share`);
    go.addEventListener('click', () => {
      const val = (n: string) => form.querySelector<HTMLSelectElement>(`select[name=${n}]`)?.value ?? '';
      const bots = (['easy', 'normal', 'hard'] as const).find((b) => b === val('bots'));
      this.host.host({
        mode: m.id,
        pick,
        roomName: nameIn.value.trim() || nameIn.placeholder,
        maxPlayers: Number(val('max')) || 8,
        timeLimit: Number(val('time')) || MATCH.defaultTimeLimit,
        killLimit: Number(val('kills')) || MATCH.defaultKillLimit,
        maxHp: Number(val('hp')) || MATCH.defaultHp,
        bots,
      });
    });
    right.append(go);
    page.append(left, right);
    this.body.replaceChildren(page);
  }

  private renderPractice() {
    const all: ModeDef = { ...MODES[0]!, id: 'tdm', maps: () => true };
    const page = document.createElement('div');
    page.className = 'pt-page';
    const left = document.createElement('div');
    left.className = 'pt-col';
    left.innerHTML = '<div class="pt-label">MAP</div>';
    const key: ModeDef = { ...all, id: 'practice' as ModeId };
    left.append(this.mapList(key, false, () => this.show('practice', false)));
    const right = document.createElement('div');
    right.className = 'pt-col pt-side';
    const pick = this.choice(key, false)!;
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'pt-find';
    go.innerHTML = `${ICON.target}<span><b>START PRACTICE</b><small></small></span>`;
    go.querySelector('small')!.innerHTML = pickIcons(pick) + ' ';
    go.querySelector('small')!.append(`${pick.name} · straw dummies, no other players`);
    go.addEventListener('click', () => this.host.practice(pick));
    right.append(go);
    page.append(left, right);
    this.body.replaceChildren(page);
  }
}
