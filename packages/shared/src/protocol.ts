import type { Weather, TimeOfDay } from './map.ts';
import type { MoveInput } from './movement.ts';
import type { BodyState } from './physics/PlayerBody.ts';
import type { WeaponInput } from './weapons/WeaponState.ts';
import type { LoadoutIds } from './weapons/defs.ts';
import type { GrenadeIds } from './weapons/grenades.ts';
import type { AttachmentSet, WeaponMods } from './weapons/attachments.ts';

/**
 * Network protocol (Colyseus messages, msgpack-encoded). Hot-path messages use
 * compact arrays instead of objects to keep packets small.
 *
 * Client → server
 *   'in'   InputCmd                         every tick (60 Hz); includes fire/reload/slot bits — the server
 *                                            simulates the weapon itself (shared WeaponState) and does lag-compensated hits
 *   'ping' number (client timestamp)
 *   'chat'    string                        a chat line (≤ CHAT_MAX chars; rate-limited by the server)
 *   'vote'    string                        results phase: your vote for the next map (a mapVariantId)
 *   'team'    (no payload)                   ask to switch team (allowed if teams stay within ±1)
 *   'restart' (no payload)                   host only: restart the match
 *   'loadout' LoadoutIds                     choose [primary, secondary]; applied now if just spawned (≤10 s, not fired), else on respawn
 *   'nades'   GrenadeIds                     choose the three grenades (keys 4 / 5 / 6); same timing rule as 'loadout'
 *   'attach'  [AttachmentSet, AttachmentSet] attachments for [primary, secondary] (cosmetic + own zoom → applied at once)
 *   'tune'    { path, value } | { reset }   DEV ONLY (F4 panel): change a tunable; ignored on production servers
 *   'cmd'     string                        a chat command ("/fly"; commands.ts), only in rooms hosted with cheats on
 *   'spec'    (no payload)                   watch instead of playing, or (watching) join the game if there's a free slot
 *   'watch'   [id, firstPerson 0/1]          who you're watching (dead or watching; 0 = nobody): the zombies near them
 *                                            come to you, and in first person their state ('specst') too
 * Server → client
 *   'welcome' WelcomeMsg                    once after joining
 *   'roster'  RosterEntry[]                 on join/leave/rename
 *   'snap'    SnapshotMsg                   30 Hz, everyone's transforms + grenades in flight
 *   'ack'     AckMsg                        30 Hz, only to the owner: authoritative state for reconciliation
 *   'shot'    [shooterId, ...ShotMsg]       server-computed shot visuals, to everyone but the shooter
 *   'hit'     HitMsg                        to the shooter: confirmed damage
 *   'dmg'     DamageMsg                     to the victim: damage taken + attacker position
 *   'death'   DeathMsg                      broadcast: kill feed / effects
 *   'chat'    ChatMsg                       broadcast: someone said something
 *   'votes'   VotesMsg                      results phase: map vote tally (variant id → voter player ids)
 *   'migrate' MigrateMsg                    the vote picked another map: rejoin the same code (a new room opens on it)
 *   'killcam' KillcamMsg                    to the victim, just before 'death': damage summary + killer's state
 *   'boom'    BoomMsg                       broadcast: a grenade went off (server-decided; damage already applied)
 *   'flash'   FlashMsg                      to a player a flashbang blinded: how long + where it went off
 *   'strike'  StrikeMsg                     broadcast in a storm: lightning (everyone flashes at the same moment)
 *   'spawn'   SpawnMsg                      to the player: (re)spawned
 *   'match'   MatchMsg                      on join, on every phase/score change, and every 5 s (timer resync)
 *   'notice'  string                        short toast for one player (e.g. team switch refused)
 *   'loadout' LoadoutIds                    to the player: this loadout is now in your hands (applied immediately)
 *   'nades'   GrenadeIds                    to the player: these grenades are now in your hands (applied immediately)
 *   'tune'    Record<path, number>          DEV ONLY: full set of tuning overrides (on join + every change), see tuning.ts
 *   'cheat'   CheatFlags                    to the player: their cheat switches now (the client mirrors them)
 *   'cmdres'  CmdResMsg                     to the player: a command's answer (refused, or /help)
 *   'cmdlog'  CmdLogMsg                     broadcast: someone used a command (everyone sees cheats being used)
 *   'spec'    0 | 1                         to the player: you're watching now (1) or not (0; a 'spawn' follows)
 *   'specst'  SpecStateMsg                  60 Hz, ONLY to whoever watches a player in first person: that player's state
 *   'spechit' HitMsg / 'specdmg' DamageMsg  the watched player's hitmarkers / damage taken, to those watchers only
 *   'pong'    number (echo)
 */

export const ROOM_MATCH = 'match';
export const ROOM_LOBBY = 'lobby';
export const DEFAULT_PORT = 2567;
/** Game server port for `npm run dev`, so it runs beside the playtest build (`npm run playtest` on DEFAULT_PORT). */
export const DEV_PORT = 2568;
/** Client page ports: playtest build (tunneled for friends) and the dev server. */
export const PLAYTEST_CLIENT_PORT = 5173;
export const DEV_CLIENT_PORT = 5174;
export const SNAPSHOT_EVERY_TICKS = 2; // 60 Hz sim → 30 Hz snapshots
export const MAX_PLAYERS = 16;
/** Spectators (docs/design/SPECTATOR.md): at most this many watching one game, on top of its players. */
export const MAX_WATCHERS = 4;

/**
 * First-person spectating: the watched player's state, every tick, to their first-person watchers only.
 * [tick, id, x, y, z, yaw, pitch, hp, slot, mag, reserve, reloading, flags (SPEC_F), ads, punchPitch, punchYaw, cook,
 *  grenades in slots 4 / 5 / 6, fire mode index (FIRE_MODES), horizontal speed]
 */
export type SpecStateMsg = [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
export const SPEC_F = { SHELL: 1, GROUNDED: 2, CROUCHED: 4, SPRINTING: 8, SLIDING: 16, SWING: 32, STAB: 64, RAIL_ON: 128, DOWNED: 256 } as const;

/** Input button bits. */
export const BTN = {
  FWD: 1,
  BACK: 2,
  LEFT: 4,
  RIGHT: 8,
  JUMP: 16,
  JUMP_PRESSED: 32,
  CROUCH: 64,
  SPRINT: 128,
  ADS: 256,
  FIRE: 512,
  RELOAD: 1024,
  MODE: 2048,
  /** Bits 12–13 + SLOT_HI: loadout slot (0 primary, 1 secondary, 2 melee, 3 / 4 grenades). */
  SLOT_SHIFT: 12,
  /** Rail device (laser / flashlight) switched on (T toggles; state sent every input). */
  LIGHT: 16384,
  /**
   * Weapon alt (right mouse / Z): aim with guns, stab with the knife. Separate from ADS, which is movement aiming
   * (slower walk) and is only sent while holding a gun; using ADS for both meant knife stabs never reached the server.
   */
  ALT: 32768,
  /** Third slot bit (slots 4 and 5 = grenades). */
  SLOT_HI: 65536,
  /** Use (E): buy, open, revive (Zombies). */
  USE: 131072,
} as const;

/** [seq, buttons, yaw, pitch, renderTick] — renderTick = the server tick the client was seeing (lag compensation). */
export type InputCmd = [number, number, number, number, number];

export interface InputExtras {
  fire: boolean;
  reload: boolean;
  toggleMode: boolean;
  slot: number;
  renderTick: number;
  /** Rail device (laser / flashlight) on. */
  light?: boolean;
  /** Weapon alt (aim / knife stab); defaults to the movement ADS bit. */
  alt?: boolean;
  /** Use key held (E). */
  use?: boolean;
}

export function encodeInput(seq: number, m: MoveInput, jumpPressed: boolean, pitch: number, x: InputExtras): InputCmd {
  let b = 0;
  if (m.forward > 0) b |= BTN.FWD;
  if (m.forward < 0) b |= BTN.BACK;
  if (m.right < 0) b |= BTN.LEFT;
  if (m.right > 0) b |= BTN.RIGHT;
  if (m.jump) b |= BTN.JUMP;
  if (jumpPressed) b |= BTN.JUMP_PRESSED;
  if (m.crouch) b |= BTN.CROUCH;
  if (m.sprint) b |= BTN.SPRINT;
  if (m.ads) b |= BTN.ADS;
  if (x.fire) b |= BTN.FIRE;
  if (x.reload) b |= BTN.RELOAD;
  if (x.toggleMode) b |= BTN.MODE;
  b |= (x.slot & 3) << BTN.SLOT_SHIFT;
  if (x.slot & 4) b |= BTN.SLOT_HI;
  if (x.light) b |= BTN.LIGHT;
  if (x.alt ?? m.ads) b |= BTN.ALT;
  if (x.use) b |= BTN.USE;
  return [seq, b, m.yaw, pitch, x.renderTick];
}

export interface DecodedInput {
  seq: number;
  move: MoveInput;
  jumpPressed: boolean;
  pitch: number;
  weapon: WeaponInput;
  renderTick: number;
  light: boolean;
  /** Use key held (E). */
  use: boolean;
}

export function decodeInput(cmd: InputCmd): DecodedInput {
  const [seq, b, yaw, pitch, renderTick] = cmd;
  return {
    seq,
    move: {
      forward: (b & BTN.FWD ? 1 : 0) - (b & BTN.BACK ? 1 : 0),
      right: (b & BTN.RIGHT ? 1 : 0) - (b & BTN.LEFT ? 1 : 0),
      jump: (b & BTN.JUMP) !== 0,
      crouch: (b & BTN.CROUCH) !== 0,
      sprint: (b & BTN.SPRINT) !== 0,
      ads: (b & BTN.ADS) !== 0,
      yaw,
    },
    jumpPressed: (b & BTN.JUMP_PRESSED) !== 0,
    pitch,
    weapon: {
      fire: (b & BTN.FIRE) !== 0,
      alt: (b & BTN.ALT) !== 0,
      reload: (b & BTN.RELOAD) !== 0,
      toggleMode: (b & BTN.MODE) !== 0,
      slot: ((b >> BTN.SLOT_SHIFT) & 3) | (b & BTN.SLOT_HI ? 4 : 0),
      railOn: (b & BTN.LIGHT) !== 0,
    },
    renderTick,
    light: (b & BTN.LIGHT) !== 0,
    use: (b & BTN.USE) !== 0,
  };
}

export function isValidInput(cmd: unknown): cmd is InputCmd {
  return (
    Array.isArray(cmd) &&
    cmd.length === 5 &&
    Number.isInteger(cmd[0]) &&
    Number.isInteger(cmd[1]) &&
    Number.isFinite(cmd[2]) &&
    Number.isFinite(cmd[3]) &&
    Number.isFinite(cmd[4])
  );
}

/** Remote-visible flag bits in snapshots. */
export const PF = {
  CROUCHED: 1,
  GROUNDED: 2,
  SLIDING: 4,
  SPRINTING: 8,
  ADS: 16,
  DEAD: 32,
  PROTECTED: 64,
  /** Bits 7–8 + SLOT_HI: held loadout slot (remote weapon model, shot sound). */
  SLOT_SHIFT: 7,
  /** Held gun has its suppressor on (remote model, quiet shots, no tracer). */
  SUPPRESSED: 512,
  /** Held gun's laser is switched on (beam drawn for everyone). */
  LASER: 1024,
  /** Held gun's flashlight is switched on. */
  LIGHT: 2048,
  /** Reloading the held gun (third-person reload animation). */
  RELOADING: 4096,
  /** A knife swing started within the last SWING_FLAG_TICKS; STAB tells a stab from a slash. */
  SWING: 8192,
  STAB: 16384,
  /** Third slot bit (grenade slots). */
  SLOT_HI: 32768,
  /** Grenade pin pulled (wind-up / cooking pose). */
  COOKING: 65536,
} as const;
/** How long the SWING flag stays up after a swing (ticks): long enough that a 30 Hz snapshot always catches it. */
export const SWING_FLAG_TICKS = 12;

export const snapSlot = (flags: number) => ((flags >> PF.SLOT_SHIFT) & 3) | (flags & PF.SLOT_HI ? 4 : 0);
/** Pack a loadout slot into snapshot flags. */
export const slotFlags = (slot: number) => ((slot & 3) << PF.SLOT_SHIFT) | (slot & 4 ? PF.SLOT_HI : 0);

/** [id, x, y, z, yaw, pitch, flags, horizontalSpeed] */
export type SnapPlayer = [number, number, number, number, number, number, number, number];
/** A grenade in flight: [id, typeIdx (GRENADES), ownerId, x, y, z]. */
export type SnapGrenade = [number, number, number, number, number, number];
/** A smoke cloud or fire patch: [id, typeIdx, ownerId, x, y, z, age in 1/10 s]. */
export type SnapArea = [number, number, number, number, number, number, number];
/** [serverTick, players, grenades in flight, smoke / fire areas] (the last two omitted when empty). */
export type SnapshotMsg = [number, SnapPlayer[], SnapGrenade[]?, SnapArea[]?];
/** You were flashed: [seconds of blindness, flash x, y, z]. */
export type FlashMsg = [number, number, number, number];
/** A grenade went off: [id, typeIdx, ownerId, x, y, z, inHand (0/1: overcooked)]. */
export type BoomMsg = [number, number, number, number, number, number, number];

/** [lastProcessedSeq, state, hp, mag] */
export type AckMsg = [number, BodyState, number, number];

/** To the shooter: [victimId, damage, head (0/1), killed (0/1)] */
export type HitMsg = [number, number, number, number];
/** To the victim: [attackerId, damage, attackerX, attackerZ, hpAfter] */
export type DamageMsg = [number, number, number, number, number];
/**
 * Map vote between matches (owner 2026-12-13): every map × time × weather is an option, id like `saffron-day`,
 * `mudline-night-rain`. A different winner moves the room: the server closes it and reopens the same code on the new
 * map with the same settings; clients rejoin with their team and host flag, so nothing reshuffles.
 */
export const mapVariantId = (map: string, time: TimeOfDay, weather: Weather) => `${map}-${time}${weather === 'rain' ? '-rain' : ''}`;
export type VotesMsg = Record<string, number[]>;
/** 'pings' (every 2 s): player id → round trip in ms, as each client measured it (bots left out). Scoreboard. */
export type PingsMsg = Record<number, number>;
/** 'cmdres': [ok (1) or refused (0), text]. */
export type CmdResMsg = [number, string];
/** 'cmdlog': [player id, what they did, e.g. "/fly on"]. */
export type CmdLogMsg = [number, string];
/**
 * Close code when the host removes you (/kick). (Was 4003, which Colyseus also uses for "failed to reconnect": a dropped
 * connection told people the host had removed them. 2026-12-18.)
 */
export const KICKED_CODE = 4303;
export interface MigrateMsg {
  code: string;
  map: string;
  time: TimeOfDay;
  weather: Weather;
  /** Map name, for the "moving to…" line. */
  name: string;
}

/** Chat (docs/design/HUD.md → Event log): [playerId, text]. */
export type ChatMsg = [number, string];
/** Longest chat line (characters). */
export const CHAT_MAX = 120;

/**
 * Killcam card (docs/design/HUD.md → Killcam), to the victim: [killerId, taken, takenHits, takenHeads, given,
 * givenHits, killerHp, distance m]. Taken / given = between you and your killer during your life.
 */
export type KillcamMsg = [number, number, number, number, number, number, number, number];

/** How a kill happened, for the kill feed / killcam (DeathMsg.mods bits). Wallbang: reserved (no penetration yet). */
export const KILL_MOD = { smoke: 1, blind: 2, noscope: 4, wallbang: 8 } as const;

export interface DeathMsg {
  killer: number;
  victim: number;
  weapon: string;
  head: boolean;
  assist: number;
  /** KILL_MOD bits. */
  mods: number;
  /** Killer's kills in a row without dying, this one included (0: no killer / self-kill). */
  streak: number;
  /** Killer's quick kills in a row (each within COMBAT.multiKillWindow s of the last): 2 = double, … */
  multi: number;
  /** The victim's streak this death ended. */
  ended: number;
  /** The first kill of the match. */
  first: boolean;
  /** Victim's position (cube burst) */
  x: number;
  y: number;
  z: number;
}
export interface SpawnMsg {
  x: number;
  y: number;
  z: number;
  yaw: number;
  protectedFor: number;
  /** The loadout you spawned with. */
  loadout: LoadoutIds;
  /** Your max health (room setting). */
  maxHp: number;
  /** Attachments that change the simulation (suppressor, foregrip) as the server applied them. */
  mods: WeaponMods;
  /** Your grenades (keys 4 / 5). */
  nades: GrenadeIds;
}

export interface WelcomeMsg {
  id: number;
  tick: number;
  roomName: string;
  /** Map id (see MAPS) this room plays on. */
  map: string;
  /** Time of day the room plays at (see mapAt). */
  time: TimeOfDay;
  /** Weather (see mapAt); missing = clear. */
  weather?: Weather;
  /** A Zombies room (the map draws with its Zombies lighting: zombiesMapDef). */
  zombies?: boolean;
  spawn: SpawnMsg;
}

/** Lightning: [bearing in degrees the strike is in (0 = −Z), distance 0 (overhead) … 1 (far off), random seed]. */
export type StrikeMsg = [number, number, number];

export interface RosterEntry {
  id: number;
  name: string;
  color: number;
  team: number;
  kills: number;
  deaths: number;
  assists: number;
  /** Headshot kills this match (results tablet: HS %). */
  hs: number;
  /** Current [primary, secondary] (other players' weapon models + shot sounds). */
  loadout: LoadoutIds;
  /** Attachments on [primary, secondary] (validated for those guns). */
  att: [AttachmentSet, AttachmentSet];
  /** Grenade picks (keys 4 / 5: their models in other players' hands). */
  nades: GrenadeIds;
  /** A server-run bot (docs/design/BOTS.md). */
  bot?: boolean;
  /** Watching, not playing (docs/design/SPECTATOR.md): on no team, not on the scoreboard's teams. */
  spec?: boolean;
}

/** [ox, oy, oz, ex, ey, ez, nx, ny, nz] — normal is 0,0,0 when the shot hit nothing. */
export type ShotMsg = [number, number, number, number, number, number, number, number, number];

export interface CreateRoomOptions extends JoinRoomOptions {
  roomName: string;
  maxPlayers: number;
  /** Map id (see MAPS). Unknown or missing = the default map. */
  map?: string;
  /** 'day' (default) or 'night'. Maps without a night version play by day. */
  time?: TimeOfDay;
  /** 'clear' (default) or 'rain' (a thunderstorm). Maps without a storm play clear. */
  weather?: Weather;
  /** Minutes (one of MATCH.timeLimits). */
  timeLimit: number;
  /** Team kills to win (one of MATCH.killLimits). */
  killLimit: number;
  /** Health per player (one of MATCH.hpOptions). */
  maxHp: number;
  /** Game mode. 'zombies' = Zombies (TRD-006); forces Mudline. Default TDM. */
  mode?: 'tdm' | 'zombies';
  /** Bot fill (docs/design/BOTS.md): bots take empty slots up to maxPlayers at this skill. Omitted = no bots (default). */
  bots?: 'easy' | 'normal' | 'hard';
  /** Testing only (`?matchsecs=N` URL): match clock in seconds instead of timeLimit minutes. */
  matchSeconds?: number;
  /** Made with HOST A GAME (custom rules, shared by code): matchmaking leaves it alone. */
  hosted?: boolean;
  /**
   * Hosted only: chat commands (commands.ts). 'all' (or true) = everyone may use them; 'host' = only the host (owner,
   * 2026-12-18; everyone still sees each one used). No awards in such a room.
   */
  cheats?: boolean | 'host' | 'all';
  /** Hosted only: false = nobody may watch (docs/design/SPECTATOR.md). Default: watching allowed. */
  spectators?: boolean;
}

export interface JoinRoomOptions {
  playerName: string;
  /** Saved loadout to spawn with. */
  loadout?: LoadoutIds;
  /** Saved attachments for that loadout's [primary, secondary]. */
  att?: [AttachmentSet, AttachmentSet];
  /** Saved grenade picks. */
  nades?: GrenadeIds;
  /** Rejoining after a map vote moved the room: keep this team / the host role (honoured only right after a move). */
  team?: number;
  wasHost?: boolean;
  /** Join as a spectator (watch, don't play). */
  spectate?: boolean;
}

export interface RoomMetadata {
  roomName: string;
  map: string;
  time?: TimeOfDay;
  weather?: Weather;
  mode: 'TDM' | 'Zombies';
  timeLimit: number;
  killLimit: number;
  maxHp: number;
  /** Bot skill when the room fills empty slots with bots. */
  bots?: 'easy' | 'normal' | 'hard';
  /** A hosted (custom) game rather than a matchmade one. */
  hosted?: boolean;
  /** Map id (see MAPS); `map` is its display name. */
  mapId?: string;
  /** Chat commands allowed (the room list shows CHEATS). */
  cheats?: boolean;
  /** ...for the host only (HOST CHEATS). */
  cheatsHost?: boolean;
  /** Player slots (the room's maxClients also has MAX_WATCHERS seats for spectators). */
  maxPlayers?: number;
  /** How many of the clients are watching, not playing. */
  watchers?: number;
  /** The host turned watching off. */
  noWatch?: boolean;
}

/** Players (not watchers) in a listed room, and its player slots. */
export function roomPlayers(r: { clients: number; maxClients: number; metadata?: RoomMetadata | null }): { n: number; max: number; watchers: number } {
  const watchers = r.metadata?.watchers ?? 0;
  return { n: Math.max(0, r.clients - watchers), max: r.metadata?.maxPlayers ?? r.maxClients, watchers };
}

export type MatchPhase = 'playing' | 'results';

/** End-of-match awards (player ids; 0 = nobody qualified). */
export interface MatchAwards {
  topFragger: number;
  topKills: number;
  bestKd: number;
  kd: number;
  headhunter: number;
  headshots: number;
}

export interface MatchMsg {
  phase: MatchPhase;
  /** [Orange, Teal] team kills. */
  scores: [number, number];
  /** Seconds left in this phase (match clock while playing, countdown to the next match on results). */
  remaining: number;
  timeLimit: number;
  killLimit: number;
  /** Health per player in this room. */
  maxHp: number;
  hostId: number;
  /** Chat commands allowed in this room... */
  cheats?: boolean;
  /** ...but only the host may use them. */
  cheatsHost?: boolean;
  /** The host turned watching off (no SPECTATE button). */
  noWatch?: boolean;
  /** Results only: winning team id, or -1 for a draw. */
  winner?: number;
  awards?: MatchAwards;
  /** Results only, Zombies: how the game went (the results tablet's Zombies page). */
  zres?: ZResults;
}

/**
 * Zombies' results (owner, 2026-12-18: a results tablet like TDM's, with the stats that matter): extracted or overrun,
 * the wave reached, the game's length (s), every zombie killed, and a row per player: [id, points, kills, headshot
 * kills, times downed, deaths (bled out), teammates picked up].
 */
export interface ZResults {
  extracted: boolean;
  wave: number;
  secs: number;
  kills: number;
  rows: [number, number, number, number, number, number, number][];
  /** The last checkpoint reached (its name), if any: the host can resume from it ('zresume'). */
  checkpoint?: string;
  /** How many times this run was resumed from a checkpoint. */
  retries?: number;
}

/** Player colours handed out in join order (blocky, readable, distinct). */
export const PLAYER_COLORS = [
  0xe8553e, 0x3e8ee8, 0x4cbf5a, 0xf0c24b, 0xa05be0, 0x2ec4c4, 0xf08a3c, 0xe85aa8,
  0x8fbf3a, 0x5a6be8, 0xc4a484, 0x3cf0a0, 0xe83e6b, 0x6be8e8, 0xb0b0b0, 0x8b5a2b,
];

export function sanitizeName(raw: unknown, fallback = 'Player'): string {
  const s = typeof raw === 'string' ? raw.replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16) : '';
  return s || fallback;
}
