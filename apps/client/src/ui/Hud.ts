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
  private topRight = $('top-right');
  private roomBadge = $('room-badge');
  private roomBadgeName = $('room-badge-name');
  private roomBadgeCode = $('room-badge-code');
  private roomBadgePing = $('room-badge-ping');
  private scoreboard = $('scoreboard');
  private scoreboardList = $('scoreboard-list');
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

  setMode(mode: 'menu' | 'practice' | 'online') {
    this.topRight.hidden = mode !== 'practice';
    this.roomBadge.hidden = mode !== 'online';
    if (mode !== 'online') this.scoreboard.hidden = true;
  }

  setRoom(name: string, code: string) {
    this.roomBadgeName.textContent = name;
    this.roomBadgeCode.textContent = code;
  }

  setPing(ms: number, players: number) {
    this.set(this.roomBadgePing, 'ping', `${Math.round(ms)} ms · ${players} player${players === 1 ? '' : 's'}`);
  }

  setRoster(list: { id: number; name: string; color: number }[], myId: number) {
    this.scoreboardList.replaceChildren(
      ...list.map((p) => {
        const li = document.createElement('li');
        if (p.id === myId) li.className = 'me';
        const sw = document.createElement('i');
        sw.style.background = '#' + p.color.toString(16).padStart(6, '0');
        li.append(sw, document.createTextNode(p.name + (p.id === myId ? ' (you)' : '')));
        return li;
      }),
    );
  }

  showScoreboard(v: boolean) {
    if (this.scoreboard.hidden === !v) return;
    this.scoreboard.hidden = !v;
  }

  setWeaponName(name: string) {
    this.set($('weapon-name'), 'weapon', name.toUpperCase());
  }

  setScoped(scoped: boolean) {
    const el = $('scope');
    if (el.hidden === !scoped) return;
    el.hidden = !scoped;
    this.crosshair.style.visibility = scoped ? 'hidden' : '';
  }

  showDebug(v: boolean) {
    this.debug.hidden = !v;
  }

  setDebug(text: string) {
    this.debug.textContent = text;
  }
}
