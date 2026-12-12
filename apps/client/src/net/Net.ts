import { Client, type Room, type RoomAvailable } from '@colyseus/sdk';
import {
  DEFAULT_PORT,
  ROOM_LOBBY,
  ROOM_MATCH,
  type AckMsg,
  type CreateRoomOptions,
  type DamageMsg,
  type DeathMsg,
  type HitMsg,
  type SpawnMsg,
  type InputCmd,
  type JoinRoomOptions,
  type LoadoutIds,
  type MatchMsg,
  type RoomMetadata,
  type RosterEntry,
  type ShotMsg,
  type SnapshotMsg,
  type WelcomeMsg,
} from '@blockops/shared';

/** Game server URL: VITE_SERVER_URL, else same host as the page on the default port. */
export function serverUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  return `${location.protocol}//${location.hostname}:${DEFAULT_PORT}`;
}

export type RoomInfo = RoomAvailable<RoomMetadata>;

/** Live room list via Colyseus' LobbyRoom (realtime add/remove/update). */
export class Lobby {
  readonly client = new Client(serverUrl());
  rooms = new Map<string, RoomInfo>();
  onChange: () => void = () => {};
  private lobbyRoom: Room | null = null;

  async connect(): Promise<void> {
    if (this.lobbyRoom) return;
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
    room.onLeave(() => {
      this.lobbyRoom = null;
      this.rooms.clear();
      this.onChange();
    });
  }

  get connected() {
    return this.lobbyRoom !== null;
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
  welcome: Promise<WelcomeMsg>;

  onSnapshot: (s: SnapshotMsg) => void = () => {};
  onAck: (a: AckMsg) => void = () => {};
  onShot: (shooterId: number, shot: ShotMsg) => void = () => {};
  onHit: (m: HitMsg) => void = () => {};
  onDamage: (m: DamageMsg) => void = () => {};
  onDeath: (m: DeathMsg) => void = () => {};
  onSpawn: (m: SpawnMsg) => void = () => {};
  onMatch: (m: MatchMsg) => void = () => {};
  onNotice: (text: string) => void = () => {};
  /** The server put a new loadout in our hands right away. */
  onLoadout: (ids: LoadoutIds) => void = () => {};
  /** DEV: full tuning override set from the server (F4 panel). */
  onTune: (overrides: Record<string, number>) => void = () => {};
  /** Latest match state (arrives right after welcome). */
  match: MatchMsg | null = null;
  /** performance.now() when `match` arrived (its `remaining` counts down from here). */
  matchAt = 0;
  onRoster: () => void = () => {};
  onClosed: (code: number) => void = () => {};

  private pingTimer: number;
  private closed = false;

  constructor(readonly room: Room) {
    this.welcome = new Promise((resolve) => {
      room.onMessage('welcome', (w: WelcomeMsg) => {
        this.myId = w.id;
        this.roomName = w.roomName;
        resolve(w);
      });
    });
    room.onMessage('roster', (list: RosterEntry[]) => {
      this.roster = new Map(list.map((e) => [e.id, e]));
      this.onRoster();
    });
    room.onMessage('snap', (s: SnapshotMsg) => this.onSnapshot(s));
    room.onMessage('ack', (a: AckMsg) => this.onAck(a));
    room.onMessage('shot', (m: [number, ...ShotMsg]) => this.onShot(m[0], m.slice(1) as ShotMsg));
    room.onMessage('hit', (m: HitMsg) => this.onHit(m));
    room.onMessage('dmg', (m: DamageMsg) => this.onDamage(m));
    room.onMessage('death', (m: DeathMsg) => this.onDeath(m));
    room.onMessage('spawn', (m: SpawnMsg) => this.onSpawn(m));
    room.onMessage('match', (m: MatchMsg) => {
      this.match = m;
      this.matchAt = performance.now();
      this.onMatch(m);
    });
    room.onMessage('notice', (t: string) => this.onNotice(String(t)));
    room.onMessage('loadout', (ids: LoadoutIds) => this.onLoadout(ids));
    room.onMessage('tune', (o: Record<string, number>) => this.onTune(o && typeof o === 'object' ? o : {}));
    room.onMessage('pong', (t: number) => {
      const rtt = performance.now() - t;
      this.pingMs = this.pingMs ? this.pingMs * 0.7 + rtt * 0.3 : rtt;
    });
    room.onLeave((code: number) => {
      this.closed = true;
      clearInterval(this.pingTimer);
      this.onClosed(code);
    });
    this.pingTimer = window.setInterval(() => this.room.send('ping', performance.now()), 1000);
  }

  get code() {
    return this.room.roomId;
  }

  sendInput(cmd: InputCmd) {
    if (!this.closed) this.room.send('in', cmd);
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
    if (!this.closed) this.room.send('team');
  }

  restartMatch() {
    if (!this.closed) this.room.send('restart');
  }

  /** Choose [primary, secondary]: applied now if just spawned, otherwise on the next respawn. */
  sendLoadout(ids: LoadoutIds) {
    if (!this.closed) this.room.send('loadout', ids);
  }

  /** DEV only (F4 panel); production servers ignore it. */
  sendTune(msg: { path: string; value: number } | { reset: true }) {
    if (!this.closed) this.room.send('tune', msg);
  }

  async leave() {
    clearInterval(this.pingTimer);
    if (!this.closed) await this.room.leave(true).catch(() => {});
    this.closed = true;
  }
}
