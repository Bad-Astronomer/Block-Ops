/**
 * The Zombies HUD (HUD.md §2b "immersive", docs/hud-mockup.html → Zombies tab): the wave as a dark-red Roman numeral top
 * left, points top right with "+60" floaters, a "WAVE V" banner when a wave starts, and the break countdown with ready
 * state. Switching it on hides the TDM-only parts (score bar, minimap, kill feed). Its own small stylesheet, so the
 * shared HUD styles stay untouched.
 */
import { segBar } from './Segments.ts';
import { STIMS } from '@blockops/shared';

const CSS = `
#hud.zm #match-bar, #hud.zm #minimap, #hud.zm #killfeed { display: none !important; }
#zm-hud { position: absolute; inset: 0; pointer-events: none; font-family: inherit; }
#zm-wave { position: absolute; left: 22px; top: 46px; font-size: 40px; font-weight: 900; color: #b8231b;
  text-shadow: 0 2px 3px rgba(0,0,0,.7); letter-spacing: .04em; line-height: 1; }
#zm-break { position: absolute; left: 24px; top: 94px; font-size: 12px; font-weight: 800; letter-spacing: .12em; color: #c9c7c2;
  text-shadow: 0 1px 2px rgba(0,0,0,.8); line-height: 1.6; }
#zm-break b { color: #fff; font-variant-numeric: tabular-nums; }
#zm-break kbd { display: inline-block; min-width: 14px; padding: 0 4px; margin-right: 4px; border: 1px solid #6b6c70; border-radius: 3px;
  font: 800 10px/14px inherit; text-align: center; color: #fff; }
#zm-break .on { color: #d8423a; }
#zm-pts { position: absolute; right: 22px; top: 16px; font-size: 18px; font-weight: 800; font-variant-numeric: tabular-nums;
  opacity: .85; text-shadow: 0 1px 2px rgba(0,0,0,.8); text-align: right; }
#zm-gas { position: fixed; inset: 0; pointer-events: none; opacity: 0; backdrop-filter: blur(3px);
  background: radial-gradient(ellipse at center, rgba(90,110,30,.10) 30%, rgba(60,80,15,.55) 100%); }
.zm-float { position: absolute; right: 22px; top: 40px; font-size: 13px; font-weight: 800; color: #d6d4cf; opacity: 0;
  text-shadow: 0 1px 2px rgba(0,0,0,.8); animation: zm-float 1.1s ease-out forwards; }
.zm-float.big { color: #d8423a; }
@keyframes zm-float { 0% { opacity: 0; transform: translateY(0); } 15% { opacity: 1; } 100% { opacity: 0; transform: translateY(-26px); } }
#zm-banner { position: absolute; left: 50%; top: 26%; transform: translateX(-50%); font-size: 64px; font-weight: 900; color: #b8231b;
  letter-spacing: .08em; text-shadow: 0 3px 6px rgba(0,0,0,.8); opacity: 0; white-space: nowrap; }
#zm-banner small { display: block; text-align: center; font-size: 13px; letter-spacing: .3em; color: #c9c7c2; }
#zm-banner.show { animation: zm-banner 2.6s ease-out forwards; }
/* The key moments' titles stay three times as long (owner, 2026-12-18: there's a line under them to read). */
#zm-banner.show.long { animation-duration: 7.8s; }
@keyframes zm-banner { 0% { opacity: 0; transform: translateX(-50%) scale(1.15); } 12% { opacity: 1; transform: translateX(-50%) scale(1); }
  75% { opacity: 1; } 100% { opacity: 0; } }
#zm-prompt { position: absolute; left: 50%; bottom: 24%; transform: translateX(-50%); font-size: 15px; font-weight: 700; color: #ecebe8;
  text-shadow: 0 1px 3px rgba(0,0,0,.9); white-space: nowrap; letter-spacing: .02em; text-align: center; }
/* Prompts that matter (owner, 2026-12-16: a new area, a barricade, the generator): bigger, a tag in coloured caps over
   the line. No card or accent edge (owner: that reads as AI-made); a soft shadow with no edge keeps it readable.
   Small stuff (ammo, picking up, a gate you've already set): plain, smaller, a quiet italic line under it. */
#zm-prompt.major { padding: 12px 34px; font-size: 16px; background: radial-gradient(closest-side, rgba(0,0,0,.45), rgba(0,0,0,0)); }
#zm-prompt .tag { display: block; margin-bottom: 4px; font-size: 10px; font-weight: 900; letter-spacing: .26em; color: var(--acc); }
#zm-prompt.minor { font-size: 13px; font-weight: 600; color: #c9c7c2; }
#zm-prompt.minor kbd { font-size: 11px; line-height: 16px; border-color: #6c6e74; }
#zm-prompt .sub { display: block; margin-top: 3px; font-size: 11px; font-weight: 500; font-style: italic; letter-spacing: .03em; color: #8b8d93; }
#zm-prompt kbd { display: inline-block; padding: 0 6px; margin-right: 8px; border: 1px solid #8b8d93; border-radius: 3px; font: 800 12px/18px inherit; }
#zm-prompt .cost { margin-left: 10px; color: #ecebe8; font-variant-numeric: tabular-nums; }
#zm-prompt .cost.no { color: #d8423a; }
#zm-down { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  background: radial-gradient(ellipse at center, rgba(40,0,0,0) 35%, rgba(120,0,0,.55)); }
#zm-down b { font-size: 34px; font-weight: 900; letter-spacing: .1em; color: #d8423a; text-shadow: 0 2px 6px rgba(0,0,0,.9); }
#zm-down span { font-size: 14px; font-weight: 700; color: #ecebe8; letter-spacing: .06em; text-shadow: 0 1px 3px rgba(0,0,0,.9); }
/* Progress (holds, repairs, picking someone up): the game's segmented bar (ui/Segments.ts), never a continuous one. */
.seg-bar.zm-seg { display: grid; width: 220px; height: 5px; }
#zm-prompt .seg-bar.zm-seg { width: 150px; margin: 7px auto 0; }
#zm-revive { position: absolute; left: 50%; bottom: 30%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 6px;
  font-size: 13px; font-weight: 700; color: #ecebe8; text-shadow: 0 1px 3px rgba(0,0,0,.9); }
#zm-over { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  background: rgba(8,6,6,.78); pointer-events: none; }
#zm-over b { font-size: 56px; font-weight: 900; letter-spacing: .12em; color: #b8231b; text-shadow: 0 3px 8px rgba(0,0,0,.9); }
#zm-over b.win { color: #ecebe8; }
/* Stims (owner, 2026-12-17): in the health block, one flat white injector silhouette per stim carried (the grenade
   tiles' look: white with a coloured band), upright and tilted a little. */
#hp-stims { display: flex; align-items: center; gap: 2px; margin-left: 6px; }
#hp-stims svg { width: 14px; height: 28px; transform: rotate(14deg); opacity: 0.95; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.8)); }
#zm-down .stim kbd { display: inline-block; padding: 0 6px; margin-right: 8px; border: 1px solid #8b8d93; border-radius: 3px; font: 800 12px/18px inherit; }
#zm-over span { font-size: 16px; font-weight: 700; color: #ecebe8; letter-spacing: .05em; }
#zm-over small { font-size: 12px; color: #8b8d93; letter-spacing: .12em; margin-top: 14px; }
/* Alerts (owner, 2026-12-15: nicer than plain text): an icon in a ring, a small caps title and one line. No card or
   accent edge (owner, 2026-12-16); a soft edgeless shadow behind. Red only for danger, the mud in muted amber. */
.zm-alert { position: absolute; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 11px;
  padding: 14px 36px; background: radial-gradient(closest-side, rgba(0,0,0,.5), rgba(0,0,0,0));
  text-shadow: 0 1px 2px rgba(0,0,0,.8); animation: zm-alert-in .22s ease-out; pointer-events: none; white-space: nowrap; }
.zm-alert[hidden] { display: none; }
.zm-alert .ic { width: 32px; height: 32px; flex: none; border-radius: 50%; display: grid; place-items: center;
  background: color-mix(in srgb, var(--acc) 16%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--acc) 55%, transparent); }
.zm-alert .ic svg { width: 20px; height: 20px; }
.zm-alert .tx { display: flex; flex-direction: column; gap: 2px; }
.zm-alert b { font-size: 11px; font-weight: 900; letter-spacing: .2em; color: var(--acc); }
.zm-alert span { font-size: 13px; font-weight: 600; color: #ecebe8; letter-spacing: .02em; }
@keyframes zm-alert-in { from { opacity: 0; transform: translate(-50%, 6px); } to { opacity: 1; transform: translate(-50%, 0); } }
#zm-mud { bottom: 17%; --acc: #c9a36a; }
/* In the open (owner, 2026-12-18): a quiet heads-up, warm grey, nothing like the barrage's. */
#zm-exp { top: 19%; --acc: #cdb79a; }
#zm-exp b { font-size: 10px; }
#zm-exp span { font-size: 12px; color: #c9c7c2; }
/* The barrage (owner, 2026-12-18: very clear, but smaller than the red titles): its own look, a big countdown. */
#zm-bar { position: absolute; left: 50%; top: 10%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center;
  gap: 2px; padding: 16px 60px 18px; background: radial-gradient(closest-side, rgba(20,0,0,.62), rgba(0,0,0,0));
  text-shadow: 0 2px 4px rgba(0,0,0,.9); pointer-events: none; white-space: nowrap; animation: zm-alert-in .22s ease-out; }
#zm-bar[hidden] { display: none; }
#zm-bar .n { font-size: 34px; font-weight: 900; line-height: 1; color: #ecebe8; font-variant-numeric: tabular-nums; }
#zm-bar b { font-size: 26px; font-weight: 900; letter-spacing: .16em; line-height: 1.15; color: #e0533f; }
#zm-bar > span { margin-top: 2px; font-size: 12px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: #c9c7c2; }
#zm-cross { top: 11%; --acc: #b5c45e; }
.zm-mark.ico.down { background: rgba(120,20,16,.8); border-color: rgba(255,150,130,.5); color: #fff; animation: zm-down 1s ease-in-out infinite; }
@keyframes zm-down { 50% { box-shadow: 0 0 12px rgba(224,83,63,.6); } }
.zm-mark.ico.way { border-color: rgba(181,196,94,.6); color: #d4e08a; }
#zm-break .obj { display: block; color: #f0d48a; letter-spacing: .14em; }
#zm-break .obj small { display: block; margin-top: 3px; font-size: 11px; font-weight: 600; letter-spacing: .04em; color: #9a988f; }
@keyframes zm-pulse { 50% { box-shadow: inset 0 0 0 1px #e0533f, 0 0 14px rgba(224,83,63,.55); } }
.zm-mark.ico { align-items: center; gap: 5px; padding: 3px 8px 3px 5px; font-size: 10px; font-weight: 800; letter-spacing: .16em;
  color: #c9c7c2; border: 1px solid rgba(236,235,232,.14); }
.zm-mark.ico svg { width: 16px; height: 16px; flex: none; }
.zm-mark.ico.open { background: rgba(120,20,16,.78); border-color: rgba(255,150,130,.45); color: #fff; }
.zm-mark.ico.power { border-color: rgba(232,195,90,.6); color: #f0d48a; animation: zm-poi 1.6s ease-in-out infinite; }
@keyframes zm-poi { 50% { box-shadow: 0 0 12px rgba(232,195,90,.45); } }
#zm-marks { position: absolute; inset: 0; pointer-events: none; }
/* An objective off screen (owner, 2026-12-18): pinned to the edge, an arrow pointing the way to turn. */
.zm-mark .arr { display: none; position: absolute; left: 50%; top: 50%; width: 0; height: 0;
  border-left: 11px solid currentColor; border-top: 7px solid transparent; border-bottom: 7px solid transparent;
  filter: drop-shadow(0 1px 2px rgba(0,0,0,.85)); }
.zm-mark.edge .arr { display: block; }
.zm-mark.edge { background: rgba(12,10,8,.72); }
.zm-mark.ico.mg { border-color: rgba(201,199,194,.4); color: #ecebe8; }
/* On a machine gun (owner, 2026-12-16): its heat as a segmented bar under the crosshair; red and "TOO HOT" when it locks. */
#zm-mg { position: absolute; left: 50%; bottom: 33%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 5px;
  font-size: 10px; font-weight: 900; letter-spacing: .24em; color: #c9c7c2; text-shadow: 0 1px 2px rgba(0,0,0,.8); pointer-events: none; }
#zm-mg[hidden] { display: none; }
#zm-mg .seg-bar { display: grid; width: 180px; height: 5px; }
#zm-mg .seg-bar i.on { background: #d6d4cf; }
#zm-mg.hot .seg-bar i.on { background: #e0533f; }
#zm-mg.over { color: #e0533f; animation: zm-blink .5s steps(2) infinite; }
#zm-mg.over .seg-bar i.on { background: #e0533f; }
@keyframes zm-blink { 50% { opacity: .45; } }
.zm-mark { position: absolute; left: 0; top: 0; display: flex; gap: 3px; padding: 4px 6px; border-radius: 3px;
  background: rgba(12,10,8,.55); transform: translate(-50%, -100%); }
.zm-mark i { display: block; width: 5px; height: 12px; border-radius: 1px; background: #ecebe8; opacity: .9; }
.zm-mark i.gone { background: transparent; box-shadow: inset 0 0 0 1px rgba(236,235,232,.45); }
.zm-mark.open { background: rgba(120,20,16,.75); }
.zm-mark.open i { background: transparent; box-shadow: inset 0 0 0 1px rgba(255,190,180,.7); }
`;

function roman(n: number): string {
  if (n <= 0) return '';
  const table: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, r] of table) while (n >= v) { s += r; n -= v; }
  return s;
}

/** Titles for the objectives (see onState): 1 the bunker's generator, 3 the north's, 4 the telephone, 5–7 the finale. */
const OBJECTIVE_BANNERS: Record<number, string> = {
  1: 'START THE GENERATOR<small>IT OPENS THE BUNKER DOORS</small>',
  3: 'START THE GENERATOR<small>IT POWERS THE FIELD TELEPHONE</small>',
  4: 'CALL FOR EXTRACTION<small>CRANK THE FIELD TELEPHONE</small>',
  5: 'CHOPPER INBOUND<small>SHELLING HAS STOPPED. GET UP TOP FOR EXTRACTION</small>',
  // (6, the Major: his title comes after his scream, with the music: Game.bossCue, owner 2026-12-19.)
  7: 'EXTRACTION<small>GET TO THE HELICOPTER</small>',
};

export class ZombiesHud {
  private root: HTMLDivElement | null = null;
  private wave!: HTMLDivElement;
  private brk!: HTMLDivElement;
  private pts!: HTMLDivElement;
  private banner!: HTMLDivElement;
  private lastWave = 0;
  private phase = 0;
  /** A wave is on (not the break). */
  get inWave(): boolean {
    return this.phase === 1;
  }
  private points = 0;
  /** The wave's cleared but the barrage is still coming: the horn waits for it. */
  private clearPending = false;
  private iReady = false;

  /** A wave starts (true) or is cleared (false): the horn (Game wires it to the sound). */
  onWave: (start: boolean) => void = () => {};

  /** 'zhud' [wave, phase (0 break, 1 wave), break seconds left, ready, standing]. Turns the Zombies HUD on. */
  onState(m: number[]) {
    if (!Array.isArray(m)) return;
    this.activate();
    const [wave = 0, phase = 0, left = 0, ready = 0, standing = 0, objective = 0] = m;
    // Wave cleared: the horn sounds once the barrage is over (owner, 2026-12-16: it drowned it out), a moment after it lands.
    if (phase === 0 && this.phase === 1 && wave > 0 && wave === this.lastWave) {
      if (objective === 2) this.clearPending = true;
      else this.onWave(false);
    }
    if (this.clearPending && objective !== 2) {
      this.clearPending = false;
      setTimeout(() => this.onWave(false), 1800);
    }
    this.phase = phase;
    if (wave === 0) this.clearOver();
    this.wave.textContent = roman(wave);
    // The campaign's key moments get a title like a wave's (owner, 2026-12-18): each generator once it's the objective
    // (after the wave and its barrage), the call for extraction, then the finale's.
    if (objective !== this.lastObjective) {
      const banner = OBJECTIVE_BANNERS[objective];
      if (banner) this.showBanner(banner, true);
      this.lastObjective = objective;
    }
    if (objective >= 3) {
      const card: Record<number, string> = {
        3: '<span class="obj">START THE GENERATOR<small>In the command dugout. It powers the field telephone</small></span>',
        4: '<span class="obj">CRANK THE FIELD TELEPHONE<small>In the command dugout. Call for extraction</small></span>',
        5: `<span class="obj">GET UP TOP <b>${ready} / ${standing}</b><small>The shelling has stopped. Everyone has to be out</small></span>`,
        6: left > 0 ? `<span class="obj">KILL THE MAJOR<small>Air support in ${left} s</small></span>` : '<span class="obj">KILL THE MAJOR<small>Air support is here</small></span>',
        7: `<span class="obj">GET TO THE HELICOPTER <b>${ready} / ${standing}</b><small>Everyone standing has to be in the ring</small></span>`,
        9: '<span class="obj">GET TO THE NORTH SIDE<small>Through the bunker, before the gas</small></span>',
      };
      this.brk.innerHTML = card[objective] ?? '';
      this.brk.hidden = !card[objective];
      this.lastWave = wave;
      return;
    }
    if (phase === 0 && objective === 2) {
      // The barrage is on: its own card says it all; the break (and its clock) starts once it's over.
      this.brk.hidden = true;
    } else if (phase === 0 && objective === 1) {
      // The next wave waits for the generator (owner, 2026-12-16).
      this.brk.innerHTML = '<span class="obj">START THE GENERATOR<small>The next wave waits for it</small></span>';
      this.brk.hidden = false;
    } else if (phase === 0) {
      const title = wave === 0 ? 'FIRST WAVE IN' : 'NEXT WAVE IN';
      this.brk.innerHTML = `${title} <b>${left}</b><br><kbd>F</kbd><span class="${this.iReady ? 'on' : ''}">${this.iReady ? 'READY' : 'READY UP'}</span> · ${ready} / ${standing}`;
      this.brk.hidden = false;
    } else {
      this.brk.hidden = true;
      this.iReady = false;
    }
    if (wave !== this.lastWave && phase === 1) {
      this.showBanner(`WAVE ${roman(wave)}<small>THEY'RE COMING</small>`);
      this.onWave(true);
    }
    this.lastWave = wave;
  }

  /** A key moment's title from outside (the Major's second phase): big, with a line under it, up a while. */
  title(html: string) {
    this.showBanner(html, true);
  }

  /** The big title in the middle of the screen (a wave, a key moment). */
  private showBanner(html: string, long = false) {
    this.banner.innerHTML = html;
    this.banner.classList.toggle('long', long);
    this.banner.classList.remove('show');
    void this.banner.offsetWidth; // restart the animation
    this.banner.classList.add('show');
  }

  /** 'zpts' [points, change]. */
  onPoints(m: number[]) {
    if (!Array.isArray(m)) return;
    this.activate();
    const [v = 0, d = 0] = m;
    this.points = v;
    this.pts.textContent = v.toLocaleString('en-US');
    if (d) {
      const f = document.createElement('div');
      f.className = 'zm-float' + (d >= 100 ? ' big' : '');
      f.textContent = (d > 0 ? '+' : '') + d;
      this.root!.append(f);
      setTimeout(() => f.remove(), 1200);
    }
  }

  /** The local player pressed F (the server confirms through the ready count). */
  toggledReady() {
    this.iReady = !this.iReady;
  }

  get active(): boolean {
    return !!this.root;
  }

  private activate() {
    if (this.root) return;
    const hud = document.getElementById('hud')!;
    if (!document.getElementById('zm-hud-css')) {
      const st = document.createElement('style');
      st.id = 'zm-hud-css';
      st.textContent = CSS;
      document.head.append(st);
    }
    hud.classList.add('zm');
    const root = document.createElement('div');
    root.id = 'zm-hud';
    root.innerHTML = '<div id="zm-wave"></div><div id="zm-break" hidden></div><div id="zm-pts"></div><div id="zm-banner"></div>' +
      '<div id="zm-gas" hidden></div><div id="zm-marks"></div><div id="zm-exp" class="zm-alert" hidden></div><div id="zm-bar" hidden></div><div id="zm-cross" class="zm-alert" hidden></div><div id="zm-mud" class="zm-alert" hidden></div><div id="zm-mg" hidden></div><div id="zm-prompt" hidden></div><div id="zm-revive" hidden></div><div id="zm-down" hidden></div><div id="zm-over" hidden></div>';
    hud.append(root);
    this.root = root;
    this.wave = root.querySelector('#zm-wave')!;
    this.brk = root.querySelector('#zm-break')!;
    this.pts = root.querySelector('#zm-pts')!;
    this.banner = root.querySelector('#zm-banner')!;
    this.pts.textContent = this.points.toLocaleString('en-US');
  }

  get pointsNow(): number {
    return this.points;
  }

  private el(id: string): HTMLElement | null {
    return this.root?.querySelector('#' + id) ?? null;
  }

  private mud = false;
  private marks: { el: HTMLDivElement; n: number; key: string; arr: HTMLElement | null; w: number; h: number; edge: boolean; ang: number }[] = [];
  /**
   * Barricades that need attention, on screen: one pip per plank left; red once it's open. `list` = screen positions
   * (px) and planks; the rest of the pool hides.
   */
  setBreachMarks(list: readonly { x: number; y: number; n: number; kind?: string; label?: string; edge?: boolean; ang?: number }[], count: number) {
    const box = this.el('zm-marks');
    if (!box) return;
    while (this.marks.length < count) {
      const el = document.createElement('div');
      el.className = 'zm-mark';
      box.appendChild(el);
      this.marks.push({ el, n: -1, key: '', arr: null, w: 0, h: 0, edge: false, ang: 0 });
    }
    this.marks.forEach((m, k) => {
      const item = k < count ? list[k] : undefined;
      if (!item) { if (m.el.style.display !== 'none') m.el.style.display = 'none'; return; }
      m.el.style.display = '';
      // Objectives off screen sit on its edge, centred on the spot, with an arrow out the side they're on.
      const edge = !!item.edge;
      m.el.style.transform = `translate(${Math.round(item.x)}px, ${Math.round(item.y)}px) translate(-50%, ${edge ? '-50%' : '-100%'})`;
      // Barricades: five plank pips. Exit gates: a gate icon, shut (grey) or open (red). The airdrop: a crate under a
      // canopy and how far it is.
      const kind = item.kind ?? 'breach';
      const key = kind === 'breach' ? `b${item.n}` : `${kind}|${item.label ?? ''}`;
      if (key !== m.key) {
        m.key = key;
        m.el.classList.toggle('ico', kind !== 'breach');
        m.el.classList.toggle('open', kind === 'gate-open' || (kind === 'breach' && item.n === 0));
        m.el.classList.toggle('power', kind === 'power');
        m.el.classList.toggle('way', kind === 'way');
        m.el.classList.toggle('down', kind === 'down');
        m.el.classList.toggle('mg', kind === 'mg');
        if (kind === 'breach') m.el.innerHTML = Array.from({ length: 5 }, (_, i) => (i < item.n ? '<i></i>' : '<i class="gone"></i>')).join('');
        else if (kind === 'gate-open') m.el.innerHTML = GATE_OPEN_ICON + '<span>OPEN</span>';
        else if (kind === 'gate-shut') m.el.innerHTML = GATE_SHUT_ICON + '<span>SHUT</span>';
        else if (kind === 'power') m.el.innerHTML = POWER_ICON + `<span>${esc(item.label ?? '')}</span>`;
        else if (kind === 'way') m.el.innerHTML = WAY_ICON + `<span>${esc(item.label ?? '')}</span>`;
        else if (kind === 'down') m.el.innerHTML = SKULL_ICON + `<span>${esc(item.label ?? '')}</span>`;
        else if (kind === 'mg') m.el.innerHTML = MG_ICON + `<span>${esc(item.label ?? '')}</span>`;
        else if (kind === 'ammo') m.el.innerHTML = AMMO_ICON + `<span>${esc(item.label ?? '')}</span>`;
        else m.el.innerHTML = SUPPLY_ICON + `<span>${esc(item.label ?? '')}</span>`;
        m.arr = null;
        m.w = 0;
      }
      if (edge !== m.edge) {
        m.edge = edge;
        m.el.classList.toggle('edge', edge);
      }
      if (edge) {
        if (!m.arr) {
          m.arr = document.createElement('em');
          m.arr.className = 'arr';
          m.el.appendChild(m.arr);
        }
        if (!m.w) { m.w = m.el.offsetWidth; m.h = m.el.offsetHeight; }
        const a = item.ang ?? 0;
        if (Math.abs(a - m.ang) > 0.01 || !m.arr.style.transform) {
          m.ang = a;
          const c = Math.cos(a), s = Math.sin(a);
          // (Just outside the marker's box, on the side it points: an ellipse round it.)
          m.arr.style.transform = `translate(${Math.round(c * (m.w / 2 + 9))}px, ${Math.round(s * (m.h / 2 + 9))}px) translate(-50%, -50%) rotate(${a.toFixed(3)}rad)`;
        }
      }
    });
  }
  private exposed = false;
  /** Out in the open during a wave (owner, 2026-12-15): warn that the artillery will find you. */
  setExposed(on: boolean) {
    if (on === this.exposed) return;
    this.exposed = on;
    const el = this.el('zm-exp');
    if (!el) return;
    // (Owner, 2026-12-18: not as if the guns were after you, and nothing like the barrage's warning.)
    if (on && !el.innerHTML) el.innerHTML = `<div class="ic">${SHELL_ICON_QUIET}</div><div class="tx"><b>IN THE OPEN</b><span>Shells land up here. You could get caught in them</span></div>`;
    el.hidden = !on || this.overShown;
  }

  private barTimer = 0;
  /**
   * The barrage at the end of a wave (owner, 2026-12-16): `secs` until it lands (0 = none). Counts down here; anyone
   * still up top when it hits is killed.
   */
  setBarrage(secs: number) {
    this.activate();
    const el = this.el('zm-bar');
    if (!el) return;
    clearInterval(this.barTimer);
    if (secs <= 0) { el.hidden = true; return; }
    const until = performance.now() + secs * 1000;
    const draw = () => {
      const left = Math.ceil((until - performance.now()) / 1000);
      if (left <= 0) { el.hidden = true; clearInterval(this.barTimer); return; }
      // (Owner, 2026-12-18: no icons, serious; the countdown on top, the title, the line under it as everywhere else.)
      el.innerHTML = `<div class="n">${left}</div><b>BARRAGE INCOMING</b><span>Get into the trenches</span>`;
      el.hidden = this.overShown;
    };
    draw();
    this.barTimer = window.setInterval(draw, 200);
  }

  private crossing = false;
  /** The Crossing (owner, 2026-12-16): the gas is coming and you're still south of the north door. */
  setCrossing(on: boolean) {
    if (on === this.crossing) return;
    this.crossing = on;
    const el = this.el('zm-cross');
    if (!el) return;
    if (on && !el.innerHTML) el.innerHTML = `<div class="ic">${GAS_ICON}</div><div class="tx"><b>POISON GAS</b><span>Get through the bunker to the north side</span></div>`;
    el.hidden = !on || this.overShown;
  }

  private mgKey = '';
  /** On a machine gun: its heat (0..1) and whether it's locked up too hot; null when you're not on one. */
  setMg(h: { heat: number; over: boolean } | null) {
    const el = this.el('zm-mg');
    if (!el) return;
    const lit = h ? Math.round(h.heat * 20) : -1;
    const key = h && !this.overShown ? `${lit}|${h.over}` : '';
    if (key === this.mgKey) return;
    this.mgKey = key;
    el.hidden = !key;
    if (!h || !key) return;
    el.className = h.over ? 'over' : h.heat > 0.75 ? 'hot' : '';
    el.innerHTML = `<span>${h.over ? 'TOO HOT' : 'HEAT'}</span>${segBar(h.heat, 20)}`;
  }

  /** Deep mud underfoot (Zombies): a warning while you're in it. */
  setMud(on: boolean) {
    if (on === this.mud) return;
    this.mud = on;
    const el = this.el('zm-mud');
    if (!el) return;
    if (on && !el.innerHTML) el.innerHTML = `<div class="ic">${MUD_ICON}</div><div class="tx"><b>DEEP MUD</b><span>You can't run in this</span></div>`;
    el.hidden = !on;
  }

  private promptKey = '';
  /** What E does right here (ZombiesWorld.prompt), or nothing. */
  setPrompt(p: { key: string; text: string; cost?: number; ok: boolean; progress?: number; kind?: string; tag?: string; sub?: string } | null, hidden = false) {
    const el = this.el('zm-prompt');
    if (!el) return;
    const prog = p?.progress !== undefined && p.progress >= 0 ? Math.round(p.progress * 20) / 20 : -1;
    const key = p && !hidden && !this.overShown ? `${p.key}|${p.text}|${p.cost}|${p.ok}|${prog}|${p.kind}|${p.sub}` : '';
    if (key === this.promptKey) return;
    this.promptKey = key;
    el.hidden = !key;
    if (!p || !key) return;
    const cost = p.cost !== undefined ? `<span class="cost${p.ok ? '' : ' no'}">${p.cost.toLocaleString('en-US')}</span>` : '';
    const bar = prog >= 0 ? segBar(prog, 10, 'zm-seg') : '';
    const kind = p.kind ?? 'use';
    const major = PROMPT_TAGS[kind];
    el.className = major ? 'major' : 'minor';
    el.style.setProperty('--acc', major?.[1] ?? '#8b8d93');
    const kbd = p.key ? `<kbd>${p.key}</kbd>` : '';
    const tag = major ? `<span class="tag">${esc(p.tag ?? major[0])}</span>` : '';
    const sub = !major && p.sub ? `<span class="sub">${esc(p.sub)}</span>` : '';
    el.innerHTML = `${tag}${kbd}${esc(p.text)}${cost}${sub}${bar}`;
  }

  /** Stims you carry (owner, 2026-12-17): shown under your points, and on the down card. */
  private stimCount = 0;
  setStims(n: number) {
    this.activate();
    this.stimCount = n;
    // In the health block (bottom-left), after the bar: STIMS.max slots, the ones you carry lit.
    const hp = document.getElementById('hp');
    if (!hp) return;
    let el = document.getElementById('hp-stims');
    if (!el) {
      el = document.createElement('div');
      el.id = 'hp-stims';
      hp.append(el);
    }
    // One injector per stim carried (owner, 2026-12-17: just the icons, upright and tilted a little; none, nothing).
    el.hidden = n <= 0;
    el.innerHTML = STIM_SILHOUETTE.repeat(Math.max(0, Math.min(n, STIMS.max)));
  }

  /** 'zdown' [down 0/1, seconds left, being picked up 0..1, using a stim 0..1]. */
  onDown(m: number[]) {
    this.activate();
    const el = this.el('zm-down');
    if (!el) return;
    const [down = 0, secs = 0, prog = 0, stim = 0] = m;
    this.downed = down === 1;
    el.hidden = !this.downed || this.overShown;
    if (!this.downed) return;
    const stimLine = this.stimCount > 0
      ? (stim > 0 ? `<span>Using a stim</span>${segBar(stim, 12, 'zm-seg')}` : `<span class="stim"><kbd>E</kbd> Hold to use a stim · ${this.stimCount} left</span>`)
      : '';
    el.innerHTML = prog > 0
      ? `<b>YOU'RE DOWN</b><span>Someone's getting you up</span>${segBar(prog, 12, 'zm-seg')}`
      : stim > 0 ? `<b>YOU'RE DOWN</b>${stimLine}`
      : `<b>YOU'RE DOWN</b><span>Bleeding out in ${secs}</span>${stimLine}<span style="opacity:.7">Hang on, a teammate can pick you up</span>`;
  }
  downed = false;

  /** 'zrev' [their id, progress 0..1 or −1 when you stop]. */
  onRevive(m: number[], name: string) {
    const el = this.el('zm-revive');
    if (!el) return;
    const p = m[1] ?? -1;
    el.hidden = p < 0;
    if (p >= 0) el.innerHTML = `Picking up ${esc(name)}${segBar(p, 12, 'zm-seg')}`;
  }

  /** 'zover' [wave, kills, …]: the line fell. Shows until the new game starts. */
  onOver(m: number[]) {
    this.activate();
    const el = this.el('zm-over');
    if (!el) return;
    const [wave = 0, kills = 0] = m;
    const held = wave <= 1 ? "You didn't make it past the first wave" : `You held out for ${wave - 1} wave${wave - 1 === 1 ? '' : 's'}`;
    el.innerHTML = `<b>THE LINE FELL</b><span>${held}</span><span>${kills} dead put back in the ground</span><small>A NEW GAME STARTS IN A FEW SECONDS</small>`;
    el.hidden = false;
    this.overShown = true;
    // The end screen stands alone: no "you're down", prompts or warnings under it.
    for (const id of ['zm-down', 'zm-prompt', 'zm-revive', 'zm-mud', 'zm-exp', 'zm-bar', 'zm-cross', 'zm-mg']) { const o = this.el(id); if (o) o.hidden = true; }
    this.promptKey = '';
  }
  private overShown = false;
  private lastObjective = 0;

  /** 'zwin' [waves, kills, seconds, id, points, ...]: extracted. `name` finds a player's name. */
  onWin(m: number[], name: (id: number) => string) {
    this.activate();
    const el = this.el('zm-over');
    if (!el) return;
    const [wave = 0, kills = 0, secs = 0] = m;
    const mins = Math.floor(secs / 60), rest = secs % 60;
    const rows: string[] = [];
    for (let i = 3; i + 1 < m.length; i += 2) rows.push(`<span>${esc(name(m[i]!))} · ${(m[i + 1] ?? 0).toLocaleString('en-US')} points</span>`);
    el.innerHTML = `<b class="win">EXTRACTED</b><span>${wave} waves held, the Major put down</span><span>${kills.toLocaleString('en-US')} dead put back in the ground · ${mins}:${String(rest).padStart(2, '0')}</span>${rows.join('')}<small>A NEW GAME STARTS IN A FEW SECONDS</small>`;
    el.hidden = false;
    this.overShown = true;
    for (const id of ['zm-down', 'zm-prompt', 'zm-revive', 'zm-mud', 'zm-exp', 'zm-bar', 'zm-cross', 'zm-mg']) { const o = this.el(id); if (o) o.hidden = true; }
    this.promptKey = '';
    this.brk.hidden = true;
  }
  /** A new game started (wave back to 0), or a checkpoint resumed: clear the end screen. */
  clearOver() {
    if (!this.overShown) return;
    this.overShown = false;
    const el = this.el('zm-over');
    if (el) el.hidden = true;
  }

  /** A Gasser's cloud: your view blurs and greens, `k` 0…1 (fades out as it wears off). */
  setGas(k: number) {
    const el = this.root?.querySelector<HTMLElement>('#zm-gas');
    if (!el) return;
    const on = k > 0.01;
    if (el.hidden === on) el.hidden = !on; // no backdrop blur at all while it's off (it costs a full-screen pass)
    if (on) el.style.opacity = k.toFixed(2);
  }

  /** Leaving the room: back to the normal HUD. */
  dispose() {
    this.root?.remove();
    this.root = null;
    document.getElementById('hud')?.classList.remove('zm');
    // Everything cached against the old root goes with it. The marker pool especially: its elements lived inside the
    // removed root, so keeping them meant the next game (map vote, matchmaking, rejoin) drew its barricade / gate / MG /
    // airdrop markers into detached nodes and none showed. The same goes for the "already showing" flags below, which
    // would otherwise skip the first update in the new game.
    this.marks = [];
    clearInterval(this.barTimer);
    this.lastWave = 0;
    this.phase = 0;
    this.clearPending = false;
    this.iReady = false;
    this.downed = false;
    this.overShown = false;
    this.promptKey = '';
    this.mgKey = '';
    this.mud = false;
    this.exposed = false;
    this.crossing = false;
  }
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A shell falling with its whistle lines (the artillery warning). */
const SHELL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#e0533f" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M14.5 4.5c2.5-1 4.5-.5 5 0s1 2.5 0 5l-7 7-5-5z" fill="rgba(224,83,63,.2)"/><path d="M7.5 11.5l5 5-2 2-5-5z"/>' +
  '<path d="M4 15l-1.5 1.5M6 17.5L4.5 19M8.5 20l-1.5 1.5"/></svg>';
/** The same shell in warm grey (the quiet warning: in the open). */
const SHELL_ICON_QUIET = SHELL_ICON.replace(/#e0533f/g, '#cdb79a').replace('224,83,63', '205,183,154');
/** An exit gate, shut: two posts with the wire frame across. */
const GATE_SHUT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#c9c7c2" stroke-width="1.8" stroke-linecap="round">' +
  '<path d="M4 3v18M20 3v18M4 7h16M7 7l10 10M17 7L7 17M4 17h16"/></svg>';
/** An exit gate, open: the posts, the frame swung back, an arrow up through the gap. */
const GATE_OPEN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M4 3v18M20 3v18M4 7l5-3v13l-5 3"/><path d="M14 17V8M11 11l3-3 3 3"/></svg>';
/** The generator: a lightning bolt. */
const POWER_ICON = '<svg viewBox="0 0 24 24" fill="rgba(240,212,138,.25)" stroke="#f0d48a" stroke-width="1.8" stroke-linejoin="round"><path d="M13.5 2.5 5 13.5h6l-1.5 8 8.5-11h-6z"/></svg>';
/** A teammate down: a skull. */
const SKULL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3c-4.4 0-7.5 3-7.5 7 0 2.3 1 4 2.5 5v3h10v-3c1.5-1 2.5-2.7 2.5-5 0-4-3.1-7-7.5-7z" fill="rgba(255,255,255,.12)"/><circle cx="9" cy="11" r="1.6" fill="#fff"/><circle cx="15" cy="11" r="1.6" fill="#fff"/><path d="M10 18v3M14 18v3"/></svg>';
/** The way north (the Crossing): an arrow going on through a door. */
const WAY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#d4e08a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V5h7v16"/><path d="M10 13h11M17 9l4 4-4 4"/></svg>';
/** The gas (the Crossing): a cloud with drips. */
const GAS_ICON = '<svg viewBox="0 0 24 24" fill="rgba(181,196,94,.2)" stroke="#b5c45e" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 15a4 4 0 0 1 .5-8A5 5 0 0 1 17 8a3.5 3.5 0 0 1 0 7z"/><path d="M9 18v2M13 18v3M16 18v1.5" fill="none"/></svg>';
/** Prompts with a card: [tag, accent]. Kinds not here are the small, plain ones. */
const PROMPT_TAGS: Record<string, [string, string]> = {
  area: ['NEW AREA', '#d8b96a'],
  power: ['GENERATOR', '#e8c35a'],
  repair: ['BARRICADE', '#e0533f'],
  revive: ['TEAMMATE DOWN', '#e0533f'],
  weapon: ['WEAPON', '#c9c7c2'],
  supplies: ['SUPPLIES', '#c9c7c2'],
};
/** A machine gun on its tripod. */
const MG_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#ecebe8" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M3 9h13v4H3z"/><path d="M16 10.5h5"/><path d="M7 13l-3 7M9 13l3 7M8 13v7"/><path d="M5 9V7h4v2"/></svg>';
/** The airdrop: a crate under its canopy. */
/** The helicopter's ammo drop: three rounds standing up. */
const AMMO_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#ecebe8" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M5 21V10l1.5-4L8 10v11zM10.5 21V10L12 6l1.5 4v11zM16 21V10l1.5-4L19 10v11z"/><path d="M4 21h16"/></svg>';
const SUPPLY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#ecebe8" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M4 9a8 6 0 0 1 16 0z" fill="rgba(236,235,232,.12)"/><path d="M5 9l5 7M19 9l-5 7M12 9v7"/><rect x="8.5" y="16" width="7" height="5" rx=".5"/></svg>';
/** A boot sunk to the ankle in mud. */
const MUD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#d9c9a8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M9 3v8l-3 3v2h9l2-2v-2l-3-1V3z" fill="rgba(217,201,168,.15)"/>' +
  '<path d="M2 17c2-1.4 3.5-1.4 5 0s3 1.4 5 0 3.5-1.4 5 0 3 1.4 5 0"/>' +
  '<path d="M2 21c2-1.4 3.5-1.4 5 0s3 1.4 5 0 3.5-1.4 5 0 3 1.4 5 0"/></svg>';

/**
 * A stim's HUD silhouette, like the grenade tiles' (flat white with a coloured band): an auto-injector standing up,
 * the red safety cap on top, the body with its grip ridges, the needle's guard at the bottom.
 */
const STIM_SILHOUETTE = '<svg viewBox="0 0 14 28"><rect x="3" y="1" width="8" height="8.5" rx="2.2" fill="#d8423a"/><g fill="#fff"><rect x="3.7" y="8.5" width="6.6" height="14" rx="2.2"/><rect x="5.3" y="21.5" width="3.4" height="5" rx="1.2"/></g><g fill="rgba(0,0,0,.3)"><rect x="3.7" y="12.5" width="6.6" height="1.3"/><rect x="3.7" y="15.3" width="6.6" height="1.3"/></g></svg>';
