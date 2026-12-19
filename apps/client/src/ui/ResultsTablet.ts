import type { RosterEntry, VotesMsg, ZResults } from '@blockops/shared';
import { glyph } from './HudIcons.ts';
import { mapVariants, pickIcons, type MapVariant } from './MapPicker.ts';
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
  /** Map vote: the variant being played now, and everyone's head (voter pips). */
  current: string;
  heads: Map<number, string>;
  /** Zombies (owner, 2026-12-18): the squad's game instead of the two teams' (names by player id). */
  z?: ZResults;
  names?: Map<number, string>;
  /** Zombies: you're the host (you can resume from the checkpoint). */
  host?: boolean;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

/**
 * The RESULTS and MAP VOTE pages of the one tablet (owner: results live on the same tablet as MATCH / LOADOUT /
 * SETTINGS). LoadoutPanel hosts `main`, `vote` and `info` (map + countdown in the title bar).
 */
export class ResultsTablet {
  readonly main: HTMLDivElement;
  readonly vote: HTMLDivElement;
  readonly info: HTMLSpanElement;
  /** Results are up (between matches): the tablet shows the RESULTS / MAP VOTE tabs. */
  active = false;
  /** LoadoutPanel: results appeared / went away. */
  onChange: () => void = () => {};
  private next: HTMLElement | null = null;
  private shownSecs = -1;
  /** Map vote: picked a card (the host game sends it to the server). */
  onVote: (variantId: string) => void = () => {};
  /** Zombies: the host pressed "resume from the checkpoint". */
  onResume: () => void = () => {};
  private variants: MapVariant[] = mapVariants();
  private data: ResultsData | null = null;
  private tally: VotesMsg = {};

  constructor() {
    this.main = document.createElement('div');
    this.main.className = 'res-page res-main';
    this.main.hidden = true;
    this.vote = document.createElement('div');
    this.vote.className = 'res-page res-vote';
    this.vote.hidden = true;
    this.vote.innerHTML = `<p class="res-vote-hint"></p><div class="res-vote-grid"></div>`;
    this.vote.querySelector('.res-vote-grid')!.addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('.vote-card');
      if (card) this.onVote(card.dataset.id!);
    });
    this.info = document.createElement('span');
    this.info.className = 'res-info';
    this.info.hidden = true;
  }

  show(d: ResultsData) {
    if (d.z) return this.showZombies(d, d.z);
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
            `<span class="bar"><i style="width:${Math.max(10, Math.round((x.count / max) * 10) * 10)}%;background:${color}"></i></span><b>×${x.count}</b></div>`,
        )
        .join('');
    };
    const awards = d.awards
      .map((a) => `<div class="res-award">${glyph('crown')}<div><small>${esc(a.label)}</small><b>${esc(a.name)}</b><span>${esc(a.value)}</span></div></div>`)
      .join('');

    this.info.innerHTML = `<span class="res-map">${esc(d.map)}</span><span class="tab-chip res-next"></span>`;
    this.vote.querySelector('.res-vote-hint')!.textContent = 'Vote for the next map. Same room, same settings; ties keep this map.';
    this.main.innerHTML =
      `<div class="res-head"><div><h2 class="res-title ${draw ? '' : won ? 'won' : 'lost'}">${title}</h2>` +
      `<div class="res-score"><span class="me">YOU ${mine}</span><i>–</i><span class="foe">${theirs} THEM</span></div></div>` +
      `<div class="res-awards">${awards}</div></div>` +
      `<div class="res-body"><div class="res-table"><table><thead><tr><th>PLAYER</th><th>K</th><th>D</th><th>A</th><th>K/D</th><th>HS</th></tr></thead><tbody>` +
      group(d.myTeam, 'YOUR TEAM', MATE_CSS, mine) +
      group(1 - d.myTeam, 'ENEMIES', ENEMY_CSS, theirs) +
      `</tbody></table></div>` +
      `<div class="res-duels"><h3>KILLED YOU</h3>${duels(d.killedBy, 'Nobody got you. Clean match.', ENEMY_CSS)}` +
      `<h3>YOU KILLED</h3>${duels(d.killed, 'No kills this match.', MATE_CSS)}</div></div>`;
    this.next = this.info.querySelector('.res-next');
    this.data = d;
    this.tally = {};
    this.renderVotes();
    this.shownSecs = -1;
    this.info.hidden = false;
    this.active = true;
    this.onChange();
  }

  /**
   * Zombies' results: EXTRACTED or OVERRUN, the wave reached, the time and the dead; awards (top scorer, most kills,
   * lifesaver / headhunter); everyone's points, kills, headshot kills, times downed, deaths and teammates picked up;
   * and the squad's totals.
   */
  private showZombies(d: ResultsData, z: ZResults) {
    const name = (id: number) => d.names?.get(id) ?? 'Someone';
    const head = (id: number) => d.heads.get(id) ?? '';
    const mins = Math.floor(z.secs / 60), secs = z.secs % 60;
    const time = `${mins}:${String(secs).padStart(2, '0')}`;
    type Row = { id: number; pts: number; kills: number; hs: number; downs: number; deaths: number; revives: number };
    const rows: Row[] = z.rows.map(([id, pts, kills, hs, downs, deaths, revives]) => ({ id, pts, kills, hs, downs, deaths, revives }));
    rows.sort((a, b) => b.pts - a.pts || b.kills - a.kills);
    const best = (f: (r: Row) => number) => rows.reduce<Row | null>((t, r) => (f(r) > 0 && (!t || f(r) > f(t)) ? r : t), null);
    const awards: { label: string; name: string; value: string }[] = [];
    const n = (v: number, one: string, many: string) => `${v.toLocaleString('en-US')} ${v === 1 ? one : many}`;
    const top = best((r) => r.pts), killer = best((r) => r.kills), medic = best((r) => r.revives), hh = best((r) => r.hs);
    if (top) awards.push({ label: 'TOP SCORER', name: name(top.id), value: n(top.pts, 'point', 'points') });
    if (killer) awards.push({ label: 'MOST KILLS', name: name(killer.id), value: n(killer.kills, 'kill', 'kills') });
    if (medic) awards.push({ label: 'LIFESAVER', name: name(medic.id), value: n(medic.revives, 'pick-up', 'pick-ups') });
    else if (hh) awards.push({ label: 'HEADHUNTER', name: name(hh.id), value: n(hh.hs, 'headshot', 'headshots') });
    const awardsHtml = awards
      .map((a) => `<div class="res-award">${glyph('crown')}<div><small>${esc(a.label)}</small><b>${esc(a.name)}</b><span>${esc(a.value)}</span></div></div>`)
      .join('');
    const body = rows
      .map(
        (r) =>
          `<tr class="${r.id === d.myId ? 'me' : ''}"><td class="p"><img src="${head(r.id)}" alt="" style="box-shadow:0 0 0 1px ${MATE_CSS}"><span>${esc(name(r.id))}</span></td>` +
          `<td>${r.pts.toLocaleString('en-US')}</td><td>${r.kills}</td><td>${r.hs}</td><td>${r.downs}</td><td>${r.deaths}</td><td>${r.revives}</td></tr>`,
      )
      .join('');
    const sum = (f: (r: Row) => number) => rows.reduce((t, r) => t + f(r), 0);
    const line = (label: string, value: string) => `<div class="res-zline"><span>${label}</span><b>${value}</b></div>`;
    this.info.innerHTML = `<span class="res-map">${esc(d.map)}</span><span class="tab-chip res-next"></span>`;
    this.vote.querySelector('.res-vote-hint')!.textContent = 'Zombies is only on Mudline in the rain for now.';
    this.main.innerHTML =
      `<div class="res-head"><div><h2 class="res-title ${z.extracted ? 'won' : 'lost'}">${z.extracted ? 'EXTRACTED' : 'OVERRUN'}</h2>` +
      `<div class="res-score"><span class="me">WAVE ${z.wave}</span><i>·</i><span>${time}</span><i>·</i><span class="foe">${z.kills.toLocaleString('en-US')} KILLED</span></div></div>` +
      `<div class="res-awards">${awardsHtml}</div></div>` +
      `<div class="res-body"><div class="res-table"><table><thead><tr><th>PLAYER</th><th>POINTS</th><th>KILLS</th><th>HS</th><th>DOWNED</th><th>DIED</th><th>PICK-UPS</th></tr></thead><tbody>` +
      `<tr class="res-grp"><th colspan="7" style="color:${MATE_CSS}">THE SQUAD<span>${rows.length}</span></th></tr>${body}` +
      `</tbody></table></div>` +
      `<div class="res-duels res-zsum"><h3>THE GAME</h3>` +
      line(z.extracted ? 'Extracted' : 'Overrun at', z.extracted ? `after ${z.wave} waves` : `wave ${z.wave}`) +
      line('Time', time) +
      line('Zombies put down', z.kills.toLocaleString('en-US')) +
      (z.retries ? line('Back to a checkpoint', `×${z.retries}`) : '') +
      `<h3>THE SQUAD</h3>` +
      line('Points', sum((r) => r.pts).toLocaleString('en-US')) +
      line('Headshot kills', String(sum((r) => r.hs))) +
      line('Times downed', String(sum((r) => r.downs))) +
      line('Picked each other up', String(sum((r) => r.revives))) +
      `</div></div>` +
      // The line fell after a checkpoint: the host can go back to it (owner, 2026-12-19: as often as they like).
      (!z.extracted && z.checkpoint
        ? `<div class="res-cp"><div><small>CHECKPOINT</small><b>${esc(z.checkpoint.toUpperCase())}</b></div>` +
          (d.host ? `<button type="button" class="res-cp-go">RESUME FROM ${esc(z.checkpoint.toUpperCase())}</button>` : `<span>The host can resume from here</span>`) +
          `</div>`
        : '');
    this.main.querySelector('.res-cp-go')?.addEventListener('click', () => this.onResume());
    this.next = this.info.querySelector('.res-next');
    this.data = d;
    this.tally = {};
    this.renderVotes();
    this.shownSecs = -1;
    this.info.hidden = false;
    this.active = true;
    this.onChange();
  }

  /** The server's tally: variant id → voter player ids. */
  setVotes(tally: VotesMsg, myId: number) {
    this.tally = tally;
    if (this.data) this.data.myId = myId;
    this.renderVotes();
  }

  /** The vote picked another map: we're moving (the tablet stays up while we reconnect). */
  setMoving(name: string) {
    if (this.next) this.next.textContent = `MOVING TO ${name.toUpperCase()}…`;
    this.shownSecs = -2;
    this.vote.querySelector('.res-vote-hint')?.replaceChildren(`The vote picked ${name}. Moving the room…`);
  }

  private renderVotes() {
    const d = this.data;
    const grid = this.vote.querySelector('.res-vote-grid');
    if (!d || !grid) return;
    const mine = Object.entries(this.tally).find(([, ids]) => ids.includes(d.myId))?.[0];
    const max = Math.max(0, ...Object.values(this.tally).map((ids) => ids.length));
    // (Zombies: only Mudline in the rain for now, owner 2026-12-19: the one map it's made for.)
    grid.innerHTML = this.variants
      .filter((v) => !d.z || (v.map === 'mudline' && v.weather === 'rain'))
      .map((v) => {
        const ids = this.tally[v.id] ?? [];
        const lead = ids.length > 0 && ids.length === max;
        const pips = ids.map((id) => `<img src="${d.heads.get(id) ?? ''}" alt="">`).join('');
        return (
          `<button type="button" class="vote-card${v.id === mine ? ' on' : ''}${lead ? ' lead' : ''}" data-id="${v.id}">` +
          `<span class="vc-img"><img src="${v.thumb}" alt=""></span>` +
          `<span class="vc-info"><b>${esc(v.name.toUpperCase())}</b><small>${esc(v.blurb)}</small>` +
          `<span class="vc-votes">${pips}<em>${ids.length ? `${ids.length} vote${ids.length === 1 ? '' : 's'}` : ''}</em></span></span>` +
          `<span class="vc-time">${pickIcons(v)}</span>${v.id === d.current ? '<span class="vc-cur">CURRENT</span>' : ''}</button>`
        );
      })
      .join('');
  }

  /** Countdown to the next match (seconds). */
  setTimer(seconds: number) {
    if (this.shownSecs === -2) return; // moving: keep the message
    const s = Math.max(0, Math.ceil(seconds));
    if (s === this.shownSecs || !this.next) return;
    this.shownSecs = s;
    this.next.textContent = `${this.data?.z ? 'NEXT GAME' : 'NEXT MATCH'} ${s}`;
  }

  hide() {
    if (!this.active) return;
    this.active = false;
    this.info.hidden = true;
    this.onChange();
  }
}
