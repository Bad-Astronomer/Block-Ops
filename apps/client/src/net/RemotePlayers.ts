import * as THREE from 'three';
import { PF, TICK_RATE, rayHitPlayer, snapSlot, type RosterEntry, type SnapshotMsg } from '@blockops/shared';
import { Avatar } from '../render/Avatar.ts';

/** Render other players this many ticks in the past so we always have two snapshots to blend. */
const INTERP_DELAY_TICKS = 6; // 100 ms
const MS_PER_TICK = 1000 / TICK_RATE;

/** Map line-of-sight test (true = nothing in the way). Provided by the game (Rapier ray vs map). */
export type LosTest = (from: THREE.Vector3, to: THREE.Vector3) => boolean;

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
  team: number;
  /** Last rendered pose (for predicted hit tests). */
  pos: THREE.Vector3;
  crouched: boolean;
  dead: boolean;
  /** Held loadout slot (from snapshot flags). */
  slot: number;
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
  private clock = 0;
  private tmpA = new THREE.Vector3();
  private tmpFwd = new THREE.Vector3();
  myId = 0;
  myTeam = 0;

  /** The server tick currently being rendered for remote players (sent with inputs for lag compensation). */
  get renderTick(): number {
    if (this.tickOffset === null) return 0;
    return performance.now() / MS_PER_TICK + this.tickOffset - INTERP_DELAY_TICKS;
  }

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
        r = { id, avatar: new Avatar(info?.name ?? `Player ${id}`, info?.color ?? 0xcccccc, info?.team ?? 0), buf: [], team: info?.team ?? 0, pos: new THREE.Vector3(x, y, z), crouched: false, dead: false, slot: 0 };
        r.avatar.tagTarget = 0;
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
      else {
        if (r.team !== info.team) r.team = info.team;
        r.avatar.setIdentity(info.name, info.color, info.team);
      }
    }
  }

  private remove(id: number, r: Remote) {
    this.group.remove(r.avatar.root);
    r.avatar.dispose();
    this.remotes.delete(id);
  }

  /**
   * Pose everyone for this frame. Name tags: teammates always; enemies only when they're in
   * front of the camera with a clear line of sight to their head or chest (2 cheap map rays each).
   */
  update(dt: number, camera: THREE.Camera, los: LosTest | null) {
    if (this.tickOffset === null) return;
    const cam = camera.position;
    camera.getWorldDirection(this.tmpFwd);
    this.clock += dt;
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
      r.pos.copy(this.pos);
      r.crouched = (s.flags & PF.CROUCHED) !== 0;
      r.dead = (s.flags & PF.DEAD) !== 0;
      // Dead players vanish (the cube burst plays instead); spawn-protected players shimmer.
      const protectedNow = (s.flags & PF.PROTECTED) !== 0;
      r.avatar.root.visible = !r.dead && (!protectedNow || Math.sin(this.clock * 30) > -0.3);
      r.avatar.update(dt, this.pos, yaw, pitch, a.speed + (c.speed - a.speed) * t, r.crouched, (s.flags & PF.GROUNDED) !== 0, (s.flags & PF.SLIDING) !== 0);
      const slot = snapSlot(s.flags);
      if (slot !== r.slot) {
        r.slot = slot;
        r.avatar.setWeapon(slot);
      }

      const mate = r.team === this.myTeam;
      const dist = cam.distanceTo(this.pos);
      if (!mate && r.avatar.root.visible) {
        let seen = false;
        const a2 = this.tmpA.copy(this.pos).sub(cam);
        if (a2.dot(this.tmpFwd) > 0) {
          const headY = r.crouched ? 1.0 : 1.6;
          seen = !los || los(cam, this.tmpA.set(this.pos.x, this.pos.y + headY, this.pos.z)) || los(cam, this.tmpA.set(this.pos.x, this.pos.y + headY - 0.6, this.pos.z));
        }
        r.avatar.tagTarget = seen ? 1 : 0;
      }
      r.avatar.updateTag(dt, mate, dist);
    }
  }

  /** Held loadout slot of a player (shot sound family). */
  slotOf(id: number): number {
    return this.remotes.get(id)?.slot ?? 0;
  }

  /**
   * Predicted hit test against enemies at their rendered positions — the same poses the server
   * rewinds to (renderTick), so instant hitmarkers almost always match the server's verdict.
   */
  hitTest(o: THREE.Vector3, d: THREE.Vector3, maxT: number, pad: number): { id: number; t: number; head: boolean } | null {
    let best: { id: number; t: number; head: boolean } | null = null;
    for (const r of this.remotes.values()) {
      if (r.dead || r.team === this.myTeam) continue;
      const hit = rayHitPlayer(o, d, maxT, { x: r.pos.x, y: r.pos.y, z: r.pos.z, crouched: r.crouched }, pad);
      if (hit && (!best || hit.t < best.t)) best = { id: r.id, t: hit.t, head: hit.head };
    }
    return best;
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
