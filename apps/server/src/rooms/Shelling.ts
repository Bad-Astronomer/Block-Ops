import { FRAG, SHELL_WHISTLE, blastShare, type GrenadeDef, type NavGrid, type RAPIER } from '@blockops/shared';

/**
 * Zombies: artillery on the surface (owner, round 4: make the surface hostile, but fairly). During a wave, shells fall
 * on no-man's-land now and then, mostly among the dead, so they thin the horde too. Stay up top for a while and the
 * guns find you: the first shell lands well off, each next one closer, until you get back down. Every shell whistles
 * in for WHISTLE s first, and none ever lands in or near a trench (only surface spots SAFE m clear of every trench
 * lip), so the trenches are always the way to be safe.
 *
 *   'zshell' [phase 0 = incoming / 1 = impact, x, y, z]   (the impact also sends a normal 'boom' for the blast)
 */
export const SHELL: GrenadeDef = { ...FRAG, name: 'Shell', killRadius: 2.2, radius: 7 };
/** Seconds of whistle before a shell lands. */
const WHISTLE = SHELL_WHISTLE;
/** No shell lands within this distance (m) of a trench lip: more than the blast radius, so nobody peeking over a fire step gets hit. */
const SAFE = 7.5;
/** Shells now and then among the dead: every [min, max] s, 1–3 at a time (owner, after the playtest: more often). */
const AMBIENT_EVERY: [number, number] = [3.5, 7];
/** Above ground this long (s) and the guns start walking shells in on you, one every WALK_EVERY s. */
const FOUND_AFTER = 5;
const WALK_EVERY = 2.6;
/** The first shell lands this far (m) from you, each next one WALK_STEP closer, down to WALK_MIN. */
const WALK_START = 13, WALK_STEP = 3.5, WALK_MIN = 1.5;
/** Damage to a player at the centre (scaled down to 0 at the edge, only with a clear line from the blast). */
const PLAYER_DAMAGE = 110;
const ZOMBIE_DAMAGE = 300;

export interface ShellHost {
  broadcast(type: string, msg: unknown): void;
  hurt(id: number, amount: number, fromX: number, fromZ: number): void;
  /** Damage the horde around a point (no points for anyone). */
  blastZombies(x: number, y: number, z: number, r: number, dmg: number): void;
  /** A random zombie standing on the surface, or null. */
  surfaceZombie(): { x: number; y: number; z: number } | null;
}

interface Pending { x: number; y: number; z: number; t: number; live: boolean; then: (() => void) | null; harmless?: boolean }

export class Shelling {
  /** Nav nodes a shell may land on. */
  private ok: Uint8Array;
  private pending: Pending[] = Array.from({ length: 48 }, () => ({ x: 0, y: 0, z: 0, t: 0, live: false, then: null as (() => void) | null }));
  private ambientT = 8;
  /** Per player id: seconds above ground, shells walked in so far, time to the next. */
  private found = new Map<number, { up: number; n: number; next: number }>();

  constructor(private nav: NavGrid, private world: RAPIER.World, wire: readonly number[], private host: ShellHost) {
    this.ok = new Uint8Array(nav.count);
    const main = nav.roam.length ? nav.comp[nav.roam[0]!]! : -1;
    for (let k = 0; k < nav.count; k++) {
      const y = nav.py[k]!;
      if (y < -0.6 || y > 0.8 || nav.comp[k] !== main) continue;
      const x = nav.px[k]!, z = nav.pz[k]!;
      let clear = true;
      for (let i = 0; i + 6 <= wire.length; i += 6) {
        const dx = Math.max(wire[i]! - x, 0, x - wire[i + 3]!), dz = Math.max(wire[i + 2]! - z, 0, z - wire[i + 5]!);
        if (dx * dx + dz * dz < SAFE * SAFE) { clear = false; break; }
      }
      if (clear) this.ok[k] = 1;
    }
  }

  /**
   * A shell aimed at an exact spot (the end of a wave's airdrop: owner, 2026-12-15), whistling in like any other.
   * \`then\` runs when it lands. Fired whether or not a wave is on.
   */
  strike(x: number, y: number, z: number, then?: () => void, harmless = false) {
    const slot = this.pending.find((p) => !p.live);
    if (!slot) { then?.(); return; }
    Object.assign(slot, { x, y, z, t: WHISTLE, live: true, then: then ?? null, harmless });
    this.host.broadcast('zshell', [0, round(x), round(y), round(z)]);
  }

  reset() {
    for (const p of this.pending) { p.live = false; p.then = null; }
    this.found.clear();
    this.ambientT = 8;
  }

  /** One server tick. `targets` = standing players; new shells only while `firing` (a wave is on). */
  tick(dt: number, targets: readonly { id: number; x: number; y: number; z: number }[], exposedY: number, firing: boolean) {
    // Shells in the air.
    for (const p of this.pending) {
      if (!p.live) continue;
      p.t -= dt;
      if (p.t <= 0) {
        p.live = false;
        this.impact(p.x, p.y, p.z, p.harmless ? [] : targets);
        const then = p.then;
        p.then = null;
        then?.();
      }
    }
    if (!firing) {
      this.found.clear();
      return;
    }
    // Now and then among the dead.
    this.ambientT -= dt;
    if (this.ambientT <= 0) {
      this.ambientT = AMBIENT_EVERY[0] + Math.random() * (AMBIENT_EVERY[1] - AMBIENT_EVERY[0]);
      const r = Math.random();
      const n = r < 0.15 ? 3 : r < 0.55 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const z = this.host.surfaceZombie();
        if (z) this.fireNear(z.x, z.z, 0, 3);
      }
    }
    // The guns find whoever stays up top.
    for (const t of targets) {
      let f = this.found.get(t.id);
      if (t.y <= exposedY) {
        if (f) this.found.delete(t.id);
        continue;
      }
      if (!f) this.found.set(t.id, (f = { up: 0, n: 0, next: 0 }));
      f.up += dt;
      if (f.up < FOUND_AFTER) continue;
      f.next -= dt;
      if (f.next > 0) continue;
      f.next = WALK_EVERY;
      const d = Math.max(WALK_MIN, WALK_START - WALK_STEP * f.n++);
      this.fireNear(t.x, t.z, d * 0.85, d * 1.15);
    }
  }

  /** A random spot a shell may land on (in no-man's-land, clear of the wire), with z on the side `side` (+1 south, −1 north, 0 either). */
  randomSpot(side = 0): { x: number; y: number; z: number } | null {
    for (let tries = 0; tries < 30; tries++) {
      const k = Math.floor(Math.random() * this.nav.count);
      if (!this.ok[k] || (side && Math.sign(this.nav.pz[k]!) !== side)) continue;
      return { x: this.nav.px[k]!, y: this.nav.py[k]!, z: this.nav.pz[k]! };
    }
    return null;
  }

  /** Aim a shell at a surface spot [rMin, rMax] m from (x, z); gives up quietly if there's nowhere safe to put it. */
  private fireNear(x: number, z: number, rMin: number, rMax: number) {
    for (let tries = 0; tries < 10; tries++) {
      const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
      const k = this.nav.nodeAt(x + Math.sin(a) * r, z + Math.cos(a) * r, 0, 1.2, 1.2);
      if (k < 0 || !this.ok[k]) continue;
      const slot = this.pending.find((p) => !p.live);
      if (!slot) return;
      Object.assign(slot, { x: this.nav.px[k]!, y: this.nav.py[k]!, z: this.nav.pz[k]!, t: WHISTLE, live: true, then: null, harmless: false });
      this.host.broadcast('zshell', [0, round(slot.x), round(slot.y), round(slot.z)]);
      return;
    }
  }

  private impact(x: number, y: number, z: number, targets: readonly { id: number; x: number; y: number; z: number }[]) {
    this.host.broadcast('boom', [-1, 0, 0, round(x), round(y), round(z), 0]);
    this.host.broadcast('zshell', [1, round(x), round(y), round(z)]);
    this.host.blastZombies(x, y, z, SHELL.radius!, ZOMBIE_DAMAGE);
    for (const t of targets) {
      const share = blastShare(this.world, SHELL, x, y, z, t.x, t.y, t.z, false);
      if (share > 0) this.host.hurt(t.id, Math.round(share * PLAYER_DAMAGE), x, z);
    }
  }
}

const round = (v: number) => Math.round(v * 100) / 100;
