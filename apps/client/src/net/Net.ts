import { Client, type Room, type RoomAvailable } from '@colyseus/sdk';
import { skinStore } from './Skins.ts';
import {
  DEFAULT_PORT,
  DEV_PORT,
  ROOM_LOBBY,
  ROOM_MATCH,
  type AckMsg,
  type BoomMsg,
  type FlashMsg,
  type StrikeMsg,
  type KillcamMsg,
  type ChatMsg,
  type VotesMsg,
  type PingsMsg,
  type MigrateMsg,
  type GrenadeIds,
  type CreateRoomOptions,
  type DamageMsg,
  type DeathMsg,
  type HitMsg,
  type SpawnMsg,
  type InputCmd,
  type JoinRoomOptions,
  type LoadoutIds,
  type AttachmentSet,
  type MatchMsg,
  type RoomMetadata,
  type CheatFlags,
  type CmdResMsg,
  type CmdLogMsg,
  type SpecStateMsg,
  type RosterEntry,
  type ShotMsg,
  type SkinChoice,
  type SnapshotMsg,
  type WelcomeMsg,
  type WeaponMods,
} from '@blockops/shared';

/**
 * Game server URL: VITE_SERVER_URL, else —
 *  - page on a default port (80/443, i.e. opened through a public tunnel): same origin under `/gs`,
 *    which the Vite dev/preview server proxies to the game server (vite.config.ts). One URL, one tunnel.
 *  - otherwise (localhost / LAN): same host as the page on the game server's port —
 *    DEV_PORT under `npm run dev` (page :5174), DEFAULT_PORT for the playtest build (page :5173).
 */
export function serverUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  if (location.port === '') return `${location.origin}/gs`;
  const port = import.meta.env.DEV ? DEV_PORT : DEFAULT_PORT;
  return `${location.protocol}//${location.hostname}:${port}`;
}

export type RoomInfo = RoomAvailable<RoomMetadata>;

/**
 * Test-only simulated network latency: `?lag=150` delays every room message by 75 ms each way
 * (150 ms round trip); `&jitter=20` adds up to 20 ms random extra (order is preserved).
 * Read once at load. Used for the M3 latency test (docs/NEXT.md, TRD-003).
 */
const SIM = (() => {
  const q = new URLSearchParams(location.search);
  return { lag: Math.max(0, Number(q.get('lag')) || 0), jitter: Math.max(0, Number(q.get('jitter')) || 0) };
})();
export const simulatedLagMs = SIM.lag;

/** Live room list via Colyseus' LobbyRoom (realtime add/remove/update). */
export class Lobby {
  readonly client = new Client(serverUrl());
  rooms = new Map<string, RoomInfo>();
  onChange: () => void = () => {};
  /** The lobby connection was lost (server down, network gone): main.ts tries again. */
  onLost: () => void = () => {};
  private lobbyRoom: Room | null = null;

  async connect(): Promise<void> {
    if (this.lobbyRoom) return;
    this.dropped = false;
    const room = await this.client.joinOrCreate(ROOM_LOBBY, { filter: { name: ROOM_MATCH } });
    this.lobbyRoom = room;
    room.onMessage('rooms', (rooms: RoomInfo[]) => {
      this.rooms = new Map(rooms.map((r) => [r.roomId, r]));
      this.onChange();
    });
    room.onMessage('+', ([roomId, info]: [string, RoomInfo]) => {
      this.rooms.set(roomId, info);
      this.onChange();
    });
    room.onMessage('-', (roomId: string) => {
      this.rooms.delete(roomId);
      this.onChange();
    });
    // Dropped: offline while the SDK tries to get back in (onReconnect), not only once it gives up (onLeave).
    room.onDrop(() => {
      this.dropped = true;
      this.onChange();
    });
    room.onReconnect(() => {
      this.dropped = false;
      this.onChange();
    });
    room.onLeave(() => {
      this.dropped = false;
      this.lobbyRoom = null;
      this.rooms.clear();
      this.onChange();
      this.onLost();
    });
  }

  private dropped = false;

  get connected() {
    return this.lobbyRoom !== null && !this.dropped;
  }

  async create(opts: CreateRoomOptions): Promise<NetSession> {
    const room = await this.client.create(ROOM_MATCH, opts);
    return new NetSession(room);
  }

  async join(code: string, opts: JoinRoomOptions): Promise<NetSession> {
    const room = await this.client.joinById(code.trim().toUpperCase(), opts);
    return new NetSession(room);
  }
}

/** One joined match room: typed send helpers + event hooks. */
export class NetSession {
  myId = 0;
  roomName = '';
  roster = new Map<number, RosterEntry>();
  pingMs = 0;
  private pongs = 0;
  welcome: Promise<WelcomeMsg>;

  onSnapshot: (s: SnapshotMsg) => void = () => {};
  onAck: (a: AckMsg) => void = () => {};
  onShot: (shooterId: number, shot: ShotMsg) => void = () => {};
  onHit: (m: HitMsg) => void = () => {};
  onDamage: (m: DamageMsg) => void = () => {};
  onDeath: (m: DeathMsg) => void = () => {};
  /** Zombies test mode: the horde (ZombiesClient) — 'zsnap' snapshots and 'zev' events. */
  onZSnap: (m: Uint8Array) => void = () => {};
  onZEvent: (m: number[]) => void = () => {};
  /** Zombies: the wave / break state ('zhud') and your points ('zpts'). */
  onZHud: (m: number[]) => void = () => {};
  onZPoints: (m: number[]) => void = () => {};
  /** The latest of each, kept so the game can catch up if they arrived before it was listening (map still loading). */
  lastZHud: number[] | null = null;
  /** Zombies Z1: gates ('zstate'), your ammo ('zammo'), being down ('zdown'), picking someone up ('zrev'), who's down
   *  ('zdl'), the line fell ('zover'). The first three are kept for a late listener, like zhud. */
  onZState: (m: number[]) => void = () => {};
  onZAmmo: (m: number[]) => void = () => {};
  onZDown: (m: number[]) => void = () => {};
  onZRevive: (m: number[]) => void = () => {};
  onZDownedList: (m: number[]) => void = () => {};
  onZOver: (m: number[]) => void = () => {};
  /** Zombies artillery: [0 incoming / 1 impact, x, y, z]. */
  onZShell: (m: number[]) => void = () => {};
  /** Zombies: a Gasser's poison cloud, where it burst ('zgc' [x, y, z]). */
  onZGasCloud: (m: number[]) => void = () => {};
  /** Zombies: the north's machine guns ('zmg' [armed, per gun: repaired, gunner, heat, too hot, yaw, pitch]). */
  onZMg: (m: number[]) => void = () => {};
  /** Zombies: someone else's machine-gun round ('zmgs' [gun, end x, y, z, normal x, y, z]). */
  onZMgShot: (m: number[]) => void = () => {};
  /** Zombies: everyone's points ('zboard' [id, points, ...]), for the Tab board. */
  zPoints = new Map<number, number>();
  /** Zombies: you're out in the open during a wave ('zexp' [1]) or back down ([0]): the artillery warning. */
  onZExposed: (m: number[]) => void = () => {};
  /** Zombies: the end-of-wave barrage is coming ('zbar' [seconds until it lands]; [0] = none). */
  onZBarrage: (m: number[]) => void = () => {};
  /** Zombies: the Crossing's gas ('zfog' [0] none · [1, front z] rolling in · [2] the south sealed). */
  onZFog: (m: number[]) => void = () => {};
  lastZFog: number[] | null = null;
  /** Zombies: the finale ('zfin' [stage]), its helicopter ('zheli', see Finale.onHeliMsg), extracted ('zwin' [waves, kills, seconds, id, points, ...]). */
  onZFin: (m: number[]) => void = () => {};
  lastZFin: number[] | null = null;
  onZHeli: (m: number[]) => void = () => {};
  /** Zombies: the finale Major's entrance ('zmajor', see ZombiesClient.onMajor). */
  onZMajor: (m: number[]) => void = () => {};
  onZWin: (m: number[]) => void = () => {};
  /** Zombies: your stims ('zstim' [carried, taken yours from the medical supplies]); someone used one ('zstimfx' [id, x, y, z]). */
  onZStim: (m: number[]) => void = () => {};
  lastZStim: number[] | null = null;
  onZStimFx: (m: number[]) => void = () => {};
  /** Zombies: thrown / dropped guns ('zgun'), and the crate ('zcrate' [free refill left 0/1, crate spot]). */
  onZGun: (m: unknown[]) => void = () => {};
  onZCrate: (m: number[]) => void = () => {};
  lastZCrate: number[] | null = null;
  lastZState: number[] | null = null;
  lastZAmmo: number[] | null = null;
  /** Zombies: grenades left per grenade slot ('znades' [slot 4, 5, 6]); the mode hands them out, not the loadout. */
  onZNades: (m: number[]) => void = () => {};
  lastZNades: number[] | null = null;
  /** Zombies: you're in a Gasser's cloud ('zgas' [seconds of blurred view]). */
  onZGas: (m: number[]) => void = () => {};
  /** Zombies: an airdrop ('zair', see ZombiesWorld.onAir). */
  onZAir: (m: number[]) => void = () => {};
  lastZDown: number[] | null = null;
  lastZPoints: number[] | null = null;
  /** A grenade went off (server-decided). */
  onBoom: (m: BoomMsg) => void = () => {};
  /** A flashbang blinded you (server-decided). */
  onFlash: (m: FlashMsg) => void = () => {};
  /** Lightning in a storm (everyone at once). */
  onStrike: (m: StrikeMsg) => void = () => {};
  /** Killcam numbers for your death (arrives just before the 'death'). */
  onKillcam: (m: KillcamMsg) => void = () => {};
  /** Someone said something. */
  onChat: (m: ChatMsg) => void = () => {};
  /** Chat commands (ALLOW CHEATS rooms): your switches now, a command's answer, someone used one. */
  onCheat: (m: CheatFlags) => void = () => {};
  onCmdRes: (m: CmdResMsg) => void = () => {};
  onCmdLog: (m: CmdLogMsg) => void = () => {};
  /** Map vote tally (results phase). */
  onVotes: (m: VotesMsg) => void = () => {};
  /** Everyone's ping (ms) by player id, from the server every 2 s (scoreboard). Bots aren't in it. */
  readonly pings = new Map<number, number>();
  /** The vote moved the room to another map: rejoin the same code with this team / host flag. */
  onMigrate: (m: MigrateMsg & { team: number; wasHost: boolean; spec?: boolean }) => void = () => {};
  /** Watching, not playing (docs/design/SPECTATOR.md). Kept here: it can arrive before the game's handlers exist. */
  spectating = false;
  onSpec: (on: boolean) => void = () => {};
  /** First-person spectating: the watched player's state (60 Hz), hitmarkers and damage taken. */
  onSpecState: (m: SpecStateMsg) => void = () => {};
  onSpecHit: (m: HitMsg) => void = () => {};
  onSpecDmg: (m: DamageMsg) => void = () => {};
  /** Set once a move is announced: the room closing next is expected, not an error. */
  migrating = false;
  onSpawn: (m: SpawnMsg) => void = () => {};
  onMatch: (m: MatchMsg) => void = () => {};
  onNotice: (text: string) => void = () => {};
  /** The server put a new loadout in our hands right away. */
  onLoadout: (ids: LoadoutIds) => void = () => {};
  /** The server swapped our grenades right away. */
  onNades: (ids: GrenadeIds) => void = () => {};
  /** The server applied our stat attachments (suppressor, foregrip) right away. */
  onMods: (mods: WeaponMods) => void = () => {};
  /** DEV: full tuning override set from the server (F4 panel). */
  onTune: (overrides: Record<string, number>) => void = () => {};
  /** Latest match state (arrives right after welcome). */
  match: MatchMsg | null = null;
  /** performance.now() when `match` arrived (its `remaining` counts down from here). */
  matchAt = 0;
  onRoster: () => void = () => {};
  onClosed: (code: number) => void = () => {};

  private pingTimer: number;
  closed = false;

  constructor(readonly room: Room) {
    skinStore.clear();
    this.on('skin', (m: [number, SkinChoice]) => {
      if (Array.isArray(m) && typeof m[0] === 'number') skinStore.set(m[0], m[1] ?? null);
    });
    this.welcome = new Promise((resolve) => {
      this.on('welcome', (w: WelcomeMsg) => {
        this.myId = w.id;
        this.roomName = w.roomName;
        resolve(w);
      });
    });
    this.on('roster', (list: RosterEntry[]) => {
      this.roster = new Map(list.map((e) => [e.id, e]));
      this.onRoster();
    });
    this.on('snap', (s: SnapshotMsg) => this.onSnapshot(s));
    this.on('boom', (m: BoomMsg) => this.onBoom(m));
    this.on('flash', (m: FlashMsg) => this.onFlash(m));
    this.on('strike', (m: StrikeMsg) => this.onStrike(m));
    this.on('killcam', (m: KillcamMsg) => this.onKillcam(m));
    this.on('chat', (m: ChatMsg) => this.onChat(m));
    this.on('cheat', (m: CheatFlags) => this.onCheat(m));
    this.on('cmdres', (m: CmdResMsg) => this.onCmdRes(m));
    this.on('cmdlog', (m: CmdLogMsg) => this.onCmdLog(m));
    this.on('votes', (m: VotesMsg) => this.onVotes(m));
    this.on('pings', (m: PingsMsg) => {
      this.pings.clear();
      for (const [id, ms] of Object.entries(m)) this.pings.set(Number(id), ms);
    });
    this.on('specst', (m: SpecStateMsg) => this.onSpecState(m));
    this.on('spechit', (m: HitMsg) => this.onSpecHit(m));
    this.on('specdmg', (m: DamageMsg) => this.onSpecDmg(m));
    this.on('spec', (m: number) => {
      this.spectating = m === 1;
      this.onSpec(this.spectating);
    });
    this.on('migrate', (m: MigrateMsg & { team: number; wasHost: boolean; spec?: boolean }) => {
      this.migrating = true;
      this.onMigrate(m);
    });
    this.on('ack', (a: AckMsg) => this.onAck(a));
    this.on('shot', (m: [number, ...ShotMsg]) => this.onShot(m[0], m.slice(1) as ShotMsg));
    this.on('hit', (m: HitMsg) => this.onHit(m));
    this.on('dmg', (m: DamageMsg) => this.onDamage(m));
    this.on('death', (m: DeathMsg) => this.onDeath(m));
    this.on('zsnap', (m: Uint8Array) => this.onZSnap(m));
    this.on('zev', (m: number[]) => this.onZEvent(m));
    this.on('zhud', (m: number[]) => { this.lastZHud = m; this.onZHud(m); });
    this.on('zpts', (m: number[]) => { this.lastZPoints = [m[0]!, 0]; this.onZPoints(m); });
    this.on('zstate', (m: number[]) => { this.lastZState = m; this.onZState(m); });
    this.on('zammo', (m: number[]) => { this.lastZAmmo = m; this.onZAmmo(m); });
    this.on('znades', (m: number[]) => { this.lastZNades = m; this.onZNades(m); });
    this.on('zgas', (m: number[]) => this.onZGas(m));
    this.on('zair', (m: number[]) => this.onZAir(m));
    this.on('zdown', (m: number[]) => { this.lastZDown = m; this.onZDown(m); });
    this.on('zrev', (m: number[]) => this.onZRevive(m));
    this.on('zdl', (m: number[]) => this.onZDownedList(m));
    this.on('zover', (m: number[]) => this.onZOver(m));
    this.on('zshell', (m: number[]) => this.onZShell(m));
    this.on('zgc', (m: number[]) => this.onZGasCloud(m));
    this.on('zmg', (m: number[]) => this.onZMg(m));
    this.on('zmgs', (m: number[]) => this.onZMgShot(m));
    this.on('zboard', (m: number[]) => {
      this.zPoints.clear();
      for (let i = 0; i + 1 < m.length; i += 2) this.zPoints.set(m[i]!, m[i + 1]!);
    });
    this.on('zexp', (m: number[]) => this.onZExposed(m));
    this.on('zbar', (m: number[]) => this.onZBarrage(m));
    this.on('zfog', (m: number[]) => { this.lastZFog = m; this.onZFog(m); });
    this.on('zfin', (m: number[]) => { this.lastZFin = m; this.onZFin(m); });
    this.on('zheli', (m: number[]) => this.onZHeli(m));
    this.on('zmajor', (m: number[]) => this.onZMajor(m));
    this.on('zwin', (m: number[]) => this.onZWin(m));
    this.on('zstim', (m: number[]) => { this.lastZStim = m; this.onZStim(m); });
    this.on('zstimfx', (m: number[]) => this.onZStimFx(m));
    this.on('zgun', (m: unknown[]) => this.onZGun(m));
    this.on('zcrate', (m: number[]) => { this.lastZCrate = m; this.onZCrate(m); });
    this.on('spawn', (m: SpawnMsg) => this.onSpawn(m));
    this.on('match', (m: MatchMsg) => {
      this.match = m;
      this.matchAt = performance.now();
      this.onMatch(m);
    });
    this.on('notice', (t: string) => this.onNotice(String(t)));
    this.on('loadout', (ids: LoadoutIds) => this.onLoadout(ids));
    this.on('nades', (ids: GrenadeIds) => this.onNades(ids));
    this.on('mods', (m: WeaponMods) =>
      this.onMods({
        suppressed: Array.isArray(m?.suppressed) ? m.suppressed.map(Boolean) : [],
        grip: Array.isArray(m?.grip) ? m.grip.map(String) : [],
        optic: Array.isArray(m?.optic) ? m.optic.map(String) : [],
        rail: Array.isArray(m?.rail) ? m.rail.map(String) : [],
      }),
    );
    this.on('tune', (o: Record<string, number>) => this.onTune(o && typeof o === 'object' ? o : {}));
    this.on('pong', (t: number) => {
      const rtt = performance.now() - t;
      this.pingMs = this.pingMs ? this.pingMs * 0.7 + rtt * 0.3 : rtt;
      // Tell the server every other second, for everyone's scoreboard.
      if (++this.pongs % 2 === 1) this.send('rtt', Math.round(this.pingMs));
    });
    // The socket dropped: the SDK tries to get back in by itself; Game's watchdog shows it and gives up in time.
    room.onDrop(() => (this.dropped = true));
    room.onReconnect(() => {
      this.dropped = false;
      this.lastHeard = performance.now();
    });
    room.onLeave((code: number) => {
      this.closed = true;
      clearInterval(this.pingTimer);
      skinStore.clear();
      this.onClosed(code);
    });
    this.pingTimer = window.setInterval(() => this.send('ping', performance.now()), 1000);
  }

  private lastIn = 0;
  private lastOut = 0;
  /** When the server was last heard from (performance.now ms): snapshots come many times a second, a pong every second. */
  lastHeard = performance.now();
  /** The connection dropped and the SDK is trying to reconnect. */
  dropped = false;
  /** How long the server has been quiet (ms). */
  get silentMs() {
    return performance.now() - this.lastHeard;
  }

  /** Message handler, optionally delayed by the simulated latency (one way). */
  private on<T>(type: string, cb: (m: T) => void) {
    this.room.onMessage(type, (m: T) => {
      this.lastHeard = performance.now();
      if (!SIM.lag && !SIM.jitter) return cb(m);
      this.lastIn = this.later(this.lastIn, () => cb(m));
    });
  }

  /** Send, optionally delayed by the simulated latency (one way). */
  private send(type: string, payload?: unknown) {
    const go = () => {
      if (!this.closed) this.room.send(type, payload);
    };
    if (!SIM.lag && !SIM.jitter) return go();
    this.lastOut = this.later(this.lastOut, go);
  }

  /** Schedule `fn` after half the lag (+ jitter), never before the previous message in the same direction. */
  private later(prevDue: number, fn: () => void): number {
    const now = performance.now();
    const due = Math.max(prevDue, now + SIM.lag / 2 + Math.random() * SIM.jitter);
    window.setTimeout(fn, due - now);
    return due;
  }

  get code() {
    return this.room.roomId;
  }

  sendInput(cmd: InputCmd) {
    if (!this.closed) this.send('in', cmd);
  }

  /** Seconds left in the current match phase, counted down locally between server syncs. */
  get remaining(): number {
    if (!this.match) return 0;
    return Math.max(0, this.match.remaining - (performance.now() - this.matchAt) / 1000);
  }

  get isHost() {
    return this.match !== null && this.match.hostId === this.myId;
  }

  switchTeam() {
    if (!this.closed) this.send('team');
  }

  /** Watch instead of playing, or (watching) join the game. */
  toggleSpec() {
    if (!this.closed) this.send('spec');
  }

  /** Dead or watching: who we're following (0 = nobody); the zombies near them come to us, in first person their state too. */
  sendWatch(id: number, firstPerson: boolean) {
    if (!this.closed) this.send('watch', [id, firstPerson ? 1 : 0]);
  }

  sendChat(text: string) {
    if (!this.closed) this.send('chat', text);
  }

  /** A chat command ("/fly"). */
  sendCmd(text: string) {
    if (!this.closed) this.send('cmd', text);
  }

  /** Results phase: vote for the next map (a mapVariantId). */
  /** Zombies: toggle ready during the break (F). */
  sendZReady() {
    this.send('zready');
  }

  sendZThrow() {
    this.send('zthrow');
  }

  sendVote(id: string) {
    if (!this.closed) this.send('vote', id);
  }

  /** Zombies, the host on the results: back to the last checkpoint. */
  sendZResume() {
    if (!this.closed) this.send('zresume');
  }

  restartMatch() {
    if (!this.closed) this.send('restart');
  }

  /** Attachments for [primary, secondary] (shared so others see your optic). */
  sendAttach(att: [AttachmentSet, AttachmentSet]) {
    if (!this.closed) this.send('attach', att);
  }

  /** Choose [primary, secondary]: applied now if just spawned, otherwise on the next respawn. */
  sendLoadout(ids: LoadoutIds) {
    if (!this.closed) this.send('loadout', ids);
  }

  /** Grenade picks (keys 4 / 5); same timing rule as the loadout. */
  sendNades(ids: GrenadeIds) {
    if (!this.closed) this.send('nades', ids);
  }

  /** What you wear (null = your team's outfit). Everyone in the room gets it, including later joiners. */
  sendSkin(choice: SkinChoice) {
    if (!this.closed) this.send('skin', choice);
  }

  /** DEV only (F4 panel); production servers ignore it. */
  sendTune(msg: { path: string; value: number } | { reset: true }) {
    if (!this.closed) this.send('tune', msg);
  }

  async leave() {
    clearInterval(this.pingTimer);
    if (!this.closed) await this.room.leave(true).catch(() => {});
    this.closed = true;
    skinStore.clear();
  }
}
