import { Room, type Client } from 'colyseus';
import {
  ARENA,
  COMBAT,
  KV47,
  LOADOUT,
  MAX_PLAYERS,
  PF,
  PLAYER_COLORS,
  PLAYER_MOVE_FILTER,
  PlayerBody,
  RAPIER,
  SNAPSHOT_EVERY_TICKS,
  TEAMS,
  TICK_DT,
  TICK_RATE,
  aimDir,
  createMapWorld,
  createWeaponState,
  decodeInput,
  eyeOf,
  initPhysics,
  isValidInput,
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
  type InputCmd,
  type JoinRoomOptions,
  type MapDef,
  type RosterEntry,
  type SnapPlayer,
  type SnapshotMsg,
  type SpawnMsg,
  type Vec3,
  type WeaponState,
  type WelcomeMsg,
} from '@blockops/shared';

/** Max queued input commands processed per player per server tick (anti speed-hack + catch-up). */
const MAX_INPUTS_PER_TICK = 4;
/** Drop the oldest inputs beyond this backlog (~0.5 s). */
const MAX_INPUT_BACKLOG = 30;
/** Position history kept per player for lag compensation (ticks). */
const HISTORY = 64;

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

interface ServerPlayer {
  id: number;
  client: Client;
  name: string;
  color: number;
  team: number;
  body: PlayerBody;
  weapon: WeaponState;
  queue: InputCmd[];
  lastSeq: number;
  yaw: number;
  pitch: number;
  ads: boolean;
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
  history: HistoryEntry[];
}

/**
 * Authoritative match room (M3 combat core, see docs/trd/TRD-003): shared player physics +
 * shared weapon simulation at 60 Hz from client inputs, lag-compensated hitscan, health/regen,
 * deaths, respawns with spawn protection, Orange vs Teal teams.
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
    const teamCounts = [0, 0];
    for (const o of this.players.values()) teamCounts[o.team]!++;
    const p: ServerPlayer = {
      id,
      client,
      name: sanitizeName(options?.playerName, `Player ${id}`),
      color,
      team: teamCounts[0]! <= teamCounts[1]! ? 0 : 1,
      body: new PlayerBody(this.world),
      weapon: createWeaponState(LOADOUT),
      queue: [],
      lastSeq: 0,
      yaw: 0,
      pitch: 0,
      ads: false,
      hp: COMBAT.maxHp,
      alive: true,
      respawnTick: 0,
      protectedUntil: 0,
      lastDamageTick: -9999,
      damageLog: new Map(),
      kills: 0,
      deaths: 0,
      assists: 0,
      history: [],
    };
    this.players.set(client.sessionId, p);
    const spawn = this.respawn(p, false);
    const welcome: WelcomeMsg = { id, tick: this.serverTick, roomName: this.metadata.roomName, spawn };
    client.send('welcome', welcome);
    this.broadcastRoster();
    console.log(`[room ${this.roomId}] ${p.name} joined ${TEAMS[p.team]!.name} (${this.players.size}/${this.maxClients})`);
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

  /** Spawn at the point furthest from living enemies; full health, fresh weapon, spawn protection. */
  private respawn(p: ServerPlayer, notify = true): SpawnMsg {
    let best = this.map.spawns[0]!;
    let bestScore = -Infinity;
    for (const sp of this.map.spawns) {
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
    p.hp = COMBAT.maxHp;
    p.alive = true;
    p.protectedUntil = this.serverTick + Math.round(COMBAT.spawnProtection * TICK_RATE);
    p.damageLog.clear();
    p.weapon = createWeaponState(LOADOUT);
    const msg: SpawnMsg = { x: best.p[0], y: best.p[1], z: best.p[2], yaw: p.yaw, protectedFor: COMBAT.spawnProtection };
    if (notify) p.client.send('spawn', msg);
    return msg;
  }

  // ------------------------------------------------------------------ simulation

  private update() {
    this.serverTick++;
    const tick = this.serverTick;

    for (const p of this.players.values()) {
      const n = Math.min(MAX_INPUTS_PER_TICK, p.queue.length);
      for (let i = 0; i < n; i++) this.processInput(p, decodeInput(p.queue.shift()!));

      if (p.alive) {
        // Regen (COD-style, forgiving).
        if (p.hp < COMBAT.maxHp && tick - p.lastDamageTick > COMBAT.regenDelay * TICK_RATE) {
          p.hp = Math.min(COMBAT.maxHp, p.hp + COMBAT.regenRate * TICK_DT);
        }
        if (p.body.feet.y < -25) this.kill(p, null, 'fall', false);
      } else if (tick >= p.respawnTick) {
        this.respawn(p);
      }
    }
    this.world.step();

    // Record poses for lag compensation.
    for (const p of this.players.values()) {
      const f = p.body.feet;
      p.history.push({ tick, x: f.x, y: f.y, z: f.z, crouched: p.body.move.crouched, alive: p.alive });
      if (p.history.length > HISTORY) p.history.shift();
    }

    if (tick % SNAPSHOT_EVERY_TICKS === 0) this.sendSnapshots();
  }

  private processInput(p: ServerPlayer, cmd: DecodedInput) {
    p.lastSeq = cmd.seq;
    p.yaw = cmd.move.yaw;
    p.pitch = cmd.pitch;
    if (!p.alive) return; // dead: inputs are acknowledged but ignored

    p.ads = cmd.move.ads;
    p.body.tick(cmd.move, cmd.jumpPressed, TICK_DT);

    const m = p.body.move;
    const res = tickWeapon(
      LOADOUT,
      p.weapon,
      cmd.weapon,
      { speed: Math.hypot(m.vel.x, m.vel.z), grounded: m.grounded, crouched: m.crouched },
      TICK_DT,
      (k) => shotRng(p.id, cmd.seq, k),
    );
    if (res.shots.length || res.swing) p.protectedUntil = 0; // firing cancels spawn protection

    const f = p.body.feet;
    const eye = eyeOf(f.x, f.y, f.z, m.crouched);
    for (const shot of res.shots) {
      const dir = aimDir(cmd.move.yaw, cmd.pitch, shot.spreadX, shot.spreadY);
      this.fireHitscan(p, eye, dir, KV47.range, cmd.renderTick, (head) => KV47.damage * (head ? KV47.headMul : 1), KV47.id, true);
    }
    if (res.swing) {
      const knife = LOADOUT[1]!;
      if (knife.kind === 'melee') {
        const spec = res.swing === 'stab' ? knife.stab : knife.slash;
        const dir = aimDir(cmd.move.yaw, cmd.pitch);
        this.fireHitscan(p, eye, dir, spec.range, cmd.renderTick, () => spec.damage, knife.id, false, res.swing === 'stab' && knife.backstabKills);
      }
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
    damageFor: (head: boolean) => number,
    weapon: string,
    visual: boolean,
    backstab = false,
  ) {
    const ray = new RAPIER.Ray(eye, dir);
    const mapHit = this.world.castRayAndGetNormal(ray, range, true, undefined, PLAYER_MOVE_FILTER);
    const mapT = mapHit ? mapHit.timeOfImpact : range;
    const t = Math.max(this.serverTick - COMBAT.maxRewindTicks, Math.min(this.serverTick, renderTick || this.serverTick));

    let best: { victim: ServerPlayer; t: number; head: boolean } | null = null;
    for (const o of this.players.values()) {
      if (o === shooter || !o.alive || o.team === shooter.team) continue;
      const pose = this.poseAt(o, t);
      if (!pose || !pose.alive) continue;
      const hit = rayHitPlayer(eye, dir, mapT, pose, visual ? 0 : 0.15);
      if (hit && (!best || hit.t < best.t)) best = { victim: o, t: hit.t, head: hit.head };
    }

    const endT = best ? best.t : mapT;
    if (visual) {
      const n = !best && mapHit ? mapHit.normal : { x: 0, y: 0, z: 0 };
      this.broadcast(
        'shot',
        [shooter.id, eye.x, eye.y, eye.z, eye.x + dir.x * endT, eye.y + dir.y * endT, eye.z + dir.z * endT, best ? 0 : n.x, best ? 0 : n.y, best ? 0 : n.z],
        { except: shooter.client },
      );
    }
    if (!best) return;

    const v = best.victim;
    let dmg = damageFor(best.head);
    if (backstab) {
      // Behind the victim: attacker → victim direction roughly matches the victim's facing.
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      const dx = v.body.feet.x - shooter.body.feet.x, dz = v.body.feet.z - shooter.body.feet.z;
      const l = Math.hypot(dx, dz) || 1;
      if ((fx * dx + fz * dz) / l > 0.5) dmg = 999;
    }
    this.damage(v, shooter, dmg, best.head, weapon);
  }

  private damage(v: ServerPlayer, attacker: ServerPlayer, amount: number, head: boolean, weapon: string) {
    if (!v.alive || this.serverTick < v.protectedUntil) return;
    const dealt = Math.min(v.hp, amount);
    v.hp -= amount;
    v.lastDamageTick = this.serverTick;
    const log = v.damageLog.get(attacker.id);
    v.damageLog.set(attacker.id, { amount: (log && this.serverTick - log.tick < COMBAT.assistWindow * TICK_RATE ? log.amount : 0) + dealt, tick: this.serverTick });
    const killed = v.hp <= 0;
    const af = attacker.body.feet;
    const dmgMsg: DamageMsg = [attacker.id, Math.round(dealt), round(af.x), round(af.z), Math.max(0, Math.round(v.hp))];
    v.client.send('dmg', dmgMsg);
    const hitMsg: HitMsg = [v.id, Math.round(dealt), head ? 1 : 0, killed ? 1 : 0];
    attacker.client.send('hit', hitMsg);
    if (killed) this.kill(v, attacker, weapon, head);
  }

  private kill(v: ServerPlayer, killer: ServerPlayer | null, weapon: string, head: boolean) {
    v.alive = false;
    v.hp = 0;
    v.deaths++;
    v.respawnTick = this.serverTick + Math.round(COMBAT.respawnTime * TICK_RATE);
    if (killer && killer !== v) killer.kills++;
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
    const msg: DeathMsg = { killer: killer?.id ?? 0, victim: v.id, weapon, head, assist, x: round(f.x), y: round(f.y), z: round(f.z) };
    this.broadcast('death', msg);
    this.broadcastRoster();
  }

  // ------------------------------------------------------------------ networking

  private sendSnapshots() {
    const list: SnapPlayer[] = [];
    for (const p of this.players.values()) {
      const m = p.body.move;
      const flags =
        (m.crouched ? PF.CROUCHED : 0) |
        (m.grounded ? PF.GROUNDED : 0) |
        (m.slideTime > 0 ? PF.SLIDING : 0) |
        (m.sprinting ? PF.SPRINTING : 0) |
        (p.ads ? PF.ADS : 0) |
        (!p.alive ? PF.DEAD : 0) |
        (this.serverTick < p.protectedUntil ? PF.PROTECTED : 0) |
        (p.weapon.slot === 1 ? PF.MELEE : 0);
      const f = p.body.feet;
      list.push([p.id, round(f.x), round(f.y), round(f.z), round(p.yaw, 1e4), round(p.pitch, 1e4), flags, round(Math.hypot(m.vel.x, m.vel.z), 100)]);
    }
    const snap: SnapshotMsg = [this.serverTick, list];
    this.broadcast('snap', snap);
    for (const p of this.players.values()) {
      const ack: AckMsg = [p.lastSeq, p.body.getState(), Math.round(p.hp), p.weapon.mag];
      p.client.send('ack', ack);
    }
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
    }));
    this.broadcast('roster', roster);
  }
}

/** Round for the wire (remote-player positions only; owner acks stay full precision). */
function round(v: number, k = 1000) {
  return Math.round(v * k) / k;
}
