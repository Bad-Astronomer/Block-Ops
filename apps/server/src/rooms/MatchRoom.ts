import { Room, type Client } from 'colyseus';
import {
  ARENA,
  MAX_PLAYERS,
  PF,
  PLAYER_COLORS,
  PlayerBody,
  SNAPSHOT_EVERY_TICKS,
  TICK_DT,
  TICK_RATE,
  createMapWorld,
  decodeInput,
  initPhysics,
  isValidInput,
  sanitizeName,
  type AckMsg,
  type CreateRoomOptions,
  type InputCmd,
  type JoinRoomOptions,
  type MapDef,
  type RAPIER,
  type RosterEntry,
  type SnapPlayer,
  type SnapshotMsg,
  type WelcomeMsg,
} from '@blockops/shared';

/** Max queued input commands processed per player per server tick (anti speed-hack + catch-up). */
const MAX_INPUTS_PER_TICK = 4;
/** Drop the oldest inputs beyond this backlog (~0.5 s). */
const MAX_INPUT_BACKLOG = 30;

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

interface ServerPlayer {
  id: number;
  client: Client;
  name: string;
  color: number;
  body: PlayerBody;
  queue: InputCmd[];
  lastSeq: number;
  yaw: number;
  pitch: number;
  ads: boolean;
}

/**
 * Authoritative match room. Runs the shared player physics at 60 Hz, consuming each
 * client's input commands in order, and sends 30 Hz snapshots (+ per-owner acks for
 * client-side prediction/reconciliation). See docs/trd/TRD-002.
 */
export class MatchRoom extends Room {
  private map: MapDef = ARENA;
  private world!: RAPIER.World;
  private players = new Map<string, ServerPlayer>();
  private serverTick = 0;

  async onCreate(options: Partial<CreateRoomOptions>) {
    this.roomId = makeRoomCode();
    await initPhysics();
    this.world = createMapWorld(this.map);

    const max = Number(options?.maxPlayers);
    this.maxClients = Number.isFinite(max) ? Math.max(2, Math.min(MAX_PLAYERS, Math.round(max))) : 8;
    await this.setMetadata({ roomName: sanitizeName(options?.roomName, 'BlockOps room'), map: this.map.name });

    this.onMessage('in', (client, cmd: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || !isValidInput(cmd) || cmd[0] <= p.lastSeq) return;
      p.queue.push(cmd);
      if (p.queue.length > MAX_INPUT_BACKLOG) p.queue.splice(0, p.queue.length - MAX_INPUT_BACKLOG);
    });

    this.onMessage('shot', (client, msg: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || !Array.isArray(msg) || msg.length !== 9 || !msg.every(Number.isFinite)) return;
      this.broadcast('shot', [p.id, ...msg], { except: client });
    });

    this.onMessage('ping', (client, t: unknown) => {
      if (Number.isFinite(t)) client.send('pong', t);
    });

    this.setSimulationInterval(() => this.update(), 1000 / TICK_RATE);
    console.log(`[room ${this.roomId}] created "${this.metadata.roomName}" (max ${this.maxClients})`);
  }

  onJoin(client: Client, options?: Partial<JoinRoomOptions & CreateRoomOptions>) {
    const id = this.freeId();
    const used = new Set([...this.players.values()].map((p) => p.color));
    const color = PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[id % PLAYER_COLORS.length]!;
    const body = new PlayerBody(this.world);
    const p: ServerPlayer = {
      id,
      client,
      name: sanitizeName(options?.playerName, `Player ${id}`),
      color,
      body,
      queue: [],
      lastSeq: 0,
      yaw: 0,
      pitch: 0,
      ads: false,
    };
    this.players.set(client.sessionId, p);
    const spawn = this.pickSpawn(p);
    const welcome: WelcomeMsg = { id, tick: this.serverTick, roomName: this.metadata.roomName, spawn };
    client.send('welcome', welcome);
    this.broadcastRoster();
    console.log(`[room ${this.roomId}] ${p.name} joined (${this.players.size}/${this.maxClients})`);
  }

  onLeave(client: Client) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    p.body.dispose();
    this.players.delete(client.sessionId);
    this.broadcastRoster();
    console.log(`[room ${this.roomId}] ${p.name} left (${this.players.size}/${this.maxClients})`);
  }

  onDispose() {
    activeCodes.delete(this.roomId);
    console.log(`[room ${this.roomId}] disposed`);
  }

  private freeId(): number {
    const used = new Set([...this.players.values()].map((p) => p.id));
    let id = 1;
    while (used.has(id)) id++;
    return id;
  }

  /** Spawn at the point furthest from everyone else. */
  private pickSpawn(p: ServerPlayer) {
    let best = this.map.spawns[0]!;
    let bestScore = -Infinity;
    for (const sp of this.map.spawns) {
      let minD = Infinity;
      for (const o of this.players.values()) {
        if (o === p) continue;
        minD = Math.min(minD, Math.hypot(o.body.feet.x - sp.p[0], o.body.feet.z - sp.p[2]));
      }
      const score = minD + Math.random() * 3; // a little randomness between equal spots
      if (score > bestScore) {
        bestScore = score;
        best = sp;
      }
    }
    p.body.teleport(...best.p);
    p.yaw = (best.yaw * Math.PI) / 180;
    return { x: best.p[0], y: best.p[1], z: best.p[2], yaw: p.yaw };
  }

  private update() {
    this.serverTick++;

    for (const p of this.players.values()) {
      const n = Math.min(MAX_INPUTS_PER_TICK, p.queue.length);
      for (let i = 0; i < n; i++) {
        const cmd = decodeInput(p.queue.shift()!);
        p.body.tick(cmd.move, cmd.jumpPressed, TICK_DT);
        p.lastSeq = cmd.seq;
        p.yaw = cmd.move.yaw;
        p.pitch = cmd.pitch;
        p.ads = cmd.move.ads;
      }
      if (p.body.feet.y < -25) {
        const sp = this.pickSpawn(p);
        p.client.send('respawn', sp);
      }
    }
    this.world.step();

    if (this.serverTick % SNAPSHOT_EVERY_TICKS === 0) this.sendSnapshots();
  }

  private sendSnapshots() {
    const list: SnapPlayer[] = [];
    for (const p of this.players.values()) {
      const m = p.body.move;
      const flags =
        (m.crouched ? PF.CROUCHED : 0) |
        (m.grounded ? PF.GROUNDED : 0) |
        (m.slideTime > 0 ? PF.SLIDING : 0) |
        (m.sprinting ? PF.SPRINTING : 0) |
        (p.ads ? PF.ADS : 0);
      const f = p.body.feet;
      list.push([p.id, round(f.x), round(f.y), round(f.z), round(p.yaw, 1e4), round(p.pitch, 1e4), flags, round(Math.hypot(m.vel.x, m.vel.z), 100)]);
    }
    const snap: SnapshotMsg = [this.serverTick, list];
    this.broadcast('snap', snap);
    for (const p of this.players.values()) {
      const ack: AckMsg = [p.lastSeq, p.body.getState()];
      p.client.send('ack', ack);
    }
  }

  private broadcastRoster() {
    const roster: RosterEntry[] = [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color }));
    this.broadcast('roster', roster);
  }
}

/** Round for the wire (remote-player positions only; owner acks stay full precision). */
function round(v: number, k = 1000) {
  return Math.round(v * k) / k;
}
