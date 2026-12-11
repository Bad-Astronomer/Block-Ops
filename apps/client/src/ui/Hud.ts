/** DOM HUD. Only touches the DOM when a value actually changes (cheap per frame). */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class Hud {
  private root = $('hud');
  private crosshair = $('crosshair');
  private hitmarker = $('hitmarker');
  private toast = $('toast');
  private ammo = $('ammo');
  private ammoMag = $('ammo-mag');
  private ammoMax = $('ammo-max');
  private reloadHint = $('reload-hint');
  private speed = $('speed');
  private score = $('score-val');
  private debug = $('debug');
  private toastTimer = 0;
  private lastGap = -1;
  private last = new Map<string, string>();

  show(v: boolean) {
    this.root.hidden = !v;
  }

  private set(el: HTMLElement, key: string, text: string) {
    if (this.last.get(key) === text) return;
    this.last.set(key, text);
    el.textContent = text;
  }

  setAmmo(mag: number, max: number, reloading: boolean) {
    this.set(this.ammoMag, 'mag', reloading ? '··' : String(mag));
    this.set(this.ammoMax, 'max', String(max));
    this.ammo.classList.toggle('low', mag <= max * 0.2);
    this.reloadHint.classList.toggle('show', !reloading && mag <= max * 0.2);
  }

  setSpeed(mps: number) {
    this.set(this.speed, 'speed', `${mps.toFixed(1)} m/s`);
  }

  setScore(n: number) {
    this.set(this.score, 'score', String(n));
  }

  /** Spread (radians) → crosshair gap in px for the current FOV. */
  setSpread(spread: number, fovDeg: number, ads: boolean) {
    const px = (Math.tan(spread) / Math.tan((fovDeg * Math.PI) / 360)) * (window.innerHeight / 2);
    const gap = Math.round(4 + Math.min(px, 60));
    if (gap !== this.lastGap) {
      this.lastGap = gap;
      this.crosshair.style.setProperty('--gap', `${gap}px`);
    }
    this.crosshair.classList.toggle('ads', ads);
  }

  hit(head: boolean) {
    this.hitmarker.classList.remove('show', 'head');
    void this.hitmarker.offsetWidth; // restart animation
    this.hitmarker.classList.add('show');
    this.hitmarker.classList.toggle('head', head);
  }

  flashToast(text: string, head = false) {
    this.toast.textContent = text;
    this.toast.classList.toggle('head', head);
    this.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 700);
  }

  showDebug(v: boolean) {
    this.debug.hidden = !v;
  }

  setDebug(text: string) {
    this.debug.textContent = text;
  }
}
