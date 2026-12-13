import * as THREE from 'three';
import {
  AreaSim,
  GRENADES,
  GrenadeSim,
  predictArc,
  smokeBlocks,
  type GrenadeArea,
  type SnapArea,
  type DetonateReason,
  type GrenadeDef,
  type LiveGrenade,
  type SnapGrenade,
} from '@blockops/shared';
import type RAPIER from '@dimforge/rapier3d-compat';
import { WEAPON_MATERIAL, loadWeaponModel } from '../render/WeaponModels.ts';
import { visualFor } from './WeaponCatalog.ts';
import { AreaFx } from '../render/AreaFx.ts';

const MAX_SHOWN = 24;
const ARC_POINTS = 64;
const ARC_STEP = 1 / 60;
/** Dots every this many arc samples; they flow toward the landing spot at DOT_FLOW samples per second. */
const DOT_GAP = 3;
const DOT_FLOW = 9;
/** Landing pulse: a ring that grows to the blast radius and fades, every PULSE_TIME s. */
const PULSE_TIME = 0.9;

interface RemoteNade {
  id: number;
  typeIdx: number;
  owner: number;
  /** Recent samples [tick, x, y, z] (oldest first). */
  samples: number[][];
  seen: number;
}

/**
 * Grenades on the client (shared flight code in physics/Grenades.ts):
 *  - practice: the local sim is the authority (it detonates and the game applies damage)
 *  - online: grenades are the server's (snapshot positions, drawn on the remote-player timeline); your own throw also
 *    gets an instant local copy (same code, same start) so it leaves your hand with no delay; the server's version of
 *    your grenade stays hidden while that copy flies, and the server's 'boom' ends both.
 * Plus the aim arc while a grenade is cooking (dotted, no bounces) with a ring where it first lands.
 */
export class ClientGrenades {
  readonly group = new THREE.Group();
  private sim: GrenadeSim;
  private remotes = new Map<number, RemoteNade>();
  /** Smoke clouds + fires: practice runs them (authority), online mirrors the server's list from snapshots. */
  private areaSim: AreaSim;
  private netAreas = new Map<number, GrenadeArea>();
  private netList: GrenadeArea[] = [];
  private fx: AreaFx;
  private meshes: THREE.Mesh[] = [];
  private geos = new Map<string, THREE.BufferGeometry>();
  private arcDots: THREE.InstancedMesh;
  private ring: THREE.Mesh;
  private pulse: THREE.Mesh;
  private pulseMat: THREE.MeshBasicMaterial;
  private arcClock = 0;
  private flow = 0;
  private arcBuf = new Float32Array(ARC_POINTS * 3);
  private landed = { hit: false, nx: 0, ny: 1, nz: 0 };
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private n = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private spin = 0;

  constructor(
    world: RAPIER.World,
    /** Practice: the local sim decides explosions (online: only the server does). */
    private authoritative: boolean,
    /** A fire was put out by smoke (steam puff). */
    onFireOut: (x: number, y: number, z: number) => void = () => {},
  ) {
    this.sim = new GrenadeSim(world);
    this.areaSim = new AreaSim(world);
    this.fx = new AreaFx(world, onFireOut);
    this.group.add(this.fx.group);
    for (let i = 0; i < MAX_SHOWN; i++) {
      const mesh = new THREE.Mesh(undefined, WEAPON_MATERIAL);
      mesh.visible = false;
      mesh.castShadow = true;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    // Faint dotted arc (unlit white cubes) + landing ring.
    this.arcDots = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.035, 0.035, 0.035),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false, fog: false }),
      ARC_POINTS,
    );
    this.arcDots.frustumCulled = false;
    this.arcDots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.arcDots.renderOrder = 5;
    for (let i = 0; i < ARC_POINTS; i++) this.arcDots.setMatrixAt(i, this.zero);
    this.arcDots.visible = false;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.3, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    );
    this.ring.renderOrder = 5;
    this.ring.visible = false;
    // Expanding ring on the landing spot, true size: shows where the blast reaches.
    this.pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false, fog: false, side: THREE.DoubleSide });
    this.pulse = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 40).rotateX(-Math.PI / 2), this.pulseMat);
    this.pulse.renderOrder = 5;
    this.pulse.visible = false;
    this.group.add(this.arcDots, this.ring, this.pulse);
    for (const g of GRENADES) void this.loadGeo(g.id);
  }

  private async loadGeo(id: string) {
    const v = visualFor(id);
    if (v.id !== id) return; // no model for this type yet
    try {
      const wm = await loadWeaponModel(v.file, v.length);
      this.geos.set(id, wm.geometry);
    } catch (e) {
      console.warn('[grenades] model failed', id, e);
    }
  }

  /** A grenade left your hand (or, in practice, anyone's): fly it locally from the same start as the server. */
  throwLocal(def: GrenadeDef, owner: number, team: number, start: { x: number; y: number; z: number; vx: number; vy: number; vz: number }, cooked: number): LiveGrenade {
    const g = this.sim.spawn(def, owner, team, start, cooked);
    // Online copies never detonate by themselves (the server's 'boom' removes them); a long fuse is the safety net.
    if (!this.authoritative) g.fuseLeft = 99;
    return g;
  }

  /** Smoke clouds and fires right now (practice: local; online: the server's). */
  get areas(): readonly GrenadeArea[] {
    return this.authoritative ? this.areaSim.list : this.netList;
  }

  /** Practice: a smoke / molotov went off here. */
  addArea(def: GrenadeDef, owner: number, team: number, x: number, y: number, z: number): GrenadeArea | null {
    return this.areaSim.add(def, owner, team, x, y, z);
  }

  /** A frag went off: blow the smoke around it away for a moment (visual only). */
  blastSmoke(at: THREE.Vector3) {
    this.fx.blast(at.x, at.y, at.z);
  }

  /** A tracer from a to b: carve the smoke along it (visual only). */
  carve(a: THREE.Vector3, b: THREE.Vector3) {
    this.fx.carve(a.x, a.y, a.z, b.x, b.y, b.z);
  }

  /** Practice: does this fire burn a body standing here (spread, floor height, no wall in between)? */
  burns(a: GrenadeArea, x: number, y: number, z: number): boolean {
    return this.areaSim.burns(a, x, y, z);
  }

  /** Does smoke block the view between two points (name tags, practice)? */
  smokeBlocks(a: THREE.Vector3, b: THREE.Vector3): boolean {
    return smokeBlocks(this.areas, a.x, a.y, a.z, b.x, b.y, b.z);
  }

  /** Practice: step the local sim; detonations go to the game (damage + effects). Online: copies just fly. */
  step(dt: number, onDetonate: (g: LiveGrenade, reason: DetonateReason) => void, onFireTick?: (a: GrenadeArea, damage: number) => void) {
    this.sim.step(dt, onDetonate);
    if (this.authoritative) this.areaSim.step(dt, (a, dmg) => onFireTick?.(a, dmg));
    if (!this.authoritative) {
      // Safety: drop own copies that outlived any fuse (their boom was missed).
      for (const g of this.sim.list) if (g.age > 6) g.done = true;
    }
  }

  /** Server grenades in flight + smoke / fire areas (snapshot). */
  onSnapshot(tick: number, list: SnapGrenade[] | undefined, areas?: SnapArea[]) {
    this.syncAreas(areas);
    if (list) {
      for (const [id, typeIdx, owner, x, y, z] of list) {
        let r = this.remotes.get(id);
        if (!r) {
          r = { id, typeIdx, owner, samples: [], seen: tick };
          this.remotes.set(id, r);
        }
        r.seen = tick;
        r.samples.push([tick, x, y, z]);
        if (r.samples.length > 12) r.samples.shift();
      }
    }
    // Gone from the snapshots for a while (went off, the 'boom' does the rest).
    for (const [id, r] of this.remotes) if (tick - r.seen > 20) this.remotes.delete(id);
  }

  /** Mirror the server's areas: new ones appear, ages resync if they drift, missing ones end. */
  private syncAreas(list: SnapArea[] | undefined) {
    let changed = false;
    const seen = this.seenIds;
    seen.clear();
    if (list) {
      for (const [id, typeIdx, owner, x, y, z, age10] of list) {
        seen.add(id);
        const age = age10 / 10;
        let a = this.netAreas.get(id);
        if (!a) {
          const def = GRENADES[typeIdx]?.area;
          if (!def) continue;
          a = { id, kind: def.kind, typeIdx, owner, team: 0, x, y, z, radius: def.radius, height: def.height, age, duration: def.duration, tickAcc: 0, out: false };
          this.netAreas.set(id, a);
          changed = true;
        } else if (Math.abs(a.age - age) > 0.3) a.age = age;
      }
    }
    for (const id of this.netAreas.keys()) {
      if (!seen.has(id)) {
        this.netAreas.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.netList.length = 0;
      for (const a of this.netAreas.values()) this.netList.push(a);
    }
  }
  private seenIds = new Set<number>();

  /** A grenade went off (server): forget it and, if it was yours, your local copy. */
  onBoom(id: number, owner: number, myId: number) {
    this.remotes.delete(id);
    if (owner === myId) {
      // Own copies go oldest-first (one per throw, matched in order).
      let oldest: LiveGrenade | null = null;
      for (const g of this.sim.list) if (g.owner === myId && (!oldest || g.age > oldest.age)) oldest = g;
      if (oldest) this.sim.remove(oldest.id);
    }
  }

  /**
   * Show the aim arc from a throw start (no bounces): dots along the flight until it first touches the map, plus a
   * ring on the landing spot. `start` null hides it.
   */
  showArc(world: RAPIER.World, start: { x: number; y: number; z: number; vx: number; vy: number; vz: number } | null, eye?: THREE.Vector3, dt = 0, blastRadius = 0) {
    if (!start) {
      this.arcDots.visible = false;
      this.ring.visible = false;
      this.pulse.visible = false;
      this.arcClock = 0;
      return;
    }
    this.arcClock += dt;
    this.flow = (this.flow + dt * DOT_FLOW) % DOT_GAP;
    const n = predictArc(world, start, this.arcBuf, ARC_STEP, 3, this.landed);
    const b = this.arcBuf;
    // A dot every DOT_GAP samples, sliding along the flight toward the landing spot (marching dots); skip the first
    // few samples so it starts in front of the hand.
    let k = 0;
    for (let f = 4 + this.flow; f < n - 1 && k < ARC_POINTS; f += DOT_GAP) {
      const i = Math.floor(f), u = f - i;
      this.v.set(
        b[i * 3]! + (b[i * 3 + 3]! - b[i * 3]!) * u,
        b[i * 3 + 1]! + (b[i * 3 + 4]! - b[i * 3 + 1]!) * u,
        b[i * 3 + 2]! + (b[i * 3 + 5]! - b[i * 3 + 2]!) * u,
      );
      // Same size on screen near and far (a 3.5 cm cube vanishes at range).
      this.s.setScalar(eye ? Math.max(1, this.v.distanceTo(eye) * 0.2) : 1);
      this.q.identity();
      this.m.compose(this.v, this.q, this.s);
      this.arcDots.setMatrixAt(k++, this.m);
    }
    for (let i = k; i < ARC_POINTS; i++) this.arcDots.setMatrixAt(i, this.zero);
    this.arcDots.instanceMatrix.needsUpdate = true;
    this.arcDots.visible = true;
    if (this.landed.hit && n > 0) {
      const i = n - 1;
      this.n.set(this.landed.nx, this.landed.ny, this.landed.nz);
      this.ring.position.set(b[i * 3]! + this.n.x * 0.02, b[i * 3 + 1]! + this.n.y * 0.02, b[i * 3 + 2]! + this.n.z * 0.02);
      this.ring.quaternion.setFromUnitVectors(this.up, this.n);
      this.ring.scale.setScalar(eye ? Math.max(1, this.ring.position.distanceTo(eye) * 0.05) : 1);
      this.ring.visible = true;
      if (blastRadius > 0) {
        const u = (this.arcClock % PULSE_TIME) / PULSE_TIME;
        this.pulse.position.copy(this.ring.position);
        this.pulse.quaternion.copy(this.ring.quaternion);
        this.pulse.scale.setScalar(Math.max(0.05, blastRadius * (1 - (1 - u) * (1 - u))));
        this.pulseMat.opacity = 0.45 * (1 - u);
        this.pulse.visible = true;
      } else this.pulse.visible = false;
    } else {
      this.ring.visible = false;
      this.pulse.visible = false;
    }
  }

  /** Place grenade models: local sim ones as they are, server ones interpolated at `renderTick`. */
  render(dt: number, renderTick: number, myId: number, bodies: Float32Array, nBodies: number) {
    this.spin += dt * 9;
    if (!this.authoritative) for (const a of this.netList) a.age += dt; // between snapshots
    this.fx.update(dt, this.areas, bodies, nBodies);
    let used = 0;
    let ownLocal = false;
    for (const g of this.sim.list) {
      if (used >= MAX_SHOWN) break;
      if (g.owner === myId) ownLocal = true;
      this.place(this.meshes[used++]!, g.type, g.x, g.y, g.z, g.resting ? 0 : this.spin + g.id);
    }
    const t = renderTick; // already on the remote-player timeline (interpolation delay included)
    for (const r of this.remotes.values()) {
      if (used >= MAX_SHOWN) break;
      if (r.owner === myId && ownLocal) continue; // your own throw is drawn by its local copy
      const smp = r.samples;
      if (!smp.length) continue;
      let a = smp[0]!, c = smp[smp.length - 1]!;
      for (let i = 0; i < smp.length - 1; i++) {
        if (smp[i]![0]! <= t && smp[i + 1]![0]! >= t) {
          a = smp[i]!;
          c = smp[i + 1]!;
          break;
        }
      }
      const k = c[0] === a[0] ? 1 : Math.max(0, Math.min(1, (t - a[0]!) / (c[0]! - a[0]!)));
      const moving = Math.abs(c[1]! - a[1]!) + Math.abs(c[2]! - a[2]!) + Math.abs(c[3]! - a[3]!) > 0.002;
      this.place(this.meshes[used++]!, GRENADES[r.typeIdx]?.id ?? 'frag', a[1]! + (c[1]! - a[1]!) * k, a[2]! + (c[2]! - a[2]!) * k, a[3]! + (c[3]! - a[3]!) * k, moving ? this.spin + r.id : 0);
    }
    for (let i = used; i < MAX_SHOWN; i++) this.meshes[i]!.visible = false;
  }

  private place(mesh: THREE.Mesh, type: string, x: number, y: number, z: number, spin: number) {
    const geo = this.geos.get(type) ?? this.geos.get('frag');
    if (!geo) {
      mesh.visible = false;
      return;
    }
    mesh.geometry = geo;
    mesh.position.set(x, y, z);
    mesh.rotation.set(spin, spin * 0.6, 0);
    mesh.visible = true;
  }

  clear() {
    this.sim.clear();
    this.remotes.clear();
    this.areaSim.clear();
    this.netAreas.clear();
    this.netList.length = 0;
    this.fx.clear();
    this.showArc(null as unknown as RAPIER.World, null);
    for (const m of this.meshes) m.visible = false;
  }
}
