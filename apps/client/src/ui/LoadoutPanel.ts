import {
  KARAMBIT,
  ONE_HIT_KILL,
  PRIMARIES,
  SECONDARIES,
  WEAPONS,
  bulletDamage,
  meleeDamage,
  type GunDef,
  type LoadoutIds,
  type MeleeDef,
  type WeaponDef,
} from '@blockops/shared';
import { weaponIcon } from './WeaponIcons.ts';

/**
 * Loadout "tablet" (B / Esc menu / death screen), styled after Bodycam's handheld screen in our
 * low-poly look: home = three big slots (primary / secondary / melee); clicking one opens a picker
 * grid with a hover detail panel (icon stat bars, hits to kill). No instruction text by design.
 */
export interface LoadoutHost {
  current(): LoadoutIds;
  onPick(ids: LoadoutIds): void;
  /** 'ready' = in your hands; 'pending' = you get it on respawn; 'equipping' = waiting for the server. */
  state(): 'ready' | 'pending' | 'equipping';
  /** Health per player in this room (practice: 100). */
  maxHp(): number;
  unlock(): void;
  relock(): void;
  enabled(): boolean;
}

// ------------------------------------------------------------------ icons (inline SVG, 24×24, stroke = currentColor)
const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${body}</svg>`;
const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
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
  battery: svg('<rect x="2" y="8" width="17" height="8"/><path d="M21 11v2"/><rect x="4" y="10" width="11" height="4" fill="currentColor" stroke="none"/>'),
  signal: svg('<path d="M4 20v-3M9 20v-7M14 20v-11M19 20V5"/>'),
  kevlar: svg('<path d="M7 3h3l2 2 2-2h3l3 4-2 3v11H6V10L4 7z"/><path d="M9 13h6"/>'),
  helmet: svg('<path d="M4 15a8 8 0 0 1 16 0v2H4z"/><path d="M12 7v4M4 17h17l1 2H7"/>'),
  health: svg('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'),
};

const SLOT_NAMES = ['PRIMARY', 'SECONDARY', 'MELEE'] as const;
const CLASS_LABEL: Record<string, string> = { rifle: 'RIFLES', sniper: 'SNIPERS', shotgun: 'SHOTGUNS', smg: 'SMGS', pistol: 'PISTOLS' };

// ------------------------------------------------------------------ stats (0..1 bars, from the shared defs)
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
function hits(g: GunDef, zone: 'head' | 'chest'): string {
  const d = bulletDamage(g, 10, zone);
  if (d >= ONE_HIT_KILL) return '1';
  return String(Math.ceil(100 / (d * (g.pellets ?? 1))));
}
function gunBars(g: GunDef): [keyof typeof ICON, string, number][] {
  const body = Math.min(100, bulletDamage(g, 10, 'chest') * (g.pellets ?? 1));
  const a = g.accuracy;
  const st = g.spread.stand;
  const firstSpread = a.type === 'shots' ? st[0] + st[1] * a.init : a.type === 'fixed' ? st[0] : st[0] + st[1] * (1 - a.init);
  const range = g.pellets ? clamp01(1 - 25 / (g.pelletRange ?? g.range)) : Math.pow(g.rangeMod, 40 / 12.5);
  return [
    ['damage', 'Damage', clamp01(body / 100)],
    ['rate', 'Fire rate', clamp01(g.rpm / 950)],
    ['accuracy', 'Accuracy', clamp01(1 - firstSpread / 0.045)],
    ['mobility', 'Mobility', clamp01((g.maxSpeed - 195) / 70)],
    ['range', 'Range', clamp01(range)],
  ];
}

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
  private kitSpeed!: HTMLElement;
  private cards = new Map<string, HTMLElement>();
  private pickingSlot: 0 | 1 | 2 | null = null;
  open = false;

  constructor(private host: LoadoutHost) {
    this.build();
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'KeyB' && (this.open || this.host.enabled())) {
          e.preventDefault();
          this.toggle();
        } else if (e.code === 'Escape' && this.open) {
          if (this.pickingSlot !== null) this.showHome();
          else this.toggle();
        }
      },
      true,
    );
  }

  toggle() {
    this.setOpen(!this.open);
    if (this.open) this.host.unlock();
    else this.host.relock();
  }

  setOpen(v: boolean) {
    this.open = v;
    this.root.hidden = !v;
    if (v) {
      this.showHome();
      this.screen.classList.remove('boot');
      void this.screen.offsetWidth;
      this.screen.classList.add('boot'); // little power-on flicker
    }
  }

  refresh() {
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
    tablet.className = 'tab';
    tablet.innerHTML = `<i class="tab-cam"></i><i class="tab-screw s1"></i><i class="tab-screw s2"></i><i class="tab-screw s3"></i><i class="tab-screw s4"></i>`;
    this.screen = document.createElement('div');
    this.screen.className = 'tab-screen';

    const bar = document.createElement('div');
    bar.className = 'tab-bar';
    bar.innerHTML = `<b>LOADOUT</b><span class="tab-bar-r">${ICON.signal}${ICON.battery}<button class="tab-x" title="Close">${ICON.close}</button></span>`;
    bar.querySelector('.tab-x')!.addEventListener('click', () => this.toggle());
    this.chip = document.createElement('div');
    this.chip.className = 'tab-chip';
    this.chip.hidden = true;
    bar.querySelector('b')!.after(this.chip);

    // Home: three big slots.
    this.home = document.createElement('div');
    this.home.className = 'tab-home';
    const slots = document.createElement('div');
    slots.className = 'tab-slots';
    for (let i = 0; i < 3; i++) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'tab-slot';
      tile.innerHTML = `<span class="tab-slot-k">${i + 1}</span><span class="tab-slot-n">${SLOT_NAMES[i]}</span><div class="tab-plate"><img alt=""></div><b></b><small></small>`;
      tile.addEventListener('click', () => this.showPicker(i as 0 | 1 | 2));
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
        <div class="tab-kit-i">${ICON.mobility}<div><b class="kit-speed">—</b><small>Move speed</small></div></div>
      </div>`;
    this.kitHp = kit.querySelector('.kit-hp')!;
    this.kitSpeed = kit.querySelector('.kit-speed')!;
    this.home.append(slots, kit);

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

    this.screen.append(bar, this.home, this.picker);
    tablet.append(this.screen);
    this.root.append(tablet);
  }

  private fillTile(tile: HTMLElement, w: WeaponDef) {
    const img = tile.querySelector('img')!;
    if (img.dataset.id !== w.id) {
      img.dataset.id = w.id;
      img.removeAttribute('src');
      void weaponIcon(w.id).then((url) => img.dataset.id === w.id && (img.src = url));
    }
    tile.querySelector('b')!.textContent = w.name;
    tile.querySelector('small')!.textContent = w.kind === 'gun' ? w.cs : '';
  }

  private showHome() {
    this.pickingSlot = null;
    this.home.hidden = false;
    this.picker.hidden = true;
    this.refresh();
  }

  private showPicker(slot: 0 | 1 | 2) {
    this.pickingSlot = slot;
    this.home.hidden = true;
    this.picker.hidden = false;
    this.pickerTitle.textContent = SLOT_NAMES[slot];
    this.grid.replaceChildren();
    this.cards.clear();
    const list: WeaponDef[] = slot === 0 ? PRIMARIES : slot === 1 ? SECONDARIES : [KARAMBIT];
    this.grid.classList.toggle('few', slot !== 0);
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
    const img = el.querySelector('img')!;
    void weaponIcon(w.id).then((url) => (img.src = url));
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
    d.querySelector('small')!.textContent = w.cs;
    void weaponIcon(w.id).then((url) => (d.querySelector('img')!.src = url));
    if (w.kind === 'gun') this.gunDetail(d, w);
    else this.meleeDetail(d, w);
  }

  private gunDetail(d: HTMLElement, g: GunDef) {
    if (g.oneHit) d.insertAdjacentHTML('beforeend', `<div class="tab-rule">${ICON.damage}<span>${g.oneHit === 'any' ? 'ONE HIT KILLS' : 'ONE HEADSHOT KILLS'}</span></div>`);
    const ttk = document.createElement('div');
    ttk.className = 'tab-ttk';
    ttk.innerHTML = `<span title="Headshots to kill">${ICON.head}<b>${hits(g, 'head')}</b></span><span title="Body shots to kill">${ICON.body}<b>${hits(g, 'chest')}</b></span><span title="Magazine">${ICON.mag}<b>${g.magSize}</b></span>`;
    d.append(ttk);
    const bars = document.createElement('div');
    bars.className = 'tab-bars';
    for (const [icon, label, v] of gunBars(g)) {
      const row = document.createElement('div');
      row.className = 'tab-barrow';
      row.title = label;
      row.innerHTML = `${ICON[icon]}<div class="tab-bar-t"><i style="width:${Math.round(v * 100)}%"></i></div>`;
      bars.append(row);
    }
    d.append(bars);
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
