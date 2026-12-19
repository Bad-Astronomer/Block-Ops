import {
  BOT_WORDS,
  SPEED_RANGE,
  commandsFor,
  findByName,
  findCommand,
  findGun,
  parseCommand,
  type CheatFlags,
  type CmdLogMsg,
  type CmdResMsg,
  type GunDef,
} from '@blockops/shared';
import type { Client } from 'colyseus';

/**
 * Chat commands in rooms hosted with ALLOW CHEATS on (owner 2026-12-16; the list is in shared/commands.ts). The room
 * gives us what we need through CheatHost; everything here is checking who may do what and saying what happened.
 * Every command that does something is shown to everyone ('cmdlog'), so nobody cheats in secret.
 */

export interface CheatPlayer {
  id: number;
  name: string;
  team: number;
  alive: boolean;
  bot: unknown;
  client: Client;
  cheat: CheatFlags;
}

export interface CheatHost {
  mode: 'tdm' | 'zombies';
  enabled(): boolean;
  /** Cheats for the host only: nobody else may use any command (owner, 2026-12-18). */
  hostOnly(): boolean;
  isHost(p: CheatPlayer): boolean;
  players(): CheatPlayer[];
  playing(): boolean;
  /** The player's flags changed: apply them (body, weapon) and tell them. */
  applyFlags(p: CheatPlayer): void;
  heal(p: CheatPlayer): void;
  kill(p: CheatPlayer): void;
  give(p: CheatPlayer, gun: GunDef): void;
  teleport(p: CheatPlayer, to: CheatPlayer): void;
  setTimeLeft(seconds: number): void;
  end(): void;
  restart(): void;
  switchTeam(p: CheatPlayer): void;
  kick(p: CheatPlayer): void;
  setBots(skill: 'easy' | 'normal' | 'hard' | null): void;
  addBot(): boolean;
  kickBots(): number;
  freezeBots(): boolean;
  points(p: CheatPlayer, n: number): void;
  wave(n: number): boolean;
  killAll(): number;
  /** Zombies: one more stim (up to the most you can carry); how many they have, or −1 if they were full. */
  stim(p: CheatPlayer): number;
  /** Zombies: skip to a checkpoint ('north' / 'finale'), or 'boss': straight to the Major. */
  finale(arg: string): boolean;
}

const RATE = { n: 10, ms: 3000 };

export class Cheats {
  private times = new WeakMap<CheatPlayer, number[]>();

  constructor(private host: CheatHost) {}

  private reply(p: CheatPlayer, ok: boolean, text: string) {
    const m: CmdResMsg = [ok ? 1 : 0, text];
    p.client.send('cmdres', m);
  }

  private log(p: CheatPlayer, text: string) {
    const m: CmdLogMsg = [p.id, text];
    for (const o of this.host.players()) if (!o.bot) o.client.send('cmdlog', m);
  }

  run(p: CheatPlayer, raw: unknown) {
    if (typeof raw !== 'string' || raw.length > 200) return;
    const now = Date.now();
    const t = (this.times.get(p) ?? []).filter((x) => now - x < RATE.ms);
    if (t.length >= RATE.n) return this.reply(p, false, 'Slow down a little');
    t.push(now);
    this.times.set(p, t);

    const cmd = parseCommand(raw);
    if (!cmd) return;
    if (!this.host.enabled()) return this.reply(p, false, 'Cheats are off in this game. Host a game with cheats on to use commands.');
    if (this.host.hostOnly() && !this.host.isHost(p)) return this.reply(p, false, 'Only the host can use commands in this game');
    const def = findCommand(cmd.name);
    if (!def || (def.mode && def.mode !== this.host.mode)) return this.reply(p, false, `There's no /${cmd.name} here. Try /help`);
    if (def.scope === 'host' && !this.host.isHost(p)) return this.reply(p, false, `Only the host can use /${def.name}`);
    const h = this.host;
    const f = p.cheat;
    const toggle = (key: 'god' | 'fly' | 'ammo' | 'nades') => {
      f[key] = !f[key];
      h.applyFlags(p);
      this.log(p, `/${key} ${f[key] ? 'on' : 'off'}`);
    };
    const player = (): CheatPlayer | null => {
      if (!cmd.rest) {
        this.reply(p, false, `Who? /${def.name} ${def.usage}`);
        return null;
      }
      const who = findByName(h.players(), cmd.rest);
      if (!who) this.reply(p, false, `No one called "${cmd.rest}" here`);
      return who;
    };
    const number = (): number | null => {
      const n = Number(cmd.args[0]);
      if (!cmd.args[0] || !Number.isFinite(n)) {
        this.reply(p, false, `Needs a number: /${def.name} ${def.usage}`);
        return null;
      }
      return n;
    };
    const mustPlay = () => {
      if (h.playing()) return true;
      this.reply(p, false, 'Wait for the next match to start');
      return false;
    };

    switch (def.name) {
      case 'help': {
        const mine = commandsFor(h.mode).filter((c) => c.scope === 'self' || h.isHost(p));
        const line = (scope: string) => mine.filter((c) => c.scope === scope).map((c) => `/${c.name}`).join('  ');
        this.reply(p, true, `You: ${line('self')}`);
        if (h.isHost(p)) this.reply(p, true, `Host: ${line('host')}`);
        return;
      }
      case 'god':
      case 'fly':
      case 'ammo':
      case 'nades':
        return toggle(def.name);
      case 'creative': {
        // All four on; if they already all are, all four off.
        const on = !(f.god && f.fly && f.ammo && f.nades);
        f.god = f.fly = f.ammo = f.nades = on;
        h.applyFlags(p);
        return this.log(p, `/creative ${on ? 'on' : 'off'}`);
      }
      case 'speed': {
        const n = cmd.args[0] ? number() : 1;
        if (n === null) return;
        f.speed = Math.round(Math.max(SPEED_RANGE[0], Math.min(SPEED_RANGE[1], n)) * 100) / 100;
        h.applyFlags(p);
        return this.log(p, f.speed === 1 ? '/speed back to normal' : `/speed ${f.speed}x`);
      }
      case 'checkpoint': {
        if (!mustPlay()) return;
        const arg = cmd.rest.trim().toLowerCase();
        if (arg !== 'north' && arg !== 'finale') return this.reply(p, false, 'Which one? /checkpoint north or /checkpoint finale');
        if (!h.finale(arg)) return this.reply(p, false, "Can't do that now");
        return this.log(p, arg === 'north' ? '/checkpoint north: the south is sealed, wave 6 is next' : '/checkpoint finale: wave 10 is over, start the generator');
      }
      case 'boss': {
        if (!mustPlay()) return;
        if (!h.finale('boss')) return this.reply(p, false, "Can't do that now");
        return this.log(p, '/boss: the Major is coming');
      }
      case 'give': {
        // Zombies: /give stim (owner, 2026-12-17).
        if (h.mode === 'zombies' && /^stims?$/i.test(cmd.rest.trim())) {
          if (!mustPlay()) return;
          if (!p.alive) return this.reply(p, false, 'You need to be alive for that');
          const n = h.stim(p);
          if (n < 0) return this.reply(p, false, 'You already carry as many stims as you can');
          return this.log(p, `/give stim (${n} now)`);
        }
        const gun = findGun(cmd.rest);
        if (!gun) return this.reply(p, false, cmd.rest ? `No gun called "${cmd.rest}"` : `Which gun? /give ${def.usage}`);
        if (!mustPlay()) return;
        if (!p.alive) return this.reply(p, false, 'You need to be alive for that');
        h.give(p, gun);
        return this.log(p, `/give ${gun.name}`);
      }
      case 'heal':
        if (!p.alive || !mustPlay()) return;
        h.heal(p);
        return this.log(p, '/heal');
      case 'kill':
        if (!p.alive || !mustPlay()) return;
        h.kill(p);
        return this.log(p, '/kill');
      case 'tp': {
        const to = player();
        if (!to || !mustPlay()) return;
        if (to === p) return this.reply(p, false, "That's you");
        if (!p.alive || !to.alive) return this.reply(p, false, `${p.alive ? to.name + ' is' : 'You are'} dead right now`);
        h.teleport(p, to);
        return this.log(p, `/tp to ${to.name}`);
      }
      case 'time': {
        const n = number();
        if (n === null || !mustPlay()) return;
        const min = Math.max(0.25, Math.min(60, n));
        h.setTimeLeft(Math.round(min * 60));
        return this.log(p, `/time ${min} min left`);
      }
      case 'end':
        if (!mustPlay()) return;
        this.log(p, '/end');
        return h.end();
      case 'restart':
        this.log(p, '/restart');
        return h.restart();
      case 'team': {
        const who = player();
        if (!who) return;
        h.switchTeam(who);
        return this.log(p, `/team ${who.name}`);
      }
      case 'kick': {
        const who = player();
        if (!who) return;
        if (who === p) return this.reply(p, false, "You can't kick yourself. Leave from the menu instead");
        this.log(p, `/kick ${who.name}`);
        return h.kick(who);
      }
      case 'bots': {
        const w = (cmd.args[0] ?? '').toLowerCase() as (typeof BOT_WORDS)[number];
        if (!BOT_WORDS.includes(w)) return this.reply(p, false, `/bots ${def.usage}`);
        h.setBots(w === 'off' ? null : w);
        return this.log(p, w === 'off' ? '/bots off' : `/bots ${w}`);
      }
      case 'addbot':
        if (!h.addBot()) return this.reply(p, false, 'The game is full');
        return this.log(p, '/addbot');
      case 'kickbots':
        this.log(p, `/kickbots (${h.kickBots()})`);
        return;
      case 'freeze':
        return this.log(p, `/freeze ${h.freezeBots() ? 'on' : 'off'}`);
      case 'points': {
        const n = number();
        if (n === null) return;
        const pts = Math.round(Math.max(-100000, Math.min(100000, n)));
        h.points(p, pts);
        return this.log(p, `/points ${pts}`);
      }
      case 'wave': {
        const n = number();
        if (n === null || !mustPlay()) return;
        const w = Math.round(Math.max(1, Math.min(100, n)));
        if (!h.wave(w)) return this.reply(p, false, "Can't start a wave right now");
        return this.log(p, `/wave ${w}`);
      }
      case 'killall':
        return this.log(p, `/killall (${h.killAll()})`);
    }
  }
}
