import * as THREE from 'three';
import { FINALE, FIN_NONE, FIN_GEN, FIN_PHONE, FIN_QUIET, FIN_BOSS, FIN_EXTRACT, atFinaleGen, atPhone, groundHeight } from '@blockops/shared';
import { ModelBuilder } from '../render/ModelBuilder.ts';
import { enableFlashlights, pointLights } from '../render/Flashlights.ts';
import { buildGenerator, type GeneratorParts, type Prompt, selfLitTree } from './ZombiesWorld.ts';

/**
 * The finale on the client (owner, 2026-12-15 → ZOMBIES.md "The finale"; built 2026-12-17; server truth in 'zfin' and
 * 'zheli'):
 *   - the second generator, in the north spawn trench by the command dugout's door (the first one's model);
 *   - the field telephone on the command dugout's map table: a wooden case with its lid open, twin bells, a magneto
 *     crank, the handset on its cradle, a lamp that says whether it has power; its line runs to the generator;
 *   - the helicopter: a modern utility helicopter (olive, a glazed nose, open cabin doors, skids, a four-blade rotor
 *     with a blur disc, a tail rotor, nav lights and a beacon, a door gunner on the right), with a searchlight under the
 *     nose that follows the Major (a soft shaft through the air and a pool of light on the ground) and a door gun whose
 *     rounds come in 'zheli' [1, x, y, z]. It flies to the server's 10 Hz positions, banks into its turns, noses down
 *     as it speeds up, and kicks up the mud when it's low.
 *
 * Draw calls: each model is merged into one mesh per material (ModelBuilder): the phone ~8, the helicopter ~14 (its
 * spinning rotors are their own meshes).
 */

const C = {
  olive: 0x4c5541,
  oliveDk: 0x363d2f,
  oliveLt: 0x5b644d,
  steel: 0x25282c,
  steelLt: 0x50555c,
  black: 0x121314,
  glass: 0x0d1418,
  interior: 0x15171a,
  pale: 0x9fa290,
  rubber: 0x161616,
  walnut: 0x5b4128,
  walnutDk: 0x3a2a1a,
  brass: 0x9a7f42,
  bakelite: 0x17120e,
  paper: 0xcfc6a8,
  ink: 0x3a362e,
  leather: 0x4a3322,
  cord: 0x2d2620,
};
const lam = (color: number, emissive = 0) => new THREE.MeshLambertMaterial({ color, emissive });

/**
 * The second generator, in the command dugout beside the map table (its panel facing out of the doorway, +z), its lamp
 * hanging from the dugout's roof (1.9 m up), its cable along the back wall to the table's leg and up to the telephone.
 */
const GEN2_SPEC = {
  box: FINALE.gen.box,
  lamp: FINALE.gen.lamp,
  yaw: Math.PI / 2,
  cable: [[FINALE.gen.box[3] + 0.04, -42.9], [-1.24, -42.9]] as [number, number][],
  riser: [-1.24, -42.9, 0.8] as [number, number, number],
  hang: 'roof' as const,
  roof: 1.9,
};

interface PhoneParts {
  g: THREE.Group;
  crank: THREE.Group;
  clapper: THREE.Group;
  lamp: THREE.MeshBasicMaterial;
  glow: THREE.Sprite;
  ring: number;
  t: number;
}

interface HeliParts {
  g: THREE.Group;
  /** Pitch / roll (inside the yaw). */
  tilt: THREE.Group;
  rotor: THREE.Group;
  disc: THREE.Mesh;
  tailRotor: THREE.Group;
  lamp: THREE.Group;
  lens: THREE.Sprite;
  gun: THREE.Group;
  beacons: THREE.Sprite[];
  shaft: THREE.Mesh;
  shaftMat: THREE.ShaderMaterial;
}

/** Where the searchlight's lens sits on the helicopter (its own space: nose towards −z), and the door gun's pivot. */
const LAMP_AT = new THREE.Vector3(0, 0.55, -2.75);
const GUN_AT = new THREE.Vector3(1.32, 1.45, -0.15);
const MUZZLE = new THREE.Vector3(0, 0.02, -1.05); // (along the door gun, in its own space)
/** How far up from what it lights the searchlight's light acts from (the flashlight term falls off fast; see spot()). */
const SPOT_FROM = 9;

export class Finale {
  readonly group = enableFlashlights(new THREE.Group(), { deep: true });
  stage = FIN_NONE;
  private gen: GeneratorParts;
  private phone: PhoneParts;
  private heli: HeliParts | null = null;
  /** Where to board (owner, 2026-12-19): a ring on the ground the size of the boarding reach, and a soft column of light. */
  private lz = buildLandingZone();
  private lzOn = 0;
  /** Server truth for the helicopter: where, which way, what the light's on, 0 flying / 1 landing / 2 down. */
  private hs = { has: false, x: 0, y: 0, z: 0, yaw: 0, tx: 0, ty: 0, tz: 0, st: 0 };
  /** Shown: eased towards hs, with its velocity (for the tilt). */
  private shown = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, pitch: 0, roll: 0, tx: 0, ty: 0, tz: 0 };
  private dustT = 0;
  private t = 0;
  /**
   * The extraction cutscene (owner, 2026-12-18): the helicopter lifts off and flies away north, the camera on the ground
   * nearby looking up and following it. `t` s in, where it started, where the camera stands and what it looks at.
   */
  private cut: { t: number; x0: number; y0: number; z0: number; yaw0: number; cam: THREE.Vector3; look: THREE.Vector3; fov: number; done: () => void } | null = null;
  /** Which hold you're on (Game sets it each frame from the prompt): the crank turns while you hold it. */
  cranking = false;
  /** The sirens (stage FIN_QUIET starts), the telephone getting through (it rings). */
  onSirens: () => void = () => {};
  onRing: (x: number, y: number, z: number) => void = () => {};
  /** A door-gun round: from the muzzle to where it hit (a zombie, or the mud). */
  onDoorGun: (from: THREE.Vector3, to: THREE.Vector3) => void = () => {};
  /** The helicopter came / went (Game starts and stops its sound). */
  onHeli: (here: boolean) => void = () => {};
  /** Rotor wash near the ground (a puff of mud). */
  onWash: (x: number, y: number, z: number) => void = () => {};
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private muzzle = new THREE.Vector3();
  private shotTo = new THREE.Vector3();

  constructor() {
    this.gen = buildGenerator(GEN2_SPEC);
    selfLitTree(this.gen.g, 0.2); // (readable without your torch, by its baked lamp: ZOMBIE_LAMPS)
    this.group.add(this.gen.g);
    this.phone = buildPhone();
    this.group.add(this.phone.g);
    this.group.add(this.lz.g);
    this.applyStage();
  }

  /** 'zfin' [stage]. */
  onFin(m: number[]) {
    const st = m[0] ?? FIN_NONE;
    const was = this.stage;
    this.stage = st;
    if (st === FIN_NONE) this.cut = null; // (a new game)
    if (st === FIN_QUIET && was === FIN_PHONE) {
      this.phone.ring = 2.4;
      this.onRing(FINALE.phone.p[0], FINALE.phone.p[1] + 0.1, FINALE.phone.p[2]);
      this.onSirens();
    } else if (st === FIN_QUIET && was < FIN_PHONE) this.onSirens(); // (joined late)
    if (st === FIN_NONE) this.gone();
    this.applyStage();
  }

  private applyStage() {
    const on = this.stage >= FIN_PHONE;
    this.phone.lamp.color.setHex(on ? 0x7fe08a : 0x3a1a14);
  }

  /** 'zheli' [0, x, y, z, yaw, tx, ty, tz, stage] · [1, x, y, z] a door-gun round · [2] gone. */
  onHeliMsg(m: number[]) {
    if (m[0] === 2) { if (this.cut) { const d = this.cut.done; this.cut = null; d(); } return this.gone(); }
    if (m[0] === 1) {
      if (!this.heli) return;
      this.shotTo.set(m[1] ?? 0, m[2] ?? 0, m[3] ?? 0);
      // The gun swings onto it; the round leaves its muzzle.
      this.aimGun(this.shotTo);
      this.heli.gun.updateWorldMatrix(true, false);
      this.muzzle.copy(MUZZLE).applyMatrix4(this.heli.gun.children[0]!.matrixWorld);
      this.onDoorGun(this.muzzle, this.shotTo);
      return;
    }
    if (this.cut) return; // (it's flying the cutscene's way now)
    const [, x = 0, y = 0, z = 0, yaw = 0, tx = 0, ty = 0, tz = 0, st = 0] = m;
    const first = !this.hs.has;
    Object.assign(this.hs, { has: true, x, y, z, yaw, tx, ty, tz, st });
    if (first) {
      if (!this.heli) {
        this.heli = buildHeli();
        this.group.add(this.heli.g);
        this.group.add(this.heli.shaft);
      }
      Object.assign(this.shown, { x, y, z, yaw, vx: 0, vz: 0, pitch: 0, roll: 0, tx, ty, tz });
      this.onHeli(true);
    }
  }

  private gone() {
    if (this.heli) {
      this.group.remove(this.heli.g);
      this.group.remove(this.heli.shaft);
      this.heli = null;
    }
    if (this.hs.has) this.onHeli(false);
    this.hs.has = false;
  }

  /** Start the extraction cutscene (`done` once it's over); false if there's no helicopter to watch. */
  startCutscene(done: () => void): boolean {
    const h = this.heli;
    if (!h || !this.hs.has || this.cut) return false;
    const s = this.shown;
    const cx = s.x + 8, cz = s.z + 7;
    const cam = new THREE.Vector3(cx, groundHeight(cx, cz) + 1.6, cz);
    this.cut = { t: 0, x0: s.x, y0: s.y, z0: s.z, yaw0: s.yaw, cam, look: new THREE.Vector3(s.x, s.y + 1.5, s.z), fov: 62, done };
    return true;
  }

  get inCutscene(): boolean {
    return this.cut !== null;
  }

  /** During the cutscene: put the camera on its spot, looking up at the helicopter (true while it runs). */
  cutCamera(camera: THREE.PerspectiveCamera, dt: number): boolean {
    const c = this.cut;
    if (!c) return false;
    if (!this.heli) {
      // Flown off: hold the last shot a while (the results come up over it), then let go.
      c.t += dt;
      if (c.t > 16) { this.cut = null; return false; }
      camera.position.copy(c.cam);
      camera.lookAt(c.look);
      return true;
    }
    const s = this.shown;
    // Follow it a touch late (a person's head turning to follow it), the lens closing in as it goes.
    const k = 1 - Math.exp(-dt * 3.2);
    c.look.x += (s.x - c.look.x) * k; c.look.y += (s.y + 1.4 - c.look.y) * k; c.look.z += (s.z - c.look.z) * k;
    const d = c.cam.distanceTo(this.tmp.set(s.x, s.y, s.z));
    c.fov += (Math.max(34, 66 - d * 0.42) - c.fov) * k;
    camera.position.copy(c.cam);
    camera.lookAt(c.look);
    if (Math.abs(camera.fov - c.fov) > 0.01) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
    return true;
  }

  /**
   * The cutscene's flight: on the ground while its door gun clears the field (FINALE.sendOff.hold), then spool up, lift
   * off turning north, nose down and away, climbing.
   */
  private cutPath(dt: number) {
    const c = this.cut!, s = this.shown;
    c.t += dt;
    const t = Math.max(0, c.t - FINALE.sendOff.hold);
    const sm = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
    const turn = sm((t - 1.0) / 2.6);
    const dyaw = Math.atan2(Math.sin(0 - c.yaw0), Math.cos(0 - c.yaw0));
    s.yaw = c.yaw0 + dyaw * turn;
    const fwd = t > 3.2 ? 0.5 * 7 * (t - 3.2) ** 2 : 0;
    s.x = c.x0;
    s.z = c.z0 - fwd;
    s.y = c.y0 + 9 * sm((t - 1.0) / 3.0) + (t > 3.6 ? 0.9 * (t - 3.6) ** 2 : 0);
    s.pitch = -0.26 * sm((t - 2.9) / 0.8) + 0.08 * sm((t - 5) / 2);
    s.roll = Math.sin(turn * Math.PI) * -0.12;
    s.tx = s.x; s.ty = groundHeight(s.x, s.z - 8); s.tz = s.z - 8;
    // Lit up for the camera: the cabin's light spilling out of the open doors, and its landing light under the nose.
    pointLights.steady('heli-cut', s.x, s.y + 1.2, s.z + 0.5, 0xb8c2d6, 3.2, 9, true);
    pointLights.steady('heli-cut2', s.x, s.y - 1.5, s.z - 3, 0xe8eeff, 2.2, 8, true);
    if (t > 9) {
      // It's gone. The camera holds on the empty sky (cutCamera) until the results take over.
      this.gone();
      c.done();
    }
  }

  /** The helicopter's spot (for its sound), or null. */
  get heliAt(): THREE.Vector3 | null {
    return this.heli ? this.heli.g.position : null;
  }

  /**
   * The searchlight as a flashlight term (Flashlights.ts): `from` a few metres up its beam from what it lights (the
   * shader's falloff is made for torches), pointing down it. False when there's none.
   */
  spot(from: THREE.Vector3, dir: THREE.Vector3): boolean {
    const h = this.heli;
    if (!h) return false;
    const lamp = h.lamp.getWorldPosition(this.tmp);
    const s = this.shown;
    dir.set(s.tx - lamp.x, s.ty - lamp.y, s.tz - lamp.z);
    const len = dir.length();
    if (len < 0.5) return false;
    dir.divideScalar(len);
    from.set(s.tx, s.ty, s.tz).addScaledVector(dir, -Math.min(SPOT_FROM, len));
    return true;
  }

  update(dt: number, _cam: THREE.Vector3) {
    this.t += dt;
    // The second generator: its lamp, its bulb blinking while it can be started, running once it is.
    const g = this.gen;
    g.t += dt;
    const running = this.stage >= FIN_PHONE;
    if (running) {
      g.fly.rotation.x += dt * 14;
      g.body.position.y = Math.sin(g.t * 60) * 0.004;
    }
    const blink = this.stage === FIN_GEN ? (Math.sin(g.t * 6) > 0 ? 1 : 0.25) : 1;
    g.bulb.color.setHex(running ? 0x7fe08a : this.stage === FIN_GEN ? 0xffb340 : 0x3a2a20).multiplyScalar(blink);
    // (Its lamp is baked: ZOMBIE_LAMPS. No live light for things that stay put, owner 2026-12-18.)
    // The telephone: its lamp (blinking while it waits to be cranked), the crank under your hand, the bells.
    const p = this.phone;
    p.t += dt;
    const pb = this.stage === FIN_PHONE ? (Math.sin(p.t * 5) > 0 ? 1 : 0.3) : 1;
    p.lamp.color.setHex(this.stage >= FIN_QUIET ? 0x7fe08a : this.stage === FIN_PHONE ? 0xffb340 : 0x3a1a14).multiplyScalar(pb);
    (p.glow.material as THREE.SpriteMaterial).opacity = this.stage === FIN_PHONE ? 0.55 * pb : this.stage >= FIN_QUIET ? 0.35 : 0;
    if (this.cranking && this.stage === FIN_PHONE) p.crank.rotation.x -= dt * 9;
    if (p.ring > 0) {
      p.ring -= dt;
      p.clapper.rotation.z = Math.sin(p.t * 95) * 0.5 * Math.min(1, p.ring);
      p.crank.rotation.x -= dt * 4 * Math.min(1, p.ring);
    } else p.clapper.rotation.z = 0;
    this.updateHeli(dt);
    // The landing zone: up once it's coming down for you, brightest when it's down; pulsing.
    const want = this.stage === FIN_EXTRACT && this.heli && !this.cut ? (this.hs.st === 2 ? 1 : 0.45) : 0;
    this.lzOn += (want - this.lzOn) * Math.min(1, dt * 3);
    const z = this.lz;
    z.g.visible = this.lzOn > 0.01;
    if (z.g.visible) {
      const pulse = 0.75 + 0.25 * Math.sin(this.t * 4);
      z.ring.opacity = 0.75 * this.lzOn * pulse;
      z.inner.opacity = 0.22 * this.lzOn * pulse;
      z.beam.opacity = 0.16 * this.lzOn;
      z.wave.scale.setScalar(0.3 + ((this.t * 0.6) % 1) * 0.7); // a ring closing in on the spot, again and again
      z.waveMat.opacity = 0.5 * this.lzOn * (1 - ((this.t * 0.6) % 1));
    }
  }

  private updateHeli(dt: number) {
    const h = this.heli;
    if (!h || !this.hs.has) return;
    const s = this.shown, hs = this.hs;
    if (this.cut) {
      this.cutPath(dt);
      if (!this.heli) return; // (it's over)
    }
    const k = 1 - Math.exp(-dt * 5);
    let landed = !!this.cut && this.cut.t < 1; // (still sat on the ground, spooling up)
    if (!this.cut) {
      // Ease to the server's spot (10 Hz) and measure how fast it goes (for the tilt).
      const ox = s.x, oz = s.z;
      s.x += (hs.x - s.x) * k; s.y += (hs.y - s.y) * k; s.z += (hs.z - s.z) * k;
      const kt = 1 - Math.exp(-dt * 4);
      s.tx += (hs.tx - s.tx) * kt; s.ty += (hs.ty - s.ty) * kt; s.tz += (hs.tz - s.tz) * kt;
      const dy = Math.atan2(Math.sin(hs.yaw - s.yaw), Math.cos(hs.yaw - s.yaw));
      s.yaw += dy * k;
      const vx = (s.x - ox) / Math.max(dt, 1e-3), vz = (s.z - oz) / Math.max(dt, 1e-3);
      const kv = 1 - Math.exp(-dt * 3);
      s.vx += (vx - s.vx) * kv; s.vz += (vz - s.vz) * kv;
      // Nose down with forward speed, bank into the turn.
      const fwd = -Math.sin(s.yaw) * s.vx + -Math.cos(s.yaw) * s.vz;
      landed = hs.st === 2;
      const wantPitch = landed ? 0 : -Math.max(-0.12, Math.min(0.22, fwd * 0.016));
      const wantRoll = landed ? 0 : Math.max(-0.3, Math.min(0.3, dy * 2.2 + (hs.st === 0 ? -0.12 : 0)));
      s.pitch += (wantPitch - s.pitch) * kv;
      s.roll += (wantRoll - s.roll) * kv;
    }
    const bob = landed ? 0 : Math.sin(this.t * 1.3) * 0.12;
    h.g.position.set(s.x, s.y + bob, s.z);
    h.g.rotation.set(0, s.yaw, 0);
    h.tilt.rotation.set(s.pitch, 0, s.roll);
    // Rotors (and the blur disc, which shows the speed better than the blades can at 60 fps).
    h.rotor.rotation.y -= dt * 21;
    h.tailRotor.rotation.x += dt * 44;
    // The searchlight: aimed at what it watches.
    h.g.updateWorldMatrix(true, true);
    const lampW = h.lamp.parent!.localToWorld(this.tmp.copy(LAMP_AT));
    this.tmp2.set(s.tx, s.ty, s.tz);
    h.lamp.lookAt(this.tmp2);
    // The shaft: from the lens to the ground, widening.
    const len = lampW.distanceTo(this.tmp2);
    h.shaft.position.copy(lampW);
    h.shaft.lookAt(this.tmp2);
    h.shaft.scale.set(1, 1, len);
    h.shaftMat.uniforms.uLen!.value = len;
    // A pool of light where it points (with the flashlight term from spot()).
    pointLights.steady('heli-spot', s.tx, s.ty + 2.2, s.tz, 0xcfdcff, 1.6, 8, true); // (not on the gun in your hands)
    // Nav lights and the beacons.
    const beat = (this.t % 1.2) < 0.12;
    for (const b of h.beacons) (b.material as THREE.SpriteMaterial).opacity = beat ? 1 : 0.05;
    if (beat) pointLights.flash(s.x, s.y + 3.4, s.z, 0xff2a1a, 1.2, 9, 0.12);
    // Low over the ground: the downwash throws the mud about.
    const ground = groundHeight(s.x, s.z);
    const low = s.y - ground;
    if (low < 9) {
      this.dustT -= dt * (1.4 - low / 9);
      if (this.dustT <= 0) {
        this.dustT = 0.09;
        const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 4;
        const x = s.x + Math.sin(a) * r, z = s.z + Math.cos(a) * r;
        this.onWash(x, groundHeight(x, z) + 0.1, z);
      }
    }
  }

  /** Turn the door gun towards a point (in the helicopter's own space, within its arc out of the right door). */
  private aimGun(p: THREE.Vector3) {
    const h = this.heli;
    if (!h) return;
    const local = h.tilt.worldToLocal(this.tmp.copy(p)).sub(GUN_AT);
    const yaw = Math.max(-1.1, Math.min(1.1, Math.atan2(-local.x, -local.z) + Math.PI / 2));
    const pitch = Math.max(-1.2, Math.min(0.3, Math.atan2(local.y, Math.hypot(local.x, local.z))));
    h.gun.rotation.set(0, -Math.PI / 2 + yaw, 0);
    (h.gun.children[0] as THREE.Object3D).rotation.x = pitch;
  }

  /** The E prompt for the finale's pieces (null: nothing here). */
  prompt(feet: { x: number; y: number; z: number }): Prompt | null {
    if (atFinaleGen(feet)) {
      if (this.stage === FIN_GEN) return { key: 'Hold E', text: 'Start the generator', ok: true, hold: true, holdTime: FINALE.gen.hold, kind: 'power', sub: 'It powers the field telephone' };
      if (this.stage === FIN_NONE) return { key: '', text: 'A generator, out of fuel', ok: false, kind: 'use', sub: `Hold out until wave ${FINALE.wave} is over` };
      return { key: '', text: 'The generator is running', ok: true, kind: 'use', sub: 'The field telephone has power' };
    }
    if (atPhone(feet)) {
      if (this.stage === FIN_PHONE) return { key: 'Hold E', text: 'Crank the field telephone', ok: true, hold: true, holdTime: FINALE.phone.hold, kind: 'power', tag: 'CALL FOR EXTRACTION' };
      if (this.stage < FIN_PHONE) return { key: '', text: 'The field telephone is dead', ok: false, kind: 'use', sub: this.stage === FIN_GEN ? 'Start the generator beside it' : `Hold out until wave ${FINALE.wave} is over` };
      return { key: '', text: 'Extraction is on its way', ok: true, kind: 'use', sub: 'Get up top by the crater' };
    }
    return null;
  }

  /** Markers: the generator / telephone while they're the objective, the landing spot once it's time to go. */
  mark(): { x: number; y: number; z: number; label: string } | null {
    if (this.stage === FIN_GEN) {
      const b = FINALE.gen.box;
      return { x: (b[0] + b[3]) / 2, y: b[4] + 0.9, z: (b[2] + b[5]) / 2, label: 'GENERATOR' };
    }
    if (this.stage === FIN_PHONE) return { x: FINALE.phone.p[0], y: FINALE.phone.p[1] + 0.6, z: FINALE.phone.p[2], label: 'TELEPHONE' };
    if (this.stage === FIN_QUIET) return { x: 0, y: 0.6, z: -3, label: 'EXTRACTION' };
    if (this.stage === FIN_EXTRACT && this.heli) {
      const [x, z] = FINALE.land;
      return { x, y: groundHeight(x, z) + 2.6, z, label: this.hs.st === 2 ? 'BOARD' : 'HELICOPTER' };
    }
    return null;
  }

  /** The Major's fight is on (the helicopter's spotlight finds him). */
  get bossOn(): boolean {
    return this.stage === FIN_BOSS;
  }
}

// ---- the landing zone ------------------------------------------------------------------------------------------------

/**
 * Where to board the helicopter (owner, 2026-12-19): a ring the size of the boarding reach (FINALE.board) laid on the
 * ground (each point at the ground's height there), a faint disc inside it, a ring closing in on the spot over and over,
 * and a soft column of light you can see from across the map. Additive, unlit, no light of its own.
 */
function buildLandingZone() {
  const g = new THREE.Group();
  const [lx, lz] = FINALE.land;
  const R = FINALE.board, N = 72;
  const mat = (o: number) => new THREE.MeshBasicMaterial({ color: 0xf2efe6, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  // A band following the ground between radii r0 and r1.
  const band = (r0: number, r1: number) => {
    const pos: number[] = [], idx: number[] = [];
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI * 2;
      for (const r of [r0, r1]) {
        const x = lx + Math.cos(a) * r, z = lz + Math.sin(a) * r;
        pos.push(x, groundHeight(x, z) + 0.08, z);
      }
      if (k < N) { const b = k * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    return geo;
  };
  const ringMat = mat(0.7), innerMat = mat(0.2), beamMat = mat(0.15);
  g.add(new THREE.Mesh(band(R - 0.22, R), ringMat));
  g.add(new THREE.Mesh(band(0.2, R - 0.22), innerMat));
  // The ring closing in: a flat ring round the spot, scaled down over and over.
  const waveMat = mat(0.5);
  const wave = new THREE.Mesh(new THREE.RingGeometry(R - 0.3, R - 0.1, N), waveMat);
  wave.rotation.x = -Math.PI / 2;
  const holder = new THREE.Group();
  holder.position.set(lx, groundHeight(lx, lz) + 0.12, lz);
  holder.add(wave);
  g.add(holder);
  // The column of light: an open cylinder, brighter at the bottom.
  const beamGeo = new THREE.CylinderGeometry(R * 0.9, R, 26, 32, 1, true).toNonIndexed();
  const p = beamGeo.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) { const f = Math.max(0, 1 - (p.getY(k) + 13) / 26); col.set([f, f, f], k * 3); }
  beamGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  beamMat.vertexColors = true;
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(lx, groundHeight(lx, lz) + 13, lz);
  g.add(beam);
  g.visible = false;
  g.renderOrder = 2;
  return { g, ring: ringMat, inner: innerMat, beam: beamMat, wave: holder, waveMat };
}

// ---- the field telephone -----------------------------------------------------------------------------------------------

/**
 * A field telephone in its wooden case (sized up a little so it reads from the doorway): dark walnut with darker
 * corner strips and brass corner caps, the lid open and leaning back (an instruction card and a leather loop inside),
 * twin brass bells on the front with a clapper between them, a status lamp in a brass bezel, two terminal posts with
 * the line going out of the back, a magneto crank on the right, the handset on a forked cradle on top with its braided
 * cord, and a message pad, a pencil and a tin mug beside it on a map sheet.
 */
/** The telephone's size (owner, 2026-12-19: it looked small next to the lantern). */
const PHONE_SCALE = 1.45;

function buildPhone(): PhoneParts {
  const [px, py, pz] = FINALE.phone.p;
  const g = new THREE.Group();
  g.position.set(px, py, pz);
  g.scale.setScalar(PHONE_SCALE); // (owner, 2026-12-19: it looked small next to the lantern)
  const M = {
    walnut: lam(C.walnut),
    walnutDk: lam(C.walnutDk),
    brass: lam(C.brass, 0x1c1405),
    steel: lam(C.steel),
    bakelite: lam(C.bakelite),
    paper: lam(C.paper, 0x0c0b08),
    ink: lam(C.ink),
    leather: lam(C.leather),
    cord: lam(C.cord),
    panel: lam(0x241f19),
    tin: lam(0x6b6e6a),
  };
  const b = new ModelBuilder();
  const W = 0.32, H = 0.16, D = 0.24;
  // The map sheet under it all (pale, with a grid and a few roads), and the case.
  b.box(M.paper, 0.62, 0.004, 0.44, -0.05, 0.002, 0.02, 0, 0.06, 0);
  for (let k = -3; k <= 3; k++) {
    b.box(M.ink, 0.6, 0.002, 0.004, -0.05, 0.005, 0.02 + k * 0.06, 0, 0.06, 0);
    b.box(M.ink, 0.004, 0.002, 0.42, -0.05 + k * 0.085, 0.005, 0.02, 0, 0.06, 0);
  }
  b.box(M.walnut, W, H, D, 0, H / 2 + 0.004, 0);
  // Darker strips at the corners and round the top and bottom, brass caps on the top corners.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box(M.walnutDk, 0.018, H + 0.004, 0.018, sx * (W / 2 - 0.006), H / 2 + 0.004, sz * (D / 2 - 0.006));
    b.box(M.brass, 0.03, 0.012, 0.03, sx * (W / 2 - 0.01), H + 0.006, sz * (D / 2 - 0.01));
    b.box(M.brass, 0.03, 0.012, 0.03, sx * (W / 2 - 0.01), 0.008, sz * (D / 2 - 0.01));
  }
  b.box(M.walnutDk, W + 0.006, 0.016, D + 0.006, 0, 0.012, 0);
  // The open top: a dark panel with the handset's cradle (two forked hooks) on it.
  b.box(M.panel, W - 0.03, 0.006, D - 0.03, 0, H + 0.006, 0);
  for (const sx of [-1, 1]) {
    b.box(M.steel, 0.012, 0.05, 0.012, sx * 0.075, H + 0.03, -0.01);
    b.box(M.steel, 0.012, 0.022, 0.03, sx * 0.075, H + 0.058, -0.01);
  }
  // (The lid is its own group, hinged at the back: see below.)
  // The front: a brass plate, two terminal posts, the status lamp's bezel.
  const fz = D / 2 + 0.003;
  b.box(M.brass, 0.1, 0.028, 0.004, -0.06, 0.12, fz);
  b.box(M.ink, 0.08, 0.004, 0.002, -0.06, 0.126, fz + 0.003);
  b.box(M.ink, 0.06, 0.004, 0.002, -0.07, 0.116, fz + 0.003);
  for (const sx of [-1, 1]) {
    b.cyl(M.brass, 0.012, 0.012, 0.02, 0.1 + sx * 0.025, H + 0.014, D / 2 - 0.03, 'y', 8);
    b.cyl(M.brass, 0.016, 0.016, 0.008, 0.1 + sx * 0.025, H + 0.028, D / 2 - 0.03, 'y', 10);
  }
  b.torus(M.brass, 0.017, 0.004, -0.12, 0.06, fz + 0.002, 0, 0, 0, 12);
  // Twin bells on the front, either side of the clapper's post.
  for (const sx of [-1, 1]) {
    b.lathe(M.brass, [[0.0, 0.0], [0.024, 0.002], [0.029, 0.01], [0.03, 0.02], [0.0, 0.022]], 0.035 + sx * 0.036, 0.065, fz, Math.PI / 2, 0, 0, 14);
    b.cyl(M.steel, 0.004, 0.004, 0.012, 0.035 + sx * 0.036, 0.065, fz - 0.004, 'z', 6);
  }
  // The magneto crank's boss on the right.
  b.cyl(M.brass, 0.028, 0.028, 0.012, W / 2 + 0.006, 0.085, 0.02, 'x', 14);
  // The handset on its cradle: a curved bar, the earpiece's cup at one end, the mouthpiece at the other.
  const hy2 = H + 0.072;
  b.rbox(M.bakelite, 0.2, 0.026, 0.03, 0.012, 0, hy2, -0.01);
  // (the earpiece's cup and the mouthpiece open downwards, towards the cradle, like a handset lying on its hooks)
  b.lathe(M.bakelite, [[0.0, 0], [0.034, 0.0], [0.036, 0.008], [0.03, 0.026], [0.014, 0.036], [0.0, 0.036]], -0.115, hy2 - 0.048, -0.01, 0, 0, 0.25, 16);
  b.lathe(M.bakelite, [[0.0, 0], [0.026, 0.0], [0.028, 0.006], [0.02, 0.024], [0.012, 0.036], [0.0, 0.036]], 0.115, hy2 - 0.046, -0.01, 0, 0, -0.3, 14);
  b.cyl(M.steel, 0.026, 0.026, 0.003, -0.111, hy2 - 0.049, -0.01, 'y', 14); // the earpiece's grille
  b.cyl(M.steel, 0.019, 0.019, 0.003, 0.112, hy2 - 0.047, -0.01, 'y', 12);
  // Its cord: braided cloth, sagging from the earpiece end down over the case's side and in at the back.
  const cordPts = [new THREE.Vector3(-0.1, hy2 - 0.01, -0.02), new THREE.Vector3(-0.15, hy2 - 0.05, -0.05), new THREE.Vector3(-0.175, 0.12, -0.07), new THREE.Vector3(-0.18, 0.05, -0.04), new THREE.Vector3(-0.17, 0.03, 0.02), new THREE.Vector3(-0.163, 0.06, 0.06)];
  for (let k = 0; k + 1 < cordPts.length; k++) b.rod(M.cord, cordPts[k]!, cordPts[k + 1]!, 0.005, 5);
  // The line: a twisted pair out of the back, flat on the table along its back edge to the back-left corner, where the
  // generator's cable comes up the table's leg (owner, 2026-12-19: it stuck out into the air). Points in the world
  // (the table's top), turned into the phone's own (scaled) space.
  const back = -D / 2 - 0.01;
  const L = (x: number, z: number, y = 0.006) => new THREE.Vector3((x - px) / PHONE_SCALE, y, (z - pz) / PHONE_SCALE);
  const edgeZ = -42.74, corner = L(-1.17, edgeZ);
  for (const off of [-0.006, 0.006]) {
    const o = off / PHONE_SCALE;
    const out = new THREE.Vector3(0.1 + off, 0.006, back - 0.03);
    b.rod(M.cord, new THREE.Vector3(0.1 + off, 0.05, back + 0.01), out, 0.003, 4);
    const behind = L(px + 0.1 * PHONE_SCALE, edgeZ);
    behind.x += off;
    b.rod(M.cord, out, behind, 0.003, 4);
    b.rod(M.cord, behind, new THREE.Vector3(corner.x, 0.006, corner.z + o), 0.003, 4);
    b.rod(M.cord, new THREE.Vector3(corner.x, 0.006, corner.z + o), L(-1.24, -42.9, 0.004), 0.003, 4); // over the corner to the cable's top
  }
  // A message pad and a pencil (no mug: owner, 2026-12-19).
  b.box(M.paper, 0.1, 0.008, 0.14, 0.27, 0.008, 0.08, 0, -0.25, 0);
  for (let k = 0; k < 5; k++) b.box(M.ink, 0.07, 0.001, 0.003, 0.27 - 0.008 * k, 0.013, 0.05 + k * 0.016, 0, -0.25, 0);
  b.cyl(M.walnutDk, 0.004, 0.004, 0.13, 0.32, 0.016, 0.07, 'z', 6);
  b.into(g);
  // Moving parts: the crank (turns round x), the clapper between the bells, the status lamp.
  const crank = new THREE.Group();
  crank.position.set(W / 2 + 0.014, 0.085, 0.02);
  g.add(crank);
  const cb = new ModelBuilder();
  cb.box(M.steel, 0.008, 0.012, 0.09, 0.004, 0, 0.045);
  cb.cyl(M.walnutDk, 0.011, 0.009, 0.045, 0.026, 0, 0.088, 'x', 10);
  cb.into(crank);
  // The lid, hinged along the case's back top edge and leaning back past upright: walnut outside; inside, the
  // instruction card (lines of print) and a leather loop.
  const lid = new THREE.Group();
  lid.position.set(0, H + 0.004, -D / 2);
  lid.rotation.x = -1.85;
  g.add(lid);
  const lb = new ModelBuilder();
  lb.box(M.walnut, W, 0.02, D, 0, 0.01, D / 2);
  for (const sx of [-1, 1]) lb.box(M.brass, 0.03, 0.022, 0.03, sx * (W / 2 - 0.01), 0.01, D - 0.012);
  lb.box(M.paper, W - 0.05, 0.003, D - 0.06, 0, -0.0015, D / 2 + 0.01);
  for (let k = 0; k < 7; k++) lb.box(M.ink, W - 0.1 - (k % 3) * 0.03, 0.002, 0.005, -0.01 + (k % 2) * 0.01, -0.0035, 0.05 + k * 0.022);
  lb.box(M.leather, 0.026, 0.006, D - 0.04, W / 2 - 0.045, -0.004, D / 2);
  lb.into(lid);
  const clapper = new THREE.Group();
  clapper.position.set(0.035, 0.065, fz + 0.006);
  g.add(clapper);
  const kb = new ModelBuilder();
  kb.box(M.steel, 0.004, 0.034, 0.004, 0, 0.012, 0);
  kb.sphere(M.steel, 0.007, 0, 0.03, 0, 1, 1, 1, 8);
  kb.into(clapper);
  const lamp = new THREE.MeshBasicMaterial({ color: 0x3a1a14 });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), lamp);
  bulb.position.set(-0.12, 0.06, fz + 0.004);
  g.add(bulb);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd27a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
  glow.scale.setScalar(0.12);
  glow.position.copy(bulb.position);
  g.add(glow);
  return { g, crank, clapper, lamp, glow, ring: 0, t: 0 };
}

// ---- the helicopter ------------------------------------------------------------------------------------------------------

/**
 * A modern utility helicopter (its own design, ~12 m long, rotor ~11 m), nose towards −z, the door gun out of the right
 * (+x) door: olive with darker panels; a rounded nose with a big tinted canopy, framed, two pilots' helmets inside; the
 * cabin with both sliding doors run back and a dim red light inside; the engine cowl on top with intakes and soot-dark
 * exhausts; a tapering tail boom with a pale band, the swept fin, the stabilisers, the tail rotor on the left; skids on
 * arched cross tubes; wire cutters, whip antennas, nav lights (red left, green right, white tail), two red beacons; the
 * searchlight in a yoke under the nose; the door gunner (a blocky figure in a helmet) behind a pintle gun.
 */
function buildHeli(): HeliParts {
  const g = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.position.y = 0;
  g.add(tilt);
  const M = {
    olive: lam(C.olive, 0x0d0f0b),
    oliveDk: lam(C.oliveDk, 0x0a0c08),
    oliveLt: lam(C.oliveLt, 0x0f110c),
    steel: lam(C.steel),
    steelLt: lam(C.steelLt),
    black: lam(C.black),
    glass: new THREE.MeshLambertMaterial({ color: C.glass, emissive: 0x060b0e }),
    interior: lam(C.interior),
    pale: lam(C.pale, 0x0b0b09),
    rubber: lam(C.rubber),
    soot: lam(0x1a1714),
    red: new THREE.MeshBasicMaterial({ color: 0x7a1410 }),
    crew: lam(0x3a3f33),
    visor: new THREE.MeshLambertMaterial({ color: 0x0a0c0e, emissive: 0x0a0a06 }),
    skin: lam(0x8a6a52),
  };
  const b = new ModelBuilder();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // Cabin: a rounded box, darker panel lines, the belly.
  b.rbox(M.olive, 2.3, 1.85, 3.5, 0.32, 0, 1.75, 0.05);
  b.rbox(M.oliveDk, 2.1, 0.35, 3.3, 0.15, 0, 0.92, 0.1);
  for (const z of [-1.2, 1.35]) b.box(M.oliveDk, 2.33, 1.5, 0.03, 0, 1.8, z);
  // The open doors: the dark cabin seen through each side, a red glow on the far wall, the doors slid back along the
  // fuselage (each with a window), rails above.
  for (const sx of [-1, 1]) {
    b.box(M.interior, 0.04, 1.3, 1.7, sx * 1.14, 1.72, -0.12);
    b.box(M.red, 0.02, 0.5, 0.9, sx * 1.1, 1.85, -0.12);
    b.rbox(M.oliveLt, 0.06, 1.35, 1.55, 0.03, sx * 1.2, 1.72, 1.2);
    b.box(M.glass, 0.03, 0.42, 0.55, sx * 1.235, 2.05, 1.25);
    b.box(M.steel, 0.05, 0.05, 3.0, sx * 1.2, 2.5, 0.45);
    b.box(M.steel, 0.05, 0.05, 3.0, sx * 1.18, 0.98, 0.45);
  }
  // Seats inside (two rows of webbing, for the depth through the doors).
  for (const z of [0.4, -0.45]) b.box(M.oliveDk, 1.8, 0.5, 0.1, 0, 1.4, z);
  // The body (owner, 2026-12-18: the cabin was just a block): a rounded aft fairing that tapers the cabin into the tail
  // boom, fuel sponsons low on each side, the door frames, panel seams and rivet lines, stencils, a rescue hoist over
  // the gunner's door, steps and grab handles, and the belly's hook, light and blade antennas.
  b.geo(M.olive, new THREE.CylinderGeometry(0.55, 1, 1.9, 12).rotateX(Math.PI / 2), 0, 2.0, 2.55, 0, 0, 0, 1.12, 0.82, 1);
  b.geo(M.oliveDk, new THREE.CylinderGeometry(0.62, 1.03, 0.06, 12).rotateX(Math.PI / 2), 0, 2.0, 2.0, 0, 0, 0, 1.12, 0.82, 1); // its seam
  b.rbox(M.oliveDk, 1.95, 0.5, 1.3, 0.2, 0, 1.15, 2.2); // the belly under it
  for (const sx of [-1, 1]) {
    // Sponsons: a rounded tank along the lower side, behind the door, with its strap and filler.
    b.rbox(M.oliveLt, 0.42, 0.42, 1.55, 0.18, sx * 1.27, 1.0, 1.0);
    b.box(M.oliveDk, 0.46, 0.46, 0.05, sx * 1.27, 1.0, 0.55);
    b.box(M.oliveDk, 0.46, 0.46, 0.05, sx * 1.27, 1.0, 1.45);
    b.cyl(M.black, 0.05, 0.05, 0.05, sx * 1.45, 1.18, 1.25, 'y', 8);
    // The doorway's frame (the opening the doors slid back from).
    b.box(M.oliveDk, 0.06, 0.08, 1.85, sx * 1.16, 2.42, -0.12);
    b.box(M.oliveDk, 0.06, 0.08, 1.85, sx * 1.16, 1.02, -0.12);
    for (const z of [-1.02, 0.78]) b.box(M.oliveDk, 0.06, 1.45, 0.08, sx * 1.16, 1.72, z);
    // Seams and a rivet line along the side ahead of the door, under the windows.
    b.box(M.oliveDk, 0.02, 0.02, 0.55, sx * 1.155, 1.3, -1.4);
    for (let k = 0; k < 6; k++) b.box(M.steelLt, 0.02, 0.025, 0.025, sx * 1.16, 2.3, -1.6 + k * 0.1);
    // Stencils on the slid-back door: a block of pale lines (serial, "NO STEP", weights).
    for (let k = 0; k < 3; k++) b.box(M.pale, 0.012, 0.035, 0.42 - k * 0.12, sx * 1.237, 1.55 - k * 0.07, 1.2 - k * 0.06);
    // A grab handle by the door and a step bar under the cockpit.
    b.box(M.steelLt, 0.05, 0.4, 0.04, sx * 1.19, 1.75, -1.15);
    b.strut(M.steelLt, V(sx * 1.05, 1.0, -1.45), V(sx * 1.2, 1.0, -1.45), 0.04);
    // Seams round the cowl's access panels.
    b.box(M.oliveDk, 0.02, 0.55, 0.02, sx * 0.735, 2.95, 0.1);
    b.box(M.oliveDk, 0.02, 0.55, 0.02, sx * 0.735, 2.95, 1.1);
    b.box(M.oliveDk, 0.02, 0.02, 1.0, sx * 0.735, 2.72, 0.6);
    // Bands round the tail boom where its sections join.
    b.box(M.pale, 0.012, 0.16, 0.6, sx * 0.44, 2.28, 4.0); // the tail number's stencil
  }
  for (const z of [3.4, 4.6, 6.1]) b.rod(M.oliveDk, V(0, 2.05 + (z - 1.6) * 0.07, z), V(0, 2.05 + (z - 1.6) * 0.07, z + 0.05), 0.595 - (z - 1.6) * 0.067, 14, 0.595 - (z - 1.6) * 0.067);
  // The rescue hoist over the gunner's (right) door: its arm off the roof and the drum.
  b.strut(M.steel, V(0.95, 2.7, -0.75), V(1.55, 2.78, -0.75), 0.07);
  b.cyl(M.oliveDk, 0.13, 0.13, 0.3, 1.6, 2.72, -0.75, 'z', 12);
  b.rod(M.black, V(1.6, 2.6, -0.75), V(1.6, 2.2, -0.75), 0.008, 4);
  // A pitot tube off the nose, the roof's handrails, the belly's cargo hook, its light and blade antennas.
  b.rod(M.steelLt, V(0.35, 1.6, -3.2), V(0.35, 1.6, -3.75), 0.015, 5);
  for (const sx of [-1, 1]) b.rod(M.steelLt, V(sx * 0.95, 2.72, -1.35), V(sx * 0.95, 2.72, -0.6), 0.02, 5);
  b.box(M.black, 0.12, 0.16, 0.2, 0, 0.72, 0.2);
  b.box(M.red, 0.14, 0.04, 0.14, 0, 0.73, -0.8);
  b.box(M.black, 0.02, 0.22, 0.3, 0, 0.7, 1.6, 0.25, 0, 0);
  b.box(M.black, 0.02, 0.16, 0.24, 0, 3.38, 1.4, -0.3, 0, 0);
  // The nose: lower body, the tinted canopy over it with its frame, chin windows, the pilots' helmets.
  b.sphere(M.olive, 1, 0, 1.45, -1.85, 1.13, 0.72, 1.65, 18);
  b.sphere(M.glass, 1, 0, 1.92, -2.05, 1.05, 0.72, 1.55, 18);
  b.box(M.oliveDk, 0.07, 0.08, 1.9, 0, 2.55, -2.05, -0.32, 0, 0);
  for (const sx of [-1, 1]) {
    b.strut(M.oliveDk, V(sx * 0.55, 1.6, -3.3), V(sx * 0.78, 2.5, -2.0), 0.06);
    b.strut(M.oliveDk, V(sx * 1.0, 1.55, -2.3), V(sx * 0.98, 2.45, -1.6), 0.06);
    b.sphere(M.glass, 0.24, sx * 0.42, 1.05, -2.95, 1, 0.75, 1.2, 10);
    // Pilots: helmet and shoulders.
    b.sphere(M.crew, 0.17, sx * 0.42, 2.05, -1.85, 1, 1.05, 1.1, 10);
    b.box(M.visor, 0.26, 0.09, 0.08, sx * 0.42, 2.03, -2.0);
    b.rbox(M.crew, 0.5, 0.32, 0.36, 0.08, sx * 0.42, 1.75, -1.75);
  }
  b.box(M.black, 0.9, 0.2, 0.5, 0, 1.9, -2.55, -0.25, 0, 0); // the instrument coaming
  // Wire cutters over and under the nose.
  b.strut(M.steelLt, V(0, 2.58, -2.6), V(0, 2.9, -3.05), 0.05, 0.12);
  b.strut(M.steelLt, V(0, 0.82, -2.6), V(0, 0.6, -3.1), 0.05, 0.12);
  // The engine cowl, its intakes and exhausts; the rotor's mast fairing.
  b.rbox(M.olive, 1.45, 0.72, 2.7, 0.22, 0, 2.95, 0.45);
  b.rbox(M.oliveDk, 1.2, 0.12, 2.4, 0.06, 0, 3.32, 0.45);
  for (const sx of [-1, 1]) {
    b.cyl(M.black, 0.2, 0.2, 0.06, sx * 0.62, 3.0, -0.55, 'z', 14);
    b.torus(M.steelLt, 0.2, 0.03, sx * 0.62, 3.0, -0.58, 0, 0, 0, 14);
    b.geo(M.soot, new THREE.CylinderGeometry(0.17, 0.2, 0.55, 12, 1, true).rotateZ(sx * 1.2), sx * 0.82, 3.0, 1.55);
    b.cyl(M.black, 0.15, 0.15, 0.02, sx * 1.04, 3.1, 1.55, 'x', 12);
  }
  b.cyl(M.oliveDk, 0.32, 0.4, 0.35, 0, 3.45, 0.15, 'y', 14);
  // The tail boom (tapering, rising a little), its pale band, the fin, the stabilisers, the tail rotor's gearbox.
  b.rod(M.olive, V(0, 2.05, 1.6), V(0, 2.45, 7.3), 0.58, 14, 0.2);
  b.rod(M.pale, V(0, 2.32, 5.2), V(0, 2.36, 5.55), 0.3, 14, 0.29);
  b.rod(M.oliveDk, V(0, 2.6, 1.9), V(0, 2.58, 6.8), 0.05, 6); // the drive shaft's cover along the top
  b.geo(M.olive, finGeometry(), 0, 2.35, 7.15);
  b.rbox(M.olive, 2.3, 0.07, 0.62, 0.03, 0, 2.38, 6.55);
  for (const sx of [-1, 1]) b.rbox(M.oliveDk, 0.06, 0.4, 0.6, 0.02, sx * 1.15, 2.42, 6.55);
  b.sphere(M.oliveDk, 0.2, -0.12, 3.62, 7.55, 1, 1, 1, 10);
  // Skids on arched cross tubes.
  for (const sx of [-1, 1]) {
    b.cyl(M.steel, 0.06, 0.06, 3.9, sx * 1.25, 0.08, 0.05, 'z', 8);
    b.rod(M.steel, V(sx * 1.25, 0.08, -1.9), V(sx * 1.25, 0.36, -2.3), 0.06, 8);
    b.sphere(M.steel, 0.06, sx * 1.25, 0.08, 2.0, 1, 1, 1, 6);
    for (const z of [-1.0, 1.1]) {
      b.rod(M.steel, V(sx * 1.25, 0.08, z), V(sx * 1.05, 0.72, z), 0.055, 8);
      b.rod(M.steel, V(sx * 1.05, 0.72, z), V(sx * 0.6, 0.86, z), 0.055, 8);
    }
    b.box(M.rubber, 0.12, 0.05, 0.4, sx * 1.25, 0.03, -1.2);
  }
  // Antennas, the step under each door.
  b.rod(M.black, V(0, 2.7, 3.4), V(0, 3.45, 3.9), 0.012, 4);
  b.rod(M.black, V(0.3, 0.75, 0.9), V(0.35, 0.25, 1.4), 0.012, 4);
  for (const sx of [-1, 1]) b.box(M.steel, 0.35, 0.03, 0.5, sx * 1.3, 0.62, -0.1);
  // The door gunner (right door): a blocky figure in a helmet, sat on the cabin floor's edge.
  b.box(M.crew, 0.36, 0.52, 0.26, 0.82, 1.42, 0.05);
  b.box(M.skin, 0.22, 0.22, 0.22, 0.82, 1.82, 0.05);
  b.sphere(M.crew, 0.16, 0.82, 1.92, 0.05, 1.05, 0.8, 1.1, 10);
  b.box(M.visor, 0.04, 0.06, 0.18, 0.94, 1.83, 0.05);
  b.box(M.crew, 0.5, 0.18, 0.18, 1.0, 1.24, 0.05); // thighs out over the sill
  b.box(M.crew, 0.14, 0.45, 0.16, 1.22, 1.0, 0.05); // shins
  b.into(tilt);
  // The door gun's pivot (turns to its target): no gun drawn any more (owner, 2026-12-19: barely visible; the rounds
  // coming out of the dark doorway are enough). Its muzzle is still where they start.
  const gun = new THREE.Group();
  gun.position.copy(GUN_AT);
  gun.rotation.y = -Math.PI / 2;
  tilt.add(gun);
  const gunTilt = new THREE.Group();
  gun.add(gunTilt);
  // Main rotor: the hub and four blades (with droop), and a faint blur disc for the speed.
  const rotor = new THREE.Group();
  rotor.position.set(0, 3.7, 0.15);
  tilt.add(rotor);
  const rb = new ModelBuilder();
  rb.cyl(M.steel, 0.09, 0.09, 0.45, 0, -0.1, 0, 'y', 10);
  rb.cyl(M.steelLt, 0.28, 0.28, 0.1, 0, 0.12, 0, 'y', 12);
  rb.cyl(M.black, 0.18, 0.12, 0.16, 0, 0.24, 0, 'y', 10);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    rb.box(M.black, 0.34, 0.05, 5.4, s * 2.95, 0.08, c * 2.95, 0, a, 0);
    rb.box(M.pale, 0.34, 0.052, 0.18, s * 5.5, 0.06, c * 5.5, 0, a, 0); // the painted tips
  }
  rb.into(rotor);
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.4, 5.65, 48, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0c0d0c, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
  disc.position.set(0, 3.78, 0.15);
  disc.renderOrder = 2;
  tilt.add(disc);
  const tipRing = new THREE.Mesh(new THREE.RingGeometry(5.45, 5.62, 64, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8a8d7c, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide }));
  tipRing.position.copy(disc.position);
  tilt.add(tipRing);
  // Tail rotor (left side of the fin), turning round x.
  const tailRotor = new THREE.Group();
  tailRotor.position.set(-0.24, 3.62, 7.55);
  tilt.add(tailRotor);
  const tb = new ModelBuilder();
  tb.cyl(M.steel, 0.08, 0.08, 0.14, 0, 0, 0, 'x', 10);
  for (let k = 0; k < 2; k++) tb.box(M.black, 0.03, 1.55, 0.16, -0.04, 0, 0, k * Math.PI / 2, 0, 0);
  tb.into(tailRotor);
  const tdisc = new THREE.Mesh(new THREE.CircleGeometry(0.8, 24).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0c0d0c, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }));
  tdisc.position.set(-0.28, 3.62, 7.55);
  tilt.add(tdisc);
  // The searchlight in its yoke under the nose (the lamp turns to what it lights).
  const yoke = new ModelBuilder();
  yoke.cyl(M.steel, 0.07, 0.07, 0.3, LAMP_AT.x, LAMP_AT.y + 0.32, LAMP_AT.z, 'y', 8);
  yoke.into(tilt);
  const lamp = new THREE.Group();
  lamp.position.copy(LAMP_AT);
  tilt.add(lamp);
  const lb = new ModelBuilder();
  lb.cyl(M.black, 0.2, 0.17, 0.32, 0, 0, -0.04, 'z', 14);
  lb.torus(M.steelLt, 0.2, 0.025, 0, 0, 0.13, 0, 0, 0, 16);
  lb.into(lamp);
  const lensMesh = new THREE.Mesh(new THREE.CircleGeometry(0.18, 18), new THREE.MeshBasicMaterial({ color: 0xf2f6ff }));
  lensMesh.position.z = 0.125;
  lamp.add(lensMesh);
  const lens = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xdfe8ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9 }));
  lens.scale.setScalar(1.6);
  lens.position.z = 0.2;
  lamp.add(lens);
  // (lookAt points +z at the target: the lens is on +z.)
  // Nav lights (steady) and the two red beacons (blinking).
  const navs: [number, number, number, number, number][] = [[-1.18, 2.42, 6.55, 0xff2a1a, 0.45], [1.18, 2.42, 6.55, 0x3aff6a, 0.45], [0, 2.5, 7.75, 0xffffff, 0.4]];
  for (const [x, y, z, col, sc] of navs) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85 }));
    s.position.set(x, y, z);
    s.scale.setScalar(sc);
    tilt.add(s);
  }
  const beacons: THREE.Sprite[] = [];
  for (const [x, y, z] of [[0, 3.42, 1.3], [0, 0.72, 0.3]] as const) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff2a1a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.1 }));
    s.position.set(x, y, z);
    s.scale.setScalar(1.1);
    tilt.add(s);
    beacons.push(s);
  }
  // The searchlight's shaft through the air: a cone (apex at the lens, along +z, length 1: scaled per frame).
  const shaftMat = shaftMaterial();
  const cone = new THREE.CylinderGeometry(3.4, 0.16, 1, 28, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
  const shaft = new THREE.Mesh(cone, shaftMat);
  shaft.frustumCulled = false;
  shaft.renderOrder = 3;
  return { g, tilt, rotor, disc, tailRotor, lamp, lens, gun, beacons, shaft, shaftMat };
}

/** The tail fin: swept back, thick at the root. */
function finGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.55, 0);
  s.lineTo(0.45, 0);
  s.lineTo(0.85, 1.55);
  s.lineTo(0.35, 1.6);
  s.lineTo(-0.55, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 });
  g.translate(0, 0, -0.06);
  g.rotateY(-Math.PI / 2); // (shape x → along the boom, z)
  return g;
}

/**
 * The searchlight's shaft: additive, brightest along its axis and near the lamp, soft at its edges (the cone's sides
 * fade as they turn edge-on to you), thinning towards the ground.
 */
function shaftMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uLen: { value: 20 } },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying float vFacing;
      void main() {
        vAlong = position.z;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal); // (the cone is scaled along its length: normalMatrix keeps normals true)
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLen;
      varying float vAlong;
      varying float vFacing;
      void main() {
        float fade = (1.0 - smoothstep(0.0, 1.0, vAlong)) * 0.85 + 0.15;
        float a = pow(vFacing, 1.6) * fade * 0.22;
        gl_FragColor = vec4(vec3(0.82, 0.88, 1.0) * a, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

let GLOW: THREE.Texture | null = null;
/** A soft round glow (lamps, lenses, nav lights). */
function glowTexture(): THREE.Texture {
  if (GLOW) return GLOW;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  GLOW = new THREE.CanvasTexture(c);
  return GLOW;
}

