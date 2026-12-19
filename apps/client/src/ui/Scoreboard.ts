import { glyph } from './HudIcons.ts';
import { pingCell } from './Segments.ts';
import { ENEMY_CSS, MATE_CSS } from './teamColors.ts';

/**
 * The in-match scoreboard (owner, 2026-12-14): the results table's look, live. Shown on a tablet while Tab is held
 * (ScoreTablet, display only: the game keeps running) and on the MATCH tab of the Esc tablet.
 */

export interface BoardRow {
  id: number;
  name: string;
  team: number;
  kills: number;
  deaths: number;
  assists: number;
  hs: number;
  head: string;
  bot?: boolean;
  dead: boolean;
  /** Round trip in ms (−1: not reported yet). */
  ping: number;
  /** Zombies: their points (owner, 2026-12-16: everyone's, on the board). */
  points?: number;
  /** Zombies, in a break: they've voted ready (owner, 2026-12-19: a little tag, not a column). */
  ready?: boolean;
}
export interface BoardData {
  zombies: boolean;
  mode: string;
  map: string;
  myId: number;
  myTeam: number;
  /** [team 0, team 1] kills (null: no team score, e.g. Zombies). */
  scores: [number, number] | null;
  clock: string;
  /** "FIRST TO 25", "WAVE 4"… */
  goal: string;
  rows: BoardRow[];
  /** Hosted with cheats on: a CHEATS tag by the mode (HOST CHEATS when only the host may use them). */
  cheats?: 'host' | 'all';
  /** Spectators' names (docs/design/SPECTATOR.md): a line under the table. */
  watching?: string[];
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

/** The board's header: mode + map, the score with the clock, the goal. */
export function boardHead(d: BoardData): string {
  let mid = `<span class="sb-clock">${esc(d.clock)}</span>`;
  if (d.scores) {
    const mine = d.scores[d.myTeam as 0 | 1], theirs = d.scores[(1 - d.myTeam) as 0 | 1];
    mid = `<span class="sb-score"><b class="me">${mine}</b><span class="sb-clock">${esc(d.clock)}</span><b class="foe">${theirs}</b></span>`;
  }
  return (
    `<div class="sb-head"><span class="sb-mode"><b>${esc(d.mode)}${d.cheats ? `<i class="sb-cheats">${d.cheats === 'host' ? 'HOST CHEATS' : 'CHEATS'}</i>` : ''}</b><small>${esc(d.map)}</small></span>${mid}` +
    `<span class="sb-goal">${esc(d.goal)}</span></div>`
  );
}

/** The table: your team first, then the enemy (one SQUAD group in Zombies). */
export function boardTable(d: BoardData): string {
  const kd = (r: BoardRow) => (r.deaths ? r.kills / r.deaths : r.kills).toFixed(2);
  const hsp = (r: BoardRow) => (r.kills ? Math.round((r.hs / r.kills) * 100) : 0) + '%';
  // Zombies: POINTS first, then kills, downs (deaths), headshots and ping (no assists or K/D there).
  const z = d.zombies;
  const row = (r: BoardRow, color: string) =>
    `<tr class="${r.id === d.myId ? 'me' : ''}${r.dead ? ' dead' : ''}">` +
    `<td class="p"><img src="${r.head}" alt="" style="box-shadow:0 0 0 1px ${color}"><span>${esc(r.name)}</span>${r.dead ? glyph('skull', 'sb-dead') : ''}${r.ready ? '<i class="sb-ready">READY</i>' : ''}</td>` +
    (z
      ? `<td class="pts">${(r.points ?? 0).toLocaleString('en-US')}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${hsp(r)}</td>`
      : `<td>${r.kills}</td><td>${r.deaths}</td><td>${r.assists}</td><td>${kd(r)}</td><td>${hsp(r)}</td>`) +
    `<td class="pg">${pingCell(r.ping, r.bot)}</td></tr>`;
  const sorted = (team: number | null) =>
    d.rows.filter((r) => team === null || r.team === team).sort((a, b) => (z ? (b.points ?? 0) - (a.points ?? 0) : 0) || b.kills - a.kills || a.deaths - b.deaths || b.assists - a.assists);
  const cols = z ? 6 : 7;
  const group = (label: string, color: string, total: string, rows: BoardRow[]) =>
    `<tr class="res-grp"><th colspan="${cols}" style="color:${color}">${label}<span>${total}</span></th></tr>` + rows.map((r) => row(r, color)).join('');
  let body: string;
  if (d.zombies || !d.scores) {
    body = group('SQUAD', MATE_CSS, `${d.rows.length}`, sorted(null));
  } else {
    body =
      group('YOUR TEAM', MATE_CSS, String(d.scores[d.myTeam as 0 | 1]), sorted(d.myTeam)) +
      group('ENEMIES', ENEMY_CSS, String(d.scores[(1 - d.myTeam) as 0 | 1]), sorted(1 - d.myTeam));
  }
  return (
    `<div class="res-table sb-table"><table><thead><tr><th>PLAYER</th>${z ? '<th>POINTS</th><th>K</th><th>D</th><th>HS</th>' : '<th>K</th><th>D</th><th>A</th><th>K/D</th><th>HS</th>'}<th class="pg">PING</th></tr></thead>` +
    `<tbody>${body}</tbody></table></div>` +
    (d.watching?.length ? `<p class="sb-watch"><b>WATCHING</b> ${d.watching.map(esc).join(', ')}</p>` : '')
  );
}

/** A stable key for "did anything on the board change" (heads are data URLs: ids stand in for them). */
export function boardKey(d: BoardData): string {
  let k = `${d.clock}|${d.goal}|${d.scores}|${d.myTeam}|${d.watching?.join(',') ?? ''}|`;
  for (const r of d.rows) k += `${r.id},${r.name},${r.team},${r.kills},${r.deaths},${r.assists},${r.hs},${r.dead ? 1 : 0},${r.ping},${r.points ?? ''},${r.ready ? 1 : 0};`;
  return k;
}

/** Hold Tab: the scoreboard on a small tablet over the game (no pointer: the match goes on). */
export class ScoreTablet {
  readonly root: HTMLDivElement;
  private screen: HTMLDivElement;
  private key = '';

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'scoretab';
    this.root.hidden = true;
    const tab = document.createElement('div');
    tab.className = 'tab sb-tab';
    tab.innerHTML = `<i class="tab-cam"></i><i class="tab-screw s1"></i><i class="tab-screw s2"></i><i class="tab-screw s3"></i><i class="tab-screw s4"></i>`;
    this.screen = document.createElement('div');
    this.screen.className = 'tab-screen';
    tab.append(this.screen);
    this.root.append(tab);
    parent.append(this.root);
  }

  get shown() {
    return !this.root.hidden;
  }

  show(v: boolean) {
    if (this.root.hidden === !v) return;
    this.root.hidden = !v;
    if (!v) this.key = '';
  }

  update(d: BoardData) {
    const k = boardKey(d);
    if (k === this.key) return;
    this.key = k;
    this.screen.innerHTML = boardHead(d) + boardTable(d) + `<p class="sb-hint">Hold <kbd>Tab</kbd> · <kbd>Esc</kbd> for the match menu</p>`;
  }
}
