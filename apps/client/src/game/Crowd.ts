import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { PLAYER_MOVE_FILTER } from '@blockops/shared';
import { Character, type CharacterAnim } from '../render/character/Character.ts';
import { DEFAULT_SKINS, defaultSkinTexture } from '../render/character/DefaultSkins.ts';
import { NameTags, TAG_FAR_DIST } from '../ui/NameTags.ts';
import type { Physics } from './Physics.ts';

/**
 * CH6 stress test (practice, F6 or `?crowd=N`): N fake players around you, the full per-player cost of a 16-player
 * match without a server. Each one: its own skinned character (default skins, team looks), a real loadout weapon,
 * name tag with line-of-sight rays, and the whole animation set (walk / run / sprint / crouch, strafe, aim, fire with
 * tracers and positional sound, reload, bolt / pump, weapon switch, knife slash / stab). They wander on the map near
 * you (ground + wall rays against the map only) so they stay on screen.
 */
const GUNS = ['kv47', 'r4', 'bx', 'longbow', 'sparrow', 'breacher', 'auto12', 'buzz5', 'hornet'];
const PISTOLS = ['service', 'g18', 'handcannon', 'whisper', 'sixer'];
const NAMES = ['Rook', 'Viper', 'Ghost', 'Blaze', 'Echo', 'Nova', 'Hex', 'Atlas', 'Jinx', 'Kilo', 'Mako', 'Onyx', 'Pike', 'Raze', 'Sable', 'Taro', 'Volt', 'Wren', 'Zed', 'Ivy'];
const SPEED = { walk: 3, run: 6.2, sprint: 8.4, crouch: 2.2 } as const;
type Gait = keyof typeof SPEED;
const GAITS: Gait[] = ['walk', 'run', 'run', 'sprint', 'sprint', 'crouch'];
const TAG_ID0 = 10_000;

interface Bot {
  id: number;
  char: Character;
  team: number;
  pos: THREE.Vector3;
  goal: THREE.Vector3;
  yaw: number;
  pitch: number;
  gait: Gait;
  /** Seconds until the next decision (new goal / gait / action). */
  think: number;
  /** Firing burst: seconds left and time to the next shot. */
  burst: number;
  nextShot: number;
  ammo: number;
  reload: number;
  weapons: [string, string, string];
  slot: number;
  anim: CharacterAnim;
  strafe: number;
}

export type CrowdShot = (from: THREE.Vector3, to: THREE.Vector3, weaponId: string) => void;
export type CrowdLos = (from: THREE.Vector3, to: THREE.Vector3) => boolean;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;

export class Crowd {
  readonly group = new THREE.Group();
  readonly tags = new NameTags();
  private bots: Bot[] = [];
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpC = new THREE.Vector3();
  private tmpFwd = new THREE.Vector3();
  private tmpNdc = new THREE.Vector3();
  private center = new THREE.Vector3();

  constructor(
    private physics: Physics,
    count: number,
    center: THREE.Vector3,
    private onShot: CrowdShot,
  ) {
    this.center.copy(center);
    for (let i = 0; i < count; i++) {
      const team = i % 2;
      const skins = DEFAULT_SKINS.filter((s) => s.id !== 'dummy' && (team === 1 ? s.side === 'operator' : s.side !== 'operator'));
      const skin = pick(skins.length ? skins : DEFAULT_SKINS);
      const char = new Character(defaultSkinTexture(skin.id));
      const weapons: [string, string, string] = [pick(GUNS), pick(PISTOLS), 'karambit'];
      const slot = Math.random() < 0.15 ? 1 : Math.random() < 0.1 ? 2 : 0;
      char.setWeapon(weapons[slot]!);
      const pos = new THREE.Vector3();
      if (!this.findSpot(pos, 3, 18)) pos.copy(center);
      const b: Bot = {
        id: TAG_ID0 + i, char, team, pos, goal: pos.clone(), yaw: rand(-Math.PI, Math.PI), pitch: 0, gait: 'run',
        think: rand(0, 1.5), burst: 0, nextShot: 0, ammo: 30, reload: 0, weapons, slot,
        anim: { moveX: 0, moveZ: -1, sprinting: false, ads: false, reloading: false }, strafe: 0,
      };
      this.tags.setIdentity(b.id, `${NAMES[i % NAMES.length]}${i >= NAMES.length ? i : ''}`, team);
      this.bots.push(b);
      this.group.add(char.root);
    }
  }

  get count() {
    return this.bots.length;
  }

  /** Ground height under (x, z) from up to 3 m above `y`, map only; NaN if none within 6 m. */
  private groundAt(x: number, y: number, z: number): number {
    const r = this.ray;
    r.origin.x = x; r.origin.y = y + 3; r.origin.z = z;
    r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
    const hit = this.physics.world.castRay(r, 6, true, undefined, PLAYER_MOVE_FILTER);
    return hit ? y + 3 - hit.timeOfImpact : NaN;
  }

  /** Map hit along a segment (map only); distance or -1. */
  private wallAhead(from: THREE.Vector3, dx: number, dz: number, len: number): number {
    const r = this.ray;
    r.origin.x = from.x; r.origin.y = from.y + 0.5; r.origin.z = from.z;
    r.dir.x = dx; r.dir.y = 0; r.dir.z = dz;
    const hit = this.physics.world.castRay(r, len, true, undefined, PLAYER_MOVE_FILTER);
    return hit ? hit.timeOfImpact : -1;
  }

  /** First map hit from `from` toward `to` (map only): shortens `to` to the hit; true if something was in the way. */
  private clipToMap(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const r = this.ray;
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.01) return false;
    r.origin.x = from.x; r.origin.y = from.y; r.origin.z = from.z;
    r.dir.x = dx / len; r.dir.y = dy / len; r.dir.z = dz / len;
    const hit = this.physics.world.castRay(r, len, true, undefined, PLAYER_MOVE_FILTER);
    if (!hit) return false;
    to.set(from.x + r.dir.x * hit.timeOfImpact, from.y + r.dir.y * hit.timeOfImpact, from.z + r.dir.z * hit.timeOfImpact);
    return true;
  }

  /** A random standable spot 'min'..'max' m from the centre (the player). */
  private findSpot(out: THREE.Vector3, min: number, max: number): boolean {
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * Math.PI * 2, d = rand(min, max);
      const x = this.center.x + Math.cos(a) * d, z = this.center.z + Math.sin(a) * d;
      const g = this.groundAt(x, this.center.y, z);
      if (!Number.isNaN(g)) {
        out.set(x, g, z);
        return true;
      }
    }
    return false;
  }

  private setSlot(b: Bot, slot: number) {
    if (b.slot === slot) return;
    b.slot = slot;
    b.char.setWeapon(b.weapons[slot]!);
    b.ammo = slot === 1 ? 12 : 30;
  }

  /** Simulate and pose everyone; `camera` = you (they aim and shoot near you; tags project with it). */
  update(dt: number, camera: THREE.Camera, los: CrowdLos | null) {
    camera.updateMatrixWorld();
    camera.getWorldDirection(this.tmpFwd);
    const cam = camera.position;
    this.center.set(cam.x, cam.y - 1.6, cam.z);
    for (const b of this.bots) {
      // ---- decisions
      b.think -= dt;
      if (b.think <= 0) {
        b.think = rand(1.2, 3.5);
        b.gait = pick(GAITS);
        b.strafe = Math.random() < 0.35 ? (Math.random() < 0.5 ? -1 : 1) : 0;
        if (b.pos.distanceTo(this.center) > 28 || b.pos.distanceTo(b.goal) < 1 || Math.random() < 0.5) this.findSpot(b.goal, 4, 20);
        const r = Math.random();
        if (r < 0.08) this.setSlot(b, (b.slot + 1) % 3);
        else if (r < 0.14 && b.slot === 2) this.setSlot(b, 0);
        if (b.slot < 2 && b.reload <= 0 && b.burst <= 0 && Math.random() < 0.55) {
          b.burst = rand(0.4, 1.4);
          b.nextShot = 0;
        }
      }
      // ---- movement toward the goal (stop to aim while shooting, sometimes strafe)
      const shooting = b.burst > 0 && b.slot < 2;
      let dx = b.goal.x - b.pos.x, dz = b.goal.z - b.pos.z;
      const dl = Math.hypot(dx, dz);
      let speed = dl > 0.5 ? SPEED[shooting ? 'walk' : b.gait] : 0;
      if (shooting && b.strafe === 0) speed = 0;
      if (speed > 0) {
        dx /= dl; dz /= dl;
        if (b.strafe !== 0) { const t = dx; dx = -dz * b.strafe; dz = t * b.strafe; }
        const step = speed * dt;
        const wall = this.wallAhead(b.pos, dx, dz, step + 0.4);
        const nx = b.pos.x + dx * step, nz = b.pos.z + dz * step;
        const g = wall < 0 ? this.groundAt(nx, b.pos.y, nz) : NaN;
        if (Number.isNaN(g) || Math.abs(g - b.pos.y) > 0.7) {
          speed = 0;
          this.findSpot(b.goal, 4, 20);
          b.think = Math.min(b.think, 0.4);
        } else {
          b.pos.set(nx, g, nz);
        }
      }
      // ---- facing: at you while shooting / knifing up close, else along the path
      const tx = cam.x - b.pos.x, tz = cam.z - b.pos.z;
      const toYou = Math.atan2(-tx, -tz);
      const want = shooting || (b.slot === 2 && Math.hypot(tx, tz) < 6) ? toYou : speed > 0 && b.strafe === 0 ? Math.atan2(-dx, -dz) : b.yaw;
      b.yaw += shortestAngle(b.yaw, want) * Math.min(1, dt * 8);
      b.pitch += ((shooting ? Math.atan2(cam.y - (b.pos.y + 1.5), Math.hypot(tx, tz)) : 0) - b.pitch) * Math.min(1, dt * 6);
      // ---- move direction in the bot's frame (x right, z back), like RemotePlayers
      if (speed > 0) {
        const cy = Math.cos(b.yaw), sy = Math.sin(b.yaw);
        b.anim.moveX = dx * cy - dz * sy;
        b.anim.moveZ = dx * sy + dz * cy;
      }
      // ---- actions
      if (b.reload > 0) {
        b.reload -= dt;
        if (b.reload <= 0) b.ammo = b.slot === 1 ? 12 : 30;
      }
      if (shooting) {
        b.burst -= dt;
        b.nextShot -= dt;
        if (b.nextShot <= 0 && b.reload <= 0) {
          // Like a real player: only shoot with a clear line to you, from a muzzle that isn't through a wall, and the
          // tracer stops at the first wall.
          const eye = this.tmpA.set(b.pos.x, b.pos.y + 1.5, b.pos.z);
          const muzzle = this.tmpC.set(b.pos.x - Math.sin(b.yaw) * 0.6, b.pos.y + 1.35, b.pos.z - Math.cos(b.yaw) * 0.6);
          if (this.clipToMap(eye, this.tmpB.set(cam.x, cam.y - 0.3, cam.z)) || this.clipToMap(eye, muzzle)) {
            b.nextShot = 0.2;
          } else {
            b.char.fire();
            const from = this.tmpA.copy(muzzle);
            // Near-misses around you (they never hit).
            const to = this.tmpB.set(cam.x + rand(-1.5, 1.5), cam.y + rand(-0.8, 0.8), cam.z + rand(-1.5, 1.5));
            to.sub(from).multiplyScalar(1.6).add(from);
            this.clipToMap(from, to);
            this.onShot(from, to, b.weapons[b.slot]!);
            if (--b.ammo <= 0) {
              b.reload = b.slot === 1 ? 2.2 : 2.8;
              b.burst = 0;
            }
          }
        }
      } else if (b.slot === 2 && Math.random() < dt * 0.8) {
        b.char.swing(Math.random() < 0.35);
      }
      b.anim.sprinting = !shooting && b.gait === 'sprint' && speed > 0 && b.strafe === 0;
      b.anim.ads = shooting && b.slot === 0;
      b.anim.reloading = b.reload > 0;
      const crouched = b.gait === 'crouch' && !shooting;
      b.char.update(dt, b.pos, b.yaw, b.pitch, speed, crouched, true, false, b.anim);
      this.updateTag(b, dt, camera, los, crouched);
    }
  }

  private updateTag(b: Bot, dt: number, camera: THREE.Camera, los: CrowdLos | null, crouched: boolean) {
    const cam = camera.position;
    const p = b.pos;
    const mate = b.team === 0;
    const inFront = this.tmpA.copy(p).sub(cam).dot(this.tmpFwd) > 0;
    const headY = crouched ? 1.0 : 1.6;
    let target = 0;
    if (inFront) {
      if (mate) target = 1;
      else if (!los || los(cam, this.tmpA.set(p.x, p.y + headY, p.z)) || los(cam, this.tmpA.set(p.x, p.y + headY - 0.6, p.z))) target = 1;
    }
    const far = cam.distanceTo(p) > TAG_FAR_DIST;
    const ndc = this.tmpNdc.set(p.x, p.y + headY + 0.5, p.z).project(camera);
    const onScreen = inFront && ndc.z < 1 && Math.abs(ndc.x) < 1.1 && Math.abs(ndc.y) < 1.1;
    this.tags.update(b.id, dt, onScreen, (ndc.x * 0.5 + 0.5) * window.innerWidth, (0.5 - ndc.y * 0.5) * window.innerHeight, target, far, !mate);
  }

  dispose() {
    for (const b of this.bots) {
      this.group.remove(b.char.root);
      b.char.dispose();
    }
    this.bots = [];
    this.tags.clear();
  }
}

function shortestAngle(from: number, to: number) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
