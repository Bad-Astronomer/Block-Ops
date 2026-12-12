import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  ARENA,
  COMBAT,
  LOADOUT,
  SLOT,
  PLAYER,
  TICK_DT,
  applyTuning,
  encodeInput,
  punchRad,
  speedMulOf,
  type AckMsg,
  type DamageMsg,
  type DeathMsg,
  type HitMsg,
  type MatchMsg,
  type MapDef,
  type MoveInput,
  type ShotMsg,
  type SnapshotMsg,
  type SpawnMsg,
  type WeaponInput,
} from '@blockops/shared';
import { Input } from '../input/Input.ts';
import { Renderer } from '../render/Renderer.ts';
import { buildMapMeshes } from '../render/MapBuilder.ts';
import { createSky } from '../render/Sky.ts';
import { Viewmodel } from '../render/Viewmodel.ts';
import { Effects } from '../render/Effects.ts';
import { Sfx, type ShotKind } from '../audio/Sfx.ts';
import { Hud } from '../ui/Hud.ts';
import type { Settings } from '../ui/settings.ts';
import type { NetSession } from '../net/Net.ts';
import { RemotePlayers } from '../net/RemotePlayers.ts';
import { Physics } from './Physics.ts';
import { Player, type PendingInput } from './Player.ts';
import { Weapon } from './Weapon.ts';
import { Targets } from './Targets.ts';
import { CATALOG, type WeaponVisual } from './WeaponCatalog.ts';
import { Hotbar } from '../ui/Hotbar.ts';

const MAX_PITCH = Math.PI / 2 - 0.01;
/** Radians per mouse count at sensitivity 1.0 (≈ CS:GO/Valorant-ish scale). */
const MOUSE_RAD = 0.0011;
const MAX_PENDING = 180; // 3 s of unacked inputs before we stop recording

const NEUTRAL: Omit<MoveInput, 'yaw'> = { forward: 0, right: 0, jump: false, crouch: false, sprint: false, ads: false };

/** Per-match state. Practice = local targets; online = server-authoritative with prediction. */
interface Session {
  kind: 'practice' | 'online';
  physics: Physics;
  player: Player;
  weapon: Weapon;
  targets: Targets | null;
  net: NetSession | null;
  remotes: RemotePlayers | null;
  pending: PendingInput[];
  seq: number;
  /** Online combat state (practice: always alive, 100 HP). */
  alive: boolean;
  hp: number;
  death: { killer: number; at: THREE.Vector3; respawnAt: number } | null;
  lastKiller: number;
  kills: { t: number }[];
}

const WEAPON_NAMES: Record<string, string> = { kv47: 'KV-47', service: 'Service', karambit: 'Karambit', fall: 'the void' };
/** Catalog model shown for each loadout slot (primary KV-47, secondary Service, melee knife). */
const SLOT_VISUAL = [
  CATALOG.findIndex((w) => w.id === 'kv47'),
  CATALOG.findIndex((w) => w.id === 'service'),
  CATALOG.findIndex((w) => w.kind === 'knife'),
];
/** Loadout slot whose stats a catalog model uses (dev hotbar: pistols fire the Service profile). */
const slotForVisual = (v: WeaponVisual) => (v.kind === 'knife' ? SLOT.melee : v.kind === 'pistol' ? SLOT.secondary : SLOT.primary);
/** Shot sound family of a loadout slot. */
const shotKindOfSlot = (slot: number): ShotKind => (CATALOG[SLOT_VISUAL[slot] ?? 0]?.kind === 'pistol' ? 'pistol' : 'rifle');

/**
 * Game shell: renderer, scene, input, HUD, audio live for the whole page;
 * a Session (practice or online) is created per match.
 * Loop: fixed 60 Hz simulation + render every animation frame with interpolation.
 */
export class Game {
  readonly input: Input;
  readonly renderer: Renderer;
  readonly sfx = new Sfx();
  readonly hud = new Hud();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(90, 1, 0.05, 400);
  private sky: THREE.Mesh;
  private sun: THREE.DirectionalLight;
  private effects = new Effects();
  private viewmodel: Viewmodel;
  private hotbar = new Hotbar(CATALOG);
  private scoped = false;
  /** `?dev` route: practice with the showcase hotbar (every model, KV-47 profile). */
  readonly dev = new URLSearchParams(location.search).has('dev');
  /** Loadout slot the player wants (0 = primary, 1 = secondary, 2 = melee). */
  private wantSlot = 0;
  /** Previous slot, for Q (last weapon). */
  private lastSlot = SLOT.melee as number;
  private tmpFwd = new THREE.Vector3();
  private tmpUp = new THREE.Vector3();
  private lastPredictedHit = 0;
  private matchPhase: MatchMsg['phase'] | null = null;
  private killcamYaw = 0;
  private killcamPitch = 0;
  private map: MapDef = ARENA;
  private s: Session | null = null;

  private acc = 0;
  private lastTime = performance.now();
  private paused = true;
  private score = 0;
  private stepDist = 0;
  private landDip = 0;
  private camRoll = 0;
  private punch = 0;
  private fovCurrent = 90;
  private showStats = false;
  private menuOrbit = 0;
  private stats = { frames: 0, accTime: 0, fps: 0, frameMs: 0, simMs: 0, worst: 0, worstShown: 0, lastErr: 0 };
  private tmpEye = new THREE.Vector3();

  /** DEV: tuning overrides changed (server broadcast or reset on leave), for the F4 panel. */
  onTuning: (overrides: Record<string, number>) => void = () => {};

  /** Called when an online session ends unexpectedly (server closed / kicked). */
  onDisconnected: (reason: string) => void = () => {};

  constructor(
    canvas: HTMLCanvasElement,
    public settings: Settings,
  ) {
    this.input = new Input(canvas);
    this.renderer = new Renderer(canvas);
    const map = this.map;

    this.scene.fog = new THREE.Fog(map.fog.color, map.fog.near, map.fog.far);
    this.sky = createSky(map);
    this.scene.add(this.sky);
    this.scene.add(new THREE.HemisphereLight(map.ambient.sky, map.ambient.ground, map.ambient.intensity));
    const sunDir = new THREE.Vector3(...map.sun.dir).normalize();
    this.sun = new THREE.DirectionalLight(map.sun.color, map.sun.intensity);
    this.sun.position.copy(sunDir).multiplyScalar(60);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    const r = Math.max(...map.size) * 0.62;
    sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.near = 1; sc.far = 160;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this.renderer.onShadowConfig = (_on, size) => {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    };

    this.scene.add(buildMapMeshes(map, this.renderer.maxAnisotropy));
    this.scene.add(this.effects.group);
    this.viewmodel = new Viewmodel(sunDir);
    this.selectWeapon(0, true);
    this.scene.add(this.camera);

    this.applySettings(settings);
    window.addEventListener('resize', () => this.onResize());
    this.onResize();
  }

  get inMatch() {
    return this.s !== null;
  }

  get session(): NetSession | null {
    return this.s?.net ?? null;
  }

  applySettings(s: Settings) {
    this.settings = s;
    this.renderer.setQuality(s.quality);
    this.sfx.setVolume(s.volume);
    this.showStats = s.showStats;
    this.hud.showDebug(s.showStats);
  }

  // ---------------------------------------------------------------- sessions

  async startPractice() {
    await this.leave();
    const physics = await Physics.create(this.map);
    const player = new Player(physics);
    const sp = this.map.spawns[0]!;
    player.spawn(...sp.p, THREE.MathUtils.degToRad(sp.yaw));
    const targets = new Targets(physics, this.map.targets);
    this.scene.add(targets.group);
    physics.step();
    this.s = { kind: 'practice', physics, player, weapon: new Weapon(physics), targets, net: null, remotes: null, pending: [], seq: 0, alive: true, hp: COMBAT.maxHp, death: null, lastKiller: 0, kills: [] };
    this.score = 0;
    this.hud.setMode('practice');
    this.hotbar.el.hidden = !this.dev;
    this.selectWeapon(this.dev ? this.hotbar.index : 0, true);
    this.hud.setScore(0);
    this.hud.setHealth(COMBAT.maxHp);
  }

  async startOnline(net: NetSession) {
    await this.leave();
    const physics = await Physics.create(this.map);
    const player = new Player(physics);
    const remotes = new RemotePlayers();
    this.scene.add(remotes.group);
    const welcome = await net.welcome;
    remotes.myId = welcome.id;
    player.spawn(welcome.spawn.x, welcome.spawn.y, welcome.spawn.z, welcome.spawn.yaw);
    const s: Session = { kind: 'online', physics, player, weapon: new Weapon(physics), targets: null, net, remotes, pending: [], seq: 0, alive: true, hp: COMBAT.maxHp, death: null, lastKiller: 0, kills: [] };
    this.s = s;
    this.hotbar.el.hidden = true;
    this.hud.setHealth(COMBAT.maxHp);
    const nameOf = (id: number) => net.roster.get(id)?.name ?? (id === 0 ? 'the void' : `Player ${id}`);

    net.onSnapshot = (snap: SnapshotMsg) => remotes.onSnapshot(snap, net.roster);
    net.onRoster = () => {
      remotes.myTeam = net.roster.get(net.myId)?.team ?? 0;
      remotes.onRoster(net.roster);
      this.hud.setRoster([...net.roster.values()], net.myId);
    };
    net.onAck = ([seq, state, hp]: AckMsg) => {
      while (s.pending.length && s.pending[0]!.seq <= seq) s.pending.shift();
      this.stats.lastErr = player.reconcile(state, s.pending);
      if (s.alive) {
        s.hp = hp;
        this.hud.setHealth(hp);
      }
    };
    net.onShot = (id: number, shot: ShotMsg) => this.remoteShot(id, shot);
    net.onHit = ([, , head]: HitMsg) => {
      // Server-confirmed hit: show the marker only if prediction didn't already.
      if (performance.now() - this.lastPredictedHit > 150) {
        this.hud.hit(head === 1);
        this.sfx.hit(head === 1);
      }
    };
    net.onDamage = ([, , ax, az, hpAfter]: DamageMsg) => {
      s.hp = hpAfter;
      this.hud.setHealth(hpAfter);
      const f = player.feet;
      const attackerYaw = Math.atan2(-(ax - f.x), -(az - f.z));
      let rel = attackerYaw - player.yaw;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      this.hud.damageFrom(-rel); // + = to the right on screen
      this.sfx.land(5);
    };
    net.onDeath = (m: DeathMsg) => this.onDeath(s, m, nameOf);
    net.onMatch = (m: MatchMsg) => this.onMatch(s, m, nameOf);
    net.onNotice = (text: string) => this.hud.flashToast(text.toUpperCase());
    net.onTune = (o) => {
      applyTuning(o); // same values as the server → prediction stays exact
      this.onTuning(o);
    };
    net.onSpawn = (m: SpawnMsg) => {
      player.spawn(m.x, m.y, m.z, m.yaw);
      s.alive = true;
      s.death = null;
      s.hp = COMBAT.maxHp;
      s.weapon.reset();
      this.hud.setHealth(COMBAT.maxHp);
      this.hud.hideDeathCard();
      this.viewmodel.setHidden(false);
    };
    net.onClosed = (code: number) => {
      if (this.s === s) {
        void this.leave();
        this.onDisconnected(code === 1000 ? '' : `Disconnected from server (code ${code}).`);
      }
    };
    this.hud.setMode('online');
    this.selectWeapon(this.hotbar.index, true);
    this.hud.setRoom(net.roomName, net.code);
    // The first roster can arrive before these handlers exist: apply it now (my team drives tag logic).
    net.onRoster();
    if (net.match) this.onMatch(s, net.match, nameOf);
  }

  private losRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private losDir = new THREE.Vector3();
  private losSession: Session | null = null;
  private losFn: ((from: THREE.Vector3, to: THREE.Vector3) => boolean) | null = null;

  /** Map line-of-sight test for enemy name tags (Rapier ray vs map, ignoring my own capsule). */
  private losFor(s: Session) {
    if (this.losSession !== s || !this.losFn) {
      this.losSession = s;
      this.losFn = (from, to) => {
        const d = this.losDir.copy(to).sub(from);
        const len = d.length();
        if (len < 0.01) return true;
        d.multiplyScalar(1 / len);
        const r = this.losRay;
        r.origin.x = from.x; r.origin.y = from.y; r.origin.z = from.z;
        r.dir.x = d.x; r.dir.y = d.y; r.dir.z = d.z;
        return s.physics.world.castRay(r, len - 0.05, true, undefined, undefined, s.player.colliderHandle) === null;
      };
    }
    return this.losFn;
  }

  /** True while the results screen is up (everyone frozen). */
  private frozen(s: Session): boolean {
    return s.net?.match?.phase === 'results';
  }

  /** Match phase changes: results card on match end, cleanup when the next match starts. */
  private onMatch(s: Session, m: MatchMsg, nameOf: (id: number) => string) {
    const prev = this.matchPhase;
    this.matchPhase = m.phase;
    if (m.phase === 'results' && prev !== 'results') {
      const myTeam = s.net!.roster.get(s.net!.myId)?.team ?? 0;
      const a = m.awards;
      const awards: { label: string; name: string; value: string }[] = [];
      if (a?.topFragger) awards.push({ label: 'TOP FRAGGER', name: nameOf(a.topFragger), value: `${a.topKills} kill${a.topKills === 1 ? "" : "s"}` });
      if (a?.bestKd) awards.push({ label: 'BEST K/D', name: nameOf(a.bestKd), value: a.kd.toFixed(2) });
      if (a?.headhunter) awards.push({ label: 'HEADHUNTER', name: nameOf(a.headhunter), value: `${a.headshots} headshot${a.headshots === 1 ? "" : "s"}` });
      this.hud.showResults(m.winner ?? -1, m.scores, myTeam, awards);
      if (m.winner === myTeam) this.sfx.kill();
    } else if (m.phase === 'playing' && prev === 'results') {
      this.hud.hideResults();
      s.kills = [];
      s.lastKiller = 0;
      this.hud.flashToast('NEW MATCH');
    }
  }

  async leave() {
    const s = this.s;
    if (!s) return;
    this.s = null;
    this.matchPhase = null;
    if (s.targets) this.scene.remove(s.targets.group);
    if (s.remotes) {
      s.remotes.clear();
      this.scene.remove(s.remotes.group);
    }
    if (s.net) await s.net.leave();
    s.physics.dispose();
    // Tuning overrides belong to the session (server or practice): back to the shipped defaults.
    applyTuning({});
    this.onTuning({});
    this.hud.setMode('menu');
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.hud.show(!p && this.inMatch);
    if (!p) {
      this.sfx.unlock();
      this.lastTime = performance.now();
      if (this.s?.kind === 'practice') this.acc = 0;
    }
  }

  start() {
    const frame = (now: number) => {
      this.frame(now);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private onResize() {
    const aspect = window.innerWidth / window.innerHeight;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.viewmodel.resize(aspect);
  }

  // ---------------------------------------------------------------- frame

  private frame(now: number) {
    const frameDt = Math.max(0, Math.min((now - this.lastTime) / 1000, 0.25));
    this.lastTime = now;
    const gl = this.renderer.gl;
    gl.info.reset();
    const s = this.s;

    const [dx, dy] = this.input.consumeMouse();
    if (s && !this.paused) {
      const adsK = this.fovMul(s);
      const k = this.settings.sensitivity * MOUSE_RAD * adsK;
      s.player.yaw -= dx * k;
      s.player.pitch = THREE.MathUtils.clamp(s.player.pitch - dy * k, -MAX_PITCH, MAX_PITCH);
      if (this.input.consumePressed('F3')) {
        this.showStats = !this.showStats;
        this.settings.showStats = this.showStats;
        this.hud.showDebug(this.showStats);
      }
      this.hud.showScoreboard(s.kind === 'online' && this.input.down('Tab'));
      const wheel = this.input.consumeWheel();
      if (this.dev && s.kind === 'practice') {
        // Dev showcase hotbar: 1–9 picks a slot on the current page, the wheel cycles through everything.
        for (let k = 1; k <= 9; k++) {
          if (this.input.consumePressed(`Digit${k}`)) {
            const i = this.hotbar.slotIndex(k - 1);
            if (i !== null && i !== this.hotbar.index) this.selectWeapon(i);
          }
        }
        if (wheel !== 0) this.selectWeapon(this.hotbar.step(wheel));
      } else if (!this.frozen(s)) {
        // Loadout: 1 primary, 2 secondary, 3 melee, Q = last weapon, wheel cycles.
        let want = -1;
        if (this.input.consumePressed('Digit1')) want = SLOT.primary;
        if (this.input.consumePressed('Digit2')) want = SLOT.secondary;
        if (this.input.consumePressed('Digit3')) want = SLOT.melee;
        if (this.input.consumePressed('KeyQ')) want = this.lastSlot;
        if (wheel !== 0) want = (this.wantSlot + Math.sign(wheel) + LOADOUT.length) % LOADOUT.length;
        if (want >= 0 && want !== this.wantSlot) this.selectWeapon(SLOT_VISUAL[want]!);
      }
    }

    // Fixed-step simulation. Online matches keep ticking while the menu is open
    // (the world doesn't pause) — we just send neutral input.
    const simStart = performance.now();
    const simulate = s && (!this.paused || s.kind === 'online');
    if (s && simulate) {
      this.acc += frameDt;
      let steps = 0;
      while (this.acc >= TICK_DT && steps < 8) {
        this.tick(s, TICK_DT);
        this.acc -= TICK_DT;
        steps++;
      }
      if (steps === 8) this.acc = 0; // spiral-of-death guard
    }
    const simMs = performance.now() - simStart;
    const alpha = simulate ? this.acc / TICK_DT : 1;

    if (s) this.updateCamera(s, alpha, frameDt);
    else this.updateMenuCamera(frameDt);
    this.sky.position.copy(this.camera.position);

    s?.targets?.render(alpha);
    s?.remotes?.update(frameDt, this.camera, s ? this.losFor(s) : null);
    // Audio listener follows the camera (other players' shots are positional).
    this.camera.getWorldDirection(this.tmpFwd);
    this.tmpUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const cp = this.camera.position;
    this.sfx.setListener(cp.x, cp.y, cp.z, this.tmpFwd.x, this.tmpFwd.y, this.tmpFwd.z, this.tmpUp.x, this.tmpUp.y, this.tmpUp.z);
    this.effects.update(frameDt);
    if (s) {
      const sliding = s.player.move.slideTime > 0;
      this.viewmodel.update(frameDt, {
        ads: s.weapon.ads,
        speed: s.player.horizontalSpeed,
        grounded: s.player.move.grounded,
        mouseDX: dx / Math.max(frameDt * 60, 0.25),
        mouseDY: dy / Math.max(frameDt * 60, 0.25),
        reload: s.weapon.reloading > 0 && s.weapon.gun ? 1 - s.weapon.reloading / s.weapon.gun.reloadTime : 0,
        sliding,
        sprinting: s.player.move.sprinting && s.player.horizontalSpeed > 6,
      });
    }

    gl.clear();
    gl.render(this.scene, this.camera);
    if (s && s.alive) {
      gl.clearDepth();
      gl.render(this.viewmodel.scene, this.viewmodel.camera);
    }

    if (s && !this.paused) {
      const p = s.player;
      const gun = s.weapon.gun;
      if (gun) this.hud.setAmmo(s.weapon.mag, gun.magSize, s.weapon.reloading > 0);
      else this.hud.setAmmo(0, 0, false);
      this.hud.setFireMode(gun ? s.weapon.mode : 'melee');
      if (s.death) this.hud.setDeathTimer((s.death.respawnAt - performance.now()) / 1000);
      this.hud.setSpeed(p.horizontalSpeed);
      this.hud.setSpread(
        s.weapon.currentSpread({ speed: p.horizontalSpeed, grounded: p.move.grounded, crouched: p.move.crouched }),
        this.camera.fov,
        s.weapon.ads > 0.6,
      );
      if (s.net) {
        this.hud.setPing(s.net.pingMs, s.net.roster.size);
        const m = s.net.match;
        if (m) {
          const results = m.phase === 'results';
          this.hud.setMatch(m.scores, s.net.remaining, m.killLimit, s.net.roster.get(s.net.myId)?.team ?? 0, results);
          if (results) this.hud.setResultsTimer(s.net.remaining);
        }
      }
    }
    this.updateStats(frameDt, simMs);
    this.renderer.adapt(frameDt * 1000);
  }

  private updateCamera(s: Session, alpha: number, frameDt: number) {
    const p = s.player;
    if (!s.alive && s.death) {
      // Killcam: from where you died, turn to look at your killer (live).
      const d = s.death;
      const eyeY = d.at.y + PLAYER.standEye + 0.3;
      this.camera.position.set(d.at.x, eyeY, d.at.z);
      const k = s.remotes?.positionOf(d.killer);
      if (k) {
        const dx = k.x - d.at.x, dz = k.z - d.at.z, dy = k.y + 1.2 - eyeY;
        const yaw = Math.atan2(-dx, -dz);
        const pitch = Math.atan2(dy, Math.hypot(dx, dz));
        let dyaw = yaw - this.killcamYaw;
        dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
        const t = Math.min(1, frameDt * 4);
        this.killcamYaw += dyaw * t;
        this.killcamPitch += (pitch - this.killcamPitch) * t;
      }
      this.camera.rotation.set(this.killcamPitch, this.killcamYaw, 0, 'YXZ');
      this.setFov(this.fovCurrent + (this.settings.fov * 0.8 - this.fovCurrent) * Math.min(1, frameDt * 3));
      if (this.scoped) {
        this.scoped = false;
        this.hud.setScoped(false);
      }
      return;
    }
    p.eyePosition(alpha, frameDt, this.tmpEye);
    this.landDip = Math.max(0, this.landDip - frameDt * 0.6);
    this.punch = Math.max(0, this.punch - frameDt * 0.25);
    this.camera.position.copy(this.tmpEye);
    this.camera.position.y -= Math.sin(Math.min(1, this.landDip * 6) * Math.PI) * this.landDip;
    const sliding = p.move.slideTime > 0;
    this.camRoll += ((sliding ? -0.05 : 0) - this.camRoll) * Math.min(1, frameDt * 10);
    // CS view punch (recoil kick) is part of the weapon state: the camera shows it, bullets follow it.
    const kick = punchRad(s.weapon.st);
    this.camera.rotation.set(p.pitch + kick.pitch + this.punch, p.yaw + kick.yaw, this.camRoll, 'YXZ');
    const sprinting = p.move.sprinting && p.horizontalSpeed > 6;
    // Scoped snipers: overlay + strong zoom once fully aimed; everything else: mild ADS zoom.
    const scoped = !!this.weaponDef.scope && s.weapon.ads > 0.85 && !this.paused;
    if (scoped !== this.scoped) {
      this.scoped = scoped;
      this.viewmodel.setHidden(scoped);
      this.hud.setScoped(scoped);
    }
    const fovTarget = this.settings.fov * this.fovMul(s) * (scoped ? 1 : sliding ? 1.06 : sprinting ? 1.04 : 1);
    this.setFov(this.fovCurrent + (fovTarget - this.fovCurrent) * Math.min(1, frameDt * 16));
  }

  /** Slow orbit over the map behind the main menu. */
  private updateMenuCamera(frameDt: number) {
    this.menuOrbit += frameDt * 0.05;
    const r = 30;
    this.camera.position.set(Math.sin(this.menuOrbit) * r, 14, Math.cos(this.menuOrbit) * r);
    this.camera.lookAt(0, 1.5, 0);
    this.setFov(70);
  }

  private setFov(fov: number) {
    this.fovCurrent = fov;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  get weaponDef(): WeaponVisual {
    return CATALOG[this.hotbar.index]!;
  }

  /** Field-of-view multiplier for the current aim state (also scales mouse sensitivity). */
  private fovMul(s: Session): number {
    const scope = this.weaponDef.scope;
    if (scope && this.scoped) return scope.zoom;
    return 1 - s.weapon.ads * (1 - (s.weapon.gun?.adsFov ?? 1));
  }

  /**
   * Switch weapon. Visual = catalog model; gameplay slot = KV-47 (0) or Karambit (1).
   * In the dev showcase every gun model fires the KV-47 profile.
   */
  selectWeapon(i: number, silent = false) {
    this.hotbar.select(i);
    const def = CATALOG[i]!;
    const slot = slotForVisual(def);
    if (slot !== this.wantSlot) this.lastSlot = this.wantSlot;
    this.wantSlot = slot;
    void this.viewmodel.setWeapon(def);
    this.hud.setWeaponName(def.name);
    if (!silent) this.sfx.dry();
  }

  // ---------------------------------------------------------------- tick

  private tick(s: Session, dt: number) {
    const inp = this.input;
    const p = s.player;
    const active = !this.paused;
    const live = active && s.alive && !this.frozen(s);
    const wInput: WeaponInput = {
      fire: live && inp.fire,
      alt: live && inp.ads,
      reload: live && inp.consumePressed('KeyR'),
      toggleMode: live && inp.consumePressed('KeyV'),
      slot: this.wantSlot,
    };
    const move: MoveInput = live
      ? {
          forward: (inp.down('KeyW') ? 1 : 0) - (inp.down('KeyS') ? 1 : 0),
          right: (inp.down('KeyD') ? 1 : 0) - (inp.down('KeyA') ? 1 : 0),
          jump: inp.down('Space'),
          crouch: inp.down('KeyC') || inp.down('ControlLeft'),
          // Firing or reloading cancels sprint.
          sprint: (inp.down('ShiftLeft') || inp.down('ShiftRight')) && !inp.fire && s.weapon.reloading <= 0,
          ads: inp.ads && LOADOUT[this.wantSlot]?.kind === 'gun',
          yaw: p.yaw,
          speedMul: speedMulOf(LOADOUT[s.weapon.slot]),
        }
      : { ...NEUTRAL, yaw: p.yaw, speedMul: speedMulOf(LOADOUT[s.weapon.slot]) };
    const jumpPressed = live && inp.consumePressed('Space');
    p.tick(move, jumpPressed, dt);

    const seq = ++s.seq;
    if (s.net) {
      if (s.pending.length < MAX_PENDING) s.pending.push({ seq, move: { ...move }, jumpPressed });
      s.net.sendInput(
        encodeInput(seq, move, jumpPressed, p.pitch, {
          fire: wInput.fire,
          reload: wInput.reload,
          toggleMode: wInput.toggleMode,
          slot: wInput.slot,
          renderTick: s.remotes?.renderTick ?? 0,
        }),
      );
    }

    if (p.move.jumped) this.sfx.jump();
    if (p.move.slid) this.sfx.slide();
    if (p.landed > 0) {
      this.sfx.land(p.landed);
      this.landDip = Math.min(0.12, p.landed * 0.008);
      this.viewmodel.onLand(p.landed);
    }
    if (p.move.grounded && !p.move.crouched && p.horizontalSpeed > 3) {
      this.stepDist += p.horizontalSpeed * dt;
      if (this.stepDist > 2.3) {
        this.stepDist = 0;
        this.sfx.step();
      }
    }
    // Practice: respawn locally if we fall out. Online: the server does it.
    if (s.kind === 'practice' && p.feet.y < -25) {
      const sp = this.map.spawns[0]!;
      p.spawn(...sp.p, THREE.MathUtils.degToRad(sp.yaw));
    }

    // Weapon: shared deterministic sim (same seed as the server) + local feedback.
    const res = s.weapon.tick(
      dt,
      wInput,
      {
        eye: p.eyeNow(this.tmpEye),
        yaw: p.yaw,
        pitch: p.pitch,
        speed: p.horizontalSpeed,
        grounded: p.move.grounded,
        crouched: p.move.crouched,
        exclude: p.colliderHandle,
        playerId: s.net?.myId ?? 1,
        seq,
      },
      (id, _head, dmg) => s.targets?.damage(id, dmg) ?? false,
      s.remotes ? (o, d, maxT, pad) => s.remotes!.hitTest(o, d, maxT, pad) : null,
    );
    if (res.dry) this.sfx.dry();
    if (res.reloadStarted) this.sfx.reload();
    if (res.modeChanged) this.hud.flashToast(s.weapon.mode.toUpperCase());
    for (const shot of res.results) {
      this.viewmodel.onShot();
      if (shot.melee) {
        this.sfx.slide();
      } else {
        this.sfx.shot(this.weaponDef.kind === 'pistol' ? 'pistol' : 'rifle');
        this.punch = Math.min(0.02, this.punch + 0.006);
        this.effects.tracer(this.muzzleWorld(), shot.end);
      }
      if (shot.normal) this.effects.impact(shot.end, shot.normal, shot.targetId !== null ? 0xe8553e : 0xd8d2c4);
      if (shot.playerId !== null) {
        // Predicted hit on another player: instant feedback, the server confirms damage.
        this.lastPredictedHit = performance.now();
        this.hud.hit(shot.head);
        this.sfx.hit(shot.head);
        this.effects.impact(shot.end, shot.dir.clone().negate(), 0xe8553e);
      }
      if (shot.targetId !== null) {
        this.hud.hit(shot.head);
        this.sfx.hit(shot.head);
        if (shot.killed) {
          this.score++;
          this.hud.setScore(this.score);
          this.sfx.kill();
          this.hud.flashToast(shot.head ? 'HEADSHOT' : shot.melee ? 'KNIFED' : 'ELIMINATED', shot.head);
        }
      }
    }

    s.targets?.tick(dt);
    s.physics.step();
  }

  /** Kill feed, cube burst, my death (killcam + card) or my kill (skill pop-ups). */
  private onDeath(s: Session, m: DeathMsg, nameOf: (id: number) => string) {
    const net = s.net!;
    const me = net.myId;
    const weapon = WEAPON_NAMES[m.weapon] ?? m.weapon;
    const victimColor = net.roster.get(m.victim)?.color ?? 0xcccccc;
    this.hud.killFeed(m.killer ? nameOf(m.killer) : '', nameOf(m.victim), m.killer ? weapon : 'fell', m.head, m.killer === me || m.victim === me);
    this.effects.cubeBurst(new THREE.Vector3(m.x, m.y, m.z), victimColor);

    if (m.victim === me) {
      s.alive = false;
      s.hp = 0;
      s.lastKiller = m.killer;
      s.death = { killer: m.killer, at: new THREE.Vector3(m.x, m.y, m.z), respawnAt: performance.now() + COMBAT.respawnTime * 1000 };
      this.killcamYaw = s.player.yaw;
      this.killcamPitch = 0;
      this.hud.setHealth(0);
      this.hud.showDeathCard(m.killer ? nameOf(m.killer) : 'the void', m.killer ? weapon : '');
      this.sfx.land(12);
      return;
    }
    if (m.killer === me) {
      const now = performance.now();
      s.kills = s.kills.filter((k) => now - k.t < 4000);
      s.kills.push({ t: now });
      const tags: string[] = [];
      if (s.kills.length === 2) tags.push('DOUBLE KILL');
      else if (s.kills.length >= 3) tags.push(s.kills.length === 3 ? 'TRIPLE KILL' : 'RAMPAGE');
      if (m.weapon === 'karambit') tags.push('KNIFED');
      else if (m.head) tags.push('HEADSHOT');
      if (s.lastKiller === m.victim) {
        tags.push('REVENGE');
        s.lastKiller = 0;
      }
      const f = s.player.feet;
      if (Math.hypot(m.x - f.x, m.z - f.z) > 35) tags.push('LONGSHOT');
      this.hud.flashToast(tags.length ? tags.join(' · ') : 'ELIMINATED', m.head);
      this.sfx.kill();
    } else if (m.assist === me) {
      this.hud.flashToast('ASSIST');
    }
  }

  /** Another player's shot: tracer from their gun, impact, distance-attenuated sound. */
  private remoteShot(shooterId: number, m: ShotMsg) {
    const s = this.s;
    if (!s?.remotes) return;
    const start = new THREE.Vector3(m[0], m[1], m[2]);
    const end = new THREE.Vector3(m[3], m[4], m[5]);
    const from = s.remotes.positionOf(shooterId);
    if (from) start.set(from.x, from.y + 1.35, from.z).lerp(start, 0.25); // start near their avatar's gun
    this.effects.tracer(start, end);
    if (m[6] !== 0 || m[7] !== 0 || m[8] !== 0) this.effects.impact(end, new THREE.Vector3(m[6], m[7], m[8]));
    // Positional: panned toward the shooter, quieter and duller with distance.
    const at = from ?? start;
    this.sfx.shotAt(at.x, at.y + 1.4, at.z, this.camera.position.distanceTo(at), shotKindOfSlot(s.remotes.slotOf(shooterId)));
  }

  /**
   * World-space tracer origin that lines up with the viewmodel's barrel tip ON SCREEN.
   * The viewmodel uses its own camera/FOV, so we project its muzzle to NDC and cast that
   * screen point into the world camera, 1.2 m out — bullets visibly leave the barrel.
   */
  private muzzleWorld(): THREE.Vector3 {
    // Scoped: the viewmodel is hidden — bullets leave from just under the scope's centre.
    if (this.scoped) return new THREE.Vector3(0, -0.06, -1.2).applyQuaternion(this.camera.quaternion).add(this.camera.position);
    const ndc = this.viewmodel.muzzleNDC(new THREE.Vector3());
    const p = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(this.camera);
    const dir = p.sub(this.camera.position).normalize();
    return this.camera.position.clone().addScaledVector(dir, 1.2);
  }

  private updateStats(frameDt: number, simMs: number) {
    const st = this.stats;
    st.frames++;
    st.accTime += frameDt;
    st.simMs = Math.max(st.simMs * 0.95, simMs);
    st.worst = Math.max(st.worst, frameDt * 1000);
    if (st.accTime >= 0.5) {
      st.fps = st.frames / st.accTime;
      st.frameMs = (st.accTime / st.frames) * 1000;
      st.worstShown = st.worst;
      st.frames = 0;
      st.accTime = 0;
      st.worst = 0;
      if (this.showStats) {
        const gl = this.renderer.gl;
        const i = gl.info;
        const size = gl.getDrawingBufferSize(new THREE.Vector2());
        const s = this.s;
        const lines = [
          `FPS ${st.fps.toFixed(0)}  frame ${st.frameMs.toFixed(2)} ms  worst ${st.worstShown.toFixed(1)} ms`,
          `sim ${st.simMs.toFixed(2)} ms`,
          `draws ${i.render.calls}  tris ${(i.render.triangles / 1000).toFixed(1)}k`,
          `geo ${i.memory.geometries}  tex ${i.memory.textures}  prog ${i.programs?.length ?? 0}`,
          `res ${size.x}×${size.y} @ ${this.renderer.pixelRatio.toFixed(2)}x  (${this.settings.quality})`,
        ];
        if (s) {
          const f = s.player.feet;
          lines.push(`pos ${f.x.toFixed(1)} ${f.y.toFixed(1)} ${f.z.toFixed(1)}  ${s.player.move.grounded ? 'ground' : 'air'}${s.player.move.crouched ? ' crouch' : ''}`);
        }
        if (s?.net) {
          lines.push(`net ping ${s.net.pingMs.toFixed(0)} ms  unacked ${s.pending.length}  last correction ${(st.lastErr * 100).toFixed(1)} cm`);
        }
        this.hud.setDebug(lines.join('\n'));
      }
    }
  }
}
