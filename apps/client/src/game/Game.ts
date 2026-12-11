import * as THREE from 'three';
import { ARENA, TICK_DT, type MapDef, type MoveInput } from '@blockops/shared';
import { Input } from '../input/Input.ts';
import { Renderer } from '../render/Renderer.ts';
import { buildMapMeshes } from '../render/MapBuilder.ts';
import { createSky } from '../render/Sky.ts';
import { Viewmodel } from '../render/Viewmodel.ts';
import { Effects } from '../render/Effects.ts';
import { Sfx } from '../audio/Sfx.ts';
import { Hud } from '../ui/Hud.ts';
import type { Settings } from '../ui/settings.ts';
import { Physics } from './Physics.ts';
import { Player } from './Player.ts';
import { Weapon, RIFLE } from './Weapon.ts';
import { Targets } from './Targets.ts';

const MAX_PITCH = Math.PI / 2 - 0.01;
/** Radians per mouse count at sensitivity 1.0 (≈ CS:GO/Valorant-ish scale). */
const MOUSE_RAD = 0.0011;

/**
 * Game loop: fixed 60 Hz simulation (deterministic, server-ready) + render every
 * animation frame with interpolation between the last two sim states.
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
  private player: Player;
  private weapon: Weapon;
  private targets: Targets;
  private effects = new Effects();
  private viewmodel: Viewmodel;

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
  private stats = { frames: 0, accTime: 0, fps: 0, frameMs: 0, simMs: 0, worst: 0, worstShown: 0 };
  private tmpEye = new THREE.Vector3();

  private constructor(
    canvas: HTMLCanvasElement,
    private physics: Physics,
    private map: MapDef,
    public settings: Settings,
  ) {
    this.input = new Input(canvas);
    this.renderer = new Renderer(canvas);

    // --- World ---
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
    physics.loadMap(map);

    this.targets = new Targets(physics, map.targets);
    this.scene.add(this.targets.group);
    this.scene.add(this.effects.group);

    this.player = new Player(physics);
    this.player.spawn(map.spawns[0]!);
    this.weapon = new Weapon(physics);
    this.viewmodel = new Viewmodel(sunDir);
    this.scene.add(this.camera);

    this.applySettings(settings);
    window.addEventListener('resize', () => this.onResize());
    this.onResize();
    // Ensure the colliders exist in the query structures before the first tick.
    physics.step();
  }

  static async create(canvas: HTMLCanvasElement, settings: Settings): Promise<Game> {
    const physics = await Physics.create();
    return new Game(canvas, physics, ARENA, settings);
  }

  applySettings(s: Settings) {
    this.settings = s;
    this.renderer.setQuality(s.quality);
    this.sfx.setVolume(s.volume);
    this.showStats = s.showStats;
    this.hud.showDebug(s.showStats);
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.hud.show(!p);
    if (!p) {
      this.sfx.unlock();
      this.lastTime = performance.now();
      this.acc = 0;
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

  private frame(now: number) {
    const frameDt = Math.max(0, Math.min((now - this.lastTime) / 1000, 0.25));
    this.lastTime = now;
    const gl = this.renderer.gl;
    gl.info.reset();

    // --- Mouse look (every frame, not per tick — lowest possible latency) ---
    const [dx, dy] = this.input.consumeMouse();
    if (!this.paused) {
      const adsK = 1 - this.weapon.ads * (1 - RIFLE.adsFov);
      const k = this.settings.sensitivity * MOUSE_RAD * adsK;
      this.player.yaw -= dx * k;
      this.player.pitch = THREE.MathUtils.clamp(this.player.pitch - dy * k, -MAX_PITCH, MAX_PITCH);
      if (this.input.consumePressed('F3')) {
        this.showStats = !this.showStats;
        this.settings.showStats = this.showStats;
        this.hud.showDebug(this.showStats);
      }
    }

    // --- Fixed-step simulation ---
    const simStart = performance.now();
    if (!this.paused) {
      this.acc += frameDt;
      let steps = 0;
      while (this.acc >= TICK_DT && steps < 8) {
        this.tick(TICK_DT);
        this.acc -= TICK_DT;
        steps++;
      }
      if (steps === 8) this.acc = 0; // spiral-of-death guard
    }
    const simMs = performance.now() - simStart;
    const alpha = this.paused ? 1 : this.acc / TICK_DT;

    // --- Camera ---
    this.player.eyePosition(alpha, this.tmpEye);
    this.landDip = Math.max(0, this.landDip - frameDt * 0.6);
    this.punch = Math.max(0, this.punch - frameDt * 0.25);
    this.camera.position.copy(this.tmpEye);
    this.camera.position.y -= Math.sin(Math.min(1, this.landDip * 6) * Math.PI) * this.landDip;
    const sliding = this.player.move.slideTime > 0;
    this.camRoll += ((sliding ? -0.05 : 0) - this.camRoll) * Math.min(1, frameDt * 10);
    this.camera.rotation.set(this.player.pitch + this.punch, this.player.yaw, this.camRoll, 'YXZ');
    const sprinting = this.player.move.sprinting && this.player.horizontalSpeed > 6;
    const fovTarget = this.settings.fov * (1 - this.weapon.ads * (1 - RIFLE.adsFov)) * (sliding ? 1.06 : sprinting ? 1.04 : 1);
    this.fovCurrent += (fovTarget - this.fovCurrent) * Math.min(1, frameDt * 16);
    if (Math.abs(this.camera.fov - this.fovCurrent) > 0.01) {
      this.camera.fov = this.fovCurrent;
      this.camera.updateProjectionMatrix();
    }
    this.sky.position.copy(this.camera.position);

    // --- Animate visuals ---
    this.targets.render(alpha);
    this.effects.update(frameDt);
    this.viewmodel.update(frameDt, {
      ads: this.weapon.ads,
      speed: this.player.horizontalSpeed,
      grounded: this.player.move.grounded,
      mouseDX: dx / Math.max(frameDt * 60, 0.25),
      mouseDY: dy / Math.max(frameDt * 60, 0.25),
      reload: this.weapon.reloading > 0 ? 1 - this.weapon.reloading / RIFLE.reloadTime : 0,
      sliding,
      sprinting,
    });

    // --- Render: world, then viewmodel on top ---
    gl.clear();
    gl.render(this.scene, this.camera);
    gl.clearDepth();
    gl.render(this.viewmodel.scene, this.viewmodel.camera);

    // --- HUD ---
    if (!this.paused) {
      this.hud.setAmmo(this.weapon.mag, RIFLE.magSize, this.weapon.reloading > 0);
      this.hud.setSpeed(this.player.horizontalSpeed);
      this.hud.setSpread(
        this.weapon.currentSpread({ speed: this.player.horizontalSpeed, grounded: this.player.move.grounded, crouched: this.player.move.crouched }),
        this.camera.fov,
        this.weapon.ads > 0.6,
      );
    }
    this.updateStats(frameDt, simMs);
    this.renderer.adapt(frameDt * 1000);
  }

  private tick(dt: number) {
    const inp = this.input;
    const move: MoveInput = {
      forward: (inp.down('KeyW') ? 1 : 0) - (inp.down('KeyS') ? 1 : 0),
      right: (inp.down('KeyD') ? 1 : 0) - (inp.down('KeyA') ? 1 : 0),
      jump: inp.down('Space'),
      crouch: inp.down('KeyC') || inp.down('ControlLeft'),
      // Firing or reloading cancels sprint.
      sprint: (inp.down('ShiftLeft') || inp.down('ShiftRight')) && !inp.fire && this.weapon.reloading <= 0,
      ads: inp.ads,
      yaw: this.player.yaw,
    };
    const jumpPressed = inp.consumePressed('Space');
    const p = this.player;
    p.tick(move, jumpPressed, dt);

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
    if (p.feet.y < -25) p.spawn(this.map.spawns[0]!);

    // Weapon
    if (inp.consumePressed('KeyR') && this.weapon.startReload()) this.sfx.reload();
    const res = this.weapon.tick(
      dt,
      inp.fire,
      inp.ads,
      {
        eye: p.eyeNow(this.tmpEye),
        yaw: p.yaw,
        pitch: p.pitch,
        speed: p.horizontalSpeed,
        grounded: p.move.grounded,
        crouched: p.move.crouched,
        exclude: p.colliderHandle,
      },
      (id, head) => this.targets.damage(id, RIFLE.damage * (head ? RIFLE.headMul : 1)),
    );
    p.pitch = THREE.MathUtils.clamp(p.pitch + res.kickPitch, -MAX_PITCH, MAX_PITCH);
    p.yaw += res.kickYaw;
    if (res.dry) this.sfx.dry();
    for (const shot of res.shots) {
      this.sfx.shot();
      this.viewmodel.onShot();
      this.punch = Math.min(0.02, this.punch + 0.006);
      const muzzle = this.muzzleWorld();
      this.effects.tracer(muzzle, shot.end);
      if (shot.normal) this.effects.impact(shot.end, shot.normal, shot.targetId !== null ? 0xe8553e : 0xd8d2c4);
      if (shot.targetId !== null) {
        this.hud.hit(shot.head);
        this.sfx.hit(shot.head);
        if (shot.killed) {
          this.score++;
          this.hud.setScore(this.score);
          this.sfx.kill();
          this.hud.flashToast(shot.head ? 'HEADSHOT ELIMINATION' : 'ELIMINATED', shot.head);
        }
      }
    }
    if (!this.weapon.reloading && this.weapon.mag === 0) this.weapon.startReload();

    this.targets.tick(dt);
    this.physics.step();
  }

  /**
   * World-space tracer origin that lines up with the viewmodel's barrel tip ON SCREEN.
   * The viewmodel uses its own camera/FOV, so we project its muzzle to NDC and cast that
   * screen point into the world camera, 1.2 m out — bullets visibly leave the barrel.
   */
  private muzzleWorld(): THREE.Vector3 {
    const ndc = this.viewmodel.muzzleNDC(new THREE.Vector3());
    const p = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(this.camera);
    const dir = p.sub(this.camera.position).normalize();
    return this.camera.position.clone().addScaledVector(dir, 1.2);
  }

  private updateStats(frameDt: number, simMs: number) {
    const s = this.stats;
    s.frames++;
    s.accTime += frameDt;
    s.simMs = Math.max(s.simMs * 0.95, simMs);
    s.worst = Math.max(s.worst, frameDt * 1000);
    if (s.accTime >= 0.5) {
      s.fps = s.frames / s.accTime;
      s.frameMs = (s.accTime / s.frames) * 1000;
      s.worstShown = s.worst;
      s.frames = 0;
      s.accTime = 0;
      s.worst = 0;
      if (this.showStats) {
        const gl = this.renderer.gl;
        const i = gl.info;
        const size = gl.getDrawingBufferSize(new THREE.Vector2());
        const f = this.player.feet;
        this.hud.setDebug(
          [
            `FPS ${s.fps.toFixed(0)}  frame ${s.frameMs.toFixed(2)} ms  worst ${s.worstShown.toFixed(1)} ms`,
            `sim ${s.simMs.toFixed(2)} ms`,
            `draws ${i.render.calls}  tris ${(i.render.triangles / 1000).toFixed(1)}k`,
            `geo ${i.memory.geometries}  tex ${i.memory.textures}  prog ${i.programs?.length ?? 0}`,
            `res ${size.x}×${size.y} @ ${this.renderer.pixelRatio.toFixed(2)}x  (${this.settings.quality})`,
            `pos ${f.x.toFixed(1)} ${f.y.toFixed(1)} ${f.z.toFixed(1)}  ${this.player.move.grounded ? 'ground' : 'air'}${this.player.move.crouched ? ' crouch' : ''}`,
          ].join('\n'),
        );
      }
    }
  }
}
