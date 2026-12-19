import * as THREE from 'three';
import { FINALE, MAJOR_RIPPLE, MG_POSTS, ZOMBIE_STATS, ZState, groundHeight, readZSnap, type ZRec } from '@blockops/shared';
import { Zombie, type ZombieKind } from '../render/zombies/Zombie.ts';
import { MAJOR_ASH_COAT, Major, type MajorSkin } from '../render/zombies/Major.ts';
import type { Effects } from '../render/Effects.ts';
import { enableFlashlights, pointLights } from '../render/Flashlights.ts';
import { VOICE_TYPES, rollRate, type DarkStyle, type ZPool } from '../audio/ZombieVoice.ts';
import type { MovingVoice, ZGroup } from '../audio/Sfx.ts';

/** What the horde sounds like (audio/Sfx.ts zombie section); set by Game. Positions are world, `dist` from you. */
export interface ZombieSounds {
  /** Returns a handle that moves the sound with its zombie (null if it didn't play). */
  voice(pool: ZPool, style: DarkStyle, x: number, y: number, z: number, dist: number, rate: number, gain: number, group: ZGroup | null): MovingVoice | null;
  breath(x: number, y: number, z: number): void;
  step(x: number, y: number, z: number, dist: number, heavy: number): void;
  /** The Major's slam: the bang, the shockwave, the tail (`size` < 1: a smaller one). */
  slam(x: number, y: number, z: number, dist: number, size?: number): void;
  /** A Gasser bursting. */
  burst(x: number, y: number, z: number, dist: number): void;
  /** One fragment of the horde's murmur (round 11). */
  grain(x: number, y: number, z: number, dist: number, gain: number): void;
  /** The finale Major's entrance: the crater stirring (`dur` s), him heaving himself out, his scream. */
  majorStir(x: number, y: number, z: number, dist: number, dur: number): void;
  majorClimb(x: number, y: number, z: number, dist: number): void;
  majorScream(x: number, y: number, z: number, dist: number): void;
  /** The second phase: the machete's swish through the air (`big`: the wide slash, not a quick cut). */
  majorSlash(x: number, y: number, z: number, dist: number, big: boolean): void;
}

/**
 * The finale Major's entrance (owner, 2026-12-18: he just popped in): the ground shakes (camera jitter, radians at the
 * crater; less the further you are), an ember glow comes up out of the crater and mud keeps spraying up from it.
 */
const QUAKE = { stir: 0.022, rise: 0.035, heave: 0.07, scream: 0.06, falloff: 22 } as const;
const EMBER = 0xff5a2a;
/** The Major's skin (render/zombies/Major.ts MAJOR_SKINS; the owner's pick). */
const MAJOR_SKIN: MajorSkin = 'ash';

/**
 * The Major's slam ripple (MAJOR_RIPPLE; owner, 2026-12-18: like a Minecraft slam): mud blocks laid out in rings round
 * where the club landed, sunk just under the ground; as the ring goes out through them each jumps up and falls back.
 * One instanced mesh per ripple (two in the pool), only updated while it runs.
 */
const RIPPLE_STEP = 0.62, RIPPLE_CUBE = 0.56, RIPPLE_LIFT = 0.62;
const RIPPLE_SPOTS: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  for (let r = 1.2; r <= MAJOR_RIPPLE.range; r += RIPPLE_STEP) {
    const n = Math.ceil((2 * Math.PI * r) / RIPPLE_STEP);
    const off = Math.random() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const a = off + (k / n) * Math.PI * 2;
      out.push([Math.sin(a) * r, Math.cos(a) * r, r]);
    }
  }
  return out;
})();
interface Ripple { mesh: THREE.InstancedMesh; base: Float32Array; x: number; z: number; t: number; on: boolean; spin: Float32Array; range: number }

/** Stride per footstep (m) by kind; heavy ones (Brute 1, Major 2) thump. */
const STRIDE: Record<string, number> = { sprinter: 1.1, crawler: 0.5, brute: 1.3, major: 2.1 };
const HEAVY: Record<string, number> = { brute: 1, major: 2 };
/** A surge (owner: they climb out together at one spot): this many rising within SURGE_WINDOW s and SURGE_R m. */
const SURGE_N = 5, SURGE_WINDOW = 1.2, SURGE_R = 9;
/**
 * The horde's murmur (owner, round 11: big hordes sounded like a few moans on repeat): with at least CROWD_MIN zombies
 * within CROWD_R m, short fragments of voices keep coming from random ones among them, faster the more there are.
 */
const CROWD_MIN = 6, CROWD_R = 35, CROWD_MAX = 128;
/**
 * A runner on the hunt screams without a break (owner: high, long, and you hear it rush at you, louder and louder): the
 * next scream starts at this share of the last one's length, and the scream follows the runner while it plays.
 */
const RUN_OVERLAP = 0.85;

/**
 * Zombies test mode, client side (TRD-006): draws the server's horde from 'zsnap' (20 Hz) and plays its 'zev' events
 * (swipes, lunges, deaths with head-offs, blood). Positions are smoothed toward the latest snapshot. Each zombie is
 * built from the server's seed, so everyone sees the same skin, injuries and headgear.
 */
interface View {
  slot: number;
  seed: number;
  kind: string;
  z: Zombie | null;
  boss: Major | null;
  root: THREE.Group;
  x: number; y: number; zz: number; yaw: number;
  tx: number; ty: number; tz: number; tyaw: number;
  speed: number;
  state: number;
  seen: number;
  dead: boolean;
  /** Sound timers (s): next voice, next footstep, next breath; it has already screamed on spotting you (sprinters). */
  vt: number;
  st: number;
  bt: number;
  /** Next scream while running at you (sprinters), and the one playing now (it follows the runner). */
  rt: number;
  scream: MovingVoice | null;
  spotted: boolean;
}

const BLOOD = [0x4a0c0c, 0x6e1010, 0x2a0606];
const MUD = [0x3a3128, 0x2c251e, 0x4a3d30, 0x3a3128, 0x241e18, 0x4a3d30];
/** Share of ordinary (head-on) deaths that still burst into blocks (owner: far rarer than before; head pops always do). */
const BODY_BURST = 0.08;
const UP = new THREE.Vector3(0, 1, 0);

/** Spread the server's small sequential seeds over the whole RNG range (so skins etc. vary). */
function hashSeed(n: number): number {
  let x = Math.imul(n | 0, 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  return (x % 2147483646) + 1;
}

export class ZombiesClient {
  readonly group = enableFlashlights(new THREE.Group(), { deep: true });
  private views = new Map<number, View>();
  private snapN = 0;
  private tmp = new THREE.Vector3();
  private lantern = new THREE.Vector3();
  sounds: ZombieSounds | null = null;
  /** Where you are (last update), for sounds that start between frames. */
  private cam = new THREE.Vector3();
  /** Surge detection: rises counted in the current window, their summed position, when the window opened. */
  private rise = { n: 0, x: 0, z: 0, t: 0, cool: 0 };
  /** A burrowing Sapper's trail: time to its next spray of mud, by slot. */
  private trail = new Map<number, number>();
  private clock = 0;
  /** This frame's crowd near you (reused arrays: no allocation per frame) and the time to its next murmur. */
  private crowdX = new Float32Array(CROWD_MAX);
  private crowdY = new Float32Array(CROWD_MAX);
  private crowdZ = new Float32Array(CROWD_MAX);
  private crowdD = new Float32Array(CROWD_MAX);
  private crowdT = 0;
  /**
   * The Major's entrance in progress: where (the crater), which part (0 stir, 1 climbing out, 2 scream, 3 dying away),
   * time in that part, the next spray of mud, the heaves done so far. null when there's none.
   */
  private quake: { x: number; y: number; z: number; part: number; t: number; mud: number; heaves: number; slot: number } | null = null;
  /** This frame's ground shake for the camera (Game takes the larger of this and its own). */
  quakeShake = 0;
  private ripples: Ripple[] = [];
  private rmat = new THREE.Matrix4();
  private rq = new THREE.Quaternion();
  private re = new THREE.Euler();
  private rs = new THREE.Vector3(1, 1, 1);

  constructor(private effects: Effects) {}

  private distTo(x: number, y: number, z: number) {
    return Math.hypot(x - this.cam.x, y - this.cam.y, z - this.cam.z);
  }

  /** 'zsnap' (binary, shared zombies/snap.ts): this snap's zombies; only a full list says who's gone. */
  onSnap(m: Uint8Array) {
    if (!(m instanceof Uint8Array) || m.byteLength < 1) return;
    const n = ++this.snapN;
    const full = readZSnap(m, this.onRec);
    if (full) for (const v of this.views.values()) if (v.seen !== n) this.drop(v);
  }

  private onRec = (r: ZRec) => {
    let v = this.views.get(r.slot);
    if (v && v.seed !== r.seed) { this.drop(v); v = undefined; }
    if (!v) v = this.make(r.slot, r.kind, r.seed, r.x, r.y, r.z, r.yaw, r.state);
    v.tx = r.x; v.ty = r.y; v.tz = r.z; v.tyaw = r.yaw;
    v.state = r.state;
    v.speed = r.speed;
    v.seen = this.snapN;
    if (v.state === ZState.Dead && !v.dead) this.kill(v, false, 1); // missed the event: fall anyway
  };

  private make(slot: number, kindIdx: number, seed: number, x: number, y: number, z: number, yaw: number, state: number): View {
    const kind = ZOMBIE_STATS[kindIdx]?.id ?? 'shambler';
    const vt = VOICE_TYPES[kind] ?? VOICE_TYPES.shambler!;
    const v: View = { slot, seed, kind, z: null, boss: null, root: new THREE.Group(), x, y, zz: z, yaw, tx: x, ty: y, tz: z, tyaw: yaw, speed: 0, state, seen: 0, dead: false, vt: 0.5 + Math.random() * vt.every[1], st: Math.random(), bt: 1 + Math.random() * 3, rt: Math.random(), scream: null, spotted: false };
    if (kind === 'major') {
      // His look (owner, 2026-12-18): wrapped in chains, half his face torn away, huge nails driven out through him;
      // the mace (thrown away for the machete in his second phase); ash skin, a deep grey coat (always the same Major).
      v.boss = new Major(hashSeed(seed), { weapon: this.phase2.has(slot) ? 'machete' : 'club', body: 'chains', head: 'torn', back: 'nails', skin: MAJOR_SKIN, coat: MAJOR_ASH_COAT });
      v.root = v.boss.root;
      // The finale's Major climbs out of the crater (his entrance); any other one roars as he comes.
      if (state === ZState.Rise && this.quake && this.quake.part <= 1) {
        v.boss.act('rise', Math.max(0.5, FINALE.entrance.rise - (this.quake.part === 1 ? this.quake.t : 0)));
      } else v.boss.act('roar');
    } else {
      v.z = new Zombie(kind as ZombieKind, hashSeed(seed));
      v.root = v.z.root;
      if (state === ZState.Rise) v.z.act('rise');
    }
    v.root.position.set(x, y, z);
    v.root.rotation.y = yaw;
    this.group.add(v.root);
    this.views.set(slot, v);
    if (state === ZState.Rise) this.risen(v, x, y, z);
    return v;
  }

  private drop(v: View) {
    this.group.remove(v.root);
    v.z?.material.dispose();
    v.boss?.material.dispose();
    this.views.delete(v.slot);
  }

  private kill(v: View, head: boolean, dir: number) {
    if (v.dead) return;
    v.dead = true;
    const at = this.tmp.set(v.x, v.y, v.zz);
    if (v.z) {
      v.z.die(head, dir === 2 ? 1 : dir, dir === 2); // (2: at a barricade: back, off it, and gone sooner)
      const pal = [...BLOOD, ...v.z.palette.slice(0, 3)];
      if (head) {
        this.effects.cubeBurst(at, pal, 0.7);
        this.effects.cubeBurst(at.setY(v.y + 1.25 * v.root.scale.x), [0x6e1010, 0x4a0c0c, 0x6e1010, 0x2a0606, 0x6e1010, 0x4a0c0c], 0.5);
      } else if (Math.random() < BODY_BURST) this.effects.cubeBurst(at, pal, 0.4);
      // Otherwise they just tumble and lie there (owner): you can't be sure it's dead.
      this.deathSound(v);
    } else if (v.boss) {
      v.boss.die();
      this.deathSound(v);
      this.effects.cubeBurst(at, [...BLOOD, 0x33342b, 0x3f3833, 0x6e1010], 2);
    }
  }

  /** Majors in their second phase (by slot): the machete, the new moves. */
  private phase2 = new Set<number>();
  /** The mace he threw away (it flies, lands, and lies there for the rest of the fight). */
  private thrown: { g: THREE.Group; vx: number; vy: number; vz: number; spin: number; landed: boolean } | null = null;

  /**
   * 'zmajor': the finale Major's entrance: [0, x, y, z] the crater stirs, [1, slot] he climbs out, [2, slot] he screams;
   * [3, slot] his second phase: he changes to the machete (MAJOR_P2).
   */
  onMajor(m: number[]) {
    if (!Array.isArray(m)) return;
    const e = FINALE.entrance;
    if (m[0] === 3) {
      this.phase2.add(m[1]!);
      const v = this.views.get(m[1]!);
      v?.boss?.act('shed');
      if (v) {
        this.ripplePeak = Math.max(this.ripplePeak, 0.05 / (1 + this.distTo(v.x, v.y, v.zz) / 15));
        this.say(v, 'growl', null, 120, 0.7);
      }
      return;
    }
    if (m[0] === 0) {
      const [, x = 0, y = 0, z = 0] = m;
      this.quake = { x, y, z, part: 0, t: 0, mud: 0, heaves: 0, slot: -1 };
      this.sounds?.majorStir(x, y + 0.5, z, this.distTo(x, y, z), e.stir + e.rise * 0.6);
      return;
    }
    const q = this.quake;
    if (!q) return;
    const v = this.views.get(m[1]!);
    if (m[0] === 1) {
      q.part = 1; q.t = 0; q.heaves = 0; q.slot = m[1]!;
      if (v?.boss) v.boss.act('rise', e.rise);
    } else if (m[0] === 2) {
      q.part = 2; q.t = 0;
      const x = v?.x ?? q.x, y = v?.y ?? q.y, z = v?.zz ?? q.z;
      v?.boss?.act('roar', e.scream);
      this.sounds?.majorScream(x, y + 3.2, z, this.distTo(x, y, z));
      pointLights.flash(x, y + 2, z, EMBER, 4, 16, 1.2);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        this.effects.cubeBurst(this.tmp.set(x + Math.sin(a) * 3, y + 0.3, z + Math.cos(a) * 3), MUD, 1.2);
      }
    }
  }

  /** The Major flings his mace away (the change to the machete): it flies off to his right and lands with a thud. */
  private throwMace(v: View) {
    if (this.thrown) this.group.remove(this.thrown.g);
    const g = new THREE.Group();
    const iron = new THREE.MeshLambertMaterial({ color: 0x2e2a26 });
    const metal = new THREE.MeshLambertMaterial({ color: 0x55544f });
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.9, 1.15), iron);
    head.position.y = 0.5;
    g.add(head);
    for (const [x, y, z] of [[0.5, 0.6, 0], [-0.5, 0.4, 0.1], [0, 1.0, 0.3], [0.1, 0.3, 0.6], [0, 0.5, -0.6]] as const) {
      const stud = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), metal);
      stud.position.set(x, y, z);
      g.add(stud);
    }
    const haft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.1, 0.16), iron);
    haft.position.y = -0.45;
    g.add(haft);
    g.scale.setScalar(1.15);
    // From his right hand, out to his right and a little forward.
    const rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw), fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    g.position.set(v.x + rx * 1.6, v.y + 2.2, v.zz + rz * 1.6);
    this.group.add(enableFlashlights(g));
    this.thrown = { g, vx: rx * 7 + fx * 2, vy: 4.5, vz: rz * 7 + fz * 2, spin: 6 + Math.random() * 3, landed: false };
  }

  private thrownTick(dt: number) {
    const t = this.thrown;
    if (!t || t.landed) return;
    t.vy -= 20 * dt;
    t.g.position.x += t.vx * dt;
    t.g.position.y += t.vy * dt;
    t.g.position.z += t.vz * dt;
    t.g.rotation.z += t.spin * dt;
    t.g.rotation.x += t.spin * 0.4 * dt;
    const ground = groundHeight(t.g.position.x, t.g.position.z) + 0.45;
    if (t.g.position.y <= ground && t.vy < 0) {
      t.landed = true;
      t.g.position.y = ground;
      t.g.rotation.set(0, t.g.rotation.y, Math.PI / 2 - 0.15);
      const d = this.distTo(t.g.position.x, ground, t.g.position.z);
      this.sounds?.step(t.g.position.x, ground, t.g.position.z, d, 2);
      this.effects.cubeBurst(this.tmp.copy(t.g.position), MUD, 1);
    }
  }

  /** The ripple from the Major's slam (zev 17): blocks of mud start jumping in a ring going out from (x, y, z). */
  private startRipple(x: number, y: number, z: number, range: number = MAJOR_RIPPLE.range) {
    let rp = this.ripples.find((r) => !r.on);
    if (!rp) {
      if (this.ripples.length >= 2) rp = this.ripples[0]!;
      else {
        const geo = new THREE.BoxGeometry(RIPPLE_CUBE, RIPPLE_CUBE, RIPPLE_CUBE);
        const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff }), RIPPLE_SPOTS.length);
        mesh.frustumCulled = false;
        const c = new THREE.Color();
        for (let k = 0; k < RIPPLE_SPOTS.length; k++) mesh.setColorAt(k, c.setHex(MUD[k % MUD.length]!));
        enableFlashlights(mesh);
        rp = { mesh, base: new Float32Array(RIPPLE_SPOTS.length), x: 0, z: 0, t: 0, on: false, spin: new Float32Array(RIPPLE_SPOTS.length * 2), range: MAJOR_RIPPLE.range };
        for (let k = 0; k < rp.spin.length; k++) rp.spin[k] = (Math.random() - 0.5) * 0.9;
        this.ripples.push(rp);
      }
    }
    rp.x = x; rp.z = z; rp.t = 0; rp.on = true; rp.range = range;
    // Each block's ground: only the surface round him (a trench under the ring stays still), and only out to its range
    // (phase two's ring is small).
    for (let k = 0; k < RIPPLE_SPOTS.length; k++) {
      const [dx, dz, r] = RIPPLE_SPOTS[k]!;
      const g = groundHeight(x + dx, z + dz);
      rp.base[k] = r <= range && Math.abs(g - y) < MAJOR_RIPPLE.below ? g : NaN;
    }
    if (!rp.mesh.parent) this.group.add(rp.mesh);
    rp.mesh.visible = true;
    const d = this.distTo(x, y, z);
    this.quakeShake = Math.max(this.quakeShake, 0.07 / (1 + d / 10));
    this.ripplePeak = Math.max(this.ripplePeak, 0.07 / (1 + d / 10));
    this.sounds?.majorClimb(x, y, z, d);
    this.effects.burst(this.tmp.set(x, y + 0.3, z), 'smoke');
  }
  private ripplePeak = 0;

  /** Per frame: the ripples' blocks (a bump that passes through each as the ring goes by). */
  private rippleTick(dt: number) {
    const W = MAJOR_RIPPLE.width;
    for (const rp of this.ripples) {
      if (!rp.on) continue;
      rp.t += dt;
      const R = MAJOR_RIPPLE.speed * rp.t;
      if (R - W * 1.5 > rp.range) { rp.on = false; rp.mesh.visible = false; continue; }
      for (let k = 0; k < RIPPLE_SPOTS.length; k++) {
        const [dx, dz, r] = RIPPLE_SPOTS[k]!;
        const g = rp.base[k]!;
        // Behind the ring the block falls back (a little slower than it jumped), ahead of it it waits under the mud.
        const ph = (R - r) / (W * 1.4);
        const lift = Number.isNaN(g) || ph <= 0 || ph >= 1 ? 0 : Math.sin(ph * Math.PI) ** 0.8 * RIPPLE_LIFT * (1 - (0.45 * r) / MAJOR_RIPPLE.range);
        const y = Number.isNaN(g) ? -200 : g - RIPPLE_CUBE * 0.52 + lift;
        this.re.set(rp.spin[k * 2]! * lift, 0, rp.spin[k * 2 + 1]! * lift);
        this.rmat.compose(this.tmp.set(rp.x + dx, y, rp.z + dz), this.rq.setFromEuler(this.re), this.rs);
        rp.mesh.setMatrixAt(k, this.rmat);
      }
      rp.mesh.instanceMatrix.needsUpdate = true;
      // The ring passing under you: a jolt.
      const d = Math.hypot(this.cam.x - rp.x, this.cam.z - rp.z);
      if (Math.abs(d - R) < W && d < rp.range) this.ripplePeak = Math.max(this.ripplePeak, 0.05);
    }
    this.ripplePeak = Math.max(0, this.ripplePeak - dt * 0.3);
  }

  /** Per frame while the Major makes his entrance: the shake, the glow from the crater, the mud. */
  private quakeTick(dt: number) {
    const q = this.quake;
    this.quakeShake = 0;
    if (!q) return;
    const e = FINALE.entrance;
    q.t += dt;
    const d = this.distTo(q.x, q.y, q.z);
    const near = 1 / (1 + d / QUAKE.falloff);
    let shake = 0, glow = 0;
    if (q.part === 0) {
      const p = Math.min(1, q.t / e.stir);
      shake = QUAKE.stir * (0.25 + 0.75 * p);
      glow = 0.4 + 2.2 * p;
    } else if (q.part === 1) {
      shake = QUAKE.rise;
      glow = 2.6 + Math.sin(q.t * 9) * 0.4;
      // Three heaves as he hauls himself up (Major.ts 'rise'): each a jolt, a spray of mud, a wet tearing thud.
      const due = Math.min(3, 1 + Math.floor(q.t / (e.rise / 3)));
      if (q.heaves < due) {
        q.heaves++;
        this.quakeShake = QUAKE.heave * near;
        this.sounds?.majorClimb(q.x, q.y, q.z, d);
        for (let k = 0; k < 5; k++) {
          const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 2.2;
          this.effects.cubeBurst(this.tmp.set(q.x + Math.sin(a) * r, q.y + 0.2, q.z + Math.cos(a) * r), MUD, 1.3);
        }
        this.effects.burst(this.tmp.set(q.x, q.y + 0.4, q.z), 'smoke');
      }
    } else if (q.part === 2) {
      const p = Math.min(1, q.t / e.scream);
      shake = QUAKE.scream * (1 - p * 0.7);
      glow = 2.6 * (1 - p);
      if (q.t > e.scream) { q.part = 3; q.t = 0; }
    } else {
      shake = QUAKE.stir * 0.3 * Math.max(0, 1 - q.t / 1.5);
      if (q.t > 1.5) { this.quake = null; return; }
    }
    this.quakeShake = Math.max(this.quakeShake, shake * near);
    if (glow > 0.05) pointLights.steady('majorpit', q.x, q.y + 0.6, q.z, EMBER, glow, 11);
    // Mud spraying up out of the crater, faster as he comes.
    if (q.part <= 1) {
      q.mud -= dt;
      if (q.mud <= 0) {
        q.mud = q.part === 1 ? 0.18 : Math.max(0.2, 0.7 - q.t * 0.1);
        const a = Math.random() * Math.PI * 2, r = Math.random() * 3.5;
        this.effects.cubeBurst(this.tmp.set(q.x + Math.sin(a) * r, q.y + 0.1, q.z + Math.cos(a) * r), MUD, q.part === 1 ? 0.9 : 0.55);
      }
    }
  }

  /** 'zev': [type, slot, ...] — 1 swipe, 3 lunge, 9 death (head, dir), 10 blood (x, y, z, head). */
  onEvent(e: number[]) {
    if (!Array.isArray(e)) return;
    const [type, slot] = e as [number, number];
    const v = this.views.get(slot);
    if (type === 25) {
      // A blow on a machine gun's nest (slot: which gun; e[2]: blows it has left): burlap and earth off its front.
      const P = MG_POSTS[slot];
      if (!P) return;
      const at = this.tmp.set(P.seat[0] - Math.sin(P.yaw) * 0.9, P.feet + 0.2, P.seat[2] - Math.cos(P.yaw) * 0.9); // (in front of it)
      this.effects.cubeBurst(at, [0x6b5d43, 0x544a36, 0x3a3128, 0x7a6a4c], (e[2] ?? 1) <= 0 ? 1.6 : 0.6);
      this.sounds?.step(at.x, at.y, at.z, this.distTo(at.x, at.y, at.z), (e[2] ?? 1) <= 0 ? 2.5 : 1);
      return;
    }
    if (type === 10) {
      const at = this.tmp.set(e[2]!, e[3]!, e[4]!);
      this.effects.impact(at, UP, 0x4a0c0c, false);
      this.effects.impact(at, UP, 0x6e1010, false);
      if (v?.z && !v.dead && (e[5] === 1 || Math.random() < 0.3)) v.z.act('stagger', Math.random() < 0.5 ? 1 : -1);
      return;
    }
    if (!v || v.dead) return;
    if (type === 1) {
      if (v.z) v.z.act('swipe');
      else if (this.phase2.has(slot)) {
        v.boss?.act('slash');
        this.sounds?.majorSlash(v.x, v.y + 2.5, v.zz, this.distTo(v.x, v.y, v.zz), true);
      } else v.boss?.act(Math.random() < 0.55 ? 'slam' : 'swing');
      this.say(v, VOICE_TYPES[v.kind]?.near ?? 'growl', null, 20);
    } else if (type === 3) {
      v.z?.act('lunge');
      this.say(v, 'shriek', null, 30);
    } else if (type === 11) {
      // A Brute winds up to charge: it roars.
      v.z?.act('scream');
      this.say(v, 'growl', null, 70, 0.92);
    } else if (type === 12) {
      // The charge hit someone.
      this.sounds?.step(v.x, v.y, v.zz, this.distTo(v.x, v.y, v.zz), 2.5);
      this.effects.cubeBurst(this.tmp.set(v.x, v.y + 0.6, v.zz), MUD, 0.7);
    } else if (type === 13) {
      // A Sapper digs in.
      this.effects.cubeBurst(this.tmp.set(v.x, v.y + 0.2, v.zz), MUD, 0.9);
      this.sounds?.step(v.x, v.y, v.zz, this.distTo(v.x, v.y, v.zz), 1);
    } else if (type === 14) {
      // …and bursts up out of the ground.
      v.root.visible = true;
      v.x = v.tx; v.y = v.ty; v.zz = v.tz;
      v.z?.act('rise');
      this.effects.cubeBurst(this.tmp.set(v.x, v.y + 0.3, v.zz), MUD, 1.3);
      this.sounds?.step(v.x, v.y, v.zz, this.distTo(v.x, v.y, v.zz), 1.5);
      this.say(v, 'growl', null, 30, 1.05);
    } else if (type === 15) {
      // The Major's slam calls the dead up: the mud heaves all round him.
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        this.effects.cubeBurst(this.tmp.set(v.x + Math.sin(a) * 4.5, v.y + 0.3, v.zz + Math.cos(a) * 4.5), MUD, 1.1);
      }
      this.say(v, 'drone', null, 120, 0.9);
    }
    else if (type === 16) {
      // The Major raises his club at someone keeping their distance: a slam that ripples out.
      v.boss?.act('slam');
      this.say(v, 'growl', null, 90, 0.85);
    } else if (type === 17) this.startRipple(e[2]!, e[3]!, e[4]!, e[5] ?? MAJOR_RIPPLE.range);
    else if (type === 18) {
      // The combo's next cut.
      v.boss?.act('cut');
      this.sounds?.majorSlash(v.x, v.y + 2.5, v.zz, this.distTo(v.x, v.y, v.zz), false);
    } else if (type === 19) {
      // Spent after the combo: catching his breath.
      v.boss?.act('pant');
      this.say(v, 'drone', null, 60, 1.1);
    } else if (type === 23) {
      // The other lunges' tells: 1 the dash (the blade dragged low behind him, leaning in), 2 the vault (a deep crouch,
      // both arms up over his head).
      const dash = e[2] === 1;
      if (v.boss) v.boss.airStyle = dash ? 1 : 2;
      v.boss?.act(dash ? 'drag' : 'vault');
      this.say(v, 'growl', null, 90, dash ? 0.7 : 0.6);
    } else if (type === 24) {
      // Down from the dash: a cut ahead as he lands, mud thrown up in front.
      v.boss?.act('cut');
      this.sounds?.majorSlash(v.x, v.y + 2.5, v.zz, this.distTo(v.x, v.y, v.zz), true);
      for (let k = -1; k <= 1; k++) this.effects.cubeBurst(this.tmp.set(v.x - Math.sin(v.yaw + k * 0.5) * 2, v.y + 0.2, v.zz - Math.cos(v.yaw + k * 0.5) * 2), MUD, 1);
    } else if (type === 20) {
      // Coiling for the lunge (the tell): a snarl.
      if (v.boss) v.boss.airStyle = 0;
      v.boss?.act('coil');
      this.say(v, 'growl', null, 90, 0.8);
    } else if (type === 22) {
      // The second phase's spin: one full turn with the machete out, mud thrown up in a ring round him as he goes.
      v.boss?.act('spin');
      setTimeout(() => {
        if (v.dead) return;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          this.effects.cubeBurst(this.tmp.set(v.x + Math.sin(a) * 2.6, v.y + 0.2, v.zz + Math.cos(a) * 2.6), MUD, 0.9);
        }
      }, 700);
      this.sounds?.majorSlash(v.x, v.y + 2.5, v.zz, this.distTo(v.x, v.y, v.zz), true);
      this.say(v, VOICE_TYPES[v.kind]?.near ?? 'growl', null, 20);
    } else if (type === 21) {
      // Down from the lunge: the machete into the mud.
      v.boss?.act('chop');
      this.sounds?.step(v.x, v.y, v.zz, this.distTo(v.x, v.y, v.zz), 3);
      this.effects.cubeBurst(this.tmp.set(v.x - Math.sin(v.yaw) * 1.5, v.y + 0.2, v.zz - Math.cos(v.yaw) * 1.5), MUD, 1.2);
      this.effects.burst(this.tmp.set(v.x, v.y + 0.3, v.zz), 'smoke');
      this.ripplePeak = Math.max(this.ripplePeak, 0.06 / (1 + this.distTo(v.x, v.y, v.zz) / 10));
    }
    else if (type === 9) this.kill(v, e[2] === 1, e[3] ?? 1);
  }

  /** A voice from this zombie (its kind's pitch and level), if it's within `range` m of you. */
  private say(v: View, pool: ZPool, group: ZGroup | null, range = 45, rateMul = 1): MovingVoice | null {
    const s = this.sounds, t = VOICE_TYPES[v.kind];
    if (!s || !t) return null;
    // Events (swipes, deaths, roars) share a small cap, or a pile swiping at you floods the audio thread; the Major's always play.
    if (group === null && v.kind !== 'major') group = 'evt';
    const y = v.y + 1.4 * v.root.scale.x;
    const d = this.distTo(v.x, y, v.zz);
    if (d > range) return null;
    return s.voice(pool, t.style, v.x, y, v.zz, d, rollRate(t) * rateMul, t.gain, group);
  }

  private deathSound(v: View) {
    const s = this.sounds;
    if (!s) return;
    if (v.kind === 'gasser') {
      s.burst(v.x, v.y + 1, v.zz, this.distTo(v.x, v.y, v.zz));
    }
    if (v.kind === 'major') this.say(v, 'drone', null, 120, 0.8);
    else if (v.kind === 'brute') this.say(v, 'growl', null, 60, 0.85);
    else this.say(v, 'death', null, 28);
  }

  /** One climbed out of the ground: a snarl if it's close; five together at one spot is a surge, and it roars. */
  private risen(v: View, x: number, y: number, z: number) {
    const r = this.rise;
    if (this.clock - r.t > SURGE_WINDOW || (r.n > 0 && Math.hypot(x - r.x / r.n, z - r.z / r.n) > SURGE_R)) {
      r.n = 0; r.x = 0; r.z = 0; r.t = this.clock;
    }
    r.n++; r.x += x; r.z += z;
    if (r.n === SURGE_N && this.clock > r.cool && this.sounds) {
      r.cool = this.clock + 6;
      const cx = r.x / r.n, cz = r.z / r.n, d = this.distTo(cx, y, cz);
      if (d < 80) {
        const kinds = ['shambler', 'shambler', 'sprinter', 'shambler', 'lunger'];
        const pools: ZPool[] = ['growl', 'moan', 'shriek', 'growl', 'moan'];
        pools.forEach((p, i) => setTimeout(() => {
          const t = VOICE_TYPES[kinds[i]!]!;
          this.sounds?.voice(p, t.style, cx + (Math.random() - 0.5) * 4, y + 1.2, cz + (Math.random() - 0.5) * 4, d, rollRate(t), 1.2, null);
        }, i * 140 + Math.random() * 120));
      }
    } else if (this.distTo(x, y, z) < 18) this.say(v, 'growl', 'amb', 18);
  }

  /** Sounds per frame for one live zombie: its voice now and then, footsteps when close, breathing when on you. */
  private soundTick(v: View, dt: number, dist: number) {
    const s = this.sounds, t = VOICE_TYPES[v.kind];
    if (!s || !t || v.state === ZState.Free) return;
    const hunting = v.state === ZState.Chase || v.state === ZState.Attack || v.state === ZState.Coil;
    // Runners: a scream as one sees you, then again and again while it runs at you (owner: so people panic and look
    // all round them). Their own cap (3 at once) on top of the ambient voices; heard from much further off.
    if (v.kind === 'sprinter' && hunting && dist < 60) {
      if (!v.spotted) {
        v.spotted = true;
        v.rt = 0;
      }
      v.rt -= dt;
      if (v.scream) v.scream.move(v.x, v.y + 1.4, v.zz, this.distTo(v.x, v.y + 1.4, v.zz));
      if (v.rt <= 0 && v.speed > 1.5) {
        v.scream = this.say(v, 'shriek', 'run', 60);
        v.rt = v.scream ? v.scream.dur * RUN_OVERLAP : 0.4; // capped (3 already screaming): try again soon
      }
      return this.stepTick(v, dt, dist, s);
    }
    v.vt -= dt;
    if (v.vt <= 0) {
      v.vt = t.every[0] + Math.random() * (t.every[1] - t.every[0]);
      const near = hunting && dist < 12;
      // Far ones only now and then, so the nearest get the voices (the cap is 6).
      if (dist < 12 || Math.random() < Math.min(1, 14 / dist)) this.say(v, near ? t.near : t.idle, 'amb');
    }
    this.stepTick(v, dt, dist, s);
  }

  /** Footsteps (close by, or heavy ones from further off) and breathing when one is right on you. */
  private stepTick(v: View, dt: number, dist: number, s: ZombieSounds) {
    const heavy = HEAVY[v.kind] ?? 0;
    if (v.speed > 0.3 && (dist < 9 || (heavy > 0 && dist < 32))) {
      v.st -= dt;
      if (v.st <= 0) {
        v.st = Math.min(1.3, Math.max(0.2, (STRIDE[v.kind] ?? 0.75) / v.speed));
        s.step(v.x, v.y, v.zz, dist, heavy);
      }
    }
    // Right on you: ragged breathing.
    if (dist < 3.2 && !heavy) {
      v.bt -= dt;
      if (v.bt <= 0) {
        v.bt = 3.5 + Math.random() * 3;
        s.breath(v.x, v.y + 1.5, v.zz);
      }
    }
  }

  /** Per frame: smooth toward the snapshot, animate (distance LOD), the boss's lantern light, the horde's sounds. */
  update(dt: number, cam: THREE.Vector3) {
    const k = 1 - Math.exp(-dt * 14);
    this.cam.copy(cam);
    this.clock += dt;
    this.quakeTick(dt);
    this.rippleTick(dt);
    this.thrownTick(dt);
    this.quakeShake = Math.max(this.quakeShake, this.ripplePeak);
    let crowd = 0;
    for (const v of this.views.values()) {
      if (!v.dead) {
        if (Math.hypot(v.tx - v.x, v.tz - v.zz) > 4) { v.x = v.tx; v.y = v.ty; v.zz = v.tz; }
        v.x += (v.tx - v.x) * k;
        v.y += (v.ty - v.y) * k;
        v.zz += (v.tz - v.zz) * k;
        const dy = Math.atan2(Math.sin(v.tyaw - v.yaw), Math.cos(v.tyaw - v.yaw));
        v.yaw += dy * k;
      }
      v.root.position.set(v.x, v.y, v.zz);
      v.root.rotation.y = v.yaw;
      const dist = Math.hypot(v.x - cam.x, v.zz - cam.z);
      if (!v.dead) this.soundTick(v, dt, dist);
      if (!v.dead && dist < CROWD_R && crowd < CROWD_MAX && v.state !== ZState.Burrow) {
        this.crowdX[crowd] = v.x; this.crowdY[crowd] = v.y; this.crowdZ[crowd] = v.zz; this.crowdD[crowd] = dist;
        crowd++;
      }
      // A Sapper under the ground: hidden, a trail of mud spraying up where it goes.
      const under = v.state === ZState.Burrow && v.speed > 0.5;
      if (under !== !v.root.visible) v.root.visible = !under;
      if (under && dist < 60) {
        const tr = (this.trail.get(v.slot) ?? 0) - dt;
        this.trail.set(v.slot, tr > 0 ? tr : 0.22);
        if (tr <= 0) this.effects.cubeBurst(this.tmp.set(v.x, v.y + 0.1, v.zz), MUD, 0.35);
      }
      if (v.z) {
        v.z.speed = v.dead ? 0 : v.speed;
        v.z.airborne = v.state === ZState.Air;
        v.z.tearing = v.state === ZState.Climb;
        v.z.update(dt, dist, 46);
      } else if (v.boss) {
        v.boss.speed = v.dead ? 0 : v.speed;
        v.boss.airborne = v.state === ZState.Air;
        v.boss.update(dt);
        // The change to the machete: the mace thrown, the machete drawn, the roar.
        if (v.boss.shedThrow) {
          v.boss.setWeapon('none');
          this.throwMace(v);
        }
        if (v.boss.shedDraw) v.boss.setWeapon('machete');
        if (v.boss.shedRoar) {
          this.sounds?.majorScream(v.x, v.y + 3.2, v.zz, dist);
          this.ripplePeak = Math.max(this.ripplePeak, 0.06 / (1 + dist / 15));
          pointLights.flash(v.x, v.y + 2, v.zz, EMBER, 3, 14, 1);
        }
        if (!v.boss.dead) {
          v.boss.lanternWorld(this.lantern);
          pointLights.steady(`major${v.slot}`, this.lantern.x, this.lantern.y, this.lantern.z, 0xffb060, 2.2, 8);
        }
        if (v.boss.slamImpact) {
          this.sounds?.slam(v.x, v.y, v.zz, dist);
          const club = this.tmp.set(v.x - Math.sin(v.yaw) * 2.2 + Math.cos(v.yaw), v.y, v.zz - Math.cos(v.yaw) * 2.2 - Math.sin(v.yaw));
          this.effects.burst(club, 'smoke');
          this.effects.cubeBurst(club, [0x3a3026, 0x2c241d, 0x4a3c2f, 0x3a3026, 0x2c241d, 0x4a3c2f], 0.8);
        }
      }
    }
    // The horde's murmur.
    if (crowd >= CROWD_MIN && this.sounds) {
      this.crowdT -= dt;
      if (this.crowdT <= 0) {
        this.crowdT = Math.min(0.5, Math.max(0.08, 0.9 / Math.sqrt(crowd))) * (0.6 + Math.random() * 0.8);
        const k = Math.floor(Math.random() * crowd);
        this.sounds.grain(this.crowdX[k]!, this.crowdY[k]! + 1.4, this.crowdZ[k]!, this.crowdD[k]!, 0.55 + 0.35 * Math.min(1, crowd / 40));
      }
    }
  }

  clear() {
    this.trail.clear();
    this.phase2.clear();
    if (this.thrown) { this.group.remove(this.thrown.g); this.thrown = null; }
    this.quake = null;
    this.quakeShake = 0;
    for (const v of [...this.views.values()]) this.drop(v);
  }
}
