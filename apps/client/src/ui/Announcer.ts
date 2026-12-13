import { KILL_MOD, TEAMS, type DeathMsg, type RosterEntry } from '@blockops/shared';
import { skinStore } from '../net/Skins.ts';
import type { Sfx } from '../audio/Sfx.ts';
import type { Hud } from './Hud.ts';
import { glyph, headUrl } from './HudIcons.ts';
import { weaponSilhouette } from './WeaponIcons.ts';

/**
 * Kill feed, event log and streak announcements (docs/design/HUD.md → Kill feed, Kill streaks). Turns server messages
 * into rows of heads, names, weapon silhouettes and glyphs; Hud places them.
 */

/** Kills in a row without dying → announced to everyone (owner 2026-12-13). */
const STREAKS: Record<number, string> = { 3: 'KILLING SPREE', 5: 'ON FIRE', 7: 'UNSTOPPABLE', 10: 'DOMINATING', 15: 'GODLIKE', 20: 'LEGENDARY' };
/** Quick kills (each within COMBAT.multiKillWindow s) → shown to the killer. 5 and up: RAMPAGE. */
const MULTI = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'RAMPAGE'];
/** Ending a streak this long earns a shutdown. */
const SHUTDOWN_AT = 5;

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);
const teamCss = (team: number) => '#' + (TEAMS[team as 0 | 1]?.color ?? 0xffffff).toString(16).padStart(6, '0');

export class Announcer {
  /** Roster as of the last update (event log diffs against it); null until the first one. */
  private known: Map<number, { name: string; team: number }> | null = null;

  constructor(
    private hud: Hud,
    private sfx: Sfx,
  ) {}

  /** Forget the room (left / new session): the next roster is taken silently. */
  reset() {
    this.known = null;
  }

  /** `[head] Name` in team colour (you: amber). */
  private who(id: number, roster: ReadonlyMap<number, RosterEntry>, myId: number, small = false): string {
    const r = roster.get(id);
    const team = r?.team ?? 0;
    const name = esc(r?.name ?? `Player ${id}`);
    const head = headUrl(skinStore.look(id, team).tex);
    const color = id === myId ? 'var(--accent)' : teamCss(team);
    return `<span class="fp${small ? ' sm' : ''}" style="color:${color}"><img class="fh" src="${head}" style="box-shadow:0 0 0 1px ${teamCss(team)}" alt="">${name}</span>`;
  }

  /** A death: kill feed row (+ streak lines for everyone), banners for the killer, skill pop-ups stay in Game. */
  onDeath(m: DeathMsg, roster: ReadonlyMap<number, RosterEntry>, myId: number) {
    const self = m.killer === m.victim;
    let how: string;
    if (!m.killer) how = glyph('fall', 'glyph kf-g');
    else if (self) how = glyph('skull', 'glyph kf-g');
    else if (m.weapon === 'molotov') how = glyph('fire', 'glyph kf-g fire');
    else how = `<img class="kf-w" data-w="${esc(m.weapon)}" alt="">`;
    let mods = '';
    if (m.head) mods += glyph('headshot', 'glyph kf-g hs');
    if (m.mods & KILL_MOD.wallbang) mods += glyph('wallbang', 'glyph kf-g');
    if (m.mods & KILL_MOD.smoke) mods += glyph('smoke', 'glyph kf-g');
    if (m.mods & KILL_MOD.blind) mods += glyph('blind', 'glyph kf-g');
    if (m.mods & KILL_MOD.noscope) mods += glyph('noscope', 'glyph kf-g');
    const killer = m.killer && !self ? this.who(m.killer, roster, myId) : '';
    const assist = m.assist ? `<span class="kf-as">+ ${this.who(m.assist, roster, myId, true)}</span>` : '';
    const cls = m.killer === myId && !self ? 'me' : m.victim === myId ? 'died' : '';
    const row = this.hud.feed(`${killer}${assist}${how}${mods}${this.who(m.victim, roster, myId)}`, cls);
    const img = row.querySelector<HTMLImageElement>('.kf-w');
    if (img) void weaponSilhouette(img.dataset.w!).then((u) => (img.src = u));

    if (!m.killer || self) return;
    const name = esc(roster.get(m.killer)?.name ?? `Player ${m.killer}`);
    const mine = m.killer === myId;
    // Everyone: first blood, streak milestones, shutdowns (feed lines; a small banner when it isn't you).
    if (m.first) this.hud.feed(`${glyph('bolt', 'glyph kf-g')}<b>FIRST BLOOD</b>${this.who(m.killer, roster, myId)}`, 'streak');
    const streak = STREAKS[m.streak];
    if (streak) {
      this.hud.feed(`${this.who(m.killer, roster, myId)}${glyph('fire', 'glyph kf-g fire')}<b>${streak}</b><span class="kf-n">${m.streak}</span>`, 'streak');
      if (!mine) this.hud.banner(`${name} · ${streak}`, '', false);
    }
    if (m.ended >= SHUTDOWN_AT) {
      this.hud.feed(`${this.who(m.killer, roster, myId)}<span class="kf-t">ended</span>${this.who(m.victim, roster, myId)}<span class="kf-t">'s ${m.ended}-kill streak</span>`, 'streak');
    }
    if (!mine) return;
    // You: one big banner, the most notable thing first.
    const multi = MULTI[Math.min(m.multi, 5)] ?? '';
    const shutdown = m.ended >= SHUTDOWN_AT ? 'SHUTDOWN' : '';
    const title = multi || streak || shutdown || (m.first ? 'FIRST BLOOD' : '');
    if (!title) return;
    const sub = [streak && streak !== title ? streak : '', shutdown && shutdown !== title ? shutdown : '', m.first && title !== 'FIRST BLOOD' ? 'FIRST BLOOD' : '']
      .filter(Boolean)
      .join(' · ');
    this.hud.banner(title, sub, true);
    this.sfx.streak(Math.max(m.multi, streak ? 3 : 1));
  }

  /** Roster update: joined / left / switched team lines (the first roster after joining is taken silently). */
  onRoster(roster: ReadonlyMap<number, RosterEntry>, myId: number) {
    const prev = this.known;
    this.known = new Map([...roster.values()].map((r) => [r.id, { name: r.name, team: r.team }]));
    if (!prev) return;
    for (const r of roster.values()) {
      const was = prev.get(r.id);
      if (!was) this.hud.event(`${glyph('join', 'glyph ev-g join')}${this.who(r.id, roster, myId)}<span class="ev-t">joined</span>`);
      else if (was.team !== r.team) {
        this.hud.event(`${glyph('swap', 'glyph ev-g')}${this.who(r.id, roster, myId)}<span class="ev-t">switched to</span><b style="color:${teamCss(r.team)}">${TEAMS[r.team as 0 | 1]?.name ?? ''}</b>`);
      }
    }
    for (const [id, was] of prev) {
      if (!roster.has(id)) {
        this.hud.event(`${glyph('leave', 'glyph ev-g leave')}<span class="fp" style="color:${teamCss(was.team)}">${esc(was.name)}</span><span class="ev-t">left</span>`);
      }
    }
  }
}
