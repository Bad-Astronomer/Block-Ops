import * as THREE from 'three';
import { RAIL_PAIRS } from '../game/WeaponCatalog.ts';
import { DEFAULT_GRENADES, DEFAULT_LOADOUT, PF, PLAYER, TICK_RATE, rayHitPlayer, snapSlot, type AttachmentSet, type HitZone, type LoadoutIds, type GrenadeIds, type RosterEntry, type SnapshotMsg } from '@blockops/shared';
import { Character, type CharacterAnim } from '../render/character/Character.ts';
import { skinStore } from './Skins.ts';
import { NameTags, TAG_FAR_DIST } from '../ui/NameTags.ts';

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
  avatar: Character;
  buf: Sample[];
  team: number;
  /** Last rendered pose (for predicted hit tests). */
  pos: THREE.Vector3;
  crouched: boolean;
  dead: boolean;
  /** Held loadout slot (from snapshot flags) and the player's loadout (roster). */
  slot: number;
  loadout: LoadoutIds;
  /** Grenade picks (slots 3 / 4 models). */
  nades: GrenadeIds;
  suppressed: boolean;
  att: [AttachmentSet, AttachmentSet];
  /** Rail state from snapshot flags + the last rendered aim (for beams / light cones). */
  laser: boolean;
  light: boolean;
  yaw: number;
  pitch: number;
  /** Animation input (reused every frame), the last rendered position (for the move direction) and swing edge. */
  anim: CharacterAnim;
  lastPos: THREE.Vector3;
  swinging: boolean;
  /** Drawn this far down (deep mud in Zombies). */
  sink: number;
  /** Killed (death message) but the snapshots drawn still show them alive: hidden until they catch up. */
  diedEarly: boolean;
}

/**
 * Other players: snapshot buffer + interpolation on a server-tick timeline.
 * The client estimates the current server tick from snapshot arrival times and
 * renders everyone INTERP_DELAY_TICKS behind it.
 */
export class RemotePlayers {
  readonly group = new THREE.Group();
  private remotes = new Map<number, Remote>();
  /** Zombies: how far to draw a player sunk at (x, y) (deep mud), or null outside Zombies. */
  sinkAt: ((x: number, y: number) => number) | null = null;
  private tickOffset: number | null = null;
  private pos = new THREE.Vector3();
  private clock = 0;
  private tmpA = new THREE.Vector3();
  private tmpFwd = new THREE.Vector3();
  private tmpNdc = new THREE.Vector3();
  readonly tags = new NameTags();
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
        r = { id, avatar: new Character(skinStore.look(id, info?.team ?? 0).tex, skinStore.look(id, info?.team ?? 0).slim), buf: [], team: info?.team ?? 0, pos: new THREE.Vector3(x, y, z), crouched: false, dead: false, slot: 0, loadout: info?.loadout ?? [...DEFAULT_LOADOUT], nades: info?.nades ?? [...DEFAULT_GRENADES], suppressed: false, att: info?.att ?? [{}, {}], laser: false, light: false, yaw: 0, pitch: 0, anim: { moveX: 0, moveZ: -1, sprinting: false, ads: false, reloading: false, cooking: false }, lastPos: new THREE.Vector3(x, y, z), swinging: false, sink: 0, diedEarly: false };
        this.tags.setIdentity(id, info?.name ?? `Player ${id}`, r.team);
        // Show their real weapon + optic straight away (not only after their first slot switch).
        r.avatar.setWeapon(this.weaponIdOf(r));
        r.avatar.setOptic(this.opticOf(r));
        r.avatar.setGrip(this.gripOf(r));
        r.avatar.setRail(this.railOf(r));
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
    this.tags.myTeam = this.myTeam; // name tag colours are relative to your team
    for (const [id, r] of this.remotes) {
      const info = roster.get(id);
      if (!info) this.remove(id, r);
      else {
        if (r.team !== info.team) {
          r.team = info.team;
          const look = skinStore.look(id, info.team); // team outfit changes with the team
          r.avatar.setSkin(look.tex, look.slim);
        }
        if (info.loadout) r.loadout = info.loadout;
        if (info.nades) r.nades = info.nades;
        if (info.att) r.att = info.att;
        r.avatar.setWeapon(this.weaponIdOf(r));
        r.avatar.setOptic(this.opticOf(r));
        r.avatar.setGrip(this.gripOf(r));
        r.avatar.setRail(this.railOf(r));
        this.tags.setIdentity(id, info.name, info.team);
      }
    }
  }

  private remove(id: number, r: Remote) {
    this.group.remove(r.avatar.root);
    r.avatar.dispose();
    this.tags.remove(id);
    this.remotes.delete(id);
  }

  /**
   * Pose everyone for this frame. Name tags (screen space): teammates always (even through walls);
   * enemies while they're in front of the camera with a clear line of sight to their head or chest
   * (2 cheap map rays each). Beyond TAG_FAR_DIST a tag collapses to its arrow unless you aim at them.
   */
  private skinVersion = -1;

  update(dt: number, camera: THREE.Camera, los: LosTest | null) {
    if (this.tickOffset === null) return;
    if (this.skinVersion !== skinStore.version) {
      // A skin arrived or changed (decoded off the frame loop): re-dress everyone; only changed looks swap textures.
      this.skinVersion = skinStore.version;
      for (const [id, r] of this.remotes) {
        const look = skinStore.look(id, r.team);
        r.avatar.setSkin(look.tex, look.slim);
      }
    }
    camera.updateMatrixWorld(); // tags project with this frame's camera (no one-frame lag when turning)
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
      // Movement direction in the player's own frame (x right, z back), from the interpolated motion.
      const an = r.anim;
      const vx = this.pos.x - r.lastPos.x, vz = this.pos.z - r.lastPos.z;
      const vl = Math.hypot(vx, vz);
      if (vl > 0.002) {
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        an.moveX = (vx * cy - vz * sy) / vl;
        an.moveZ = (vx * sy + vz * cy) / vl;
      }
      r.lastPos.copy(this.pos);
      an.sprinting = (s.flags & PF.SPRINTING) !== 0;
      an.ads = (s.flags & PF.ADS) !== 0;
      an.reloading = (s.flags & PF.RELOADING) !== 0;
      // Grenade: pin pulled → wind-up; let go (still alive, still on the grenade) → the throw.
      const cooking = (s.flags & PF.COOKING) !== 0;
      if (an.cooking && !cooking && (s.flags & PF.DEAD) === 0 && snapSlot(s.flags) >= 3) r.avatar.throwNade();
      an.cooking = cooking;
      const swinging = (s.flags & PF.SWING) !== 0;
      if (swinging && !r.swinging) r.avatar.swing((s.flags & PF.STAB) !== 0);
      r.swinging = swinging;
      r.pos.copy(this.pos);
      // Zombies: drawn sunk into deep mud (the body itself stays where it is).
      if (this.sinkAt) {
        r.sink += (this.sinkAt(this.pos.x, this.pos.y) - r.sink) * Math.min(1, dt * 4);
        this.pos.y -= r.sink;
      }
      r.crouched = (s.flags & PF.CROUCHED) !== 0;
      r.dead = (s.flags & PF.DEAD) !== 0;
      if (r.dead) r.diedEarly = false; // (the snapshots have caught up with the death message)
      // Dead players vanish (the cube burst plays instead); spawn-protected players shimmer.
      const protectedNow = (s.flags & PF.PROTECTED) !== 0;
      r.avatar.root.visible = !r.dead && !r.diedEarly && r.id !== this.hideBodyOf && !this.blown.has(r.id) && (!protectedNow || Math.sin(this.clock * 30) > -0.3);
      if (this.mountGrips?.(r.id, this.gripL, this.gripR)) r.avatar.setMounted(this.gripL, this.gripR);
      else r.avatar.setMounted(null);
      r.avatar.update(dt, this.pos, yaw, pitch, a.speed + (c.speed - a.speed) * t, r.crouched, (s.flags & PF.GROUNDED) !== 0, (s.flags & PF.SLIDING) !== 0, an);
      r.yaw = yaw;
      r.pitch = pitch;
      r.laser = (s.flags & PF.LASER) !== 0;
      r.light = (s.flags & PF.LIGHT) !== 0;
      const sup = (s.flags & PF.SUPPRESSED) !== 0;
      if (sup !== r.suppressed) {
        r.suppressed = sup;
        r.avatar.setSuppressed(sup);
      }
      const slot = snapSlot(s.flags);
      if (slot !== r.slot) {
        r.slot = slot;
        r.avatar.setWeapon(this.weaponIdOf(r));
        r.avatar.setOptic(this.opticOf(r));
        r.avatar.setGrip(this.gripOf(r));
        r.avatar.setRail(this.railOf(r));
      }

      this.updateTag(r, dt, camera, los);
    }
  }

  /** Spectating: the player we're following has no name tag over their head (it would sit in the middle of the view). */
  hideTagOf = 0;
  /** First-person spectating: we're behind their eyes, so their own body isn't drawn. */
  hideBodyOf = 0;

  /**
   * Spectating (docs/design/SPECTATOR.md): where player `id` is drawn this frame (interpolated exactly as update()
   * does, so the camera never lags their body by a frame) and where they look. False if they aren't here or are dead.
   * No allocation.
   */
  viewOf(id: number, out: { pos: THREE.Vector3; yaw: number; pitch: number; crouched: boolean }): boolean {
    const r = this.remotes.get(id);
    if (!r || r.dead || !r.buf.length || this.tickOffset === null) return false;
    const b = r.buf;
    const renderTick = performance.now() / MS_PER_TICK + this.tickOffset - INTERP_DELAY_TICKS;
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
    if (Math.hypot(c.x - a.x, c.z - a.z) > 5) t = t < 0.5 ? 0 : 1;
    out.pos.set(a.x + (c.x - a.x) * t, a.y + (c.y - a.y) * t - r.sink, a.z + (c.z - a.z) * t);
    out.yaw = a.yaw + shortestAngle(a.yaw, c.yaw) * t;
    out.pitch = a.pitch + (c.pitch - a.pitch) * t;
    out.crouched = r.crouched;
    return true;
  }

  private updateTag(r: Remote, dt: number, camera: THREE.Camera, los: LosTest | null) {
    const cam = camera.position;
    const p = this.pos;
    const mate = r.team === this.myTeam;
    const inFront = this.tmpA.copy(p).sub(cam).dot(this.tmpFwd) > 0;
    const headY = r.crouched ? 1.0 : 1.6;
    let target = 0;
    if (!r.dead && inFront && r.id !== this.hideTagOf) {
      if (mate) target = 1;
      else if (!los || los(cam, this.tmpA.set(p.x, p.y + headY, p.z)) || los(cam, this.tmpA.set(p.x, p.y + headY - 0.6, p.z))) target = 1;
    }
    const dist = cam.distanceTo(p);
    let far = dist > TAG_FAR_DIST;
    if (far && target > 0) {
      // Aiming at a far player brings their name back (generous pad: they're small at range).
      const hit = rayHitPlayer(cam, this.tmpFwd, dist + 3, { x: p.x, y: p.y, z: p.z, crouched: r.crouched }, 0.15 + dist * 0.006);
      if (hit) far = false;
    }
    // Anchor just above the head, projected to CSS pixels.
    const ndc = this.tmpNdc.set(p.x, p.y + headY + 0.5, p.z).project(camera);
    const onScreen = inFront && ndc.z < 1 && Math.abs(ndc.x) < 1.1 && Math.abs(ndc.y) < 1.1;
    const x = (ndc.x * 0.5 + 0.5) * window.innerWidth;
    const y = (0.5 - ndc.y * 0.5) * window.innerHeight;
    this.tags.update(r.id, dt, onScreen, x, y, target, far, !mate);
  }

  private railOf(r: Remote): string | null {
    return r.slot < 2 ? (r.att[r.slot]?.rail ?? null) : null;
  }

  /** Visible lasers / switched-on lights of other players: emitter position, aim direction, rail id. */
  /** Zombies: is player `id` on a machine gun (their torch then shines from their eyes along it). */
  mounted: ((id: number) => boolean) | null = null;
  /** Zombies: the grips (world) of the machine gun player `id` is on, into `l` / `r`; false if they're not on one. */
  mountGrips: ((id: number, l: THREE.Vector3, r: THREE.Vector3) => boolean) | null = null;
  private gripL = new THREE.Vector3();
  private gripR = new THREE.Vector3();

  forEachRail(cb: (from: THREE.Vector3, dir: THREE.Vector3, railId: string, laser: boolean, light: boolean) => void) {
    for (const r of this.remotes.values()) {
      if (r.dead || !r.avatar.root.visible || (!r.laser && !r.light)) continue;
      const railId = this.railOf(r);
      if (!railId) continue;
      if (this.mounted?.(r.id)) {
        if (!r.light) continue;
        const cp = Math.cos(r.pitch);
        this.railDir.set(-Math.sin(r.yaw) * cp, Math.sin(r.pitch), -Math.cos(r.yaw) * cp);
        this.railFrom.copy(r.pos).addScaledVector(this.railDir, 0.12);
        this.railFrom.y += PLAYER.standEye + 0.12;
        const pair = RAIL_PAIRS[railId];
        const id = pair ? (pair.right ?? pair.left ?? railId) : railId;
        cb(this.railFrom, this.railDir, id, false, true);
        continue;
      }
      const pair = RAIL_PAIRS[railId];
      if (pair) {
        // The Twins: each pistol's own part, along its own barrel.
        for (const left of [false, true]) {
          const part = left ? pair.left : pair.right;
          if (!part || !r.avatar.railEmitterWorld(this.railFrom, left)) continue;
          r.avatar.barrelDirWorld(this.railDir, left);
          const laser = part.startsWith('laser');
          cb(this.railFrom, this.railDir, part, laser && r.laser, !laser && r.light);
        }
        continue;
      }
      if (!r.avatar.railEmitterWorld(this.railFrom)) continue;
      // Along their gun's barrel (follows their run / reload poses), like your own laser.
      r.avatar.barrelDirWorld(this.railDir);
      cb(this.railFrom, this.railDir, railId, r.laser, r.light);
    }
  }
  private railFrom = new THREE.Vector3();
  private railDir = new THREE.Vector3();

  private gripOf(r: Remote): string | null {
    return r.slot < 2 ? (r.att[r.slot]?.underbarrel ?? null) : null;
  }

  private opticOf(r: Remote): string | null {
    return r.slot < 2 ? (r.att[r.slot]?.optic ?? null) : null;
  }

  private weaponIdOf(r: Remote): string {
    if (r.slot >= 3) return r.nades[r.slot - 3] ?? 'frag';
    return r.slot === 2 ? 'karambit' : (r.loadout[r.slot] ?? 'kv47');
  }

  /** Everyone's map marker data (minimap): id, position, yaw, team, dead. No allocation. */
  forEachMarker = (cb: (id: number, x: number, z: number, yaw: number, team: number, dead: boolean) => void) => {
    for (const r of this.remotes.values()) cb(r.id, r.pos.x, r.pos.z, r.yaw, r.team, r.dead);
  };

  /** End-of-match finale: players already blown up (hidden until the next match). */
  readonly blown = new Set<number>();

  /**
   * A death message came in: hide them now, with their cube burst. Players are drawn ~100 ms back, so their body would
   * otherwise stand there through the burst until the snapshots catch up.
   */
  markDead(id: number) {
    const r = this.remotes.get(id);
    if (r) r.diedEarly = true;
  }

  /** Dead as far as the screen goes: dead in the snapshots drawn, or killed and waiting for them to catch up. */
  isGone(id: number): boolean {
    const r = this.remotes.get(id);
    return !r || r.dead || r.diedEarly;
  }

  /** Is this player dead right now (as of the latest snapshot)? */
  isDead(id: number): boolean {
    return this.remotes.get(id)?.dead ?? false;
  }

  private highlighted = 0;
  /** Killcam: tint one player red (0 = nobody). */
  setHighlight(id: number) {
    if (id === this.highlighted) return;
    this.remotes.get(this.highlighted)?.avatar.setHighlight(false);
    this.highlighted = id;
    this.remotes.get(id)?.avatar.setHighlight(true);
  }

  /** Whether a player's gun has its suppressor on (quiet shot, no tracer). */
  /** Another player fired (third-person kick, bolt / pump cycle). */
  onShot(id: number) {
    this.remotes.get(id)?.avatar.fire();
  }

  suppressedOf(id: number): boolean {
    return this.remotes.get(id)?.suppressed ?? false;
  }

  /** Weapon a player is holding right now (shot sound family). */
  weaponOf(id: number): string {
    const r = this.remotes.get(id);
    return r ? this.weaponIdOf(r) : 'kv47';
  }

  /**
   * Predicted hit test against enemies at their rendered positions — the same poses the server
   * rewinds to (renderTick), so instant hitmarkers almost always match the server's verdict.
   */
  hitTest(o: THREE.Vector3, d: THREE.Vector3, maxT: number, pad: number): { id: number; t: number; head: boolean; zone: HitZone } | null {
    let best: { id: number; t: number; head: boolean; zone: HitZone } | null = null;
    for (const r of this.remotes.values()) {
      if (r.dead || r.team === this.myTeam) continue;
      const hit = rayHitPlayer(o, d, maxT, { x: r.pos.x, y: r.pos.y, z: r.pos.z, crouched: r.crouched }, pad);
      if (hit && (!best || hit.t < best.t)) best = { id: r.id, t: hit.t, head: hit.head, zone: hit.zone };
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
    this.tags.clear();
    this.tickOffset = null;
  }
}

function shortestAngle(from: number, to: number) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
