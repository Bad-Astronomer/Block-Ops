import { reticleSvg, type ReticleChoice } from '../render/Reticles.ts';
import { TEAMS } from '@blockops/shared';

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
/** 754 → "12:34" */
const clock = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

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
  private glowTimer = 0;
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

  private flashEl: HTMLDivElement | null = null;
  private flashShown = -1;
  /** Flashbang white-out: 0 = none, 1 = fully white. */
  setFlash(opacity: number) {
    const v = Math.round(opacity * 50) / 50;
    if (v === this.flashShown) return;
    this.flashShown = v;
    if (!this.flashEl) {
      this.flashEl = document.createElement('div');
      this.flashEl.id = 'flashwhite';
      this.crosshair.parentElement!.append(this.flashEl);
    }
    this.flashEl.style.opacity = String(v);
    this.flashEl.style.display = v > 0 ? 'block' : 'none'; // (the stylesheet hides it by default)
  }

  private cookRing: HTMLDivElement | null = null;
  private cookShown = -1;
  /** Grenade fuse ring beside the crosshair while cooking: `left` 1 → 0 (fuse used up), null hides it. */
  setCook(left: number | null) {
    const v = left === null ? -1 : Math.round(left * 60) / 60;
    if (v === this.cookShown) return;
    this.cookShown = v;
    if (!this.cookRing) {
      this.cookRing = document.createElement('div');
      this.cookRing.id = 'cookring';
      this.crosshair.parentElement!.append(this.cookRing);
    }
    this.cookRing.style.display = v < 0 ? 'none' : '';
    if (v >= 0) {
      this.cookRing.style.setProperty('--p', String(v));
      this.cookRing.classList.toggle('late', v < 0.3);
    }
  }

  /** Spread (radians) → crosshair gap in px for the current FOV. */
  setSpread(spread: number, fovDeg: number, ads: boolean, optic = false) {
    const px = (Math.tan(spread) / Math.tan((fovDeg * Math.PI) / 360)) * (window.innerHeight / 2);
    const gap = Math.round(4 + Math.min(px, 60));
    if (gap !== this.lastGap) {
      this.lastGap = gap;
      this.crosshair.style.setProperty('--gap', `${gap}px`);
    }
    this.crosshair.classList.toggle('ads', ads);
    this.crosshair.classList.toggle('optic', ads && optic); // the optic's reticle replaces the dot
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
    $('match-bar').hidden = mode !== 'online';
    if (mode !== 'online') {
      this.scoreboard.hidden = true;
      this.hideResults();
    }
  }

  /** Top-centre bar: ORANGE 12 · 14:32 · 9 TEAL, my team underlined. */
  setMatch(scores: [number, number], remaining: number, killLimit: number, myTeam: number, results: boolean) {
    this.set($('mb-score-0'), 'mb0', String(scores[0]));
    this.set($('mb-score-1'), 'mb1', String(scores[1]));
    this.set($('mb-time'), 'mbt', results ? 'END' : clock(remaining));
    this.set($('mb-limit'), 'mbl', `FIRST TO ${killLimit}`);
    const mine = String(myTeam);
    if (this.last.get('mbm') !== mine) {
      this.last.set('mbm', mine);
      $('mb-team-0').classList.toggle('mine', myTeam === 0);
      $('mb-team-1').classList.toggle('mine', myTeam === 1);
    }
    const low = !results && remaining <= 30;
    if (this.last.get('mblow') !== String(low)) {
      this.last.set('mblow', String(low));
      $('mb-time').parentElement!.classList.toggle('low', low);
    }
  }

  /** End-of-match card: winner banner, final score, awards. */
  showResults(winner: number, scores: [number, number], myTeam: number, awards: { label: string; name: string; value: string }[]) {
    const title = $('res-title');
    if (winner < 0) {
      title.textContent = 'DRAW';
      title.style.color = '';
    } else {
      const team = TEAMS[winner]!;
      title.textContent = winner === myTeam ? 'VICTORY' : `${team.name.toUpperCase()} WINS`;
      title.style.color = hex(team.color);
    }
    const score = $('res-score');
    score.innerHTML = '<span class="o"></span> – <span class="t"></span>';
    score.querySelector('.o')!.textContent = `ORANGE ${scores[0]}`;
    score.querySelector('.t')!.textContent = `${scores[1]} TEAL`;
    $('res-awards').replaceChildren(
      ...awards.map((a) => {
        const li = document.createElement('li');
        const label = document.createElement('small');
        label.textContent = a.label;
        const who = document.createElement('b');
        who.textContent = a.name;
        const v = document.createElement('span');
        v.textContent = a.value;
        who.append(v);
        li.append(label, who);
        return li;
      }),
    );
    $('results').hidden = false;
  }

  setResultsTimer(seconds: number) {
    this.set($('res-next'), 'resT', `NEXT MATCH IN ${Math.max(0, Math.ceil(seconds))}`);
  }

  hideResults() {
    $('results').hidden = true;
  }

  setRoom(name: string, code: string) {
    this.roomBadgeName.textContent = name;
    this.roomBadgeCode.textContent = code;
  }

  setPing(ms: number, players: number) {
    this.set(this.roomBadgePing, 'ping', `${Math.round(ms)} ms · ${players} player${players === 1 ? '' : 's'}`);
  }

  setRoster(list: { id: number; name: string; color: number; team: number; kills: number; deaths: number; assists: number }[], myId: number) {
    const nodes: HTMLElement[] = [];
    for (const team of TEAMS) {
      const members = list.filter((p) => p.team === team.id).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      const kills = members.reduce((n, p) => n + p.kills, 0);
      const head = document.createElement('div');
      head.className = 'team';
      head.style.color = hex(team.color);
      head.textContent = `${team.name.toUpperCase()} · ${kills}`;
      nodes.push(head);
      for (const p of members) {
        const li = document.createElement('li');
        if (p.id === myId) li.className = 'me';
        const sw = document.createElement('i');
        sw.style.background = hex(p.color);
        const kda = document.createElement('span');
        kda.className = 'kda';
        kda.textContent = `${p.kills} / ${p.deaths} / ${p.assists}`;
        li.append(sw, document.createTextNode(p.name + (p.id === myId ? ' (you)' : '')), kda);
        nodes.push(li);
      }
    }
    this.scoreboardList.replaceChildren(...nodes);
  }

  /** Health readout + low-health vignette (relative to the room's max health). */
  setHealth(hp: number, maxHp = 100) {
    this.set($('health-val'), 'hp', String(Math.max(0, Math.round(hp))));
    const lowAt = maxHp * 0.45;
    const low = Math.max(0, Math.min(1, (lowAt - hp) / lowAt));
    $('lowhp').style.opacity = low.toFixed(2);
  }

  setFireMode(mode: string) {
    this.set($('fire-mode'), 'mode', mode.toUpperCase());
  }

  /** Subtle red glow on the screen edge toward the attacker (`angle` 0 = straight ahead, + = to the right). */
  damageFrom(angle: number) {
    const el = $('dmg-glow');
    const x = 50 + Math.sin(angle) * 50, y = 50 - Math.cos(angle) * 50;
    el.style.background = `radial-gradient(circle at ${x.toFixed(1)}% ${y.toFixed(1)}%, rgba(255,45,30,0.38) 0%, rgba(255,45,30,0.12) 22%, transparent 42%)`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this.glowTimer);
    this.glowTimer = window.setTimeout(() => el.classList.remove('show'), 60);
  }

  killFeed(killer: string, victim: string, weapon: string, head: boolean, mine: boolean) {
    const feed = $('killfeed');
    const row = document.createElement('div');
    row.className = 'kf' + (mine ? ' me' : '');
    row.append(document.createTextNode(killer));
    const w = document.createElement('span');
    w.className = 'w';
    w.textContent = `[${weapon}]`;
    row.append(w, document.createTextNode(victim));
    if (head) {
      const hs = document.createElement('span');
      hs.className = 'hs';
      hs.textContent = '◆';
      row.append(hs);
    }
    feed.prepend(row);
    while (feed.children.length > 5) feed.lastElementChild!.remove();
    window.setTimeout(() => row.remove(), 6000);
  }

  showDeathCard(killer: string, weapon: string) {
    $('death-killer').textContent = killer;
    $('death-weapon').textContent = weapon ? `with ${weapon}` : '';
    $('death-card').hidden = false;
  }

  setDeathTimer(seconds: number) {
    this.set($('death-timer'), 'deathT', seconds > 0 ? `RESPAWNING IN ${Math.ceil(seconds)}` : 'RESPAWNING…');
  }

  hideDeathCard() {
    $('death-card').hidden = true;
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

  /** 1× optic reticle at the aim point while aiming through it (null = hidden). */
  /** 1× optic reticle at the aim point (shape + colour; see Reticles.ts), or null to hide. */
  setReticle(r: ReticleChoice | null) {
    const el = $('reticle');
    const key = r ? `${r.shape}:${r.color}` : '';
    if (this.last.get('reticle') === key) return;
    this.last.set('reticle', key);
    el.innerHTML = r ? reticleSvg(r.shape, r.color, 64) : '';
    el.hidden = !r;
  }

  showDebug(v: boolean) {
    this.debug.hidden = !v;
  }

  setDebug(text: string) {
    this.debug.textContent = text;
  }
}
