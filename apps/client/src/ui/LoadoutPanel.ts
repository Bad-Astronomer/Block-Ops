import { kbdMode } from './TabletNav.ts';
import { segBar } from './Segments.ts';
import { mapVariants, pickIcons } from './MapPicker.ts';
import { boardHead, boardKey, boardTable, type BoardData } from './Scoreboard.ts';
import type { ResultsTablet } from './ResultsTablet.ts';
import {
  ATTACHMENTS,
  KARAMBIT,
  ONE_HIT_KILL,
  PRIMARIES,
  SECONDARIES,
  WEAPONS,
  SUPPRESSOR,
  bulletDamage,
  effectiveGun,
  meleeDamage,
  type GunDef,
  type AttSlot,
  type AttachmentSet,
  type LoadoutIds,
  type GrenadeIds,
  type GrenadeType,
  GRENADES,
  GRENADES_READY,
  NADE_SLOTS,
  copyNades,
  type MeleeDef,
  type WeaponDef,
} from '@blockops/shared';
import { attachmentIcon, grenadeIcon, iconNow, showIcon, weaponIcon, weaponPreview } from './WeaponIcons.ts';
import { gunStats, statDelta, type GunStat, type StatKey } from './gunStats.ts';
import { RETICLE_COLORS, RETICLE_SHAPES, colorHex, reticleSvg, type ReticleChoice } from '../render/Reticles.ts';

/**
 * Loadout "tablet" (B / Esc menu / death screen), styled after Bodycam's handheld screen in our
 * low-poly look: home = three big slots (primary / secondary / melee); clicking one opens a picker
 * grid with a hover detail panel (icon stat bars, hits to kill). No instruction text by design.
 */
export interface LoadoutHost {
  current(): LoadoutIds;
  onPick(ids: LoadoutIds): void;
  /** Grenades on keys 4 / 5, and picking new ones. */
  nades(): GrenadeIds;
  onPickNades(ids: GrenadeIds): void;
  /** 'ready' = in your hands; 'pending' = you get it on respawn; 'equipping' = waiting for the server. */
  state(): 'ready' | 'pending' | 'equipping';
  /** Health per player in this room (practice: 100). */
  maxHp(): number;
  unlock(): void;
  relock(): void;
  enabled(): boolean;
  /** Saved attachments for a gun. */
  attachments(gunId: string): AttachmentSet;
  /** Set (or clear) a gun's attachment in a slot. */
  pickAttachment(gunId: string, slot: AttSlot, attId: string | null): void;
  /** The reticle for an optic (null = the optic has none). */
  reticle(opticId: string): ReticleChoice | null;
  pickReticle(opticId: string, r: Partial<ReticleChoice>): void;
  /** In a match: the MATCH tab (the Esc screen) — room info + actions. null = not in a match (no MATCH tab). */
  match(): MatchTabInfo | null;
  /** The live scoreboard for the MATCH tab (null: none, e.g. practice). */
  board(): BoardData | null;
  /** Practice: the session card for the MATCH tab instead of a scoreboard. */
  practice(): PracticeInfo | null;
  matchAction(a: 'resume' | 'leave' | 'team' | 'restart' | 'invite' | 'spec'): void;
  /** The first MATCH button goes fullscreen first (Input.wantsFullscreen), then reads RESUME. */
  needsFullscreen(): boolean;
  /** The settings form (moved into the SETTINGS tab while it's shown). */
  settingsForm(): HTMLElement;
  /**
   * On the main menu (not in a match): the tablet IS the menu (owner, 2026-12-14). It can't be closed, and it has
   * the PLAY and HOW TO PLAY tabs.
   */
  menu(): boolean;
  /** Esc on the PLAY tab: one screen back inside it. Returns false when it's already at its first screen. */
  /** Esc on the menu tablet, on PLAY or HOST: one screen back inside it (false: already on its front page). */
  menuBack(tab: TabletTab): boolean;
  /** In a Zombies game: no LOADOUT page (the game hands out its own guns, owner). */
  noLoadout(): boolean;
}

/** What the MATCH tab shows. */
/** Practice session, for the MATCH tab (Game.practiceInfo). */
export interface PracticeInfo {
  map: string;
  /** mapVariantId: picks the thumbnail and the time / weather icons. */
  variant: string;
  targets: number;
  shots: number;
  hits: number;
  heads: number;
  seconds: number;
  loadout: [string, string];
}

export interface MatchTabInfo {
  online: boolean;
  roomName: string;
  code: string;
  isHost: boolean;
  /** Spectating (docs/design/SPECTATOR.md): the button says JOIN GAME instead of SPECTATE. */
  watching?: boolean;
  /** The host allows watching. */
  canWatch?: boolean;
  /** Someone else is playing (a bot counts): otherwise SPECTATE is greyed out. */
  others?: boolean;
}
export type TabletTab = 'results' | 'vote' | 'play' | 'host' | 'match' | 'loadout' | 'character' | 'settings' | 'help';

/** One line per grenade type on its tablet tile. */
const NADE_INFO: Partial<Record<GrenadeType, string>> = {
  frag: 'Kills within 2 m',
  flash: 'Blinds up to 3 s',
  smoke: 'Blocks vision 12 s',
  molotov: 'Burns the area 7 s',
};

/** How long the game server can be out of reach before the CONNECTING cover goes up (ms): not for a blip, or boot. */
const OFFLINE_GRACE = 1500;
const SLOT_LABEL: Record<AttSlot, string> = { optic: 'Optic', barrel: 'Barrel', underbarrel: 'Underbarrel', rail: 'Rail' };
const NONE_LABEL: Record<AttSlot, string> = { optic: 'Iron sights', barrel: 'None', underbarrel: 'None', rail: 'None' };

// ------------------------------------------------------------------ icons (inline SVG, 24×24, stroke = currentColor)
const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${body}</svg>`;
const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  fwd: svg('<path d="M9 5l7 7-7 7"/>'),
  exit: svg('<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  damage: svg('<path d="M12 3l2.5 6.5L21 10l-5 4.5 1.5 6.5L12 17.5 6.5 21 8 14.5 3 10l6.5-.5z"/>'),
  rate: svg('<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>'),
  accuracy: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  mobility: svg('<path d="M4 18h5l3-4 3 2 2-6M14 6h.01M9 10l3-2 3 2"/><circle cx="15" cy="5" r="1.5"/>'),
  range: svg('<path d="M3 12h18M3 8v8M21 8v8M8 10v4M13 10v4M18 10v4"/>'),
  mag: svg('<rect x="8" y="3" width="8" height="18"/><path d="M8 8h8M8 13h8"/>'),
  head: svg('<rect x="7" y="4" width="10" height="10"/><path d="M5 21v-3h14v3"/>'),
  body: svg('<rect x="9" y="2" width="6" height="5"/><rect x="6" y="9" width="12" height="13"/>'),
  clock: svg('<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>'),
  check: svg('<path d="M5 12l4 4 10-10"/>'),
  swap: svg('<path d="M4 8h13l-3-3M20 16H7l3 3"/>'),
  wrench: svg('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>'),
  optic: svg('<rect x="4" y="8" width="16" height="8"/><circle cx="12" cy="12" r="2"/><path d="M8 16v3M16 16v3"/>'),
  barrel: svg('<rect x="2" y="10" width="5" height="4"/><rect x="7" y="7" width="15" height="10"/><path d="M11 7v10M15 7v10"/>'),
  underbarrel: svg('<path d="M2 6h20v4H2z"/><path d="M10 10h5l-1 10h-4z"/>'),
  recoil: svg('<path d="M12 20V5M6 11l6-6 6 6"/><path d="M5 21h14"/>'),
  handling: svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  reload: svg('<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>'),
  rail: svg('<rect x="3" y="9" width="12" height="6"/><path d="M15 12h7M18 9l3 3-3 3"/>'),
  iron: svg('<path d="M6 17V9l2-2 2 2v8M14 17V9h4v8"/>'),
  battery: svg('<rect x="2" y="8" width="17" height="8"/><path d="M21 11v2"/><rect x="4" y="10" width="11" height="4" fill="currentColor" stroke="none"/>'),
  signal: svg('<path d="M4 20v-3M9 20v-7M14 20v-11M19 20V5"/>'),
  /** No connection (owner, 2026-12-17): the bars greyed out, a small cross over the tall end. */
  signalOff: svg('<path class="bars" d="M4 20v-3M9 20v-7M14 20v-3"/><path class="x" d="M15 5l6 6M21 5l-6 6"/>'),
  kevlar: svg('<path d="M7 3h3l2 2 2-2h3l3 4-2 3v11H6V10L4 7z"/><path d="M9 13h6"/>'),
  helmet: svg('<path d="M4 15a8 8 0 0 1 16 0v2H4z"/><path d="M12 7v4M4 17h17l1 2H7"/>'),
  health: svg('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'),
};

const SLOT_NAMES = ['PRIMARY', 'SECONDARY', 'MELEE'] as const;
const CLASS_LABEL: Record<string, string> = { rifle: 'RIFLES', sniper: 'SNIPERS', shotgun: 'SHOTGUNS', smg: 'SMGS', pistol: 'PISTOLS' };

// ------------------------------------------------------------------ stats (0..1 bars, from the shared defs)
function hits(g: GunDef, zone: 'head' | 'chest'): string {
  const d = bulletDamage(g, 10, zone);
  if (d >= ONE_HIT_KILL) return '1';
  return String(Math.ceil(100 / (d * (g.pellets ?? 1))));
}
const STAT_ICON: Record<StatKey, keyof typeof ICON> = {
  damage: 'damage', rate: 'rate', accuracy: 'accuracy', mobility: 'mobility', range: 'range',
  recoil: 'recoil', handling: 'handling', reload: 'reload',
};

/**
 * Stat bars. With `to`, each bar shows the change from `from` (Bodycam-style): green = better, red = worse, plus the %.
 * `onlyChanged` lists just the stats that change (attachment info panel), with their names.
 */
function statRows(from: GunStat[], to?: GunStat[], onlyChanged = false, labels = onlyChanged): HTMLElement {
  const bars = document.createElement('div');
  bars.className = 'tab-bars' + (onlyChanged ? ' compact' : '');
  from.forEach((a, k) => {
    const b = to?.[k] ?? a;
    const d = statDelta(a, b);
    const changed = Math.abs(d) > 0.005;
    if (onlyChanged && !changed) return;
    const row = document.createElement('div');
    row.className = 'tab-barrow';
    row.title = a.label;
    // Segmented (owner): whole blocks of 5 % only; a real change always shows at least one block.
    const blk = (v: number) => Math.round(v * 20) * 5;
    const lo = blk(Math.min(a.bar, b.bar)), diff = Math.max(changed ? 5 : 0, blk(Math.max(a.bar, b.bar)) - lo);
    const seg = changed ? `<i class="${d > 0 ? 'up' : 'down'}" style="width:${diff}%"></i>` : '';
    row.innerHTML = `${ICON[STAT_ICON[a.key]]}${labels ? `<small>${a.label.toUpperCase()}</small>` : ''}<div class="tab-bar-t"><i style="width:${lo}%"></i>${seg}</div>${
      changed ? `<em class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : '\u2212'}${Math.round(Math.abs(d) * 100)}%</em>` : ''
    }`;
    bars.append(row);
  });
  return bars;
}

/** Input glyphs for the action hints: a mouse with the left button lit, and a keycap. */
const KEY_LMB =
  '<i class="key-glyph mouse"><svg viewBox="0 0 16 22"><rect x="1.5" y="1.5" width="13" height="19" rx="6.5"/><path class="lb" d="M8 1.5A6.5 6.5 0 0 0 1.5 8V9h6.5z"/><path d="M8 1.5V9M1.5 9h13"/></svg></i>';
const KEY_F = '<i class="key-glyph cap">F</i>';

export class LoadoutPanel {
  private root = document.getElementById('loadout')!;
  private screen!: HTMLElement;
  private home!: HTMLElement;
  private picker!: HTMLElement;
  private grid!: HTMLElement;
  private detail!: HTMLElement;
  private pickerTitle!: HTMLElement;
  private chip!: HTMLElement;
  private slotTiles: HTMLElement[] = [];
  private kitHp!: HTMLElement;
  private nadeTiles: HTMLButtonElement[] = [];
  private kitSpeed!: HTMLElement;
  private cards = new Map<string, HTMLElement>();
  // customization view
  private custom!: HTMLElement;
  private customSlot: 0 | 1 | 2 | null = null;
  private customTitle!: HTMLElement;
  private customSub!: HTMLElement;
  private previewImg!: HTMLImageElement;
  private previewWrap!: HTMLElement;
  private slotList!: HTMLElement;
  private optionGrid!: HTMLElement;
  private optionInfo!: HTMLElement;
  private activeAttSlot: AttSlot = 'optic';
  private reticleRow!: HTMLElement;
  /** Home tile under the mouse (F swaps it). */
  private hoverTile: 0 | 1 | 2 | null = null;
  open = false;
  // Tabs (owner: Esc, B and settings are one tablet, no second interface).
  tab: TabletTab = 'loadout';
  private tabBtns = new Map<TabletTab, HTMLButtonElement>();
  /** Pages other code puts on the tablet (PLAY, CHARACTER, HOW TO PLAY), with what to do when they show / hide. */
  private views = new Map<TabletTab, { el: HTMLElement; onShow?: () => void; onHide?: () => void }>();
  private matchView!: HTMLElement;
  private boardEl!: HTMLElement;
  private boardKey = '';
  private boardTimer = 0;
  private settingsView!: HTMLElement;
  private tablet!: HTMLElement;
  /** End-of-match RESULTS / MAP VOTE pages (attached by main.ts). */
  private res: ResultsTablet | null = null;

  constructor(private host: LoadoutHost) {
    this.build();
    window.addEventListener(
      'keydown',
      (e) => {
        // Offline on the menu: the tablet is behind the CONNECTING cover, so its keys do nothing either.
        if (this.open && this.offline && !this.offline.hidden && !e.ctrlKey && !e.metaKey && e.code !== 'F11' && e.code !== 'F12') {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
        if (this.open && !typing && this.tab === 'loadout' && this.onLoadoutKey(e)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.root.dispatchEvent(new CustomEvent('tablet-sfx', { detail: e.code.startsWith('Digit') ? 'select' : 'press' }));
          return;
        }
        if (e.code === 'KeyF' && this.open && !typing && this.tab === 'loadout') {
          // Bodycam: F swaps the weapon (from its customization screen, or the hovered home slot). Menu and match alike.
          const slot = this.customSlot ?? (this.home.hidden ? null : this.hoverTile);
          if (slot !== null) {
            e.preventDefault();
            this.showPicker(slot);
          }
          return;
        }
        if (this.open && this.host.menu()) {
          // The menu tablet never closes: B goes to LOADOUT, Esc steps back (inside PLAY, then to PLAY).
          if (e.code === 'KeyB' && !typing) {
            e.preventDefault();
            this.showTab('loadout');
          } else if (e.code === 'Escape') {
            e.preventDefault();
            if (this.tab === 'loadout' && (this.customSlot !== null || this.home.hidden)) this.showHome();
            else if (this.tab === 'host' && this.host.menuBack('host')) return;
            else if (this.tab !== 'play') this.showTab('play');
            else this.host.menuBack('play');
          }
          return;
        }
        if (e.code === 'KeyB' && !typing && (this.open || this.host.enabled())) {
          e.preventDefault();
          this.toggle();
        } else if (e.code === 'Escape' && this.open) {
          // Esc's home is the MATCH tab (owner): from any other tab or sub-screen, Esc goes there; on MATCH it
          // resumes (or, between matches, goes back to RESULTS). Outside a match there's no MATCH tab: Esc closes.
          if (this.host.match() && this.tab !== 'match') this.showTab('match');
          else this.toggle();
        }
      },
      true,
    );
  }

  toggle(tab: TabletTab = 'loadout') {
    if (this.open && this.host.menu()) return this.showTab(tab); // the menu tablet stays up
    // Results are up: nothing to go back to yet, so "close" returns to RESULTS.
    if (this.open && this.res?.active) return this.showTab('results');
    if (!this.open) this.tab = tab;
    this.setOpen(!this.open);
    if (this.open) this.host.unlock();
    else this.host.relock();
  }

  /** Open on a tab (Esc → MATCH, B → LOADOUT); the mouse is the host's to free. */
  openTab(tab: TabletTab) {
    if (this.open) return this.showTab(tab);
    this.tab = tab;
    this.setOpen(true);
    this.host.unlock();
  }

  /** The cover over the whole tablet while the game server can't be reached (menu only). */
  private offline: HTMLElement | null = null;
  private offlineTimer = 0;

  /**
   * Connected to the game server? The signal icon in the corner shows it (bars, or crossed out), and on the menu,
   * after OFFLINE_GRACE ms without a connection, a dark CONNECTING cover goes over the whole tablet (owner, 2026-12-19:
   * nothing to click until it's back). In a match the match's own watchdog (Game) handles a lost connection.
   */
  setOnline(on: boolean) {
    const el = this.screen.querySelector<HTMLElement>('.tab-net');
    if (el && el.classList.contains('off') !== !on) {
      el.classList.toggle('off', !on);
      el.title = on ? 'Online' : 'Offline: no connection to the game server';
    }
    const cover = this.offline;
    if (!cover) return;
    if (on || this.host.match()) {
      window.clearTimeout(this.offlineTimer);
      this.offlineTimer = 0;
      cover.hidden = true;
    } else if (cover.hidden && !this.offlineTimer) {
      this.offlineTimer = window.setTimeout(() => {
        this.offlineTimer = 0;
        cover.hidden = false;
        (document.activeElement as HTMLElement | null)?.blur?.();
      }, OFFLINE_GRACE);
    }
  }

  /** MATCH's first button: FULLSCREEN until the game is fullscreen (where the browser can be), then RESUME. */
  private syncResume() {
    const b = this.matchView?.querySelector<HTMLElement>('[data-a="resume"]');
    if (!b) return;
    const fs = this.host.needsFullscreen();
    if (b.dataset.fs === String(fs)) return;
    b.dataset.fs = String(fs);
    b.innerHTML = fs ? '<b>FULLSCREEN</b><small>Fill the screen, then resume</small>' : '<b>RESUME</b><small>Back into the match</small>';
  }

  /** A count beside a tab's name (HOST: hosted games up), lit while it's above 0; 0 hides it. */
  setTabCount(tab: TabletTab, n: number) {
    const b = this.tabBtns.get(tab);
    if (!b) return;
    let el = b.querySelector<HTMLElement>('.tab-n');
    if (!n) return void el?.remove();
    if (!el) {
      el = document.createElement('span');
      el.className = 'tab-n';
      b.append(el);
    }
    el.textContent = String(n);
  }

  /** Put another page on the tablet as tab `tab` (PLAY, HOST, CHARACTER, HOW TO PLAY). */
  attachView(tab: TabletTab, el: HTMLElement, onShow?: () => void, onHide?: () => void) {
    el.hidden = true;
    this.views.set(tab, { el, onShow, onHide });
    this.screen.append(el);
  }

  setOpen(v: boolean) {
    if (!v) for (const [t, view] of this.views) if (t === this.tab) view.onHide?.();
    this.open = v;
    this.root.hidden = !v;
    if (v) {
      const menu = this.host.menu();
      let t = this.tab;
      if (t === 'match' && !this.host.match()) t = menu ? 'play' : 'loadout';
      if ((t === 'play' || t === 'host' || t === 'help') && !menu) t = this.host.match() ? 'match' : 'loadout';
      this.showTab(t);
      this.screen.classList.remove('boot');
      void this.screen.offsetWidth;
      this.screen.classList.add('boot'); // little power-on flicker
    }
  }

  /** The end-of-match pages: shown as the RESULTS / MAP VOTE tabs while results are up. */
  attachResults(r: ResultsTablet) {
    this.res = r;
    this.screen.append(r.main, r.vote);
    this.screen.querySelector('.tab-bar-r')!.prepend(r.info);
    r.onChange = () => {
      if (!this.open) return;
      if (r.active) this.showTab('results');
      else if (this.tab === 'results' || this.tab === 'vote') this.showTab(this.host.match() ? 'match' : 'loadout');
    };
  }

  /** Switch tab: RESULTS / MAP VOTE (between matches), MATCH (pause actions), LOADOUT, SETTINGS. */
  showTab(tab: TabletTab) {
    const resUp = !!this.res?.active;
    const menu = this.host.menu();
    if ((tab === 'results' || tab === 'vote') && !resUp) tab = this.host.match() ? 'match' : 'loadout';
    const noLoadout = this.host.noLoadout();
    if (tab === 'loadout' && noLoadout) tab = this.host.match() ? 'match' : 'play';
    const prev = this.tab;
    if (prev !== tab) this.views.get(prev)?.onHide?.();
    this.tab = tab;
    const m = this.host.match();
    this.tablet.classList.toggle('menu-mode', menu);
    this.tabBtns.get('play')!.hidden = !menu;
    this.tabBtns.get('host')!.hidden = !menu;
    this.tabBtns.get('help')!.hidden = !menu;
    this.tabBtns.get('match')!.hidden = !m;
    this.tabBtns.get('loadout')!.hidden = noLoadout;
    this.tabBtns.get('results')!.hidden = !resUp;
    this.tabBtns.get('vote')!.hidden = !resUp;
    this.root.classList.toggle('results-up', resUp);
    this.tablet.classList.toggle('res-tab', resUp);
    if (this.res) {
      this.res.main.hidden = tab !== 'results';
      this.res.vote.hidden = tab !== 'vote';
    }
    for (const [t, b] of this.tabBtns) b.classList.toggle('on', t === tab);
    if (tab === 'match') this.syncResume();
    this.matchView.hidden = tab !== 'match';
    this.settingsView.hidden = tab !== 'settings';
    for (const [t, view] of this.views) view.el.hidden = t !== tab;
    this.views.get(tab)?.onShow?.();
    if (tab === 'loadout') this.showHome();
    else {
      this.home.hidden = this.picker.hidden = this.custom.hidden = true;
      this.customSlot = null;
    }
    if (tab === 'match') this.fillMatch(m);
    // MATCH: the scoreboard stays live while it's showing.
    window.clearInterval(this.boardTimer);
    if (tab === 'match') {
      this.boardKey = '';
      this.fillBoard();
      this.boardTimer = window.setInterval(() => {
        if (!this.open || this.tab !== 'match') return window.clearInterval(this.boardTimer);
        this.fillBoard();
      }, 500);
    }
    if (tab === 'settings') this.settingsView.replaceChildren(this.host.settingsForm());
  }

  private fillBoard() {
    const d = this.host.board();
    const p = d ? null : this.host.practice();
    this.boardEl.hidden = !d && !p;
    this.matchView.classList.toggle('no-board', !d && !p);
    if (p) return this.fillPractice(p);
    if (!d) return;
    const k = boardKey(d);
    if (k === this.boardKey) return;
    this.boardKey = k;
    this.boardEl.innerHTML = boardHead(d) + boardTable(d);
  }

  /** Gun pictures for the practice card (async renders, kept once made). */
  private gunPics = new Map<string, string>();

  private fillPractice(p: PracticeInfo) {
    const acc = p.shots ? Math.round((p.hits / p.shots) * 100) : 0;
    const t = Math.floor(p.seconds);
    const k = `p|${p.variant}|${p.targets}|${p.shots}|${p.hits}|${p.heads}|${t}|${p.loadout}|${this.gunPics.size}`;
    if (k === this.boardKey) return;
    this.boardKey = k;
    const v = mapVariants().find((x) => x.id === p.variant);
    const tile = (label: string, value: string, sub: string, frac = -1) =>
      `<div class="pr-stat"><small>${label}</small><b>${value}</b>${frac >= 0 ? segBar(frac, 10) : ''}<span>${sub}</span></div>`;
    const gun = (id: string, slot: string) => {
      const ready = iconNow(weaponIcon(id));
      if (ready !== undefined) this.gunPics.set(id, ready);
      const pic = this.gunPics.get(id);
      if (pic === undefined) {
        this.gunPics.set(id, '');
        void weaponIcon(id).then((url) => {
          this.gunPics.set(id, url);
          this.boardKey = '';
          if (this.open && this.tab === 'match') this.fillBoard();
        });
      }
      return `<div class="pr-gun"><small>${slot}</small>${pic ? `<img alt="" src="${pic}">` : '<i></i>'}<b>${WEAPONS[id]?.name ?? id}</b></div>`;
    };
    this.boardEl.innerHTML =
      `<div class="pr-hero"><img alt="" src="${v?.art ?? ''}"><div class="pr-hero-info"><span class="tab-chip">PRACTICE</span><b>${p.map.toUpperCase()}</b>` +
      `<span class="pr-hero-t">${v ? pickIcons(v) : ''}<em>Just you and the straw dummies</em></span></div></div>` +
      `<div class="pr-stats">` +
      tile('DUMMIES DOWN', String(p.targets), 'they get back up') +
      tile('ACCURACY', `${acc}%`, `${p.hits} of ${p.shots} rounds hit`, acc / 100) +
      tile('HEADSHOTS', String(p.heads), p.hits ? `${Math.round((p.heads / p.hits) * 100)}% of your hits` : 'aim a little higher') +
      tile('TIME', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, 'this session') +
      `</div>` +
      `<div class="pr-kit"><div class="tab-slot-n">IN YOUR HANDS</div><div class="pr-guns">${gun(p.loadout[0], 'PRIMARY')}${gun(p.loadout[1], 'SECONDARY')}</div>` +
      `<small class="pr-hint">Change guns on <b>LOADOUT</b>. They swap in on the spot here.</small></div>`;
  }

  private fillMatch(m: MatchTabInfo | null) {
    if (!m) return;
    const v = this.matchView;
    v.querySelector<HTMLElement>('.tm-room')!.hidden = !m.online;
    v.querySelector('.tm-name')!.textContent = m.roomName;
    v.querySelector('.tm-code')!.textContent = m.code;
    v.querySelector<HTMLElement>('[data-a="team"]')!.hidden = !m.online || !!m.watching;
    const spec = v.querySelector<HTMLElement>('[data-a="spec"]')!;
    spec.hidden = !m.online || (!m.watching && !m.canWatch);
    spec.querySelector('b')!.textContent = m.watching ? 'JOIN GAME' : 'SPECTATE';
    const alone = !m.watching && !m.others;
    (spec as HTMLButtonElement).disabled = alone;
    spec.querySelector('small')!.textContent = m.watching ? 'Play, if there is a free slot' : alone ? 'Nobody else is playing' : 'Watch without playing';
    v.querySelector<HTMLElement>('[data-a="restart"]')!.hidden = !m.online || !m.isHost;
    v.querySelector('[data-a="leave"] b')!.textContent = m.online ? 'LEAVE ROOM' : 'BACK TO MENU';
    this.syncResume(); // (watching: RESUME, not FULLSCREEN)
  }

  /** Step grenade tile `i` to the next (dir 1) or previous (−1) type, skipping the other tiles' types. */
  private cycleNade(i: number, dir = 1) {
    const ids = copyNades(this.host.nades());
    const order = GRENADES.map((g) => g.id).filter((id) => GRENADES_READY.includes(id) && (id === ids[i] || !ids.includes(id)));
    ids[i] = order[(order.indexOf(ids[i]!) + dir + order.length) % order.length]!;
    this.host.onPickNades(ids);
    this.refresh();
  }

  refresh() {
    const nades = this.host.nades();
    this.nadeTiles.forEach((t, i) => {
      const id = nades[i] as GrenadeType;
      if (t.dataset.id === id) return;
      t.dataset.id = id;
      const def = WEAPONS[id];
      const carry = def?.kind === 'grenade' ? def.carry : 1;
      t.querySelector('b')!.textContent = def?.name ?? id;
      t.querySelector('small')!.textContent = NADE_INFO[id] ?? '';
      const count = t.querySelector<HTMLElement>('.tab-nade-count')!;
      count.textContent = `×${carry}`;
      count.classList.toggle('two', carry > 1);
      showIcon(t.querySelector('img')!, grenadeIcon(id), () => t.dataset.id === id);
    });
    const ids = this.host.current();
    const slotIds = [ids[0], ids[1], KARAMBIT.id];
    this.slotTiles.forEach((tile, i) => this.fillTile(tile, WEAPONS[slotIds[i]!]!));
    for (const [id, el] of this.cards) el.classList.toggle('selected', slotIds.includes(id));
    const st = this.host.state();
    this.chip.hidden = st === 'ready';
    this.chip.innerHTML = st === 'pending' ? `${ICON.clock}<span>NEXT SPAWN</span>` : `${ICON.check}<span>EQUIPPING</span>`;
    this.kitHp.textContent = String(this.host.maxHp());
    const primary = WEAPONS[ids[0]];
    this.kitSpeed.textContent = `${((primary?.maxSpeed ?? 250) * 0.025).toFixed(1)} m/s`;
  }

  // ------------------------------------------------------------------ build
  private build() {
    const tablet = document.createElement('div');
    this.tablet = tablet;
    tablet.className = 'tab';
    tablet.innerHTML = `<i class="tab-cam"></i><i class="tab-screw s1"></i><i class="tab-screw s2"></i><i class="tab-screw s3"></i><i class="tab-screw s4"></i>`;
    this.screen = document.createElement('div');
    this.screen.className = 'tab-screen';
    this.offline = document.createElement('div');
    this.offline.className = 'tab-offline';
    this.offline.hidden = true;
    this.offline.innerHTML = `${ICON.signalOff}<b>CONNECTING<i>.</i><i>.</i><i>.</i></b><span>Unable to reach the game server. Retrying automatically.</span>`;

    const bar = document.createElement('div');
    bar.className = 'tab-bar';
    bar.innerHTML = `<b class="tab-brand">BLOCK<span>OPS</span></b><nav class="tab-tabs"></nav><b class="tab-sp"></b><span class="tab-bar-r"><span class="tab-net off" title="Offline: no connection to the game server">${ICON.signal}${ICON.signalOff}</span>${ICON.battery}<button class="tab-x" title="Leave to the main menu">${ICON.exit}<span>LEAVE</span></button></span>`;
    // Owner: the corner button leaves to the main menu (closing is Esc / RESUME). It asks once: the first press arms
    // it ("LEAVE?"), a second within a few seconds leaves.
    const exitBtn = bar.querySelector<HTMLButtonElement>('.tab-x')!;
    let armed = 0;
    exitBtn.addEventListener('click', () => {
      if (!this.host.match()) return this.toggle();
      if (!armed) {
        exitBtn.classList.add('armed');
        exitBtn.querySelector('span')!.textContent = 'LEAVE?';
        armed = window.setTimeout(() => {
          armed = 0;
          exitBtn.classList.remove('armed');
          exitBtn.querySelector('span')!.textContent = 'LEAVE';
        }, 3000);
        return;
      }
      window.clearTimeout(armed);
      armed = 0;
      exitBtn.classList.remove('armed');
      exitBtn.querySelector('span')!.textContent = 'LEAVE';
      this.host.matchAction('leave');
    });
    const tabs = bar.querySelector('.tab-tabs')!;
    for (const [t, label] of [['results', 'RESULTS'], ['vote', 'MAP VOTE'], ['play', 'PLAY'], ['host', 'HOST'], ['match', 'MATCH'], ['loadout', 'LOADOUT'], ['character', 'CHARACTER'], ['settings', 'SETTINGS']] as const) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab-tab' + (t === 'results' || t === 'vote' ? ' prime' : '');
      b.hidden = t === 'results' || t === 'vote' || t === 'play' || t === 'host';
      b.textContent = label;
      b.addEventListener('click', () => this.showTab(t));
      this.tabBtns.set(t, b);
      tabs.append(b);
    }
    // HOW TO PLAY is a "?" beside the tabs, not a tab (owner, 2026-12-17: the tab row was nearly overflowing). Not a
    // .tab-tab, so Q / E skip it.
    const help = document.createElement('button');
    help.type = 'button';
    help.className = 'tab-helpbtn';
    help.hidden = true;
    help.title = 'How to play';
    help.setAttribute('aria-label', 'How to play');
    help.textContent = '?';
    help.addEventListener('click', () => this.showTab(this.tab === 'help' ? 'play' : 'help'));
    this.tabBtns.set('help', help);
    bar.querySelector('.tab-bar-r')!.append(help); // at the very end (owner)
    this.chip = document.createElement('div');
    this.chip.className = 'tab-chip';
    this.chip.hidden = true;
    bar.querySelector('.tab-sp')!.after(this.chip);

    // Home: three big slots.
    this.home = document.createElement('div');
    this.home.className = 'tab-home';
    const slots = document.createElement('div');
    slots.className = 'tab-slots';
    for (let i = 0; i < 3; i++) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'tab-slot';
      // Owner (2026-12-12): explicit MODIFY / SWAP buttons under the gun, so nobody misses how to change weapons.
      // (Spans, not buttons: the tile itself is a button.)
      tile.innerHTML = `<span class="tab-slot-k">${i + 1}</span><span class="tab-slot-n">${SLOT_NAMES[i]}</span><div class="tab-plate"><img alt=""></div>
        <div class="tab-slot-foot"><div class="tab-slot-meta"><b></b><small></small></div><div class="tab-slot-acts">
          <span class="tab-act tab-act-mod" role="button" title="Click: attachments">${KEY_LMB}<span>MODIFY</span></span>
          <span class="tab-act tab-act-swap" role="button" title="F: pick another weapon">${KEY_F}<span>SWAP</span></span></div></div>`;
      // SWAP (or F) = pick a different weapon; MODIFY or anywhere else on the tile = customize this weapon.
      tile.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('.tab-act-swap')) this.showPicker(i as 0 | 1 | 2);
        else this.showCustomize(i as 0 | 1 | 2);
      });
      tile.addEventListener('mouseenter', () => (this.hoverTile = i as 0 | 1 | 2));
      tile.addEventListener('focus', () => (this.hoverTile = i as 0 | 1 | 2)); // keyboard: F swaps the focused slot
      tile.addEventListener('mouseleave', () => this.hoverTile === i && (this.hoverTile = null));
      this.slotTiles.push(tile);
      slots.append(tile);
    }
    // Equipment strip: what everyone carries + this room's rules (no instructions).
    const kit = document.createElement('div');
    kit.className = 'tab-kit';
    kit.innerHTML = `<span class="tab-kit-n">EQUIPMENT</span>
      <div class="tab-kit-row">
        <div class="tab-kit-i on">${ICON.kevlar}<div><b>Kevlar</b><small>Equipped</small></div>${ICON.check}</div>
        <div class="tab-kit-i on">${ICON.helmet}<div><b>Helmet</b><small>Equipped</small></div>${ICON.check}</div>
        <div class="tab-kit-i">${ICON.health}<div><b class="kit-hp">100</b><small>Health</small></div></div>
        <div class="tab-kit-i">${ICON.mobility}<div><b class="kit-speed">-</b><small>Move speed</small></div></div>
      </div>`;
    this.kitHp = kit.querySelector('.kit-hp')!;
    this.kitSpeed = kit.querySelector('.kit-speed')!;
    // Grenades (keys 4 / 5 / 6), owner: their own row under the weapons, above the stats. Arrows step through the
    // types (never one the other tiles hold); clicking the tile steps forward.
    const nades = document.createElement('div');
    nades.className = 'tab-nades';
    nades.innerHTML = `<span class="tab-kit-n">GRENADES</span>`;
    const nadeRow = document.createElement('div');
    nadeRow.className = 'tab-nade-row';
    for (let i = 0; i < NADE_SLOTS; i++) {
      const t = document.createElement('button');
      t.type = 'button';
      t.className = 'tab-nade';
      // Same card as the weapon slots (owner): label + key on top, the grenade on a plate (outlined in its colour,
      // arrows at the plate's edges to step through the types), name, what it does and how many you carry.
      t.innerHTML = `<span class="tab-plate tab-nade-plate"><img alt=""></span>
        <span class="tab-slot-n">GRENADE</span><span class="tab-slot-k">${i + 4}</span>
        <span class="tab-nade-meta"><b></b><small></small></span>
        <span class="tab-nade-foot"><span class="tab-nade-arrow prev" role="button" title="Previous">${ICON.back}</span><span class="tab-nade-count"></span><span class="tab-nade-arrow next" role="button" title="Next">${ICON.fwd}</span></span>`;
      t.addEventListener('click', (e) => this.cycleNade(i, (e.target as HTMLElement).closest('.prev') ? -1 : 1));
      this.nadeTiles.push(t);
      nadeRow.append(t);
    }
    nades.append(nadeRow);
    this.home.append(slots, nades, kit);

    // Picker: grid + detail.
    this.picker = document.createElement('div');
    this.picker.className = 'tab-picker';
    this.picker.hidden = true;
    const head = document.createElement('div');
    head.className = 'tab-pick-head';
    head.innerHTML = `<button class="tab-back" title="Back">${ICON.back}</button><b></b>`;
    head.querySelector('.tab-back')!.addEventListener('click', () => this.showHome());
    this.pickerTitle = head.querySelector('b')!;
    const body = document.createElement('div');
    body.className = 'tab-pick-body';
    this.grid = document.createElement('div');
    this.grid.className = 'tab-grid';
    this.detail = document.createElement('div');
    this.detail.className = 'tab-detail';
    body.append(this.grid, this.detail);
    this.picker.append(head, body);

    // Customization (owner 2026-12-14, Bodycam-style overhaul): the gun big on a lit stage with markers on its slots,
    // the slots as keyed chips (1-4) under it, the options for the active slot, and a side panel with every stat and
    // what the focused option changes. Keyboard: 1-4 slot, arrows + Enter / Space pick, R / C reticle, F swap, Esc back.
    this.custom = document.createElement('div');
    this.custom.className = 'tab-custom';
    this.custom.hidden = true;
    const ch = document.createElement('div');
    ch.className = 'tab-pick-head';
    ch.innerHTML = `<button class="tab-back" title="Back (Esc)">${ICON.back}</button><b></b><small class="tab-cust-sub"></small><button class="tab-swapbtn" title="Swap weapon">${KEY_F}<span>SWAP WEAPON</span></button>`;
    ch.querySelector('.tab-back')!.addEventListener('click', () => this.showHome());
    ch.querySelector('.tab-swapbtn')!.addEventListener('click', () => this.customSlot !== null && this.showPicker(this.customSlot));
    this.customTitle = ch.querySelector('b')!;
    this.customSub = ch.querySelector('.tab-cust-sub')!;
    const cb = document.createElement('div');
    cb.className = 'cz';
    const main = document.createElement('div');
    main.className = 'cz-main';
    const stage = document.createElement('div');
    stage.className = 'cz-stage';
    // The frame has the render's exact aspect (640 x 270), so the whole gun always fits and markers land on it.
    this.previewWrap = document.createElement('div');
    this.previewWrap.className = 'cz-frame';
    this.previewImg = document.createElement('img');
    this.previewImg.alt = '';
    this.previewWrap.append(this.previewImg);
    stage.append(this.previewWrap);
    this.slotList = document.createElement('div');
    this.slotList.className = 'cz-slots';
    // Options: one row that scrolls sideways (owner): no scrollbar, arrow buttons at the ends when there's more.
    const optRow = document.createElement('div');
    optRow.className = 'cz-optrow';
    this.optionGrid = document.createElement('div');
    this.optionGrid.className = 'cz-opts';
    const arrow = (dir: -1 | 1) => {
      const a = document.createElement('span');
      a.className = 'cz-arrow ' + (dir < 0 ? 'l' : 'r');
      a.setAttribute('role', 'button');
      a.title = dir < 0 ? 'More to the left' : 'More to the right';
      a.innerHTML = dir < 0 ? ICON.back : ICON.fwd;
      a.addEventListener('click', () => this.optionGrid.scrollBy({ left: dir * this.optionGrid.clientWidth * 0.8, behavior: 'smooth' }));
      return a;
    };
    optRow.append(arrow(-1), this.optionGrid, arrow(1));
    this.optionGrid.addEventListener('scroll', () => this.syncOptArrows(), { passive: true });
    // A plain mouse wheel scrolls the row sideways.
    this.optionGrid.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || this.optionGrid.scrollWidth <= this.optionGrid.clientWidth) return;
      e.preventDefault();
      this.optionGrid.scrollBy({ left: e.deltaY });
    }, { passive: false });
    new ResizeObserver(() => this.syncOptArrows()).observe(this.optionGrid);
    main.append(stage, this.slotList, optRow);
    const side = document.createElement('div');
    side.className = 'cz-side';
    this.optionInfo = document.createElement('div');
    this.optionInfo.className = 'cz-info';
    this.reticleRow = document.createElement('div');
    this.reticleRow.className = 'cz-ret';
    this.reticleRow.hidden = true;
    side.append(this.optionInfo, this.reticleRow);
    cb.append(main, side);
    this.custom.append(ch, cb);

    // MATCH tab: the Esc screen (resume, room code + invite, switch team, restart for the host, leave).
    this.matchView = document.createElement('div');
    this.matchView.className = 'tab-match';
    this.matchView.hidden = true;
    this.matchView.innerHTML = `
      <div class="tm-board"></div>
      <div class="tm-side">
      <div class="tm-actions">
        <button type="button" class="tm-btn main" data-a="resume"><b>RESUME</b><small>Back into the match</small></button>
        <button type="button" class="tm-btn" data-a="team"><b>SWITCH TEAM</b><small>If it keeps the teams even</small></button>
        <button type="button" class="tm-btn" data-a="spec"><b>SPECTATE</b><small>Watch without playing</small></button>
        <button type="button" class="tm-btn" data-a="restart"><b>RESTART MATCH</b><small>Host: scores back to zero</small></button>
        <button type="button" class="tm-btn" data-a="leave"><b>LEAVE ROOM</b><small>Back to the main menu</small></button>
      </div>
      <div class="tm-room">
        <span class="tab-slot-n">ROOM</span><b class="tm-name"></b>
        <span class="tab-slot-n">CODE</span><b class="tm-code"></b>
        <button type="button" class="tm-btn small" data-a="invite"><b>COPY INVITE</b></button>
      </div>
      </div>`;
    this.boardEl = this.matchView.querySelector('.tm-board')!;
    document.addEventListener('fullscreenchange', () => this.syncResume());
    this.matchView.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
      if (b) this.host.matchAction(b.dataset.a as 'resume' | 'leave' | 'team' | 'restart' | 'invite' | 'spec');
    });
    // SETTINGS tab: the same settings form as the main menu (moved in while shown).
    this.settingsView = document.createElement('div');
    this.settingsView.className = 'tab-settings';
    this.settingsView.hidden = true;
    this.screen.append(bar, this.matchView, this.home, this.picker, this.custom, this.settingsView, this.offline);
    tablet.append(this.screen);
    this.root.append(tablet);
  }

  private fillTile(tile: HTMLElement, w: WeaponDef) {
    const img = tile.querySelector('img')!;
    if (img.dataset.id !== w.id) {
      img.dataset.id = w.id;
      const p = weaponIcon(w.id);
      if (iconNow(p) === undefined) img.removeAttribute('src');
      showIcon(img, p, () => img.dataset.id === w.id);
    }
    tile.querySelector('b')!.textContent = w.name;
    tile.querySelector('small')!.textContent = w.kind === 'gun' ? w.cs : '';
    // Nothing to modify on guns without attachment slots (the knife).
    (tile.querySelector('.tab-act-mod') as HTMLElement).hidden = !(w.kind === 'gun' && w.slots && Object.keys(w.slots).length);
  }

  private showHome() {
    this.customSlot = null;
    this.home.hidden = false;
    this.picker.hidden = true;
    this.custom.hidden = true;
    this.refresh();
  }

  private gunInSlot(slot: 0 | 1 | 2): WeaponDef {
    const ids = this.host.current();
    return WEAPONS[slot === 2 ? KARAMBIT.id : ids[slot]]!;
  }

  /** Weapon customization (Bodycam): the gun with its attachments and its fixed attachment slots. */
  private showCustomize(slot: 0 | 1 | 2) {
    this.customSlot = slot;
    this.home.hidden = true;
    this.picker.hidden = true;
    this.custom.hidden = false;
    const w = this.gunInSlot(slot);
    this.customTitle.textContent = w.name;
    this.customSub.textContent = 'cs' in w ? w.cs : '';
    this.renderCustom(true);
  }

  /** LOADOUT keys: home 1-3 open a slot; customize 1-4 pick the attachment slot, R / C the reticle. True = handled. */
  private onLoadoutKey(e: KeyboardEvent): boolean {
    const digit = /^Digit([1-4])$/.exec(e.code);
    if (this.customSlot !== null && !this.custom.hidden) {
      if (digit) {
        const sl = this.customSlots()[Number(digit[1]) - 1];
        if (sl) this.pickSlot(sl);
        return true;
      }
      if (e.code === 'KeyR') return this.cycleReticle('shape') || true;
      if (e.code === 'KeyC') return this.cycleReticle('color') || true;
      return false;
    }
    if (!this.home.hidden && digit && Number(digit[1]) <= 3) {
      const i = (Number(digit[1]) - 1) as 0 | 1 | 2;
      if (i === 2) this.showPicker(2);
      else this.showCustomize(i);
      return true;
    }
    return false;
  }

  /** Slots this gun has, in their fixed order (keys 1-4). */
  private customSlots(): AttSlot[] {
    if (this.customSlot === null) return [];
    const w = this.gunInSlot(this.customSlot);
    const slots = w.kind === 'gun' ? w.slots ?? {} : {};
    return (['optic', 'barrel', 'underbarrel', 'rail'] as AttSlot[]).filter((sl) => slots[sl]);
  }

  /** Make `sl` the active slot (keyboard 1-4, chips, markers). */
  private pickSlot(sl: AttSlot) {
    if (this.activeAttSlot === sl) return;
    this.activeAttSlot = sl;
    this.renderCustom(true);
  }

  /**
   * Draw the customization view. `focusOpt`: after a keyboard action, put focus back on the active slot's equipped
   * option so arrows carry on from there.
   */
  private renderCustom(focusOpt = false) {
    if (this.customSlot === null) return;
    const w = this.gunInSlot(this.customSlot);
    const slots = w.kind === 'gun' ? w.slots ?? {} : {};
    const att = this.host.attachments(w.id);
    const slotIds = this.customSlots();
    if (slotIds.length && !slots[this.activeAttSlot]) this.activeAttSlot = slotIds[0]!;
    // Stage: the gun with everything mounted, markers on each slot (click = that slot).
    const key = `${w.id}:${att.optic ?? ''}:${att.barrel ?? ''}:${att.underbarrel ?? ''}:${att.rail ?? ''}`;
    this.previewWrap.dataset.key = key;
    const markers = (p: { markers: Partial<Record<AttSlot, [number, number]>> }) => {
      this.previewWrap.querySelectorAll('.cz-marker').forEach((m) => m.remove());
      for (const sl of slotIds) {
        const at = p.markers[sl];
        if (!at) continue;
        const m = document.createElement('span');
        m.className = 'cz-marker' + (this.activeAttSlot === sl ? ' on' : '') + (att[sl] ? ' fitted' : '');
        m.title = SLOT_LABEL[sl];
        m.style.left = `${(at[0] * 100).toFixed(1)}%`;
        m.style.top = `${(at[1] * 100).toFixed(1)}%`;
        m.innerHTML = `<i>${ICON[sl]}</i>`;
        m.addEventListener('click', () => this.pickSlot(sl));
        this.previewWrap.append(m);
      }
    };
    // Ready (warmed in the menu): swap in this frame. Otherwise another gun's picture fades out until it's drawn;
    // the same gun with a new attachment keeps its old picture until the new one is ready (no blink).
    const prev = weaponPreview(w.id, att);
    const now = iconNow(prev);
    const show = (p: { url: string; markers: Partial<Record<AttSlot, [number, number]>> }) => {
      this.previewImg.classList.remove('icon-wait');
      if (this.previewImg.src !== p.url) this.previewImg.src = p.url;
      this.previewImg.dataset.gun = w.id;
      markers(p);
    };
    if (now) show(now);
    else {
      if (this.previewImg.dataset.gun !== w.id) this.previewImg.classList.add('icon-wait');
      void prev.then((p) => this.previewWrap.dataset.key === key && show(p));
    }
    // Slot chips (keys 1-4).
    this.slotList.replaceChildren();
    if (!slotIds.length) {
      this.slotList.innerHTML = `<div class="tab-att-none">${ICON.iron}<span>NO ATTACHMENT SLOTS</span></div>`;
      this.optionGrid.replaceChildren();
      this.optionInfo.replaceChildren();
      this.reticleRow.hidden = true;
      return;
    }
    slotIds.forEach((sl, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cz-slot' + (sl === this.activeAttSlot ? ' on' : '');
      const cur = att[sl] ? ATTACHMENTS[att[sl]!]?.name : NONE_LABEL[sl];
      b.innerHTML = `<i class="key-glyph cap">${i + 1}</i>${ICON[sl]}<span><small>${SLOT_LABEL[sl].toUpperCase()}</small><b></b></span>`;
      b.querySelector('b')!.textContent = cur ?? '';
      b.addEventListener('click', () => this.pickSlot(sl));
      this.slotList.append(b);
    });
    // Options for the active slot: none + every attachment that fits.
    this.optionGrid.replaceChildren();
    const choose = (id: string | null) => {
      this.host.pickAttachment(w.id, this.activeAttSlot, id);
      this.renderCustom(true);
    };
    const opts: (string | null)[] = [null, ...(slots[this.activeAttSlot] ?? [])];
    let equipped: HTMLElement | null = null;
    for (const id of opts) {
      const on = (att[this.activeAttSlot] ?? null) === id;
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'tab-opt cz-opt' + (on ? ' selected on' : '');
      const def = id ? ATTACHMENTS[id] : null;
      c.innerHTML = `<div class="cz-opt-pic"></div><b></b>${def?.zoom ? `<em>${def.zoom}</em>` : ''}${on ? `<span class="cz-eq">${ICON.check}</span>` : ''}`;
      c.querySelector('b')!.textContent = def?.name ?? NONE_LABEL[this.activeAttSlot];
      const pic = c.querySelector('.cz-opt-pic')!;
      if (id) {
        const img = document.createElement('img');
        img.alt = '';
        showIcon(img, attachmentIcon(id, w.id));
        pic.append(img);
      } else pic.innerHTML = this.activeAttSlot === 'optic' ? ICON.iron : ICON.close;
      // Hover or keyboard focus previews what it changes; click / Enter / Space fits it.
      c.addEventListener('mouseenter', () => this.showOptionInfo(id, w));
      c.addEventListener('focus', () => this.showOptionInfo(id, w));
      c.addEventListener('mouseleave', () => this.showOptionInfo(this.host.attachments(w.id)[this.activeAttSlot] ?? null, w));
      c.addEventListener('click', () => choose(id));
      if (on) equipped = c;
      this.optionGrid.append(c);
    }
    this.showOptionInfo(att[this.activeAttSlot] ?? null, w);
    this.renderReticle(att.optic ?? null);
    // Keep the fitted option in view (the row scrolls), then the arrows match what's off-screen.
    if (equipped) {
      const e = equipped as HTMLElement, row = this.optionGrid;
      const x = e.offsetLeft - row.offsetLeft;
      if (x < row.scrollLeft || x + e.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.max(0, x - 24);
    } else this.optionGrid.scrollLeft = 0;
    this.syncOptArrows();
    if (focusOpt && equipped && kbdMode()) (equipped as HTMLElement).focus({ preventScroll: true });
  }

  /** Show the row's left / right arrows only when there's more that way. */
  private syncOptArrows() {
    const row = this.optionGrid;
    const wrap = row.parentElement;
    if (!wrap) return;
    const more = row.scrollWidth - row.clientWidth;
    wrap.classList.toggle('more-l', more > 1 && row.scrollLeft > 1);
    wrap.classList.toggle('more-r', more > 1 && row.scrollLeft < more - 1);
  }

  /** Reticle shape + colour for the fitted optic (Bodycam-style): in the side panel, R / C cycle them. */
  private renderReticle(opticId: string | null) {
    const row = this.reticleRow;
    const cur = opticId ? this.host.reticle(opticId) : null;
    row.hidden = !cur || this.activeAttSlot !== 'optic';
    row.replaceChildren();
    if (!opticId || !cur || row.hidden) return;
    row.innerHTML = `<div class="cz-ret-h"><small>RETICLE</small><span class="cz-ret-k"><i class="key-glyph cap">R</i>shape <i class="key-glyph cap">C</i>colour</span></div>`;
    const shapes = document.createElement('div');
    shapes.className = 'tab-ret-shapes';
    for (const sh of RETICLE_SHAPES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab-ret-shape' + (sh.id === cur.shape ? ' on' : '');
      b.title = sh.name;
      b.innerHTML = reticleSvg(sh.id, cur.color, 40, 1.15, false);
      b.addEventListener('click', () => {
        this.host.pickReticle(opticId, { shape: sh.id });
        this.renderReticle(opticId);
      });
      shapes.append(b);
    }
    const colors = document.createElement('div');
    colors.className = 'tab-ret-colors';
    for (const c of RETICLE_COLORS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab-ret-color' + (c.id === cur.color ? ' on' : '');
      b.title = c.name;
      b.style.setProperty('--c', '#' + colorHex(c.id).toString(16).padStart(6, '0'));
      b.addEventListener('click', () => {
        this.host.pickReticle(opticId, { color: c.id });
        this.renderReticle(opticId);
      });
      colors.append(b);
    }
    row.append(shapes, colors);
  }

  /** R / C: step the fitted optic's reticle shape / colour. */
  private cycleReticle(what: 'shape' | 'color') {
    if (this.customSlot === null) return false;
    const w = this.gunInSlot(this.customSlot);
    const opticId = this.host.attachments(w.id).optic;
    const cur = opticId ? this.host.reticle(opticId) : null;
    if (!opticId || !cur) return false;
    if (what === 'shape') {
      const i = RETICLE_SHAPES.findIndex((x) => x.id === cur.shape);
      this.host.pickReticle(opticId, { shape: RETICLE_SHAPES[(i + 1) % RETICLE_SHAPES.length]!.id });
    } else {
      const i = RETICLE_COLORS.findIndex((x) => x.id === cur.color);
      this.host.pickReticle(opticId, { color: RETICLE_COLORS[(i + 1) % RETICLE_COLORS.length]!.id });
    }
    if (this.activeAttSlot !== 'optic') this.activeAttSlot = 'optic';
    this.renderCustom(true);
    return true;
  }

  private showOptionInfo(id: string | null, w: WeaponDef) {
    const slot = this.activeAttSlot;
    const def = id ? ATTACHMENTS[id] : null;
    const kindLabel: Record<string, string> = { dot: 'Red dot', holo: 'Holographic', magnified: 'Magnified', suppressor: 'Barrel', grip: 'Underbarrel', laser: 'Laser', light: 'Flashlight' };
    const note: Record<string, string> = {
      suppressor: 'Quiet shots, no tracer or flash',
      grip: 'Steadier hands',
      laser: 'Tighter hip fire. Everyone sees the beam',
      light: 'T switches it on and off',
    };
    const info = this.optionInfo;
    const cur = w.kind === 'gun' ? this.host.attachments(w.id) : {};
    const fitted = (cur[slot] ?? null) === id;
    info.innerHTML = `<div class="cz-info-h"><b></b>${fitted ? '<span class="tab-chip">FITTED</span>' : '<span class="cz-try"><i class="key-glyph cap">↵</i>FIT</span>'}</div><small></small>`;
    info.querySelector('b')!.textContent = def?.name ?? (slot === 'optic' ? 'Iron sights' : 'Nothing fitted');
    info.querySelector('small')!.textContent = def ? (note[def.kind] || kindLabel[def.kind] || '') : slot === 'optic' ? 'Just the gun\u2019s own sights' : 'Empty slot';
    if (slot === 'optic') info.insertAdjacentHTML('beforeend', `<div class="tab-zoom">${ICON.accuracy}<span>${def?.zoom ?? '1\u00d7'}</span><small>AIM ZOOM</small></div>`);
    // Every stat, with what this option would change against what's fitted now (green better, red worse).
    if (w.kind === 'gun') {
      const cand: AttachmentSet = { ...cur };
      if (id) cand[slot] = id;
      else delete cand[slot];
      const rows = statRows(gunStats(w, cur), gunStats(w, cand), false, true);
      rows.classList.add('cz-stats');
      info.append(rows);
    }
    if (slot !== 'optic') info.insertAdjacentHTML('beforeend', `<small class="tab-att-note">In a match: right away if you just spawned and haven\u2019t fired, otherwise on your next life</small>`);
  }

  private showPicker(slot: 0 | 1 | 2) {
    this.customSlot = null;
    this.home.hidden = true;
    this.custom.hidden = true;
    this.picker.hidden = false;
    this.pickerTitle.textContent = SLOT_NAMES[slot];
    this.grid.replaceChildren();
    this.cards.clear();
    const list: WeaponDef[] = slot === 0 ? PRIMARIES : slot === 1 ? SECONDARIES : [KARAMBIT];
    this.grid.scrollTop = 0;
    let lastClass = '';
    for (const w of list) {
      if (slot === 0 && w.kind === 'gun' && w.class !== lastClass) {
        lastClass = w.class;
        const lab = document.createElement('div');
        lab.className = 'tab-class';
        lab.textContent = CLASS_LABEL[w.class] ?? '';
        this.grid.append(lab);
      }
      this.grid.append(this.card(w, slot));
    }
    const ids = this.host.current();
    this.showDetail(WEAPONS[slot === 2 ? KARAMBIT.id : ids[slot]]!);
    this.refresh();
  }

  private card(w: WeaponDef, slot: 0 | 1 | 2): HTMLElement {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'tab-card';
    el.innerHTML = `<div class="tab-plate"><img alt=""></div><b></b>`;
    el.querySelector('b')!.textContent = w.name;
    if (w.kind === 'gun' && w.oneHit) el.insertAdjacentHTML('beforeend', `<i class="tab-dot" title="${w.oneHit === 'any' ? 'One hit kills' : 'One headshot kills'}"></i>`);
    showIcon(el.querySelector('img')!, weaponIcon(w.id));
    el.addEventListener('mouseenter', () => this.showDetail(w));
    el.addEventListener('focus', () => this.showDetail(w));
    el.addEventListener('click', () => {
      if (slot !== 2) {
        const ids = this.host.current();
        this.host.onPick(slot === 0 ? [w.id, ids[1]] : [ids[0], w.id]);
      }
      this.showHome();
    });
    this.cards.set(w.id, el);
    return el;
  }

  private showDetail(w: WeaponDef) {
    const d = this.detail;
    d.innerHTML = `<div class="tab-plate big"><img alt=""></div><div class="tab-d-name"><b></b><small></small></div>`;
    d.querySelector('b')!.textContent = w.name;
    d.querySelector('small')!.textContent = 'cs' in w ? w.cs : '';
    showIcon(d.querySelector('img')!, weaponIcon(w.id));
    if (w.kind === 'gun') this.gunDetail(d, w);
    else if (w.kind === 'melee') this.meleeDetail(d, w);
  }

  private gunDetail(d: HTMLElement, base: GunDef) {
    // Stats as you'd play it: with this gun's saved attachments (suppressor damage, grip/optic handling).
    const att = this.host.attachments(base.id);
    const g = effectiveGun(base, att.barrel === SUPPRESSOR);
    if (g.oneHit) d.insertAdjacentHTML('beforeend', `<div class="tab-rule">${ICON.damage}<span>${g.oneHit === 'any' ? 'ONE HIT KILLS' : 'ONE HEADSHOT KILLS'}</span></div>`);
    const ttk = document.createElement('div');
    ttk.className = 'tab-ttk';
    ttk.innerHTML = `<span title="Headshots to kill">${ICON.head}<b>${hits(g, 'head')}</b></span><span title="Body shots to kill">${ICON.body}<b>${hits(g, 'chest')}</b></span><span title="Magazine">${ICON.mag}<b>${g.magSize}</b></span>`;
    d.append(ttk);
    d.append(statRows(gunStats(base, att)));
  }

  private meleeDetail(d: HTMLElement, k: MeleeDef) {
    const ttk = document.createElement('div');
    ttk.className = 'tab-ttk';
    const slash = Math.ceil(100 / meleeDamage(k.slash.damage, 'chest', k.armorRatio));
    const stab = Math.ceil(100 / meleeDamage(k.stab.damage, 'chest', k.armorRatio));
    ttk.innerHTML = `<span title="Slashes to kill (LMB)">${ICON.body}<b>${slash}</b><small>LMB</small></span><span title="Stabs to kill (RMB)">${ICON.body}<b>${stab}</b><small>RMB</small></span>`;
    d.append(ttk);
    d.insertAdjacentHTML('beforeend', `<div class="tab-rule">${ICON.damage}<span>BACKSTAB KILLS</span></div>`);
  }
}
