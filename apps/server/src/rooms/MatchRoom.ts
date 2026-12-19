import { Room, ServerError, matchMaker, type Client } from 'colyseus';
import {
  SAFFRON,
  mapById,
  timesOf,
  weathersOf,
  type TimeOfDay,
  type Weather,
  type StrikeMsg,
  COMBAT,
  DEFAULT_LOADOUT,
  isValidLoadout,
  sanitizeAttachments,
  modsFrom,
  sameMods,
  makeLoadout,
  MATCH,
  MAX_PLAYERS,
  MAX_WATCHERS,
  FIRE_MODES,
  SPEC_F,
  type SpecStateMsg,
  PF,
  SWING_FLAG_TICKS,
  PLAYER_COLORS,
  PLAYER_MOVE_FILTER,
  PlayerBody,
  RAPIER,
  SNAPSHOT_EVERY_TICKS,
  TEAMS,
  TICK_DT,
  TICK_RATE,
  aimDir,
  effectiveGun,
  bulletDamage,
  meleeDamage,
  speedMulOf,
  applyTuning,
  sanitizeTune,
  createMapWorld,
  createWeaponState,
  modsFor,
  type WeaponMods,
  decodeInput,
  eyeOf,
  initPhysics,
  isValidInput,
  GrenadeSim,
  AreaSim,
  flashBlind,
  smokeBlocks,
  KILL_MOD,
  type KillcamMsg,
  type VotesMsg,
  type PingsMsg,
  type MigrateMsg,
  MAPS,
  mapVariantId,
  ROOM_MATCH,
  type ChatMsg,
  CHAT_MAX,
  WEAPONS,
  ZOMBIES_START_LOADOUT,
  NORTH_RESPAWN,
  zombieKit,
  ZOMBIES_SPARE_MAGS,
  ZOMBIES_SOLO,
  ZOMBIES_NADES,
  ZOMBIE_GUN_MUL,
  ZOMBIE_GUN_MUL_BY_ID,
  SHOTGUN_PIERCE,
  applyDowned,
  applyMounted,
  railHas,
  MG,
  applyMud,
  inDeepMud,
  type FlashMsg,
  DEFAULT_GRENADES,
  isValidGrenades,
  copyNades,
  type GrenadeIds,
  type GrenadeArea,
  type SnapArea,
  GRENADES,
  FIRE_TICK,
  blastShare,
  throwStart,
  slotFlags,
  type BoomMsg,
  type GrenadeDef,
  type LiveGrenade,
  type SnapGrenade,
  rayHitPlayer,
  sanitizeName,
  shotRng,
  tickWeapon,
  type AckMsg,
  type CreateRoomOptions,
  type DamageMsg,
  type DeathMsg,
  type DecodedInput,
  type HitMsg,
  type HitboxPose,
  type HitZone,
  type InputCmd,
  type RoomMetadata,
  type JoinRoomOptions,
  type LoadoutIds,
  type AttachmentSet,
  type WeaponDef,
  type MatchAwards,
  type MatchMsg,
  type ZResults,
  type MatchPhase,
  type MapDef,
  type RosterEntry,
  type SnapPlayer,
  type SnapshotMsg,
  type SpawnMsg,
  type Vec3,
  type WeaponState,
  type WelcomeMsg,
  type CheatFlags,
  noCheats,
  KICKED_CODE,
} from '@blockops/shared';
import { Cheats } from './Cheats.ts';
import { SkinRelay } from './skins.ts';
import { BotBrain, type BotHost } from '../bots/BotBrain.ts';
import { navFor, throughMapWire } from '@blockops/shared';
import { BOT_NAMES, BOT_PROFILES, BOT_SKILL_IDS, pickBotLoadout, type BotSkillId } from '../bots/profiles.ts';
import { ZombieTest, ZOMBIE_HEADSHOT, ZOMBIE_HEADSHOT_BY_CLASS } from './ZombieTest.ts';


/** A* searches allowed per room per server tick (all bots together): path planning never spikes a tick. */
const PATHS_PER_TICK = 1;
/** Gunfire hearing range for bots (m; CS: 2000 u normal, 1000 u suppressed; snipers carry further). */
const HEAR_SHOT = 50;
const HEAR_SUPPRESSED = 25;
const HEAR_SNIPER = 120;

/** Max queued input commands processed per player per server tick (anti speed-hack + catch-up). */
const MAX_INPUTS_PER_TICK = 4;
/** Drop the oldest inputs beyond this backlog (~0.5 s). */
const MAX_INPUT_BACKLOG = 30;
/** Position history kept per player for lag compensation (ticks). */
const HISTORY = 64;

/**
 * Dev-only live tuning (F4 panel). Off when NODE_ENV=production (hosted builds). The shared defs are
 * module-level objects, so overrides are process-wide: every room gets the same values (and the broadcast).
 */
const DEV_TUNING = process.env.NODE_ENV !== 'production';
/** Seconds the dead can't hurt you after you get back up (picked up or self-revived; owner). */
const ZOMBIES_REVIVE_SAFE = 3;
/**
 * Zombies' melee hits come in chunks (owner, 2026-12-17: a crowd catching you off guard was an instant death, every
 * swipe landing at once). Like Minecraft's hurt window: once a swipe lands, for this long (s) further swipes, rams and
 * slams only deal what they have over the biggest hit so far in the window. Five Shamblers at once = one Shambler; a
 * Brute arriving mid-window adds only its difference. Gas, the Crossing and shells aren't melee and always count.
 */
const ZOMBIE_HIT_WINDOW = 0.75;
/**
 * How much of a zombie's melee hit counts (ZOMBIE_HIT_WINDOW): the first opens the window and counts in full; inside it
 * only what's over the biggest hit so far (0 = nothing). Updates the player's window.
 */
export function meleeHitShare(v: { zHitUntil: number; zHitBig: number }, tick: number, amount: number): number {
  if (tick < v.zHitUntil) {
    if (amount <= v.zHitBig) return 0;
    const extra = amount - v.zHitBig;
    v.zHitBig = amount;
    return extra;
  }
  v.zHitUntil = tick + Math.round(ZOMBIE_HIT_WINDOW * TICK_RATE);
  v.zHitBig = amount;
  return amount;
}
let tuneOverrides: Record<string, number> = {};
const liveRooms = new Set<MatchRoom>();
/** Every map × time × weather a vote can pick (same ids as the client's map cards). */
const VARIANTS = MAPS.flatMap(({ id, def }) =>
  timesOf(def).flatMap((time) => weathersOf(def).map((weather) => ({ id: mapVariantId(id, time, weather), map: id, time, weather, name: def.name }))),
);
const VARIANT_IDS = new Set(VARIANTS.map((v) => v.id));
/** Seconds left on the results once every human has voted. */
const ALL_VOTED_DELAY = 3;

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I confusion
const activeCodes = new Set<string>();
function makeRoomCode(): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!activeCodes.has(c)) {
      activeCodes.add(c);
      return c;
    }
  }
}

interface HistoryEntry extends HitboxPose {
  tick: number;
  alive: boolean;
}

/** A loadout change is applied immediately within this window after spawning, if the player hasn't fired (CS buy time). */
const LOADOUT_GRACE_TICKS = 10 * TICK_RATE;

/** Damage between two players during one life (killcam). */
interface LifeLog {
  taken: number;
  takenHits: number;
  takenHeads: number;
  given: number;
  givenHits: number;
}
function lifeOf(p: { life: Map<number, LifeLog> }, other: number): LifeLog {
  let l = p.life.get(other);
  if (!l) p.life.set(other, (l = { taken: 0, takenHits: 0, takenHeads: 0, given: 0, givenHits: 0 }));
  return l;
}

interface ServerPlayer {
  id: number;
  client: Client;
  name: string;
  color: number;
  team: number;
  body: PlayerBody;
  /** Weapons in hand (slot 0 primary, 1 secondary, 2 melee) and their ids; `pendingLoadout` waits for the next spawn. */
  loadout: WeaponDef[];
  loadoutIds: LoadoutIds;
  pendingLoadout: LoadoutIds | null;
  /** Grenade picks (slots 4 / 5); `pendingNades` waits for the next spawn like the loadout. */
  nadeIds: GrenadeIds;
  pendingNades: GrenadeIds | null;
  /** Requested attachments for [primary, secondary]; validated against the guns in hand when shared. */
  att: [AttachmentSet, AttachmentSet];
  /** Rail device (laser / flashlight) switched on (input bit). */
  railOn: boolean;
  spawnTick: number;
  firedSinceSpawn: boolean;
  weapon: WeaponState;
  queue: InputCmd[];
  lastSeq: number;
  yaw: number;
  pitch: number;
  ads: boolean;
  /** Round trip the client measured (ms), reported with 'rtt'; scoreboard. */
  ping?: number;
  /** Kills in a row without dying; quick-kill chain and when its last kill was (HUD streaks). */
  streak: number;
  multi: number;
  lastKillTick: number;
  /** A flashbang blinded them until this tick (kill feed: killed while blind). */
  blindUntil: number;
  /** Recent chat lines (ms timestamps) for the rate limit. */
  chatTimes: number[];
  /** This life: damage taken from / given to each other player (killcam damage summary). */
  life: Map<number, LifeLog>;
  // combat
  hp: number;
  alive: boolean;
  respawnTick: number;
  protectedUntil: number;
  lastDamageTick: number;
  damageLog: Map<number, { amount: number; tick: number }>;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  history: HistoryEntry[];
  /** Tick of the last knife swing (SWING snapshot flag) and whether it was a stab. */
  swingTick: number;
  swingStab: boolean;
  /** Tick of their last gunshot (bots notice / hear shooters). */
  lastShotTick: number;
  /** Zombies (ZombieTest.ZPlayer): use key, going down and getting picked up. */
  zUse: boolean;
  zUsePrev: boolean;
  /** E was down in any input since the last tick (a short tap can sit between two inputs the tick reads). */
  zUseTap: boolean;
  zDowned: boolean;
  /** Zombies: their grenades when they died (frag, molotov, smoke), for the respawn; null: a fresh start. */
  zNadesAtDeath?: number[] | null;
  zBleed: number;
  zDownT: number;
  zRevive: number;
  zReviver: number;
  zSelfRevived: boolean;
  /** Zombies: just got back up; the dead can't hurt you until this tick. */
  zSafeUntil: number;
  /** Zombies' melee hurt window (ZOMBIE_HIT_WINDOW): open until this tick, and the biggest hit in it so far. */
  zHitUntil: number;
  zHitBig: number;
  /** Set for bots (docs/design/BOTS.md): their AI. `client` is then a stand-in that drops messages. */
  bot: BotBrain | null;
  /** Chat-command cheats on this player (ALLOW CHEATS rooms; Cheats.ts). */
  cheat: CheatFlags;
  /** Watching, not playing (docs/design/SPECTATOR.md): never alive, on no team's count, not in snapshots. */
  spec: boolean;
  /** Dead or watching: the player they're watching (their client says), so the zombies near them come to us. */
  watching: number;
  /** ...and in first person: then that player's state comes to us every tick ('specst'). */
  watchFp: boolean;
}

/** Neutral weapon input used while the results screen is up (players frozen, gravity still applies). */
const FROZEN_WEAPON = { fire: false, alt: false, reload: false, toggleMode: false, slot: 0 };

/**
 * Authoritative match room (M3 combat core, see docs/trd/TRD-003): shared player physics +
 * shared weapon simulation at 60 Hz from client inputs, lag-compensated hitscan, health/regen,
 * deaths, respawns with spawn protection, Orange vs Teal team deathmatch with a match clock,
 * kill limit, results screen and auto-restart.
 */
export class MatchRoom extends Room {
  private map: MapDef = SAFFRON;
  private mapId = 'saffron';
  /** How this room was created (a map vote reopens it with the same settings on another map). */
  private createOpts: Partial<CreateRoomOptions> & { code?: string; moved?: boolean } = {};
  /** Just reopened by a map vote: rejoining players keep their team / host (until this time, ms). */
  private movedUntil = 0;
  /** Map vote (results phase): player session → variant id. */
  private votes = new Map<string, string>();
  /** Set when the vote moved the room: reopen on this map once disposed. */
  private moveTo: MigrateMsg | null = null;
  private time: TimeOfDay = 'day';
  private weather: Weather = 'clear';
  /** Server tick of the next lightning strike (storms only). */
  private nextStrikeTick = Infinity;
  private world!: RAPIER.World;
  private players = new Map<string, ServerPlayer>();
  private serverTick = 0;
  // match flow (TDM)
  private phase: MatchPhase = 'playing';
  private phaseEndsTick = 0;
  private scores: [number, number] = [0, 0];
  private timeLimit = MATCH.defaultTimeLimit;
  private killLimit = MATCH.defaultKillLimit;
  /** Has this match had its first kill yet (first blood)? */
  private firstBlood = false;
  /** Health per player (host setting). AWP / Scout / Sixer one-shot rules ignore it. */
  private maxHp = MATCH.defaultHp;
  /** Hosted with ALLOW CHEATS: chat commands work (Cheats.ts), and no awards. */
  private cheatsOn = false;
  /** ...for the host only (everyone else gets told so; everyone still sees what the host used). */
  private cheatsHostOnly = false;
  private cheats!: Cheats;
  /** /freeze: bots stand still and hold fire. */
  private botsFrozen = false;
  private matchSeconds = MATCH.defaultTimeLimit * 60;
  private hostId = 0;
  /** Player slots; maxClients is this plus MAX_WATCHERS seats for spectators (none when the host turned watching off). */
  private maxPlayers = 8;
  /** Spectators allowed (docs/design/SPECTATOR.md): on unless the host turned it off. */
  private allowWatch = true;
  /** Player skins (relayed, in memory only). */
  private skins = new SkinRelay(this);
  /** Grenades in flight (server-owned after the throw; shared physics/Grenades.ts). */
  private nades!: GrenadeSim;
  /** Smoke clouds and fire patches left by grenades. */
  private areas!: AreaSim;
  private nadeStart = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private winner = -1;
  private awards: MatchAwards | null = null;
  /** Bots fill empty slots up to max players at this skill (null = off, the default). */
  private botSkill: BotSkillId | null = null;
  private botHost: BotHost | null = null;
  /** Zombies test mode (dev server only, TRD-006): the horde, waves, zombie hits. */
  private zombies: ZombieTest | null = null;
  /** Zombies: shots go through the map's barbed wire (throughMapWire); undefined otherwise. */
  private wirePass: ((c: RAPIER.Collider) => boolean) | undefined;
  private zsnapN = 0;
  private pathBudget = 0;
  /** Dev: server tick cost with bots (logged every 30 s). */
  private tickMs = { sum: 0, max: 0, n: 0 };

  async onCreate(options: Partial<CreateRoomOptions> & { code?: string; moved?: boolean }) {
    // A map vote reopens the room on the same code (the old room is gone by now).
    const code = typeof options?.code === 'string' && /^[A-Z0-9]{5}$/.test(options.code) && !activeCodes.has(options.code) ? options.code : null;
    if (code) activeCodes.add(code);
    this.roomId = code ?? makeRoomCode();
    this.createOpts = { ...(options ?? {}) };
    this.movedUntil = options?.moved ? Date.now() + 30_000 : 0;
    if (options?.moved) this.clock.setTimeout(() => { if (!this.humanCount()) void this.disconnect(); }, 30_000);
    await initPhysics();
    const zmode = options?.mode === 'zombies'; // owner, 2026-12-14: Zombies goes to the playtest build too
    const chosen = mapById(zmode ? 'mudline' : options?.map);
    this.map = chosen.def;
    this.mapId = chosen.id;
    const times = timesOf(chosen.def);
    this.time = times.find((t) => t === options?.time) ?? times[0]!;
    // Zombies is Mudline in the storm, always (owner).
    this.weather = zmode && weathersOf(chosen.def).includes('rain') ? 'rain' : (weathersOf(chosen.def).find((w) => w === options?.weather) ?? 'clear');
    if (this.weather === 'rain') this.scheduleStrike(0);
    this.world = createMapWorld(this.map);
    this.nades = new GrenadeSim(this.world);
    this.areas = new AreaSim(this.world);
    if (zmode) {
      this.wirePass = throughMapWire(this.world);
      this.zombies = new ZombieTest(this.world, this.map, {
        targets: () => {
          const out: { id: number; x: number; y: number; z: number }[] = [];
          for (const p of this.players.values()) if (p.alive && !p.bot && !p.zDowned) out.push({ id: p.id, x: p.body.feet.x, y: p.body.feet.y, z: p.body.feet.z });
          return out;
        },
        hurt: (id, amount, x, z, melee) => {
          const p = this.playerById(id);
          if (p) this.zombieHurt(p, amount, x, z, melee);
        },
        broadcast: (type, msg) => this.broadcast(type, msg),
        sendTo: (id, type, msg) => this.playerById(id)?.client.send(type, msg),
        humans: () => [...this.players.values()].filter((p) => !p.bot && !p.spec), // (watchers aren't in the squad)
        giveWeapon: (id, weapon) => {
          const p = this.playerById(id);
          if (p) this.zGiveWeapon(p, weapon);
        },
        refillAmmo: (id, weapon) => {
          const p = this.playerById(id);
          const slot = p ? p.loadoutIds.indexOf(weapon) : -1;
          if (p && slot >= 0) {
            this.zFillAmmo(p, slot);
            this.zSendAmmo(p, false);
          }
        },
        resupply: (id, nades = true) => {
          const p = this.playerById(id);
          if (!p) return;
          // An airdrop: Max Ammo (owner, 2026-12-15): both guns' spare ammo full, grenades up to 2 frags + 2 molotovs.
          this.zFillAmmo(p, 0);
          this.zFillAmmo(p, 1);
          if (nades) {
            while (this.zGiveNade(p, 'frag'));
            while (this.zGiveNade(p, 'molotov'));
          }
          this.zSendAmmo(p, false);
        },
        ammoFull: (id, weapon) => {
          const p = this.playerById(id);
          const slot = p ? p.loadoutIds.indexOf(weapon) : -1;
          if (!p || slot < 0) return false;
          const r = p.weapon.reserve[slot] ?? -1;
          this.zFillAmmo(p, slot);
          const full = p.weapon.reserve[slot] === r;
          p.weapon.reserve[slot] = r; // only a check: put it back
          return full;
        },
        revive: (id, hp) => {
          const p = this.playerById(id);
          if (!p) return;
          p.zDowned = false;
          p.hp = hp === undefined ? this.maxHp : Math.max(1, Math.round(this.maxHp * hp)); // (a stim: half)
          p.lastDamageTick = this.serverTick;
          // Back up (picked up or self-revived): a few seconds the dead can't hurt you, shooting or not (owner). The
          // shimmer (spawn protection) shows it to everyone, though firing ends that part early.
          p.zSafeUntil = this.serverTick + Math.round(ZOMBIES_REVIVE_SAFE * TICK_RATE);
          p.protectedUntil = p.zSafeUntil;
          p.client.send('zdown', [0, 0, 0]);
        },
        bleedOut: (id) => {
          const p = this.playerById(id);
          if (!p) return;
          p.zDowned = false;
          p.client.send('zdown', [0, 0, 0]);
          this.kill(p, null, 'zombie', false);
        },
        respawnDead: () => {
          for (const p of this.players.values()) if (!p.bot && !p.spec && !p.alive) this.respawn(p);
        },
        endGame: (res) => this.endZombies(res),
        takePrimary: (id) => {
          const p = this.playerById(id);
          if (!p || WEAPONS[p.loadoutIds[0]]?.kind !== 'gun') return null;
          const item = { weapon: p.loadoutIds[0], mag: p.weapon.mags[0] ?? 0, reserve: p.weapon.reserve[0] ?? 0 };
          this.zSetPrimary(p, ZOMBIES_START_LOADOUT[0], 0, 0);
          return item;
        },
        givePrimary: (id, item) => {
          const p = this.playerById(id);
          if (!p) return null;
          const had = WEAPONS[p.loadoutIds[0]]?.kind === 'gun' ? { weapon: p.loadoutIds[0], mag: p.weapon.mags[0] ?? 0, reserve: p.weapon.reserve[0] ?? 0 } : null;
          this.zSetPrimary(p, item.weapon, item.mag, item.reserve);
          p.client.send('notice', `You got the ${WEAPONS[item.weapon]?.name ?? 'gun'}`);
          return had;
        },
        heldWeapon: (id) => {
          const p = this.playerById(id);
          return p ? (p.loadoutIds[p.weapon.slot] ?? null) : null;
        },
        restart: () => this.startMatch(),
        kitOf: (id) => {
          const p = this.playerById(id)!;
          return { ids: [p.loadoutIds[0], p.loadoutIds[1]], mags: [...p.weapon.mags], reserve: [...p.weapon.reserve], board: [p.kills, p.deaths, p.assists, p.headshots] };
        },
        setKit: (id, kit) => {
          const p = this.playerById(id);
          if (!p) return;
          this.applyLoadout(p, [kit.ids[0], kit.ids[1]]);
          kit.mags.forEach((n, k) => (p.weapon.mags[k] = n));
          kit.reserve.forEach((n, k) => (p.weapon.reserve[k] = n));
          [p.kills, p.deaths, p.assists, p.headshots] = kit.board;
          p.client.send('loadout', p.loadoutIds);
          p.client.send('mods', this.modsOf(p));
          this.zSendAmmo(p, true);
        },
        resume: () => this.resumeZombies(),
        placeAt: (id, x, y, z) => this.playerById(id)?.body.teleport(x, y, z),
        notice: (text) => this.broadcast('notice', text),
      });
    }

    const max = Number(options?.maxPlayers);
    this.maxPlayers = Number.isFinite(max) ? Math.max(2, Math.min(MAX_PLAYERS, Math.round(max))) : 8;
    this.allowWatch = !(options?.hosted === true && options?.spectators === false);
    this.maxClients = this.maxPlayers + (this.allowWatch ? MAX_WATCHERS : 0);
    this.timeLimit = pick(MATCH.timeLimits, options?.timeLimit, MATCH.defaultTimeLimit);
    this.killLimit = pick(MATCH.killLimits, options?.killLimit, MATCH.defaultKillLimit);
    this.maxHp = pick(MATCH.hpOptions, options?.maxHp, MATCH.defaultHp);
    this.cheatsOn = options?.hosted === true && (options?.cheats === true || options?.cheats === 'all' || options?.cheats === 'host');
    this.cheatsHostOnly = this.cheatsOn && options?.cheats === 'host';
    this.cheats = this.makeCheats(zmode);
    this.botSkill = !zmode && BOT_SKILL_IDS.includes(options?.bots as BotSkillId) ? (options!.bots as BotSkillId) : null;
    if (this.botSkill) this.setupBots();
    const meta: RoomMetadata = {
      roomName: sanitizeName(options?.roomName, 'BlockOps room'),
      map: this.map.name,
      time: this.time,
      weather: this.weather,
      mode: zmode ? 'Zombies' : 'TDM',
      timeLimit: this.timeLimit,
      killLimit: this.killLimit,
      maxHp: this.maxHp,
    };
    if (this.botSkill) meta.bots = this.botSkill;
    if (options?.hosted) meta.hosted = true; // a hosted (custom) game: matchmaking never drops people into it
    if (this.cheatsOn) meta.cheats = true;
    if (this.cheatsHostOnly) meta.cheatsHost = true;
    meta.mapId = this.mapId;
    meta.maxPlayers = this.maxPlayers;
    meta.watchers = 0;
    if (!this.allowWatch) meta.noWatch = true;
    await this.setMetadata(meta);
    const secs = Number(options?.matchSeconds);
    this.matchSeconds = Number.isFinite(secs) && secs >= 10 && secs <= 3600 ? Math.round(secs) : this.timeLimit * 60;
    if (zmode) this.matchSeconds = 3600; // the test mode has no clock to speak of
    this.phaseEndsTick = this.matchSeconds * TICK_RATE;

    this.onMessage('in', (client, cmd: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || !isValidInput(cmd) || cmd[0] <= p.lastSeq) return;
      p.queue.push(cmd);
      if (p.queue.length > MAX_INPUT_BACKLOG) p.queue.splice(0, p.queue.length - MAX_INPUT_BACKLOG);
    });

    this.onMessage('skin', (client, m: unknown) => {
      const p = this.players.get(client.sessionId);
      if (p) this.skins.set(p.id, m);
    });

    this.onMessage('chat', (client, raw: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || typeof raw !== 'string') return;
      // One line, printable, capped; at most 3 lines per 3 s per player.
      const text = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, CHAT_MAX);
      if (!text) return;
      const now = Date.now();
      p.chatTimes = p.chatTimes.filter((t) => now - t < 3000);
      if (p.chatTimes.length >= 3) return;
      p.chatTimes.push(now);
      const msg: ChatMsg = [p.id, text];
      this.broadcast('chat', msg);
    });

    this.onMessage('cmd', (client, raw: unknown) => {
      const p = this.players.get(client.sessionId);
      if (p) this.cheats.run(p, raw);
    });

    this.onMessage('vote', (client, id: unknown) => {
      if (this.phase !== 'results' || typeof id !== 'string' || !VARIANT_IDS.has(id) || !this.players.has(client.sessionId)) return;
      // (Zombies: only Mudline in the rain for now, owner 2026-12-19.)
      if (this.zombies && !(id.startsWith('mudline-') && id.endsWith('-rain'))) return;
      this.votes.set(client.sessionId, id);
      this.sendVotes();
      // Every human has voted: no need to wait out the results, start in 3 s (owner).
      const humans = [...this.players.values()].filter((p) => !p.bot && !p.spec);
      if (humans.length && humans.every((p) => this.votes.has(p.client.sessionId))) {
        const soon = this.serverTick + ALL_VOTED_DELAY * TICK_RATE;
        if (soon < this.phaseEndsTick) {
          this.phaseEndsTick = soon;
          this.sendMatch(); // everyone's countdown jumps to 3
        }
      }
    });

    this.onMessage('zthrow', (client) => {
      const p = this.players.get(client.sessionId);
      if (p && this.zombies) this.zombies.throwGun(p);
    });

    this.onMessage('zready', (client) => {
      const p = this.players.get(client.sessionId);
      if (p && this.zombies) this.zombies.setReady(p.id);
    });

    this.onMessage('team', (client) => {
      const p = this.players.get(client.sessionId);
      if (p && !p.spec) this.switchTeam(p);
    });

    this.onMessage('spec', (client) => {
      const p = this.players.get(client.sessionId);
      if (p && !p.bot) this.toggleSpec(p);
    });

    this.onMessage('watch', (client, m: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || !Array.isArray(m) || !Number.isInteger(m[0])) return;
      p.watching = m[0] as number;
      p.watchFp = m[1] === 1;
    });

    // Zombies: the host, on the results after the line fell, resumes from the last checkpoint (owner, 2026-12-19).
    this.onMessage('zresume', (client) => {
      const p = this.players.get(client.sessionId);
      if (!p || p.id !== this.hostId || this.phase !== 'results' || !this.zombies?.canResume) return;
      if (this.zombies.resumeFromCheckpoint()) this.broadcast('notice', `${p.name} went back to the checkpoint`);
    });

    this.onMessage('restart', (client) => {
      const p = this.players.get(client.sessionId);
      if (!p || p.id !== this.hostId) return;
      this.startMatch();
      this.broadcast('notice', `${p.name} restarted the match`);
    });

    if (DEV_TUNING) {
      // Dev only: Zombies points for testing ('zgive' n).
      this.onMessage('zgive', (client, n: unknown) => {
        const p = this.players.get(client.sessionId);
        if (p && this.zombies && typeof n === 'number' && Number.isFinite(n)) this.zombies.award(p.id, Math.round(n));
      });
      // Dev only: the generator ready without playing to wave 5 ('zpower').
      this.onMessage('zpower', () => this.zombies?.devPower());
      // Dev only: straight to the finale (wave 10 over, the second generator ready) ('zfinale').
      this.onMessage('zfinale', (_c, to: unknown) => this.zombies?.devFinale(to));
      // Dev only: a zombie's blow that puts you down ('zhurtme'), for testing stims.
      this.onMessage('zhurtme', (client) => {
        const p = this.players.get(client.sessionId);
        if (p && this.zombies) this.zombieHurt(p, 999, p.body.feet.x + 1, p.body.feet.z);
      });
      // Dev only: clear the wave now (testing the barrage) ('zclear').
      this.onMessage('zclear', (_c, n: unknown) => this.zombies?.devClear(typeof n === 'number' ? Math.max(0, Math.min(5, n)) : 0));
      this.onMessage('tune', (_client, msg: unknown) => {
        const m = (msg ?? {}) as { path?: unknown; value?: unknown; reset?: unknown };
        if (m.reset === true) tuneOverrides = {};
        else {
          const s = sanitizeTune(m.path, m.value);
          if (!s) return;
          tuneOverrides = { ...tuneOverrides, [s.path]: s.value };
        }
        applyTuning(tuneOverrides);
        for (const room of liveRooms) room.broadcast('tune', tuneOverrides);
      });
    }

    this.onMessage('loadout', (client, ids: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || !isValidLoadout(ids) || this.zombies) return;
      if (this.canSwapNow(p)) {
        this.applyLoadout(p, ids);
        client.send('loadout', ids);
        client.send('mods', this.modsOf(p));
        this.broadcastRoster();
      } else p.pendingLoadout = [ids[0], ids[1]];
    });

    this.onMessage('nades', (client, ids: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || !isValidGrenades(ids)) return;
      if (this.zombies) { p.pendingNades = copyNades(ids); return; } // kept for after Zombies; the mode hands out its own
      if (this.canSwapNow(p)) {
        p.nadeIds = copyNades(ids);
        this.applyLoadout(p, p.loadoutIds);
        client.send('nades', p.nadeIds);
        this.broadcastRoster();
      } else p.pendingNades = copyNades(ids);
    });

    this.onMessage('attach', (client, att: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || !Array.isArray(att)) return;
      p.att = [{ ...(att[0] ?? {}) }, { ...(att[1] ?? {}) }];
      // Optics are cosmetic (apply at once). Barrel / underbarrel change stats: like a gun swap they apply now only within
      // the spawn grace (alive, not fired yet), otherwise at the next respawn (respawn() reads p.att).
      const want = modsFor(p.loadout, modsFrom([this.attFor(p, 0), this.attFor(p, 1)]));
      p.weapon.optic = want.optic; // optic handling (aim speed) applies at once, like its looks — the client does the same
      if (this.canSwapNow(p) && !sameMods(want, this.modsOf(p))) {
        p.weapon.suppressed = want.suppressed;
        p.weapon.grip = want.grip;
        p.weapon.rail = want.rail;
        client.send('mods', want);
      }
      this.broadcastRoster();
    });

    this.onMessage('ping', (client, t: unknown) => {
      if (Number.isFinite(t)) client.send('pong', t);
    });
    // Each client's own smoothed round trip, for everyone's scoreboard.
    this.onMessage('rtt', (client, ms: unknown) => {
      const p = this.players.get(client.sessionId);
      if (p && typeof ms === 'number' && Number.isFinite(ms)) p.ping = Math.max(0, Math.min(9999, Math.round(ms)));
    });

    liveRooms.add(this);
    // Fixed 60 Hz against the real clock. A plain 16.7 ms interval fires late on Windows (timer granularity), which ran
    // the whole server at ~38–41 Hz: bots, match clocks, respawns, regen, grenades and the horde all at ~65 % speed.
    // Now the interval only wakes us often; each wake runs however many ticks are due (a few at most after a stall).
    let last = performance.now(), due = 0;
    const TICK_MS = 1000 / TICK_RATE;
    this.setSimulationInterval(() => {
      const now = performance.now();
      due = Math.min(due + (now - last), TICK_MS * 4);
      last = now;
      while (due >= TICK_MS) {
        due -= TICK_MS;
        this.update();
      }
    }, TICK_MS / 2);
    console.log(`[room ${this.roomId}] created "${this.metadata.roomName}" (max ${this.maxPlayers}${this.allowWatch ? ` + ${MAX_WATCHERS} watching` : ''}, TDM ${this.timeLimit} min / ${this.killLimit} kills${this.botSkill ? `, ${this.botSkill} bots` : ''})`);
  }

  /**
   * Room for one more? Players up to maxPlayers; spectators (asked for, or a full game) up to MAX_WATCHERS if the host
   * allows watching. Colyseus' own maxClients counts both, so the split is checked here.
   */
  onAuth(_client: Client, options?: Partial<JoinRoomOptions>) {
    const watch = options?.spectate === true;
    if (watch && !this.allowWatch) throw new ServerError(403, 'The host turned watching off for this game.');
    if (!watch && this.playerCount() < this.maxPlayers) return true;
    if (this.allowWatch && this.watcherCount() < MAX_WATCHERS) return true;
    throw new ServerError(403, watch ? 'Too many people are watching this game.' : 'That room is full.');
  }

  onJoin(client: Client, options?: Partial<JoinRoomOptions & CreateRoomOptions>) {
    const moved = Date.now() < this.movedUntil;
    const keepTeam = moved && (options?.team === 0 || options?.team === 1) ? options.team : undefined;
    // Asked to watch, or the game's full (onAuth let them in only if a watcher seat is free).
    const watch = this.allowWatch && (options?.spectate === true || this.playerCount() >= this.maxPlayers);
    const p = this.addPlayer(client, sanitizeName(options?.playerName, ''), options ?? {}, null, keepTeam);
    if (!this.hostId || (moved && options?.wasHost)) this.hostId = p.id;
    const spawn = this.respawn(p, false);
    const welcome: WelcomeMsg = { id: p.id, tick: this.serverTick, roomName: this.metadata.roomName, map: this.mapId, time: this.time, weather: this.weather, zombies: !!this.zombies, spawn };
    client.send('welcome', welcome);
    if (watch) {
      this.setSpec(p, true);
      if (options?.spectate !== true) client.send('notice', "The game is full, so you're watching. Join from the menu when a slot opens");
    }
    this.syncBots();
    this.broadcastRoster();
    this.sendMatch(client);
    this.zombies?.welcome(p.id);
    this.skins.sendAll(client);
    if (this.phase === 'results') this.sendVotes(client);
    if (DEV_TUNING && Object.keys(tuneOverrides).length) client.send('tune', tuneOverrides);
    console.log(`[room ${this.roomId}] ${p.name} ${p.spec ? 'is watching' : `joined ${TEAMS[p.team]!.name}`} (${this.playerCount()}/${this.maxPlayers}, ${this.watcherCount()} watching)`);
  }

  /** A new player (human, or a bot when `bot` is set) on the smaller team unless `team` is given. Not spawned yet. */
  private addPlayer(client: Client, name: string, options: Partial<JoinRoomOptions>, bot: BotSkillId | null = null, team?: number): ServerPlayer {
    const id = this.freeId();
    const used = new Set([...this.players.values()].map((p) => p.color));
    const color = PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[id % PLAYER_COLORS.length]!;
    const teamCounts = this.teamCounts();
    const p: ServerPlayer = {
      id,
      client,
      name: name || `Player ${id}`,
      color,
      team: team ?? (this.zombies ? 0 : teamCounts[0] <= teamCounts[1] ? 0 : 1),
      body: new PlayerBody(this.world),
      weapon: createWeaponState(makeLoadout(DEFAULT_LOADOUT)),
      loadout: makeLoadout(DEFAULT_LOADOUT),
      loadoutIds: [...DEFAULT_LOADOUT],
      pendingLoadout: isValidLoadout(options.loadout) ? [options.loadout[0], options.loadout[1]] : null,
      nadeIds: [...DEFAULT_GRENADES],
      pendingNades: isValidGrenades(options.nades) ? copyNades(options.nades) : null,
      att: Array.isArray(options.att) ? [{ ...(options.att[0] ?? {}) }, { ...(options.att[1] ?? {}) }] : [{}, {}],
      spawnTick: 0,
      railOn: true,
      firedSinceSpawn: false,
      queue: [],
      lastSeq: 0,
      yaw: 0,
      pitch: 0,
      ads: false,
      streak: 0,
      multi: 0,
      lastKillTick: -9999,
      blindUntil: 0,
      life: new Map(),
      chatTimes: [],
      hp: this.maxHp,
      alive: true,
      respawnTick: 0,
      protectedUntil: 0,
      lastDamageTick: -9999,
      damageLog: new Map(),
      kills: 0,
      deaths: 0,
      assists: 0,
      headshots: 0,
      swingTick: -9999,
      swingStab: false,
      history: [],
      lastShotTick: -9999,
      zUse: false,
      zUsePrev: false,
      zUseTap: false,
      zDowned: false,
      zBleed: 0,
      zDownT: 0,
      zRevive: 0,
      zReviver: 0,
      zSelfRevived: false,
      zSafeUntil: 0,
      zHitUntil: 0,
      zHitBig: 0,
      bot: null,
      cheat: noCheats(),
      spec: false,
      watching: 0,
      watchFp: false,
    };
    if (bot) p.bot = new BotBrain(p, BOT_PROFILES[bot], id);
    this.players.set(client.sessionId, p);
    return p;
  }

  private teamCounts(): [number, number] {
    const c: [number, number] = [0, 0];
    for (const o of this.players.values()) if (!o.spec) c[o.team as 0 | 1]++;
    return c;
  }

  /** People in the room, playing or watching. */
  private humanCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (!p.bot) n++;
    return n;
  }

  /** People playing (not bots, not watching): what player slots and bot fill count. */
  private playerCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (!p.bot && !p.spec) n++;
    return n;
  }

  private watcherCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (p.spec) n++;
    return n;
  }

  /**
   * Start or stop watching (docs/design/SPECTATOR.md). Watching: out of the game at once (no death, no kill feed),
   * never respawned, on neither team's count. Back to playing: on the smaller team and spawned now in TDM; in Zombies
   * at the start of the next wave, like the dead (so watching for a moment is never a way back from bleeding out).
   */
  private setSpec(p: ServerPlayer, on: boolean) {
    if (on) {
      p.spec = true;
      p.alive = false;
      p.hp = 0;
      p.weapon.cook = -1;
      p.respawnTick = Number.MAX_SAFE_INTEGER;
      if (p.zDowned) {
        p.zDowned = false;
        p.client.send('zdown', [0, 0, 0]);
      }
      p.streak = p.multi = 0;
      p.client.send('spec', 1);
    } else {
      if (!this.zombies) {
        const c = this.teamCounts(); // (still a watcher here, so not counted on either side)
        p.team = c[0] <= c[1] ? 0 : 1;
      }
      p.spec = false;
      p.respawnTick = this.zombies ? Number.MAX_SAFE_INTEGER : this.serverTick;
      p.client.send('spec', 0);
    }
    this.syncBots();
    this.broadcastRoster();
    void this.setMetadata({ ...this.metadata, watchers: this.watcherCount() });
  }

  /** The menu's WATCH / JOIN GAME button. */
  private toggleSpec(p: ServerPlayer) {
    if (!p.spec) {
      if (!this.allowWatch) return p.client.send('notice', 'The host turned watching off for this game');
      if (this.watcherCount() >= MAX_WATCHERS) return p.client.send('notice', `${MAX_WATCHERS} people are watching already`);
      // Nobody else playing (no bots, alone): nothing to watch (owner, 2026-12-19).
      let others = false;
      for (const o of this.players.values()) if (o !== p && !o.spec) others = true;
      if (!others) return p.client.send('notice', "There's nobody else playing to watch");
      this.setSpec(p, true);
      console.log(`[room ${this.roomId}] ${p.name} is watching`);
      return;
    }
    if (this.playerCount() >= this.maxPlayers) return p.client.send('notice', 'The game is full. Try again when someone leaves');
    this.setSpec(p, false);
    if (this.zombies) p.client.send('notice', "You're in from the next wave");
    console.log(`[room ${this.roomId}] ${p.name} stopped watching`);
  }

  onLeave(client: Client) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    p.body.dispose();
    this.players.delete(client.sessionId);
    this.skins.drop(p.id);
    if (p.id === this.hostId) {
      // Host leaves: the longest-staying human takes over (Map keeps join order). Bots never host.
      const humans = [...this.players.values()].filter((o) => !o.bot);
      this.hostId = (humans.find((o) => !o.spec) ?? humans[0])?.id ?? 0; // a player before a watcher
      this.sendMatch();
    }
    this.syncBots();
    this.broadcastRoster();
    if (p.spec) void this.setMetadata({ ...this.metadata, watchers: this.watcherCount() });
    console.log(`[room ${this.roomId}] ${p.name} left (${this.playerCount()}/${this.maxPlayers}, ${this.watcherCount()} watching)`);
  }

  // ------------------------------------------------------------------ bots (docs/design/BOTS.md)

  /** Room created with bots: the map's nav grid (built once per map, shared by rooms) and the bots' view of the room. */
  private setupBots() {
    const nav = navFor(this.map, this.world);
    const predict = new GrenadeSim(this.world);
    const room = this;
    this.botHost = {
      get tick() { return room.serverTick; },
      get world() { return room.world; },
      get maxHp() { return room.maxHp; },
      nav,
      predict,
      players: () => room.players.values(),
      areas: () => room.areas.list,
      nades: () => room.nades.list,
      spawns: () => room.map.spawns,
      dark: this.time === 'night' || this.map.time === 'night',
      pathBudget: () => room.pathBudget-- > 0,
    };
  }

  /**
   * Player-replacement bots (like CS bot_quota "fill"): bots take the empty slots up to max players, a human joining
   * takes a bot's place, a human leaving gets one back. Teams stay within one player. No humans → no bots.
   */
  private syncBots() {
    if (!this.botSkill) return;
    // Bots take the slots people aren't playing in, as long as anyone's in the room: a host can watch a game of bots
    // (owner, 2026-12-17: playing and watching both count as someone being there).
    const want = this.humanCount() > 0 ? Math.max(0, this.maxPlayers - this.playerCount()) : 0;
    let bots = [...this.players.values()].filter((p) => p.bot);
    while (bots.length > want) {
      const c = this.teamCounts();
      const big = c[0] >= c[1] ? 0 : 1;
      const victim = bots.find((b) => b.team === big) ?? bots[0]!;
      this.removeBot(victim);
      bots = bots.filter((b) => b !== victim);
    }
    while (bots.length < want) {
      const c = this.teamCounts();
      bots.push(this.addBot(c[0] <= c[1] ? 0 : 1));
    }
    this.rebalanceBots();
  }

  private addBot(team: number, skill: BotSkillId = this.botSkill ?? 'normal'): ServerPlayer {
    const taken = new Set([...this.players.values()].map((p) => p.name));
    const free = BOT_NAMES.filter((n) => !taken.has(`BOT ${n}`));
    const name = `BOT ${free.length ? free[Math.floor(Math.random() * free.length)] : this.freeId()}`;
    const kit = pickBotLoadout();
    const key = `bot-${this.freeId()}-${this.serverTick}`;
    // Stand-in client: bots get no messages.
    const stub = { sessionId: key, id: key, send() {}, leave() {}, error() {} } as unknown as Client;
    const p = this.addPlayer(stub, name, { loadout: kit.loadout, nades: kit.nades }, skill, team);
    this.respawn(p, false);
    console.log(`[room ${this.roomId}] ${p.name} (${skill}) joined ${TEAMS[p.team]!.name}`);
    return p;
  }

  private removeBot(p: ServerPlayer) {
    p.body.dispose();
    this.players.delete(p.client.sessionId);
    this.skins.drop(p.id);
  }

  /** Move bots off the bigger team until teams are within one player. */
  private rebalanceBots() {
    for (let guard = 0; guard < MAX_PLAYERS; guard++) {
      const c = this.teamCounts();
      if (Math.abs(c[0] - c[1]) <= 1) break;
      const big = c[0] > c[1] ? 0 : 1;
      const bot = [...this.players.values()].find((p) => p.bot && p.team === big);
      if (!bot) break;
      bot.team = 1 - big;
      if (this.phase === 'playing') this.respawn(bot, false);
    }
  }

  private logTickCost(ms: number) {
    const t = this.tickMs;
    t.sum += ms;
    t.max = Math.max(t.max, ms);
    if (++t.n < 30 * TICK_RATE) return;
    let bots = 0;
    for (const p of this.players.values()) if (p.bot) bots++;
    console.log(`[room ${this.roomId}] tick avg ${(t.sum / t.n).toFixed(2)} ms, max ${t.max.toFixed(2)} ms (${bots} bots, ${this.players.size} players)`);
    t.sum = t.max = t.n = 0;
  }

  // ------------------------------------------------------------------ chat commands (ALLOW CHEATS, Cheats.ts)

  private makeCheats(zmode: boolean): Cheats {
    const sp = (p: unknown) => p as ServerPlayer;
    const setBotsMeta = () => void this.setMetadata({ ...this.metadata, bots: this.botSkill ?? undefined });
    return new Cheats({
      mode: zmode ? 'zombies' : 'tdm',
      enabled: () => this.cheatsOn,
      hostOnly: () => this.cheatsHostOnly,
      isHost: (p) => p.id === this.hostId,
      players: () => [...this.players.values()],
      playing: () => this.phase === 'playing',
      applyFlags: (q) => {
        const p = sp(q);
        p.body.canFly = p.cheat.fly;
        p.body.speedScale = p.cheat.speed;
        if (p.cheat.nades) {
          // Infinite grenades: an empty grenade slot gets one back (it's never used up after that).
          for (let k = 3; k < p.loadout.length; k++) if (p.loadout[k]?.kind === 'grenade' && (p.weapon.mags[k] ?? 0) <= 0) p.weapon.mags[k] = 1;
          if (this.zombies) this.zSendAmmo(p, false);
        }
        p.client.send('cheat', p.cheat);
      },
      heal: (q) => {
        const p = sp(q);
        if (!p.zDowned) p.hp = this.maxHp;
      },
      kill: (q) => this.kill(sp(q), null, 'suicide', false),
      give: (q, gun) => {
        const p = sp(q);
        if (this.zombies) return this.zGiveWeapon(p, gun.id);
        const ids: LoadoutIds = [p.loadoutIds[0], p.loadoutIds[1]];
        ids[gun.class === 'pistol' ? 1 : 0] = gun.id;
        this.applyLoadout(p, ids);
        p.client.send('loadout', ids);
        p.client.send('mods', this.modsOf(p));
        this.broadcastRoster();
      },
      teleport: (q, to) => {
        const p = sp(q), t = sp(to);
        p.body.teleport(t.body.feet.x, t.body.feet.y, t.body.feet.z);
      },
      setTimeLeft: (secs) => {
        this.phaseEndsTick = this.serverTick + secs * TICK_RATE;
        this.sendMatch();
      },
      end: () => this.endMatch(),
      restart: () => this.startMatch(),
      switchTeam: (q) => this.switchTeam(sp(q)),
      kick: (q) => {
        const p = sp(q);
        if (p.bot) {
          this.removeBot(p);
          this.broadcastRoster();
        } else p.client.leave(KICKED_CODE);
      },
      setBots: (skill) => {
        if (!skill) {
          this.botSkill = null;
          for (const p of [...this.players.values()]) if (p.bot) this.removeBot(p);
        } else {
          if (!this.botHost) this.setupBots();
          this.botSkill = skill;
          for (const p of this.players.values()) if (p.bot) p.bot = new BotBrain(p, BOT_PROFILES[skill], p.id);
          this.syncBots();
        }
        setBotsMeta();
        this.broadcastRoster();
      },
      addBot: () => {
        if (this.players.size - this.watcherCount() >= this.maxPlayers) return false;
        if (!this.botHost) this.setupBots();
        const c = this.teamCounts();
        this.addBot(c[0] <= c[1] ? 0 : 1);
        this.broadcastRoster();
        return true;
      },
      kickBots: () => {
        const bots = [...this.players.values()].filter((p) => p.bot);
        for (const b of bots) this.removeBot(b);
        this.botSkill = null;
        setBotsMeta();
        this.broadcastRoster();
        return bots.length;
      },
      freezeBots: () => (this.botsFrozen = !this.botsFrozen),
      points: (q, n) => this.zombies?.award(q.id, n),
      wave: (n) => this.zombies?.cheatWave(n) ?? false,
      killAll: () => this.zombies?.cheatKillAll() ?? 0,
      stim: (q) => this.zombies?.cheatStim(q.id) ?? -1,
      finale: (arg) => this.zombies?.cheatFinale(arg) ?? false,
    });
  }

  /** A zombie's swipe landed (test mode): like damage(), with no attacking player. */
  private zombieHurt(v: ServerPlayer, amount: number, zx: number, zz: number, melee = false) {
    if (v.zDowned) return; // already down: a second swipe in the same moment does nothing
    if (v.cheat.god) return; // /god
    if (!v.alive || this.serverTick < v.protectedUntil || this.serverTick < v.zSafeUntil || this.phase !== 'playing') return;
    if (melee) {
      amount = meleeHitShare(v, this.serverTick, amount);
      if (amount <= 0) return;
    }
    const dealt = Math.min(v.hp, amount);
    v.hp -= amount;
    v.lastDamageTick = this.serverTick;
    const dmgMsg: DamageMsg = [0, Math.round(dealt), round(zx), round(zz), Math.max(0, Math.round(v.hp))];
    v.client.send('dmg', dmgMsg);
    this.toWatchers(v, 'specdmg', dmgMsg);
    if (v.hp <= 0 && this.zombies) {
      v.hp = 1;
      this.zombies.down(v);
    }
  }

  /** Zombies: put a bought gun in its slot (pistols slot 2, the rest slot 1) with full ammo; the other gun keeps its ammo. */
  private zGiveWeapon(p: ServerPlayer, weapon: string) {
    const def = WEAPONS[weapon];
    if (def?.kind !== 'gun') return;
    const slot = def.class === 'pistol' ? 1 : 0;
    const other = 1 - slot;
    const keepMag = p.weapon.mags[other] ?? 0, keepRes = p.weapon.reserve[other] ?? -1;
    const ids: LoadoutIds = [p.loadoutIds[0], p.loadoutIds[1]];
    ids[slot] = weapon;
    this.applyLoadout(p, ids);
    p.weapon.mags[other] = keepMag;
    p.weapon.reserve[other] = keepRes;
    this.zFillAmmo(p, slot);
    p.client.send('loadout', ids);
    p.client.send('mods', this.modsOf(p));
    this.zSendAmmo(p, true);
    this.broadcastRoster();
  }

  /** Zombies: put a gun in the first slot with this much ammo (the pistol keeps its own); the knife when it's thrown. */
  private zSetPrimary(p: ServerPlayer, weapon: string, mag: number, reserve: number) {
    const keepMag = p.weapon.mags[1] ?? 0, keepRes = p.weapon.reserve[1] ?? -1;
    const ids: LoadoutIds = [weapon, p.loadoutIds[1]];
    this.applyLoadout(p, ids);
    p.weapon.mags[1] = keepMag;
    p.weapon.reserve[1] = keepRes;
    if (WEAPONS[weapon]?.kind === 'gun') {
      p.weapon.mags[0] = mag;
      p.weapon.reserve[0] = reserve;
    }
    p.client.send('loadout', ids);
    p.client.send('mods', this.modsOf(p));
    this.zSendAmmo(p, true);
    this.broadcastRoster();
  }

  /** Zombies: full spare ammo for a gun slot (a few magazines; pistols fewer). */
  private zFillAmmo(p: ServerPlayer, slot: number) {
    const d = p.loadout[slot];
    if (d?.kind !== 'gun') return;
    if (d.class === 'pistol') { p.weapon.reserve[slot] = -1; return; } // pistols: endless (owner)
    const mags = ZOMBIES_SPARE_MAGS.other + (this.playerCount() === 1 ? ZOMBIES_SOLO.extraMags : 0);
    p.weapon.reserve[slot] = d.magSize * mags;
  }

  /** Zombies: tell the player their ammo ('zammo' [reserve 1, reserve 2] (+ [mag 1, mag 2] after a swap)) and grenades ('znades'). */
  private zSendAmmo(p: ServerPlayer, withMags: boolean) {
    const r = [p.weapon.reserve[0] ?? -1, p.weapon.reserve[1] ?? -1];
    p.client.send('zammo', withMags ? [...r, p.weapon.mags[0] ?? 0, p.weapon.mags[1] ?? 0] : r);
    p.client.send('znades', [p.weapon.mags[3] ?? 0, p.weapon.mags[4] ?? 0, p.weapon.mags[5] ?? 0]);
  }

  /** Grenade picks in use: Zombies has its own (frag + molotov), whatever the loadout says. */
  private nadesOf(p: ServerPlayer): GrenadeIds {
    return this.zombies ? ZOMBIES_NADES.ids : p.nadeIds;
  }

  /**
   * Zombies: give a grenade, up to ZOMBIES_NADES.perType of each (owner, 2026-12-15: 2 frags + 2 molotovs). Slot by
   * type (frag / molotov). Returns false when they're full.
   */
  zGiveNade(p: ServerPlayer, type: 'frag' | 'molotov'): boolean {
    const m = p.weapon.mags;
    const slot = 3 + ZOMBIES_NADES.ids.indexOf(type);
    if ((m[slot] ?? 0) >= ZOMBIES_NADES.perType) return false;
    m[slot] = (m[slot] ?? 0) + 1;
    this.zSendAmmo(p, false);
    return true;
  }

  /** Bots on the other team within earshot of a gunshot. */
  private botsHear(shooter: ServerPlayer, eye: Vec3, def: WeaponDef | undefined) {
    if (!this.botSkill) return;
    const suppressed = !!shooter.weapon.suppressed[shooter.weapon.slot];
    const range = suppressed ? HEAR_SUPPRESSED : def?.kind === 'gun' && def.class === 'sniper' ? HEAR_SNIPER : HEAR_SHOT;
    for (const o of this.players.values()) {
      if (!o.bot || !o.alive || o.team === shooter.team) continue;
      const f = o.body.feet;
      const d = Math.hypot(f.x - eye.x, f.y - eye.y, f.z - eye.z);
      if (d < range) o.bot.onNoise(eye.x, eye.y - 1.6, eye.z, d, this.serverTick);
    }
  }

  onDispose() {
    activeCodes.delete(this.roomId);
    liveRooms.delete(this);
    if (this.moveTo) {
      // The vote moved us: reopen the same code on the new map with the same settings; clients are rejoining.
      const opts = { ...this.createOpts, map: this.moveTo.map, time: this.moveTo.time, weather: this.moveTo.weather, code: this.roomId, moved: true };
      setTimeout(() => void matchMaker.createRoom(ROOM_MATCH, opts).catch((e) => console.error(`[room ${opts.code}] reopen failed`, e)), 200);
    }
    if (liveRooms.size === 0 && Object.keys(tuneOverrides).length) {
      // Last room closed: tuning resets (owner decision: overrides don't outlive the session).
      tuneOverrides = {};
      applyTuning(tuneOverrides);
    }
    console.log(`[room ${this.roomId}] disposed`);
  }

  private freeId(): number {
    const used = new Set([...this.players.values()].map((p) => p.id));
    let id = 1;
    while (used.has(id)) id++;
    return id;
  }

  /** Spawn at the point furthest from living enemies; full health, fresh weapon, spawn protection. */
  private respawn(p: ServerPlayer, notify = true): SpawnMsg {
    // Maps with team yards: only this team's spawns. Maps without: any spawn.
    // (Zombies, after the Crossing: everyone comes back on the north side.)
    // (…in the side room off the tunnel by the bunker's north door: NORTH_RESPAWN, owner 2026-12-18.)
    const side = this.zombies?.crossed ? 1 : p.team;
    const own = this.zombies?.finaleSpawns ?? (this.zombies?.crossed ? NORTH_RESPAWN : this.map.spawns.filter((sp) => sp.team === undefined || sp.team === side));
    const pool = own.length ? own : this.map.spawns;
    let best = pool[0]!;
    let bestScore = -Infinity;
    for (const sp of pool) {
      let minD = Infinity;
      for (const o of this.players.values()) {
        if (o === p || !o.alive || o.team === p.team) continue;
        minD = Math.min(minD, Math.hypot(o.body.feet.x - sp.p[0], o.body.feet.z - sp.p[2]));
      }
      const score = minD + Math.random() * 3;
      if (score > bestScore) {
        bestScore = score;
        best = sp;
      }
    }
    p.body.teleport(...best.p);
    p.yaw = (best.yaw * Math.PI) / 180;
    p.hp = this.maxHp;
    p.alive = true;
    p.spawnTick = this.serverTick;
    p.firedSinceSpawn = false;
    if (p.pendingLoadout || p.pendingNades) {
      if (p.pendingLoadout) p.loadoutIds = p.pendingLoadout;
      if (p.pendingNades) p.nadeIds = p.pendingNades;
      p.pendingLoadout = null;
      p.pendingNades = null;
      if (notify) this.broadcastRoster();
    }
    if (this.zombies) {
      // Back with the start kit, but the Twins stay yours if you had them (owner, 2026-12-18).
      p.loadoutIds = [ZOMBIES_START_LOADOUT[0], this.zombies.crossed && p.loadoutIds[1] === 'twins' ? 'twins' : ZOMBIES_START_LOADOUT[1]];
      p.pendingLoadout = null;
      p.zDowned = false;
      // Tell them they're up (a new game after the line fell: otherwise their client stays crawling, prompts hidden).
      if (notify) p.client.send('zdown', [0, 0, 0]);
    }
    p.loadout = makeLoadout(p.loadoutIds, this.nadesOf(p));
    p.protectedUntil = this.serverTick + Math.round(COMBAT.spawnProtection * TICK_RATE);
    p.damageLog.clear();
    p.life.clear();
    // Keep the held slot (the client's Weapon.reset() does the same), so draw timers stay in sync.
    const slot = p.weapon.slot;
    p.weapon = createWeaponState(p.loadout, modsFrom([this.attFor(p, 0), this.attFor(p, 1)]));
    p.weapon.slot = slot;
    p.weapon.accuracy = p.loadout[slot]?.kind === 'gun' ? (p.loadout[slot] as { accuracy: { init: number } }).accuracy.init : 0;
    const msg: SpawnMsg = {
      x: best.p[0], y: best.p[1], z: best.p[2], yaw: p.yaw, protectedFor: COMBAT.spawnProtection,
      loadout: [p.loadoutIds[0], p.loadoutIds[1]], maxHp: this.maxHp, mods: this.modsOf(p), nades: copyNades(this.nadesOf(p)),
    };
    if (this.zombies) {
      this.zFillAmmo(p, 0);
      this.zFillAmmo(p, 1);
      // Grenades: the mode's own start (one molotov), not the loadout's picks (owner, round 7). Back from the dead: no
      // more than they died with (owner, 2026-12-19: dying mustn't be a way to get a molotov).
      const had = p.zNadesAtDeath;
      ZOMBIES_NADES.start.forEach((n, k) => (p.weapon.mags[3 + k] = had ? Math.min(n, had[k] ?? 0) : n));
      p.zNadesAtDeath = null;
    }
    if (notify) p.client.send('spawn', msg);
    if (this.zombies) this.zSendAmmo(p, false);
    return msg;
  }

  /** A player's attachments for loadout slot 0/1, keeping only what fits the gun in that slot. */
  private attFor(p: ServerPlayer, slot: 0 | 1): AttachmentSet {
    const d = p.loadout[slot];
    if (d?.kind !== 'gun') return {};
    // Zombies: the game's own set-up (flashlight etc.), not the player's loadout (owner).
    return sanitizeAttachments(d.slots, this.zombies ? zombieKit(d.slots) : p.att[slot]);
  }

  /** The attachments currently applied to a player's weapons (sent to them). */
  private modsOf(p: ServerPlayer): WeaponMods {
    return { suppressed: [...p.weapon.suppressed], grip: [...p.weapon.grip], optic: [...p.weapon.optic], rail: [...p.weapon.rail] };
  }

  /** Loadout / barrel changes apply at once only right after spawning, before the first shot. */
  private canSwapNow(p: ServerPlayer): boolean {
    return p.alive && !p.firedSinceSpawn && this.serverTick - p.spawnTick <= LOADOUT_GRACE_TICKS;
  }

  /** Swap weapons right now (fresh weapon state, same slot) — client does the same when it gets 'loadout'. */
  private applyLoadout(p: ServerPlayer, ids: LoadoutIds) {
    p.loadoutIds = [ids[0], ids[1]];
    p.loadout = makeLoadout(p.loadoutIds, this.nadesOf(p));
    p.pendingLoadout = null;
    const slot = p.weapon.slot;
    const keepNades = this.zombies ? p.weapon.mags.slice(3) : null; // Zombies: grenades aren't refilled by a gun swap
    p.weapon = createWeaponState(p.loadout, modsFrom([this.attFor(p, 0), this.attFor(p, 1)]));
    keepNades?.forEach((n, k) => (p.weapon.mags[3 + k] = n));
    p.weapon.slot = slot;
    const d = p.loadout[slot];
    p.weapon.accuracy = d?.kind === 'gun' ? d.accuracy.init : 0;
  }

  // ------------------------------------------------------------------ simulation

  private scheduleStrike(fromTick: number) {
    const [lo, hi] = this.map.storm?.every ?? [20, 40];
    this.nextStrikeTick = fromTick + Math.round((lo + Math.random() * (hi - lo)) * TICK_RATE);
  }

  private update() {
    const t0 = this.botSkill && DEV_TUNING ? performance.now() : 0;
    this.serverTick++;
    const tick = this.serverTick;

    if (tick >= this.phaseEndsTick && !this.moveTo) {
      if (this.phase === 'playing') this.endMatch();
      else this.finishVote();
    }
    if (tick % (5 * TICK_RATE) === 0) this.sendMatch(); // keep clocks in sync
    if (tick % (2 * TICK_RATE) === 0) this.sendPings();
    if (tick >= this.nextStrikeTick) {
      // Lightning: decided here so every player sees the same flash at the same moment
      const strike: StrikeMsg = [Math.round(Math.random() * 360), Math.round(Math.random() * 100) / 100, Math.floor(Math.random() * 1e6)];
      this.broadcast('strike', strike);
      this.scheduleStrike(tick);
    }

    this.pathBudget = PATHS_PER_TICK;
    for (const p of this.players.values()) {
      if (p.bot) {
        const cmd = p.bot.update(this.botHost!);
        if (this.botsFrozen) {
          // /freeze: standing still, holding fire (the brain keeps thinking, so it carries on when unfrozen).
          cmd.move.forward = cmd.move.right = 0;
          cmd.move.jump = cmd.move.sprint = false;
          cmd.jumpPressed = false;
          cmd.weapon.fire = cmd.weapon.alt = false;
        }
        this.processInput(p, cmd);
      }
      const n = Math.min(MAX_INPUTS_PER_TICK, p.queue.length);
      for (let i = 0; i < n; i++) this.processInput(p, decodeInput(p.queue.shift()!));

      if (p.alive) {
        // Regen (COD-style, forgiving).
        if (p.hp < this.maxHp && tick - p.lastDamageTick > COMBAT.regenDelay * TICK_RATE) {
          p.hp = Math.min(this.maxHp, p.hp + COMBAT.regenRate * TICK_DT);
        }
        if (p.body.feet.y < -25) this.kill(p, null, 'fall', false);
      } else if (tick >= p.respawnTick && this.phase === 'playing') {
        if (p.bot && Math.random() < 0.25) {
          // Bots sometimes try a different kit, like a player would.
          const kit = pickBotLoadout();
          p.pendingLoadout = kit.loadout;
          p.pendingNades = kit.nades;
        }
        this.respawn(p);
      }
    }
    this.world.step();
    this.nades.step(TICK_DT, (g) => this.explode(g, false));
    this.areas.step(TICK_DT, (a, dmg) => this.burn(a, dmg));
    if (this.zombies && this.phase === 'playing') {
      this.zombies.tick(TICK_DT);
      if (tick % 3 === 0) {
        // Per player: near zombies every time, further ones less often (bandwidth, owner).
        const n = ++this.zsnapN;
        for (const p of this.players.values()) {
          if (p.bot) continue;
          // Dead or watching: the zombies around whoever they're watching.
          const w = p.alive ? null : this.playerById(p.watching);
          const f = w?.alive ? w.body.feet : p.body.feet;
          p.client.send('zsnap', this.zombies.snapshotFor(n, f.x, f.z));
        }
      }
    }

    // Record poses for lag compensation.
    for (const p of this.players.values()) {
      const f = p.body.feet;
      p.history.push({ tick, x: f.x, y: f.y, z: f.z, crouched: p.body.move.crouched, alive: p.alive });
      if (p.history.length > HISTORY) p.history.shift();
    }

    if (tick % SNAPSHOT_EVERY_TICKS === 0) this.sendSnapshots();
    this.sendWatchers();
    if (t0) this.logTickCost(performance.now() - t0);
  }

  private processInput(p: ServerPlayer, cmd: DecodedInput) {
    p.lastSeq = cmd.seq;
    p.yaw = cmd.move.yaw;
    p.pitch = cmd.pitch;
    p.railOn = cmd.light;
    p.zUse = cmd.use;
    if (cmd.use) p.zUseTap = true;
    if (!p.alive) return; // dead: inputs are acknowledged but ignored
    if (this.phase === 'results') {
      // Frozen: the same neutral input the client sends, so prediction stays exact.
      cmd.move.forward = cmd.move.right = 0;
      cmd.move.jump = cmd.move.crouch = cmd.move.sprint = cmd.move.ads = false;
      cmd.jumpPressed = false;
      cmd.weapon = { ...FROZEN_WEAPON, slot: p.weapon.slot };
    }

    p.ads = cmd.move.ads;
    cmd.move.speedMul = speedMulOf(p.loadout[p.weapon.slot], p.weapon.ads); // CS: speed from the held weapon (client does the same)
    if (p.zDowned) {
      applyDowned(cmd.move, cmd.weapon); // crawling, pistol only (the client does the same)
      cmd.jumpPressed = false;
    }
    if (this.zombies && inDeepMud(p.body.feet.x, p.body.feet.y)) applyMud(cmd.move); // slow going (client does the same)
    // On a machine gun (owner, 2026-12-16): stood behind it, your own gun quiet; the trigger works the machine gun.
    const onMg = this.zombies ? this.zombies.mgOf(p.id) : -1;
    const mgTrigger = onMg >= 0 && cmd.weapon.fire;
    if (onMg >= 0) {
      applyMounted(cmd.move, cmd.weapon); // (the client does the same)
      cmd.jumpPressed = false;
    }
    p.body.tick(cmd.move, cmd.jumpPressed, TICK_DT);

    const m = p.body.move;
    const res = tickWeapon(
      p.loadout,
      p.weapon,
      cmd.weapon,
      // Flying counts as standing for accuracy; /ammo and /nades (the client passes the same).
      { speed: Math.hypot(m.vel.x, m.vel.z), grounded: m.grounded || m.flying, crouched: m.crouched, sprinting: m.sprinting, infAmmo: p.cheat.ammo, infNades: p.cheat.nades },
      TICK_DT,
      (k) => shotRng(p.id, cmd.seq, k),
    );
    if (res.thrown) this.throwGrenade(p, res.thrown.def, res.thrown.cooked, res.thrown.inHand);
    if (res.shots.length || res.swing || res.thrown) {
      p.protectedUntil = 0; // firing cancels spawn protection
      p.firedSinceSpawn = true;
    }

    const f = p.body.feet;
    const eye = eyeOf(f.x, f.y, f.z, m.crouched);
    if (onMg >= 0 && this.zombies) {
      const n = this.zombies.mgInput(p, mgTrigger, TICK_DT);
      if (n) {
        p.protectedUntil = 0;
        p.firedSinceSpawn = true;
        const [yaw, pitch] = this.zombies.mgAim(onMg);
        for (let k = 0; k < n; k++) this.fireMg(p, onMg, eye, aimDir(yaw, pitch, (Math.random() * 2 - 1) * MG.spread, (Math.random() * 2 - 1) * MG.spread));
      }
    }
    const def = p.loadout[p.weapon.slot]!;
    if (def.kind === 'gun') {
      for (const shot of res.shots) {
        // CS: bullets go where view + punch points, plus spread.
        const dir = aimDir(cmd.move.yaw + shot.aimYaw, cmd.pitch + shot.aimPitch, shot.spreadX, shot.spreadY);
        const gun = effectiveGun(def, !!p.weapon.suppressed[p.weapon.slot]); // suppressor changes damage/falloff
        this.fireHitscan(p, eye, dir, def.range, cmd.renderTick, (zone, dist) => bulletDamage(gun, dist, zone), def.id, true);
      }
    } else if (res.swing && def.kind === 'melee') {
      p.swingTick = this.serverTick;
      p.swingStab = res.swing === 'stab';
      const spec = res.swing === 'stab' ? def.stab : def.slash;
      const dir = aimDir(cmd.move.yaw, cmd.pitch);
      // Reach is to the body surface: the hit volume (pad) gives sideways forgiveness, not extra reach.
      this.fireHitscan(p, eye, dir, spec.range - def.hitPad, cmd.renderTick, (zone) => meleeDamage(spec.damage, zone, def.armorRatio), def.id, false, res.swing === 'stab' ? def.backstabMul : 1, def.hitPad);
    }
  }

  /**
   * A round from a machine gun (owner, 2026-12-16): from the gunner's eye along the gun's aim, through up to MG.pierce
   * of the dead. Everyone else hears and sees it come from the gun ('zmgs' [gun, end x, y, z, normal x, y, z]); the
   * gunner's client draws its own.
   */
  private fireMg(p: ServerPlayer, gun: number, eye: Vec3, dir: Vec3) {
    const z = this.zombies;
    if (!z) return;
    const ray = new RAPIER.Ray(eye, dir);
    const mapHit = this.world.castRayAndGetNormal(ray, MG.range, true, undefined, PLAYER_MOVE_FILTER, undefined, undefined, this.wirePass);
    const mapT = mapHit ? mapHit.timeOfImpact : MG.range;
    const hits = z.rayHitAll(eye, dir, mapT, MG.pierce);
    const endT = hits.length ? hits[hits.length - 1]!.t : mapT;
    const n = !hits.length && mapHit ? mapHit.normal : { x: 0, y: 0, z: 0 };
    this.broadcast('zmgs', [gun, round(eye.x + dir.x * endT), round(eye.y + dir.y * endT), round(eye.z + dir.z * endT), round(n.x), round(n.y), round(n.z)], { except: p.client });
    let fall = 1, anyKill = false;
    for (const h of hits) {
      const dmg = MG.damage * (h.head ? z.headMul(h.i, MG.headMul) : 1) * fall;
      fall *= MG.falloff;
      const at = { x: eye.x + dir.x * h.t, y: eye.y + dir.y * h.t, z: eye.z + dir.z * h.t };
      const killed = z.damage(h.i, dmg, h.head, p.yaw, at, { id: p.id, knife: false, mg: true });
      const hitMsg: HitMsg = [0, Math.round(dmg), h.head ? 1 : 0, killed ? 1 : 0];
      p.client.send('hit', hitMsg);
      this.toWatchers(p, 'spechit', hitMsg);
      if (killed) {
        p.kills++;
        if (h.head) p.headshots++;
        anyKill = true;
      }
    }
    if (anyKill) this.broadcastRoster();
  }

  /**
   * A grenade left a player's hand on this input tick (same tick as their client): from the eye along the aim, plus
   * part of their velocity. Overcooked = it goes off in their hand right now.
   */
  private throwGrenade(p: ServerPlayer, def: GrenadeDef, cooked: number, inHand: boolean) {
    const f = p.body.feet;
    const m = p.body.move;
    throwStart(def, eyeOf(f.x, f.y, f.z, m.crouched), p.yaw, p.pitch, m.vel, this.nadeStart);
    const g = this.nades.spawn(def, p.id, p.team, this.nadeStart, cooked);
    if (inHand) {
      g.done = true;
      this.nades.remove(g.id);
      this.explode(g, true);
    }
  }

  /** A fire patch's damage tick: its thrower and enemies standing in it. */
  private burn(a: GrenadeArea, dmg: number) {
    const owner = this.playerById(a.owner);
    if (!owner || this.phase !== 'playing') return;
    // Zombies: a flat burn everywhere in the fire, deadly to the small ones (owner, round 7; ZOMBIES_NADES.fireDps).
    this.zombies?.burnArea(a, ZOMBIES_NADES.fireDps * FIRE_TICK, owner.yaw, owner.id);
    for (const o of this.players.values()) {
      if (!o.alive || (o !== owner && o.team === a.team)) continue;
      const f = o.body.feet;
      if (this.areas.burns(a, f.x, f.y, f.z)) this.damage(o, owner, dmg, false, 'molotov');
    }
  }

  private playerById(id: number): ServerPlayer | undefined {
    for (const p of this.players.values()) if (p.id === id) return p;
    return undefined;
  }

  /**
   * A grenade went off (server-decided): tell everyone, then apply its effect. Frag: damage falls linearly from the
   * centre to 0 at its radius, to the best visible point of each body (chest / head / feet, map rays); hurts its thrower
   * and enemies, never teammates.
   */
  private explode(g: LiveGrenade, inHand: boolean) {
    const boom: BoomMsg = [g.id, g.typeIdx, g.owner, round(g.x), round(g.y), round(g.z), inHand ? 1 : 0];
    this.broadcast('boom', boom);
    const owner = this.playerById(g.owner);
    const area = GRENADES[g.typeIdx]?.area;
    if (area) {
      this.areas.add(GRENADES[g.typeIdx]!, g.owner, g.team, g.x, g.y, g.z);
      return;
    }
    if (g.type === 'flash') {
      // Blinds its thrower and enemies who can see it (not through walls or smoke), by how directly they look at it.
      if (this.phase !== 'playing') return;
      for (const o of this.players.values()) {
        if (!o.alive || (o.id !== g.owner && o.team === g.team)) continue;
        const f = o.body.feet;
        const eye = eyeOf(f.x, f.y, f.z, o.body.move.crouched);
        const secs = flashBlind(this.world, this.areas.list, g.x, g.y + 0.1, g.z, eye.x, eye.y, eye.z, o.yaw, o.pitch);
        if (secs > 0) {
          o.blindUntil = Math.max(o.blindUntil, this.serverTick + Math.round(secs * TICK_RATE));
          const msg: FlashMsg = [Math.round(secs * 100) / 100, round(g.x), round(g.y), round(g.z)];
          o.client.send('flash', msg);
        }
      }
      return;
    }
    if (g.type !== 'frag' || !owner || this.phase !== 'playing') return;
    const def = GRENADES[g.typeIdx]!;
    this.zombies?.blast(g.x, g.y, g.z, ZOMBIES_NADES.fragRadius, 450, owner.yaw, owner.id); // far wider on zombies (owner, round 7)
    for (const o of this.players.values()) {
      if (!o.alive || (o !== owner && o.team === g.team)) continue;
      const f = o.body.feet;
      // Share of the room's health (1 = a kill inside the kill radius, whatever the health setting).
      const share = blastShare(this.world, def, g.x, g.y, g.z, f.x, f.y, f.z, o.body.move.crouched);
      if (share > 0) this.damage(o, owner, share >= 1 ? Math.max(this.maxHp, o.hp) : share * this.maxHp, false, 'frag');
    }
  }

  /** Pose of a player at a (fractional) past tick, from the history buffer. */
  private poseAt(p: ServerPlayer, t: number): HistoryEntry | null {
    const h = p.history;
    if (h.length === 0) return null;
    if (t >= h[h.length - 1]!.tick) return h[h.length - 1]!;
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1]!, b = h[i]!;
      if (a.tick <= t && t <= b.tick) {
        const k = (t - a.tick) / Math.max(1, b.tick - a.tick);
        return { tick: t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, crouched: k < 0.5 ? a.crouched : b.crouched, alive: a.alive && b.alive };
      }
    }
    return h[0]!;
  }

  /**
   * Lag-compensated ray: map first (Rapier, map colliders only), then other players' hitboxes
   * rewound to what the shooter saw (renderTick, capped). Teammates are skipped (no friendly fire).
   */
  private fireHitscan(
    shooter: ServerPlayer,
    eye: Vec3,
    dir: Vec3,
    range: number,
    renderTick: number,
    damageFor: (zone: HitZone, distance: number) => number,
    weapon: string,
    visual: boolean,
    backstabMul = 1,
    meleePad = 0.15,
  ) {
    const ray = new RAPIER.Ray(eye, dir);
    const mapHit = this.world.castRayAndGetNormal(ray, range, true, undefined, PLAYER_MOVE_FILTER, undefined, undefined, this.wirePass);
    const mapT = mapHit ? mapHit.timeOfImpact : range;
    const t = Math.max(this.serverTick - COMBAT.maxRewindTicks, Math.min(this.serverTick, renderTick || this.serverTick));

    let best: { victim: ServerPlayer; t: number; head: boolean; zone: HitZone } | null = null;
    for (const o of this.players.values()) {
      if (o === shooter || !o.alive || o.team === shooter.team) continue;
      const pose = this.poseAt(o, t);
      if (!pose || !pose.alive) continue;
      const hit = rayHitPlayer(eye, dir, mapT, pose, visual ? 0 : meleePad);
      if (hit && (!best || hit.t < best.t)) best = { victim: o, t: hit.t, head: hit.head, zone: hit.zone };
    }

    // Zombies (test mode): no rewind yet (they are server-side, there is no lag to compensate for their own moves).
    const zh = this.zombies ? this.zombies.rayHit(eye, dir, best ? best.t : mapT, visual ? 0 : meleePad) : null;
    if (zh) best = null;
    // Shotgun pellets go on through the crowd (owner): every zombie along the pellet's path, up to a few.
    const gunDef = WEAPONS[weapon];
    const gunClass = gunDef?.kind === 'gun' ? gunDef.class : '';
    const pierced = zh && this.zombies && gunClass === 'shotgun' ? this.zombies.rayHitAll(eye, dir, best ? best.t : mapT, SHOTGUN_PIERCE.pierce) : null;
    const endT = pierced?.length ? pierced[pierced.length - 1]!.t : zh ? zh.t : best ? best.t : mapT;
    if (visual) {
      shooter.lastShotTick = this.serverTick;
      this.botsHear(shooter, eye, WEAPONS[weapon]);
      const n = !best && !zh && mapHit ? mapHit.normal : { x: 0, y: 0, z: 0 };
      this.broadcast(
        'shot',
        [shooter.id, eye.x, eye.y, eye.z, eye.x + dir.x * endT, eye.y + dir.y * endT, eye.z + dir.z * endT, best || zh ? 0 : n.x, best || zh ? 0 : n.y, best || zh ? 0 : n.z],
        { except: shooter.client },
      );
    }
    if (zh && this.zombies) {
      // Headshots ×4 on zombies (owner, after Z1: small ones die to one pistol headshot, body shots take a few);
      // by gun class (owner, round 5: SMGs softer, shotguns harder and through the crowd).
      const mul = ZOMBIE_GUN_MUL_BY_ID[weapon] ?? ZOMBIE_GUN_MUL[gunClass] ?? 1;
      const hits = pierced?.length ? pierced : [zh];
      let fall = 1, anyKill = false;
      for (const h of hits) {
        const dmg = damageFor('chest', h.t) * (h.head ? this.zombies.headMul(h.i, ZOMBIE_HEADSHOT_BY_CLASS[gunClass] ?? ZOMBIE_HEADSHOT) : 1) * backstabMul * mul * fall;
        fall *= SHOTGUN_PIERCE.falloff;
        const at = { x: eye.x + dir.x * h.t, y: eye.y + dir.y * h.t, z: eye.z + dir.z * h.t };
        const killed = this.zombies.damage(h.i, dmg, h.head, shooter.yaw, at, { id: shooter.id, knife: !visual });
        const hitMsg: HitMsg = [0, Math.round(dmg), h.head ? 1 : 0, killed ? 1 : 0];
        shooter.client.send('hit', hitMsg);
        this.toWatchers(shooter, 'spechit', hitMsg);
        if (killed) {
          shooter.kills++;
          if (h.head) shooter.headshots++;
          anyKill = true;
        }
      }
      if (anyKill) this.broadcastRoster();
      return;
    }
    if (!best) return;

    const v = best.victim;
    let dmg = damageFor(best.zone, best.t);
    if (backstabMul !== 1) {
      // CS backstab: attacker and victim face the same way (dot > 0.8) → damage × 3.
      const vx = -Math.sin(v.yaw), vz = -Math.cos(v.yaw);
      const ax = -Math.sin(shooter.yaw), az = -Math.cos(shooter.yaw);
      if (vx * ax + vz * az > 0.8) dmg *= backstabMul;
    }
    // How it happened (kill feed): through smoke, no-scope (a sniper fired without aiming).
    let mods = 0;
    if (smokeBlocks(this.areas.list, eye.x, eye.y, eye.z, eye.x + dir.x * best.t, eye.y + dir.y * best.t, eye.z + dir.z * best.t)) mods |= KILL_MOD.smoke;
    const wdef = WEAPONS[weapon];
    if (wdef?.kind === 'gun' && wdef.class === 'sniper' && !shooter.ads) mods |= KILL_MOD.noscope;
    this.damage(v, shooter, dmg, best.head, weapon, mods);
  }

  private damage(v: ServerPlayer, attacker: ServerPlayer, amount: number, head: boolean, weapon: string, mods = 0) {
    // Zombies (found 2026-12-16): the only player damage left is your own frag or fire, and it must follow the mode's
    // rules like any other hurt: it puts you down, and never finishes you while you're down (it used to kill outright,
    // and downed players lying in their own fire vanished).
    if (this.zombies) {
      const f = attacker.body.feet;
      this.zombieHurt(v, amount, f.x, f.z);
      return;
    }
    if (!v.alive || this.serverTick < v.protectedUntil || this.phase !== 'playing') return;
    if (v.cheat.god) return; // /god
    const dealt = Math.min(v.hp, amount);
    v.hp -= amount;
    v.lastDamageTick = this.serverTick;
    v.bot?.onDamaged(attacker, this.serverTick);
    const log = v.damageLog.get(attacker.id);
    v.damageLog.set(attacker.id, { amount: (log && this.serverTick - log.tick < COMBAT.assistWindow * TICK_RATE ? log.amount : 0) + dealt, tick: this.serverTick });
    const killed = v.hp <= 0;
    if (attacker !== v) {
      // Killcam summary: what each side did to the other this life.
      const lv = lifeOf(v, attacker.id);
      lv.taken += dealt;
      lv.takenHits++;
      if (head) lv.takenHeads++;
      const la = lifeOf(attacker, v.id);
      la.given += dealt;
      la.givenHits++;
    }
    const af = attacker.body.feet;
    const dmgMsg: DamageMsg = [attacker.id, Math.round(dealt), round(af.x), round(af.z), Math.max(0, Math.round(v.hp))];
    v.client.send('dmg', dmgMsg);
    this.toWatchers(v, 'specdmg', dmgMsg);
    const hitMsg: HitMsg = [v.id, Math.round(dealt), head ? 1 : 0, killed ? 1 : 0];
    if (attacker !== v) {
      attacker.client.send('hit', hitMsg); // own grenade: no hitmarker on yourself
      this.toWatchers(attacker, 'spechit', hitMsg);
    }
    if (killed) this.kill(v, attacker, weapon, head, mods);
  }

  private kill(v: ServerPlayer, killer: ServerPlayer | null, weapon: string, head: boolean, mods = 0) {
    // Zombies: what grenades they died with (the respawn gives no more: owner, 2026-12-19).
    if (this.zombies) v.zNadesAtDeath = ZOMBIES_NADES.ids.map((_, k) => v.weapon.mags[3 + k] ?? 0);
    // Died with a cooking grenade's pin out: it drops at their feet and goes off when its fuse ends.
    const held = v.loadout[v.weapon.slot];
    if (held?.kind === 'grenade' && held.cook && v.weapon.cook >= 0) {
      const f = v.body.feet;
      Object.assign(this.nadeStart, { x: f.x, y: f.y + 0.9, z: f.z, vx: 0, vy: 0, vz: 0 });
      this.nades.spawn(held, v.id, v.team, this.nadeStart, v.weapon.cook);
      v.weapon.cook = -1;
    }
    v.alive = false;
    v.hp = 0;
    v.deaths++;
    v.respawnTick = this.zombies ? Number.MAX_SAFE_INTEGER : this.serverTick + Math.round(COMBAT.respawnTime * TICK_RATE);
    v.zDowned = false;
    // Streaks (docs/design/HUD.md): the victim's ends; the killer's grows, and quick kills chain into multi-kills.
    const ended = v.streak;
    v.streak = v.multi = 0;
    let first = false;
    if (killer && killer !== v) {
      killer.kills++;
      if (head) killer.headshots++;
      this.scores[killer.team as 0 | 1]++;
      killer.streak++;
      killer.multi = this.serverTick - killer.lastKillTick <= COMBAT.multiKillWindow * TICK_RATE ? killer.multi + 1 : 1;
      killer.lastKillTick = this.serverTick;
      if (killer.blindUntil > this.serverTick) mods |= KILL_MOD.blind;
      first = !this.firstBlood;
      this.firstBlood = true;
    }
    const credited = !!killer && killer !== v;
    // Assist: someone else who dealt ≥ assistDamage within the window.
    let assist = 0;
    for (const [id, e] of v.damageLog) {
      if (killer && id === killer.id) continue;
      if (e.amount >= COMBAT.assistDamage && this.serverTick - e.tick <= COMBAT.assistWindow * TICK_RATE) {
        const a = [...this.players.values()].find((o) => o.id === id);
        if (a) {
          a.assists++;
          assist = a.id;
          break;
        }
      }
    }
    v.damageLog.clear();
    const f = v.body.feet;
    if (killer && killer !== v) {
      const l = v.life.get(killer.id);
      const kf = killer.body.feet;
      const cam: KillcamMsg = [
        killer.id,
        Math.round(l?.taken ?? 0), l?.takenHits ?? 0, l?.takenHeads ?? 0,
        Math.round(l?.given ?? 0), l?.givenHits ?? 0,
        Math.max(0, Math.round(killer.hp)),
        Math.round(Math.hypot(kf.x - f.x, kf.y - f.y, kf.z - f.z)),
      ];
      v.client.send('killcam', cam);
    }
    v.life.clear();
    const msg: DeathMsg = {
      killer: killer?.id ?? 0,
      victim: v.id,
      weapon,
      head,
      assist,
      mods,
      streak: credited ? killer.streak : 0,
      multi: credited ? killer.multi : 0,
      ended,
      first,
      x: round(f.x),
      y: round(f.y),
      z: round(f.z),
    };
    this.broadcast('death', msg);
    this.broadcastRoster();
    if (killer && killer !== v) {
      if (this.scores[killer.team as 0 | 1] >= this.killLimit) this.endMatch();
      else this.sendMatch();
    }
  }

  // ------------------------------------------------------------------ match flow

  /** Time or kill limit reached: freeze everyone, pick the winner and awards, show results. */
  private endMatch() {
    if (this.phase !== 'playing') return;
    this.phase = 'results';
    this.votes.clear();
    this.sendVotes();
    this.phaseEndsTick = this.serverTick + MATCH.resultsTime * TICK_RATE;
    const [o, t] = this.scores;
    this.winner = o === t ? -1 : o > t ? 0 : 1;
    const all = [...this.players.values()].filter((p) => !p.spec);
    const best = (score: (p: ServerPlayer) => number) => {
      let top: ServerPlayer | null = null;
      for (const p of all) if (score(p) > 0 && (!top || score(p) > score(top))) top = p;
      return top;
    };
    const kd = (p: ServerPlayer) => (p.kills ? p.kills / Math.max(1, p.deaths) : 0);
    const frag = best((p) => p.kills);
    const kdp = best(kd);
    const hs = best((p) => p.headshots);
    this.awards = this.cheatsOn ? null : {
      topFragger: frag?.id ?? 0,
      topKills: frag?.kills ?? 0,
      bestKd: kdp?.id ?? 0,
      kd: kdp ? Math.round(kd(kdp) * 100) / 100 : 0,
      headhunter: hs?.id ?? 0,
      headshots: hs?.headshots ?? 0,
    };
    this.sendMatch();
    console.log(`[room ${this.roomId}] match over: Orange ${o} - ${t} Teal`);
  }

  /**
   * Zombies is over (extracted or overrun; owner, 2026-12-18): the same results phase as TDM, with the Zombies stats
   * (MatchMsg.zres): the results tablet over the menu's view of the map, the map vote, then a new game.
   */
  private endZombies(res: ZResults) {
    if (this.phase !== 'playing') return;
    this.phase = 'results';
    this.votes.clear();
    this.sendVotes();
    this.phaseEndsTick = this.serverTick + MATCH.resultsTime * TICK_RATE;
    this.winner = res.extracted ? 0 : 1; // (the squad is team 0: won or not)
    this.awards = null;
    this.zres = res;
    this.sendMatch();
    console.log(`[room ${this.roomId}] zombies over: ${res.extracted ? 'extracted' : 'overrun'} at wave ${res.wave}, ${res.kills} killed, ${res.secs} s`);
  }
  /** The last Zombies game's results (sent with the results phase). */
  private zres: ZResults | null = null;

  /** The vote tally to everyone: variant id → voter ids. */
  private sendVotes(client?: Client) {
    const tally: VotesMsg = {};
    for (const [sid, id] of this.votes) {
      const p = this.players.get(sid);
      if (p) (tally[id] ??= []).push(p.id);
    }
    if (client) client.send('votes', tally);
    else this.broadcast('votes', tally);
  }

  /**
   * Results over: the most-voted map wins (ties and no votes keep this one). Same map → next match here; another
   * map → everyone is told to move, this room closes, and onDispose reopens the code on the new map.
   */
  private finishVote() {
    const here = mapVariantId(this.mapId, this.time, this.weather);
    const count = new Map<string, number>();
    for (const [sid, id] of this.votes) if (this.players.has(sid)) count.set(id, (count.get(id) ?? 0) + 1);
    let best = here, bestN = count.get(here) ?? 0;
    for (const [id, n] of count) if (n > bestN) (best = id), (bestN = n);
    this.votes.clear();
    const humans = [...this.players.values()].filter((p) => !p.bot);
    if (best === here || !humans.length) return this.startMatch();
    const v = VARIANTS.find((x) => x.id === best)!;
    this.moveTo = { code: this.roomId, map: v.map, time: v.time, weather: v.weather, name: v.name };
    this.lock();
    console.log(`[room ${this.roomId}] vote: moving to ${best}`);
    for (const p of humans) {
      // Each player rejoins with their own team and host flag.
      p.client.send('migrate', { ...this.moveTo, team: p.team, wasHost: p.id === this.hostId, spec: p.spec });
    }
    this.clock.setTimeout(() => void this.disconnect(), 600);
  }

  /** New match: reset scores and stats, respawn everyone. */
  private startMatch() {
    this.zombies?.reset();
    for (const p of this.players.values()) p.zNadesAtDeath = null; // (a new game: everyone gets the full start)
    this.zres = null;
    this.nades.clear();
    this.areas.clear();
    this.phase = 'playing';
    this.phaseEndsTick = this.serverTick + this.matchSeconds * TICK_RATE;
    this.scores = [0, 0];
    this.firstBlood = false;
    this.winner = -1;
    this.awards = null;
    for (const p of this.players.values()) {
      p.kills = p.deaths = p.assists = p.headshots = 0;
      p.streak = p.multi = 0;
      p.blindUntil = 0;
      if (!p.spec) this.respawn(p);
    }
    this.broadcastRoster();
    this.sendMatch();
  }

  /**
   * Zombies: back to the last checkpoint (the host after the line fell, or /checkpoint): the game as it was there,
   * everyone respawned (the north's side room), then their guns, ammo and grenades as they were.
   */
  private resumeZombies() {
    const z = this.zombies;
    if (!z) return;
    const retry = this.phase === 'results';
    if (!z.restoreCheckpoint(retry)) return;
    this.zres = null;
    this.nades.clear();
    this.areas.clear();
    this.votes.clear();
    this.phase = 'playing';
    this.phaseEndsTick = this.serverTick + this.matchSeconds * TICK_RATE;
    this.winner = -1;
    this.awards = null;
    for (const p of this.players.values()) {
      p.zNadesAtDeath = null;
      p.blindUntil = 0;
      if (!p.spec) this.respawn(p);
    }
    z.restoreKits();
    this.broadcastRoster();
    this.sendMatch();
  }

  /**
   * Switch to the other team and respawn there. Always allowed, even if it makes the teams uneven (owner 2026-12-15:
   * friends pick their own sides). With bots, a bot still changes sides to even the numbers out.
   */
  private switchTeam(p: ServerPlayer) {
    if (this.zombies || p.spec) return; // one squad against the dead; watchers are on no team
    const to = 1 - p.team;
    p.team = to;
    if (this.phase === 'playing') this.respawn(p);
    this.rebalanceBots();
    this.broadcastRoster();
    console.log(`[room ${this.roomId}] ${p.name} switched to ${TEAMS[to]!.name}`);
  }

  private sendMatch(to?: Client) {
    const msg: MatchMsg = {
      phase: this.phase,
      scores: [this.scores[0], this.scores[1]],
      remaining: Math.max(0, (this.phaseEndsTick - this.serverTick) / TICK_RATE),
      timeLimit: this.timeLimit,
      killLimit: this.killLimit,
      maxHp: this.maxHp,
      hostId: this.hostId,
    };
    if (this.cheatsOn) msg.cheats = true;
    if (this.cheatsHostOnly) msg.cheatsHost = true;
    if (!this.allowWatch) msg.noWatch = true;
    if (this.phase === 'results') {
      msg.winner = this.winner;
      if (this.awards) msg.awards = this.awards;
      if (this.zres) msg.zres = this.zres;
    }
    if (to) to.send('match', msg);
    else this.broadcast('match', msg);
  }

  // ------------------------------------------------------------------ networking

  private sendSnapshots() {
    const list: SnapPlayer[] = [];
    for (const p of this.players.values()) {
      if (p.spec) continue; // watchers have no body anyone sees
      const m = p.body.move;
      const flags =
        (m.crouched ? PF.CROUCHED : 0) |
        (m.grounded ? PF.GROUNDED : 0) |
        (m.slideTime > 0 ? PF.SLIDING : 0) |
        (m.sprinting ? PF.SPRINTING : 0) |
        (p.ads ? PF.ADS : 0) |
        (!p.alive ? PF.DEAD : 0) |
        (this.serverTick < p.protectedUntil ? PF.PROTECTED : 0) |
        slotFlags(p.weapon.slot) |
        (p.weapon.cook >= 0 ? PF.COOKING : 0) |
        (p.weapon.suppressed[p.weapon.slot] ? PF.SUPPRESSED : 0) |
        // (A pair on the Twins can be both: light and laser.)
        (p.railOn && railHas(p.weapon.rail[p.weapon.slot], 'laser') ? PF.LASER : 0) |
        (p.railOn && railHas(p.weapon.rail[p.weapon.slot], 'light') ? PF.LIGHT : 0) |
        (p.weapon.reloading > 0 ? PF.RELOADING : 0) |
        (this.serverTick - p.swingTick < SWING_FLAG_TICKS ? PF.SWING | (p.swingStab ? PF.STAB : 0) : 0);
      const f = p.body.feet;
      list.push([p.id, round(f.x), round(f.y), round(f.z), round(p.yaw, 1e4), round(p.pitch, 1e4), flags, round(Math.hypot(m.vel.x, m.vel.z), 100)]);
    }
    const snap: SnapshotMsg = [this.serverTick, list];
    if (this.nades.list.length) {
      const ns: SnapGrenade[] = [];
      for (const g of this.nades.list) ns.push([g.id, g.typeIdx, g.owner, round(g.x), round(g.y), round(g.z)]);
      snap.push(ns);
    }
    if (this.areas.list.length) {
      if (snap.length < 3) snap.push([]);
      const as: SnapArea[] = [];
      for (const a of this.areas.list) as.push([a.id, a.typeIdx, a.owner, round(a.x), round(a.y), round(a.z), Math.round(a.age * 10)]);
      snap.push(as);
    }
    this.broadcast('snap', snap);
    for (const p of this.players.values()) {
      if (p.bot) continue;
      const ack: AckMsg = [p.lastSeq, p.body.getState(), Math.round(p.hp), p.weapon.mags[p.weapon.slot] ?? 0];
      p.client.send('ack', ack);
    }
  }

  /**
   * First-person spectating (docs/design/SPECTATOR.md): every tick, the watched player's state to the ones watching
   * them in first person, and to nobody else (players never pay for it).
   */
  private sendWatchers() {
    for (const w of this.players.values()) {
      if (w.bot || w.alive || !w.watchFp || !w.watching) continue;
      const t = this.playerById(w.watching);
      if (!t || !t.alive || t.spec) continue;
      const m = t.body.move, st = t.weapon, f = t.body.feet, slot = st.slot;
      const flags =
        (st.shellReloading ? SPEC_F.SHELL : 0) |
        (m.grounded || m.flying ? SPEC_F.GROUNDED : 0) |
        (m.crouched ? SPEC_F.CROUCHED : 0) |
        (m.sprinting ? SPEC_F.SPRINTING : 0) |
        (m.slideTime > 0 ? SPEC_F.SLIDING : 0) |
        (this.serverTick - t.swingTick < SWING_FLAG_TICKS ? SPEC_F.SWING | (t.swingStab ? SPEC_F.STAB : 0) : 0) |
        (t.railOn ? SPEC_F.RAIL_ON : 0) |
        (t.zDowned ? SPEC_F.DOWNED : 0);
      const msg: SpecStateMsg = [
        this.serverTick, t.id, round(f.x), round(f.y), round(f.z), round(t.yaw, 1e4), round(t.pitch, 1e4), Math.max(0, Math.round(t.hp)),
        slot, st.mags[slot] ?? 0, st.reserve[slot] ?? -1, round(st.reloading), flags, round(st.ads, 100), round(st.punchPitch, 100),
        round(st.punchYaw, 100), round(st.cook), st.mags[3] ?? 0, st.mags[4] ?? 0, st.mags[5] ?? 0, FIRE_MODES.indexOf(st.modes[slot] ?? 'semi'),
        round(Math.hypot(m.vel.x, m.vel.z), 100),
      ];
      w.client.send('specst', msg);
    }
  }

  /** The watched player's hitmarkers / damage, to whoever watches them in first person. */
  private toWatchers(p: ServerPlayer, type: 'spechit' | 'specdmg', msg: unknown) {
    for (const w of this.players.values()) if (!w.bot && !w.alive && w.watchFp && w.watching === p.id) w.client.send(type, msg);
  }

  /** Everyone's ping (scoreboard). */
  private sendPings() {
    const m: PingsMsg = {};
    let any = false;
    for (const p of this.players.values()) {
      if (p.bot || p.ping === undefined) continue;
      m[p.id] = p.ping;
      any = true;
    }
    if (any) this.broadcast('pings', m);
  }

  private broadcastRoster() {
    const roster: RosterEntry[] = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      hs: p.headshots,
      loadout: [p.loadoutIds[0], p.loadoutIds[1]],
      att: [this.attFor(p, 0), this.attFor(p, 1)],
      nades: copyNades(p.nadeIds),
      ...(p.bot ? { bot: true } : {}),
      ...(p.spec ? { spec: true } : {}),
    }));
    this.broadcast('roster', roster);
  }
}

/** Round for the wire (remote-player positions only; owner acks stay full precision). */
function round(v: number, k = 1000) {
  return Math.round(v * k) / k;
}

/** Accept a host-chosen limit only if it's one of the allowed options. */
function pick(allowed: readonly number[], v: unknown, fallback: number): number {
  const n = Number(v);
  return allowed.includes(n) ? n : fallback;
}
