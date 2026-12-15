/**
 * The Zombies HUD (HUD.md §2b "immersive", docs/hud-mockup.html → Zombies tab): the wave as a dark-red Roman numeral top
 * left, points top right with "+60" floaters, a "WAVE V" banner when a wave starts, and the break countdown with ready
 * state. Switching it on hides the TDM-only parts (score bar, minimap, kill feed). Its own small stylesheet, so the
 * shared HUD styles stay untouched.
 */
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
@keyframes zm-banner { 0% { opacity: 0; transform: translateX(-50%) scale(1.15); } 12% { opacity: 1; transform: translateX(-50%) scale(1); }
  75% { opacity: 1; } 100% { opacity: 0; } }
#zm-prompt { position: absolute; left: 50%; bottom: 24%; transform: translateX(-50%); font-size: 15px; font-weight: 700; color: #ecebe8;
  text-shadow: 0 1px 3px rgba(0,0,0,.9); white-space: nowrap; letter-spacing: .02em; }
#zm-prompt kbd { display: inline-block; padding: 0 6px; margin-right: 8px; border: 1px solid #8b8d93; border-radius: 3px; font: 800 12px/18px inherit; }
#zm-prompt .cost { margin-left: 10px; color: #ecebe8; font-variant-numeric: tabular-nums; }
#zm-prompt .cost.no { color: #d8423a; }
#zm-down { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  background: radial-gradient(ellipse at center, rgba(40,0,0,0) 35%, rgba(120,0,0,.55)); }
#zm-down b { font-size: 34px; font-weight: 900; letter-spacing: .1em; color: #d8423a; text-shadow: 0 2px 6px rgba(0,0,0,.9); }
#zm-down span { font-size: 14px; font-weight: 700; color: #ecebe8; letter-spacing: .06em; text-shadow: 0 1px 3px rgba(0,0,0,.9); }
.zm-bar { width: 220px; height: 5px; background: rgba(0,0,0,.5); border-radius: 3px; overflow: hidden; }
.zm-bar i { display: block; height: 100%; width: 0; background: #ecebe8; }
#zm-revive { position: absolute; left: 50%; bottom: 30%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 6px;
  font-size: 13px; font-weight: 700; color: #ecebe8; text-shadow: 0 1px 3px rgba(0,0,0,.9); }
#zm-over { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  background: rgba(8,6,6,.78); pointer-events: none; }
#zm-over b { font-size: 56px; font-weight: 900; letter-spacing: .12em; color: #b8231b; text-shadow: 0 3px 8px rgba(0,0,0,.9); }
#zm-over span { font-size: 16px; font-weight: 700; color: #ecebe8; letter-spacing: .05em; }
#zm-over small { font-size: 12px; color: #8b8d93; letter-spacing: .12em; margin-top: 14px; }
#zm-mud { position: absolute; left: 50%; bottom: 17%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px;
  padding: 5px 12px 5px 8px; border-radius: 4px; background: rgba(20,16,12,.62); color: #d9c9a8; font-size: 13px; font-weight: 700;
  letter-spacing: .04em; text-shadow: 0 1px 2px rgba(0,0,0,.8); transition: opacity .25s; }
#zm-mud[hidden] { display: none; }
#zm-exp { position: absolute; left: 50%; top: 21%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center;
  gap: 3px; padding: 8px 16px; border-radius: 4px; background: rgba(60,12,10,.62); text-shadow: 0 1px 2px rgba(0,0,0,.8);
  animation: zm-exp-in .25s ease-out; }
#zm-exp[hidden] { display: none; }
#zm-exp b { font-size: 15px; font-weight: 900; letter-spacing: .14em; color: #ff7a6a; }
#zm-exp span { font-size: 13px; font-weight: 700; color: #ecebe8; letter-spacing: .03em; }
@keyframes zm-exp-in { from { opacity: 0; transform: translate(-50%, -6px); } to { opacity: 1; transform: translate(-50%, 0); } }
.zm-mark.lbl { font-size: 11px; font-weight: 800; letter-spacing: .1em; color: #ecebe8; }
.zm-mark.lbl.gate { background: rgba(120,20,16,.75); }
#zm-mud svg { width: 22px; height: 22px; flex: none; }
#zm-marks { position: absolute; inset: 0; pointer-events: none; }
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
  private iReady = false;

  /** A wave starts (true) or is cleared (false): the horn (Game wires it to the sound). */
  onWave: (start: boolean) => void = () => {};

  /** 'zhud' [wave, phase (0 break, 1 wave), break seconds left, ready, standing]. Turns the Zombies HUD on. */
  onState(m: number[]) {
    if (!Array.isArray(m)) return;
    this.activate();
    const [wave = 0, phase = 0, left = 0, ready = 0, standing = 0] = m;
    if (phase === 0 && this.phase === 1 && wave > 0 && wave === this.lastWave) this.onWave(false); // wave cleared
    this.phase = phase;
    if (wave === 0) this.clearOver();
    this.wave.textContent = roman(wave);
    if (phase === 0) {
      const title = wave === 0 ? 'FIRST WAVE IN' : 'NEXT WAVE IN';
      this.brk.innerHTML = `${title} <b>${left}</b><br><kbd>F</kbd><span class="${this.iReady ? 'on' : ''}">${this.iReady ? 'READY' : 'READY UP'}</span> · ${ready} / ${standing}`;
      this.brk.hidden = false;
    } else {
      this.brk.hidden = true;
      this.iReady = false;
    }
    if (wave !== this.lastWave && phase === 1) {
      this.banner.innerHTML = `WAVE ${roman(wave)}<small>THEY'RE COMING</small>`;
      this.banner.classList.remove('show');
      void this.banner.offsetWidth; // restart the animation
      this.banner.classList.add('show');
      this.onWave(true);
    }
    this.lastWave = wave;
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
      '<div id="zm-gas" hidden></div><div id="zm-marks"></div><div id="zm-exp" hidden></div><div id="zm-mud" hidden></div><div id="zm-prompt" hidden></div><div id="zm-revive" hidden></div><div id="zm-down" hidden></div><div id="zm-over" hidden></div>';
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
  private marks: { el: HTMLElement; n: number }[] = [];
  /**
   * Barricades that need attention, on screen: one pip per plank left; red once it's open. `list` = screen positions
   * (px) and planks; the rest of the pool hides.
   */
  setBreachMarks(list: readonly { x: number; y: number; n: number; label?: string }[], count: number) {
    const box = this.el('zm-marks');
    if (!box) return;
    while (this.marks.length < count) {
      const el = document.createElement('div');
      el.className = 'zm-mark';
      box.appendChild(el);
      this.marks.push({ el, n: -1 });
    }
    this.marks.forEach((m, k) => {
      const item = k < count ? list[k] : undefined;
      if (!item) { if (m.el.style.display !== 'none') m.el.style.display = 'none'; return; }
      m.el.style.display = '';
      m.el.style.transform = `translate(${Math.round(item.x)}px, ${Math.round(item.y)}px) translate(-50%, -100%)`;
      const label = item.label ?? '';
      const key = label ? -100 - label.length * 31 - label.charCodeAt(label.length - 1) : item.n;
      if (key !== m.n || (label && m.el.textContent !== label)) {
        m.n = key;
        m.el.classList.toggle('lbl', !!label);
        m.el.classList.toggle('gate', label === 'GATE OPEN');
        m.el.classList.toggle('open', !label && item.n === 0);
        if (label) m.el.textContent = label;
        else m.el.innerHTML = Array.from({ length: 5 }, (_, i) => (i < item.n ? '<i></i>' : '<i class="gone"></i>')).join('');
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
    if (on && !el.innerHTML) el.innerHTML = '<b>YOU\'RE IN THE OPEN</b><span>Stay up here and the artillery will find you</span>';
    el.hidden = !on || this.overShown;
  }

  /** Deep mud underfoot (Zombies): a warning while you're in it. */
  setMud(on: boolean) {
    if (on === this.mud) return;
    this.mud = on;
    const el = this.el('zm-mud');
    if (!el) return;
    if (on && !el.innerHTML) el.innerHTML = MUD_ICON + '<span>Deep mud. You can’t run in this</span>';
    el.hidden = !on;
  }

  private promptKey = '';
  /** What E does right here (ZombiesWorld.prompt), or nothing. */
  setPrompt(p: { key: string; text: string; cost?: number; ok: boolean; progress?: number } | null, hidden = false) {
    const el = this.el('zm-prompt');
    if (!el) return;
    const prog = p?.progress !== undefined && p.progress >= 0 ? Math.round(p.progress * 20) / 20 : -1;
    const key = p && !hidden && !this.overShown ? `${p.key}|${p.text}|${p.cost}|${p.ok}|${prog}` : '';
    if (key === this.promptKey) return;
    this.promptKey = key;
    el.hidden = !key;
    if (!p || !key) return;
    const cost = p.cost !== undefined ? `<span class="cost${p.ok ? '' : ' no'}">${p.cost.toLocaleString('en-US')}</span>` : '';
    const bar = prog >= 0 ? `<div class="zm-bar" style="margin:6px auto 0;width:160px"><i style="width:${Math.round(prog * 100)}%"></i></div>` : '';
    el.innerHTML = `<kbd>${p.key}</kbd>${esc(p.text)}${cost}${bar}`;
  }

  /** 'zdown' [down 0/1, seconds left, being picked up 0..1]. */
  onDown(m: number[]) {
    this.activate();
    const el = this.el('zm-down');
    if (!el) return;
    const [down = 0, secs = 0, prog = 0] = m;
    this.downed = down === 1;
    el.hidden = !this.downed || this.overShown;
    if (!this.downed) return;
    el.innerHTML = prog > 0
      ? `<b>YOU'RE DOWN</b><span>Someone's getting you up</span><div class="zm-bar"><i style="width:${Math.round(prog * 100)}%"></i></div>`
      : `<b>YOU'RE DOWN</b><span>Bleeding out in ${secs}</span><span style="opacity:.7">Hang on, a teammate can pick you up</span>`;
  }
  downed = false;

  /** 'zrev' [their id, progress 0..1 or −1 when you stop]. */
  onRevive(m: number[], name: string) {
    const el = this.el('zm-revive');
    if (!el) return;
    const p = m[1] ?? -1;
    el.hidden = p < 0;
    if (p >= 0) el.innerHTML = `Picking up ${esc(name)}<div class="zm-bar"><i style="width:${Math.round(p * 100)}%"></i></div>`;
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
    for (const id of ['zm-down', 'zm-prompt', 'zm-revive', 'zm-mud', 'zm-exp']) { const o = this.el(id); if (o) o.hidden = true; }
    this.promptKey = '';
  }
  private overShown = false;
  /** A new game started (wave back to 0): clear the end screen. */
  private clearOver() {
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
    this.lastWave = 0;
    this.iReady = false;
    this.downed = false;
    this.overShown = false;
    this.promptKey = '';
    this.mud = false;
  }
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A boot sunk to the ankle in mud. */
const MUD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#d9c9a8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M9 3v8l-3 3v2h9l2-2v-2l-3-1V3z" fill="rgba(217,201,168,.15)"/>' +
  '<path d="M2 17c2-1.4 3.5-1.4 5 0s3 1.4 5 0 3.5-1.4 5 0 3 1.4 5 0"/>' +
  '<path d="M2 21c2-1.4 3.5-1.4 5 0s3 1.4 5 0 3.5-1.4 5 0 3 1.4 5 0"/></svg>';
