import type { RosterEntry } from '@blockops/shared';
import { glyph } from './HudIcons.ts';
import { ENEMY_CSS, MATE_CSS } from './teamColors.ts';

/**
 * End-of-match results on a tablet (owner 2026-12-13): the same bezel as the loadout tablet, drawn over the whole
 * HUD (banners, kill feed…). VICTORY / DEFEAT + score, the awards, a full table of everyone's K / D / A / K/D / HS %,
 * and your duels: who killed you how many times, and whom you killed.
 */

export interface ResultRow extends Pick<RosterEntry, 'id' | 'name' | 'team' | 'kills' | 'deaths' | 'assists'> {
  hs: number;
  head: string;
  bot?: boolean;
}
export interface DuelRow {
  id: number;
  name: string;
  head: string;
  count: number;
}
export interface ResultsData {
  winner: number;
  myTeam: number;
  myId: number;
  scores: [number, number];
  map: string;
  rows: ResultRow[];
  awards: { label: string; name: string; value: string }[];
  killedBy: DuelRow[];
  killed: DuelRow[];
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

export class ResultsTablet {
  private root: HTMLDivElement;
  private screen: HTMLDivElement;
  private next: HTMLElement | null = null;
  private shownSecs = -1;

  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'results-tab';
    this.root.hidden = true;
    const tab = document.createElement('div');
    tab.className = 'tab res-tab';
    tab.innerHTML = `<i class="tab-cam"></i><i class="tab-screw s1"></i><i class="tab-screw s2"></i><i class="tab-screw s3"></i><i class="tab-screw s4"></i>`;
    this.screen = document.createElement('div');
    this.screen.className = 'tab-screen';
    tab.append(this.screen);
    this.root.append(tab);
    document.body.append(this.root);
  }

  show(d: ResultsData) {
    const won = d.winner === d.myTeam, draw = d.winner < 0;
    const title = draw ? 'DRAW' : won ? 'VICTORY' : 'DEFEAT';
    const mine = d.scores[d.myTeam as 0 | 1], theirs = d.scores[(1 - d.myTeam) as 0 | 1];

    const kd = (r: ResultRow) => (r.deaths ? r.kills / r.deaths : r.kills).toFixed(2);
    const hsp = (r: ResultRow) => (r.kills ? Math.round((r.hs / r.kills) * 100) : 0) + '%';
    const sorted = (team: number) => d.rows.filter((r) => r.team === team).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || b.assists - a.assists);
    const group = (team: number, label: string, color: string, total: number) => {
      const rows = sorted(team);
      return (
        `<tr class="res-grp"><th colspan="6" style="color:${color}">${label}<span>${total}</span></th></tr>` +
        rows
          .map(
            (r) =>
              `<tr class="${r.id === d.myId ? 'me' : ''}"><td class="p"><img src="${r.head}" alt="" style="box-shadow:0 0 0 1px ${color}"><span>${esc(r.name)}</span>${r.bot ? '<em>BOT</em>' : ''}</td>` +
              `<td>${r.kills}</td><td>${r.deaths}</td><td>${r.assists}</td><td>${kd(r)}</td><td>${hsp(r)}</td></tr>`,
          )
          .join('')
      );
    };
    const duels = (list: DuelRow[], empty: string, color: string) => {
      if (!list.length) return `<p class="res-empty">${empty}</p>`;
      const max = Math.max(...list.map((x) => x.count));
      return list
        .map(
          (x) =>
            `<div class="res-duel"><img src="${x.head}" alt=""><span class="n">${esc(x.name)}</span>` +
            `<span class="bar"><i style="width:${(x.count / max) * 100}%;background:${color}"></i></span><b>×${x.count}</b></div>`,
        )
        .join('');
    };
    const awards = d.awards
      .map((a) => `<div class="res-award">${glyph('crown')}<div><small>${esc(a.label)}</small><b>${esc(a.name)}</b><span>${esc(a.value)}</span></div></div>`)
      .join('');

    this.screen.innerHTML =
      `<div class="tab-bar"><b>MATCH RESULTS</b><span class="tab-bar-r"><span class="res-map">${esc(d.map)}</span><span class="tab-chip res-next"></span></span></div>` +
      `<div class="res-head"><div><h2 class="res-title ${draw ? '' : won ? 'won' : 'lost'}">${title}</h2>` +
      `<div class="res-score"><span class="me">YOU ${mine}</span><i>–</i><span class="foe">${theirs} THEM</span></div></div>` +
      `<div class="res-awards">${awards}</div></div>` +
      `<div class="res-body"><div class="res-table"><table><thead><tr><th>PLAYER</th><th>K</th><th>D</th><th>A</th><th>K/D</th><th>HS</th></tr></thead><tbody>` +
      group(d.myTeam, 'YOUR TEAM', MATE_CSS, mine) +
      group(1 - d.myTeam, 'ENEMIES', ENEMY_CSS, theirs) +
      `</tbody></table></div>` +
      `<div class="res-duels"><h3>KILLED YOU</h3>${duels(d.killedBy, 'Nobody got you. Clean match.', ENEMY_CSS)}` +
      `<h3>YOU KILLED</h3>${duels(d.killed, 'No kills this match.', MATE_CSS)}</div></div>`;
    this.next = this.screen.querySelector('.res-next');
    this.shownSecs = -1;
    this.root.hidden = false;
    this.screen.classList.remove('boot');
    void this.screen.offsetWidth;
    this.screen.classList.add('boot');
  }

  /** Countdown to the next match (seconds). */
  setTimer(seconds: number) {
    const s = Math.max(0, Math.ceil(seconds));
    if (s === this.shownSecs || !this.next) return;
    this.shownSecs = s;
    this.next.textContent = `NEXT MATCH ${s}`;
  }

  hide() {
    this.root.hidden = true;
  }
}
