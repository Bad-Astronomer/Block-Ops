import * as THREE from 'three';
import { PF, TICK_RATE, type RosterEntry, type SnapshotMsg } from '@blockops/shared';
import { Avatar } from '../render/Avatar.ts';

/** Render other players this many ticks in the past so we always have two snapshots to blend. */
const INTERP_DELAY_TICKS = 6; // 100 ms
const MS_PER_TICK = 1000 / TICK_RATE;

interface Sample {
  tick: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  flags: number;
  speed: number;
}

interface Remote {
  id: number;
  avatar: Avatar;
  buf: Sample[];
}

/**
 * Other players: snapshot buffer + interpolation on a server-tick timeline.
 * The client estimates the current server tick from snapshot arrival times and
 * renders everyone INTERP_DELAY_TICKS behind it.
 */
export class RemotePlayers {
  readonly group = new THREE.Group();
  private remotes = new Map<number, Remote>();
  private tickOffset: number | null = null;
  private pos = new THREE.Vector3();
  myId = 0;

  /** Feed a server snapshot. */
  onSnapshot([tick, players]: SnapshotMsg, roster: Map<number, RosterEntry>) {
    const now = performance.now() / MS_PER_TICK;
    const sample = tick - now;
    // Track the offset; jump forward quickly (packet arrived early), drift back slowly (late packets).
    if (this.tickOffset === null || sample > this.tickOffset) this.tickOffset = sample;
    else this.tickOffset += (sample - this.tickOffset) * 0.02;

    const seen = new Set<number>();
    for (const [id, x, y, z, yaw, pitch, flags, speed] of players) {
      if (id === this.myId) continue;
      seen.add(id);
      let r = this.remotes.get(id);
      if (!r) {
        const info = roster.get(id);
        r = { id, avatar: new Avatar(info?.name ?? `Player ${id}`, info?.color ?? 0xcccccc), buf: [] };
        this.remotes.set(id, r);
        this.group.add(r.avatar.root);
      }
      r.buf.push({ tick, x, y, z, yaw, pitch, flags, speed });
      if (r.buf.length > 30) r.buf.shift();
    }
    for (const [id, r] of this.remotes) if (!seen.has(id)) this.remove(id, r);
  }

  /** Roster changed (names/colours). */
  onRoster(roster: Map<number, RosterEntry>) {
    for (const [id, r] of this.remotes) {
      const info = roster.get(id);
      if (!info) this.remove(id, r);
      else r.avatar.setIdentity(info.name, info.color);
    }
  }

  private remove(id: number, r: Remote) {
    this.group.remove(r.avatar.root);
    r.avatar.dispose();
    this.remotes.delete(id);
  }

  update(dt: number) {
    if (this.tickOffset === null) return;
    const renderTick = performance.now() / MS_PER_TICK + this.tickOffset - INTERP_DELAY_TICKS;
    for (const r of this.remotes.values()) {
      const b = r.buf;
      if (b.length === 0) continue;
      let a = b[0]!;
      let c = b[b.length - 1]!;
      for (let i = 0; i < b.length - 1; i++) {
        if (b[i]!.tick <= renderTick && b[i + 1]!.tick >= renderTick) {
          a = b[i]!;
          c = b[i + 1]!;
          break;
        }
      }
      let t = c.tick === a.tick ? 1 : (renderTick - a.tick) / (c.tick - a.tick);
      t = Math.max(0, Math.min(1, t));
      // Teleports (respawns) shouldn't slide across the map.
      if (Math.hypot(c.x - a.x, c.z - a.z) > 5) t = t < 0.5 ? 0 : 1;
      this.pos.set(a.x + (c.x - a.x) * t, a.y + (c.y - a.y) * t, a.z + (c.z - a.z) * t);
      const yaw = a.yaw + shortestAngle(a.yaw, c.yaw) * t;
      const pitch = a.pitch + (c.pitch - a.pitch) * t;
      const s = t < 0.5 ? a : c;
      r.avatar.update(dt, this.pos, yaw, pitch, a.speed + (c.speed - a.speed) * t, (s.flags & PF.CROUCHED) !== 0, (s.flags & PF.GROUNDED) !== 0, (s.flags & PF.SLIDING) !== 0);
    }
  }

  /** Render-position of a player (for spatial audio of their shots). */
  positionOf(id: number): THREE.Vector3 | null {
    return this.remotes.get(id)?.avatar.root.position ?? null;
  }

  get count() {
    return this.remotes.size;
  }

  clear() {
    for (const [id, r] of this.remotes) this.remove(id, r);
    this.tickOffset = null;
  }
}

function shortestAngle(from: number, to: number) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
