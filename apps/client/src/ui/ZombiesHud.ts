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
  private points = 0;
  private iReady = false;

  /** 'zhud' [wave, phase (0 break, 1 wave), break seconds left, ready, standing]. Turns the Zombies HUD on. */
  onState(m: number[]) {
    if (!Array.isArray(m)) return;
    this.activate();
    const [wave = 0, phase = 0, left = 0, ready = 0, standing = 0] = m;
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
    root.innerHTML = '<div id="zm-wave"></div><div id="zm-break" hidden></div><div id="zm-pts"></div><div id="zm-banner"></div>';
    hud.append(root);
    this.root = root;
    this.wave = root.querySelector('#zm-wave')!;
    this.brk = root.querySelector('#zm-break')!;
    this.pts = root.querySelector('#zm-pts')!;
    this.banner = root.querySelector('#zm-banner')!;
    this.pts.textContent = this.points.toLocaleString('en-US');
  }

  /** Leaving the room: back to the normal HUD. */
  dispose() {
    this.root?.remove();
    this.root = null;
    document.getElementById('hud')?.classList.remove('zm');
    this.lastWave = 0;
    this.iReady = false;
  }
}
