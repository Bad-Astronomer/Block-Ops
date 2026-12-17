import { ATT_VISUALS, RAIL_PAIRS } from '../game/WeaponCatalog.ts';
import * as THREE from 'three';
import { WEAPONS } from '@blockops/shared';
import { WEAPON_MATERIAL, loadWeaponModel } from './WeaponModels.ts';
import { OPTIC_BODY_LAYER, mountGrip, mountOptic, mountRail, setLensReticle, setViewmodelLens, sniperLensMaterial } from './Optics.ts';
import type { ReticleChoice } from './Reticles.ts';
import type { WeaponVisual } from '../game/WeaponCatalog.ts';
import { FirstPersonArms } from './character/FirstPersonArms.ts';
import { defaultSkinTexture } from './character/DefaultSkins.ts';

/**
 * First-person weapon, rendered in its own scene + camera after the world pass
 * (depth cleared in between) so it never clips into walls and keeps a fixed FOV.
 * Shows any catalog weapon (Quaternius models via setWeapon); a box stand-in shows until the first loads.
 * Your own skin's arms hold it (FirstPersonArms, TRD-005 CH3).
 */
/** First-person action timings (s). */
const FP_SLASH_TIME = 0.36;
const FP_STAB_TIME = 0.42;
// Bolt: `time` is replaced per gun so the cycle ends exactly when the gun can fire / scope in again (owner: the bolt
// is the visual cue that the scope is back), see setWeapon.
const FP_CYCLE = { bolt: { start: 0.12, time: 0.6 }, pump: { start: 0.06, time: 0.36 } };
const SWING_FP = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
const GRENADE_FP = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
const FP_THROW_TIME = 0.4;
const RELOAD_MIX = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
/** Long-gun reload slap (fractions of the reload): the left hand swings in from `in`, smacks the side at `hit`, then
 *  settles onto the handguard over `settle` and holds the gun for the rest of the reload. */
const TAP = { in: 0.56, hit: 0.7, settle: 0.1 };
const POSE_KEYS = ['x', 'y', 'z', 'rx', 'ry', 'rz'] as const;
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const bell = (u: number, a: number, b: number) => (u <= a || u >= b ? 0 : Math.sin(((u - a) / (b - a)) * Math.PI));
/**
 * The Twins (owner, 2026-12-16: "maximum coolness"; tilted in towards the crosshair): how far each pistol sits from the
 * middle, how much it turns in towards the crosshair (yaw) and how far it's canted over, top inwards (roll).
 */
export const DUAL = { x: 0.13, toe: 0.11, cant: 0.5 };
/**
 * The Twins running (owner, 2026-12-16: the first try left two slide backs floating at the bottom edge): muzzles
 * angled at the ground ahead (`pitch` rad), lower (`drop` m) and a little further out (`back` m), the cant eased off,
 * and the two hands pumping in turn with the stride (`pump` m). Live-tunable.
 */
export const DUAL_RUN = { pitch: 0.45, drop: 0.05, back: -0.03, cant: 0.2, pump: 0.008, bob: 0.6 }; // (owner: the gun / hand shake subtle; bob = share of the usual weapon bob)
/**
 * The Twins' reload (fractions of it): both mags drop out (the guns tip up a little, `release`), both guns go down off
 * the bottom of the screen (`down`), then come back up one at a time, left first (`up`, `rise` long), each with a
 * snap as its slide goes forward.
 */
const DUAL_RELOAD = { release: [0, 0.16], drop: 0.06, down: [0.12, 0.32], up: [0.42, 0.64], rise: 0.18, snap: 0.08 } as const;

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  private root = new THREE.Group();
  private gun = new THREE.Group();
  private fill: THREE.HemisphereLight;
  private key: THREE.DirectionalLight;
  private flash: THREE.Group;
  private flashTime = 0;
  private kick = 0;
  private bobT = 0;
  private sway = new THREE.Vector2();
  private tilt = 0;
  private land = 0;
  private sprint = 0;

  private hip = new THREE.Vector3(0.16, -0.17, -0.42);
  private adsPos = new THREE.Vector3(0, -0.062, -0.26);
  private placeholder = new THREE.Group();
  private model: THREE.Mesh | null = null;
  private draw = 0;
  private loadToken = 0;
  private flashBase = 0.8;
  // First-person action animation (CH5).
  private cycleKind: 'bolt' | 'pump' | null = null;
  /** This gun's bolt cycle (s after the shot start → end = its fire interval). */
  private bolt = { ...FP_CYCLE.bolt };
  private cycleT = 99;
  private clock = 0;
  private lastShot = -1;
  private swingT = 99;
  private swingStab = false;
  private reloadB = 0;
  private knifeRot = new THREE.Euler();
  private slashDir = 1;
  private lastOpts: Parameters<Viewmodel['update']>[1] | null = null;
  /** Reload pose offsets (position m, rotation rad) at full blend. */
  // Rolled toward the left hand, which works the magazine / loads the shells (owner).
  readonly reloadPose = { x: -0.1, y: 0.09, z: 0.06, rx: 0.65, ry: 0.4, rz: -1.1 };
  /**
   * Magazine reloads on long guns (owner: the magazine isn't animated, so the hands stay just off screen, but show the
   * rifle and make it feel like the reload is happening right below the frame): the gun turns side-on across the view,
   * rolled toward the left hand that works the magazine (owner)
   * with its magazine well at the bottom edge; `magJolts` adds the beats (tug, seat, slap, rack).
   */
  readonly magReloadPose = { x: -0.08, y: 0.0, z: 0.05, rx: 0.55, ry: 0.9, rz: -0.8 };
  private magB = 0;
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  /** Your arms (skin set by the game from your locker choice / team outfit). */
  readonly arms = new FirstPersonArms(defaultSkinTexture('swat'));
  /**
   * The Twins (owner, 2026-12-16): a second pistol in the left hand (the same model mirrored), with its own flash,
   * kick, suppressor and rail item. The rounds alternate right, left (`side`: the last one to fire, 0 right / 1 left).
   */
  private dual = false;
  private gunL = new THREE.Group();
  private modelL: THREE.Mesh | null = null;
  private flashL: THREE.Group;
  private flashTimeL = 0;
  private kickR = 0;
  private kickL = 0;
  private side = 1;
  private supL: THREE.Mesh | null = null;
  private railGroupL: THREE.Group | null = null;
  private railEmitterL: THREE.Vector3 | null = null;
  /** Empty magazines falling out of the Twins (viewmodel scene). */
  private mags: { m: THREE.Mesh; vy: number; vx: number; t: number }[] = [];
  private magsOut = false;
  private magMat = new THREE.MeshLambertMaterial({ color: 0x2a2c30 });

  constructor(sunDir: THREE.Vector3) {
    const dark = new THREE.MeshLambertMaterial({ color: 0x2b2f36 });
    const mid = new THREE.MeshLambertMaterial({ color: 0x4a515c });
    const accent = new THREE.MeshLambertMaterial({ color: 0xf0c24b });
    const wood = new THREE.MeshLambertMaterial({ color: 0x8a5a33 });
    const part = (mat: THREE.Material, s: [number, number, number], p: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(...s), mat);
      m.position.set(...p);
      this.placeholder.add(m);
      return m;
    };
    part(mid, [0.07, 0.09, 0.42], [0, 0, 0]); // receiver
    part(dark, [0.035, 0.035, 0.36], [0, 0.015, -0.36]); // barrel
    part(dark, [0.06, 0.05, 0.08], [0, 0.01, -0.56]); // muzzle brake
    part(wood, [0.06, 0.07, 0.2], [0, -0.02, -0.25]); // handguard
    part(dark, [0.05, 0.16, 0.07], [0, -0.11, 0.05]).rotation.x = -0.25; // grip
    part(mid, [0.045, 0.15, 0.08], [0, -0.1, -0.1]).rotation.x = 0.15; // magazine
    part(wood, [0.06, 0.1, 0.22], [0, -0.03, 0.29]); // stock
    part(dark, [0.03, 0.04, 0.1], [0, 0.065, -0.02]); // sight base
    part(accent, [0.012, 0.02, 0.012], [0, 0.086, -0.02]); // front dot (sight)
    part(accent, [0.072, 0.012, 0.06], [0, 0.04, 0.12]); // stripe

    // Blocky muzzle flash: a small orange "+" star of boxes with a yellow core.
    const flashOuter = new THREE.MeshBasicMaterial({ color: 0xff9a2e, fog: false });
    const flashCore = new THREE.MeshBasicMaterial({ color: 0xfff1a8, fog: false });
    this.flash = new THREE.Group();
    const bar = (mat: THREE.Material, w: number, h: number, d: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      this.flash.add(m);
      return m;
    };
    bar(flashOuter, 0.11, 0.03, 0.03);
    bar(flashOuter, 0.03, 0.11, 0.03);
    bar(flashOuter, 0.03, 0.03, 0.14).position.z = -0.05;
    bar(flashCore, 0.045, 0.045, 0.05);
    this.flash.position.set(0, 0.015, -0.64);
    this.flash.visible = false;
    this.gun.add(this.flash);
    this.flashL = this.flash.clone();
    this.gunL.add(this.flashL);
    this.gunL.scale.x = -1; // the left pistol: a mirror image of the right one
    this.gunL.visible = false;
    this.root.add(this.gunL);

    this.placeholder.scale.setScalar(0.72);
    this.gun.add(this.placeholder);
    this.root.add(this.gun);
    this.root.position.copy(this.hip);
    this.camera.add(this.root);
    this.camera.add(this.arms.mesh);
    this.scene.add(this.camera);

    this.fill = new THREE.HemisphereLight(0xcfe6ff, 0x5a4a3a, 1.6);
    this.scene.add(this.fill);
    this.key = new THREE.DirectionalLight(0xfff1d6, 1.6);
    this.key.position.copy(sunDir).multiplyScalar(5);
    this.scene.add(this.key);
  }

  /**
   * Light on the gun, as colours that already include brightness (white = the usual daylight).
   * The game sets this from the map's time of day plus any lamps near the player.
   */
  setLight(sky: THREE.Color, ground: THREE.Color, key: THREE.Color) {
    this.fill.color.copy(sky);
    this.fill.groundColor.copy(ground);
    this.key.color.copy(key);
  }

  /**
   * Show a catalog weapon: swap the mesh, put the muzzle flash on its barrel tip and
   * derive hip/ADS poses from the measured model (front sight / scope height).
   */
  async setWeapon(v: WeaponVisual, suppressed = false, optic: string | null = null, grip: string | null = null, rail: string | null = null) {
    const token = ++this.loadToken;
    // Picks made while the model loads (tablet) update these; the latest wins when it's ready.
    this.opticId = optic;
    this.suppressed = suppressed;
    this.gripId = grip;
    this.railId = rail;
    this.loading = true;
    try {
      // Scoped snipers: glass split off so the eyepiece can be a zoomed lens while aiming in (sniperLens below).
      const scoped = v.kind === 'sniper' && !!v.scope;
      const wm = await loadWeaponModel(v.file, v.length, scoped ? { stripGlass: true } : {});
      if (token !== this.loadToken) return; // a newer switch won
      this.loading = false;
      if (this.model) this.gun.remove(this.model);
      this.gun.remove(this.placeholder);
      this.model = new THREE.Mesh(wm.geometry, WEAPON_MATERIAL);
      this.gun.add(this.model);
      this.sniperLens = scoped ? this.addSniperLens(wm, v.scope!.zoom) : null;
      this.draw = 1;
      this.visual = v;
      this.arms.setWeapon(v.id, v.kind, wm.box);
      const def = WEAPONS[v.id === 'knife' ? 'karambit' : v.id];
      const gun = def?.kind === 'gun' ? def : null;
      this.dual = !!gun?.dual;
      if (this.modelL) this.gunL.remove(this.modelL);
      this.modelL = null;
      this.gunL.visible = this.dual;
      if (this.dual) {
        this.modelL = new THREE.Mesh(wm.geometry, WEAPON_MATERIAL);
        this.gunL.add(this.modelL);
      }
      this.arms.setDual(this.dual);
      this.side = 1;
      this.cycleKind = gun?.class === 'sniper' && gun.unscopeOnShot ? 'bolt' : v.id === 'breacher' ? 'pump' : null;
      // Scope-in is blocked until the fire cooldown (60 / rpm) runs out (WeaponState), so the bolt finishes right then.
      this.bolt.time = gun ? Math.max(0.3, 60 / gun.rpm - this.bolt.start) : FP_CYCLE.bolt.time;
      this.cycleT = 99;
      this.swingT = 99;
      this.muzzle.copy(wm.muzzle);

      // Muzzle flash just past the barrel tip, sized to the gun.
      this.flash.position.set(wm.muzzle.x, wm.muzzle.y, wm.muzzle.z - 0.02);
      this.flashL.position.copy(this.flash.position);
      void this.setSuppressed(this.suppressed);
      this.flashBase = v.kind === 'pistol' ? 0.45 : v.kind === 'smg' ? 0.6 : 0.8;
      this.flash.scale.setScalar(this.flashBase);

      const L = wm.length;
      this.gun.rotation.set(0, 0, 0);
      switch (v.kind) {
        case 'pistol':
          // Held out at arm's length, like a real pistol (owner: pistols read too big up close).
          this.hip.set(0.13, -0.1 - wm.sightY, -0.48);
          // Lower than the sight line so the grip leaves the screen (no arms yet → no floating pistol).
          this.adsPos.set(0, -wm.sightY - 0.032, -0.44);
          break;
        case 'grenade':
          // Low on the right, upright in the fist (top + lever above it); throws go from here.
          this.hip.set(0.17, -0.18, -0.52);
          this.adsPos.copy(this.hip);
          this.gun.rotation.set(0.2, 0.5, -0.1);
          this.windupT = 99;
          this.throwT = 99;
          this.cooking = false;
          this.model!.visible = true;
          break;
        case 'knife':
          // Reverse grip close to the chest (owner): ring on the left of the fist, claw curling out to the right.
          this.hip.set(0.08, -0.11, -0.42);
          this.adsPos.copy(this.hip);
          this.knifeRot.set(-Math.PI / 2 + 0.45, -1.35, -0.2);
          this.gun.rotation.copy(this.knifeRot);
          break;
        case 'sniper': {
          // Scope tube centre ≈ just under the top of the model; the overlay takes over when fully aimed.
          const scopeY = wm.box.max.y - 0.022;
          this.hip.set(0.13, -0.12 - scopeY, -L * 0.5 + 0.02);
          this.adsPos.set(0, -scopeY, -L * 0.5 + 0.04);
          break;
        }
        case 'smg':
          // A bit further out than rifles: SMGs are short, and close up they read as fat.
          this.hip.set(0.12, -0.09 - wm.sightY, -Math.max(L * 0.5 + 0.12, 0.42));
          this.adsPos.set(0, -wm.sightY - 0.014, -Math.max(L * 0.5 + 0.06, 0.34));
          break;
        default:
          // Slightly below the sight line + further out: chunky guns would otherwise hide the target
          // (the crosshair centre dot stays visible while aiming, so aim stays exact).
          this.hip.set(0.13, -0.13 - wm.sightY, -L * 0.5 - 0.02);
          this.adsPos.set(0, -wm.sightY - 0.014, -Math.max(L * 0.5 + 0.03, 0.3));
      }
      // The Twins: one in each hand, held out in front, never aimed (no sights to bring up).
      if (this.dual) {
        // Owner: placed like the Whisper (the pistol hip + PISTOL_CLOSE: 0.07 under the sights, 0.34 out), one each side.
        this.hip.set(0, -0.07 - wm.sightY, -0.34);
        this.adsPos.copy(this.hip);
      }
      this.gun.position.set(this.dual ? DUAL.x : 0, 0, 0);
      this.gunL.position.set(-DUAL.x, 0, 0);
      // Per-weapon nudges from the catalog.
      if (v.pose?.hip) this.hip.add(new THREE.Vector3(...v.pose.hip));
      if (v.pose?.ads) this.adsPos.add(new THREE.Vector3(...v.pose.ads));
      this.ironAds.copy(this.adsPos);
      void this.setOptic(this.opticId);
      void this.setGrip(this.gripId);
      void this.setRail(this.railId);
    } catch (err) {
      if (token === this.loadToken) this.loading = false;
      console.warn('[viewmodel] model failed to load', v.file, err);
    }
  }

  private visual: WeaponVisual | null = null;
  /** Scoped sniper's eyepiece lens (null otherwise). */
  private sniperLens: THREE.ShaderMaterial | null = null;

  /**
   * Sniper eyepiece (owner, 2026-12-13): the rear scope glass (baked bigger by chunkify-weapons) becomes a lens showing
   * the world at the scope's magnification, so aiming in zooms into the scope before the overlay takes over at full
   * aim (unchanged, ADR-0005). The objective (front) glass stays plain glass.
   */
  private addSniperLens(wm: Awaited<ReturnType<typeof loadWeaponModel>>, fovMul: number): THREE.ShaderMaterial | null {
    const glass = wm.glassGeometry;
    if (!glass || !wm.glassRear) return null;
    const pos = glass.attributes.position!;
    const cut = wm.glassRear.min.z - 1e-4;
    const rear: number[] = [], front: number[] = [];
    for (let t = 0; t < pos.count; t += 3) {
      const z = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
      (z >= cut ? rear : front).push(t);
    }
    const pick = (tris: number[]) => {
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color'] as const) {
        const src = glass.attributes[name] as THREE.BufferAttribute | undefined;
        if (!src) continue;
        const arr = new Float32Array(tris.length * 9);
        tris.forEach((t, k) => arr.set((src.array as Float32Array).subarray(t * 3, t * 3 + 9), k * 9));
        g.setAttribute(name, new THREE.BufferAttribute(arr, 3));
      }
      return g;
    };
    if (front.length) this.model!.add(new THREE.Mesh(pick(front), WEAPON_MATERIAL));
    if (!rear.length) return null;
    const lens = sniperLensMaterial(1 / fovMul, wm.glassRear);
    this.model!.add(new THREE.Mesh(pick(rear), lens));
    return lens;
  }
  private ironAds = new THREE.Vector3();
  private opticGroup: THREE.Group | null = null;
  private opticId: string | null = null;
  private lens: THREE.ShaderMaterial | null = null;
  private reticle: ReticleChoice | null = null;

  /** Reticle style for magnified lenses (1× sights use the HUD reticle). Applies now and to later optics. */
  setReticle(r: ReticleChoice | null) {
    this.reticle = r;
    if (this.lens && r) setLensReticle(this.lens, r);
  }

  /** True while an optic with a reticle is mounted (the HUD hides its centre dot when aiming). */
  hasOptic = false;

  /**
   * Mount an optic on the rail (or remove it). Aiming then puts the eye behind its sight window
   * at the optic's eye relief, so the reticle sits exactly on the crosshair point.
   */
  async setOptic(id: string | null) {
    this.opticId = id;
    if (this.loading) return; // applied when the weapon model is ready
    if (this.opticGroup) {
      this.gun.remove(this.opticGroup);
      this.opticGroup = null;
    }
    this.hasOptic = false;
    setViewmodelLens(this.sniperLens !== null); // a sniper's eyepiece lens still needs the scene copy
    this.adsPos.copy(this.ironAds);
    const mount = this.visual?.mounts?.optic;
    if (!id || !mount) return;
    const token = this.loadToken;
    const o = await mountOptic(id, mount, 1, true, this.visual?.attTheme, this.visual?.opticScale);
    if (!o || token !== this.loadToken || this.opticId !== id) return;
    if (this.opticGroup) this.gun.remove(this.opticGroup); // a quicker pick of the same optic got here first
    this.opticGroup = o.group;
    this.lens = (ATT_VISUALS[id]?.lensZoom ?? 1) > 1 ? o.lens : null;
    if (this.lens && this.reticle) setLensReticle(this.lens, this.reticle);
    // Optic housing on its own layer: drawn first, then the scene copy, then the gun + lenses (see Game.frame).
    o.group.traverse((obj) => {
      if (obj.userData.opticBody) obj.layers.set(OPTIC_BODY_LAYER);
    });
    this.scene.traverse((obj) => {
      if ((obj as THREE.Light).isLight) obj.layers.enableAll();
    });
    this.gun.add(o.group);
    this.adsPos.set(-o.window.x, -o.window.y, -o.window.z - (this.visual?.opticEyeRelief ?? o.eyeRelief));
    this.hasOptic = true;
    setViewmodelLens(true);
  }
  private muzzle = new THREE.Vector3();
  /** A weapon model is loading (setWeapon); optic/suppressor picks wait for it. */
  private loading = false;
  private suppressorMesh: THREE.Mesh | null = null;
  private suppressed = false;

  /**
   * Screw the suppressor model onto the barrel tip (or remove it). The muzzle point (flash, tracer origin)
   * moves to the suppressor's end; suppressed shots show no flash.
   */
  private gripId: string | null = null;
  private gripGroup: THREE.Group | null = null;

  /** Foregrip under the handguard (or remove it). */
  async setGrip(id: string | null) {
    this.gripId = id;
    if (this.loading) return; // applied when the weapon model is ready
    if (this.gripGroup) {
      this.gun.remove(this.gripGroup);
      this.gripGroup = null;
    }
    const mount = this.visual?.mounts?.underbarrel;
    if (!id || !mount) return;
    const token = this.loadToken;
    const g = await mountGrip(id, mount, 1, this.visual?.attTheme);
    if (!g || token !== this.loadToken || this.gripId !== id) return;
    if (this.gripGroup) this.gun.remove(this.gripGroup);
    this.gripGroup = g;
    this.gun.add(g);
  }

  private railId: string | null = null;
  private railGroup: THREE.Group | null = null;
  private railEmitter: THREE.Vector3 | null = null;

  /** Laser / flashlight on the gun's rail (or remove it). */
  async setRail(id: string | null) {
    this.railId = id;
    if (this.loading) return; // applied when the weapon model is ready
    if (this.railGroup) {
      this.gun.remove(this.railGroup);
      this.railGroup = null;
      this.railEmitter = null;
    }
    if (this.railGroupL) {
      this.gunL.remove(this.railGroupL);
      this.railGroupL = null;
      this.railEmitterL = null;
    }
    const mount = this.visual?.mounts?.rail;
    if (!id || !mount) return;
    const token = this.loadToken;
    const pair = RAIL_PAIRS[id];
    if (pair) {
      // The Twins: each part on its own pistol (the left one mirrored with it).
      const theme = this.visual?.attTheme;
      const [r, l] = await Promise.all([pair.right ? mountRail(pair.right, mount, 1, theme) : null, pair.left ? mountRail(pair.left, mount, 1, theme) : null]);
      if (token !== this.loadToken || this.railId !== id) return;
      if (this.railGroup) this.gun.remove(this.railGroup);
      if (this.railGroupL) this.gunL.remove(this.railGroupL);
      this.railGroup = r?.group ?? null;
      this.railEmitter = r?.emitter ?? null;
      if (r) this.gun.add(r.group);
      this.railGroupL = l?.group ?? null;
      this.railEmitterL = l?.emitter ?? null;
      if (l) this.gunL.add(l.group);
      return;
    }
    const r = await mountRail(id, mount, 1, this.visual?.attTheme);
    if (!r || token !== this.loadToken || this.railId !== id) return;
    if (this.railGroup) this.gun.remove(this.railGroup);
    this.railGroup = r.group;
    this.railEmitter = r.emitter;
    this.gun.add(r.group);
  }

  private tmpDir = new THREE.Vector3();

  /**
   * Where the barrel points on screen (NDC of its vanishing point), so a world-space beam lines up with the gun even
   * though the viewmodel has its own camera / FOV. Null when the barrel points away from the view (rare poses).
   */
  barrelVanishNDC(out: THREE.Vector3, left = false): THREE.Vector3 | null {
    const gun = left ? this.gunL : this.gun;
    this.camera.updateMatrixWorld();
    gun.updateWorldMatrix(true, false);
    const d = this.tmpDir.set(0, 0, -1).transformDirection(gun.matrixWorld).transformDirection(this.camera.matrixWorldInverse);
    if (d.z > -0.05) return null;
    const p = this.camera.projectionMatrix.elements;
    return out.set((p[0]! * d.x) / -d.z, (p[5]! * d.y) / -d.z, 0.5);
  }

  /** Screen position (NDC) of the rail's emitter, or null without a laser / light. `left`: the Twins' left pistol. */
  railNDC(out: THREE.Vector3, left = false): THREE.Vector3 | null {
    const em = left ? this.railEmitterL : this.railEmitter;
    if (!em) return null;
    const gun = left ? this.gunL : this.gun;
    this.camera.updateMatrixWorld();
    gun.updateWorldMatrix(true, false);
    return out.copy(em).applyMatrix4(gun.matrixWorld).project(this.camera);
  }

  async setSuppressed(on: boolean) {
    this.suppressed = on;
    if (this.loading) return; // applied when the weapon model is ready
    const sup = this.visual?.suppressor;
    if (this.suppressorMesh) {
      this.gun.remove(this.suppressorMesh);
      this.suppressorMesh = null;
    }
    if (this.supL) {
      this.gunL.remove(this.supL);
      this.supL = null;
    }
    let tipZ = this.muzzle.z;
    if (on && sup) {
      const token = this.loadToken;
      const sm = await loadWeaponModel(sup.file, sup.length);
      if (token !== this.loadToken || !this.suppressed) return;
      this.suppressorMesh = new THREE.Mesh(sm.geometry, WEAPON_MATERIAL);
      // Centred model, barrel along −Z: back end sits a little over the muzzle.
      this.suppressorMesh.position.set(this.muzzle.x, this.muzzle.y, this.muzzle.z - sup.length / 2 + 0.008);
      this.gun.add(this.suppressorMesh);
      if (this.dual) {
        this.supL = this.suppressorMesh.clone();
        this.gunL.add(this.supL);
      }
      tipZ = this.muzzle.z - sup.length;
    }
    this.flash.position.set(this.muzzle.x, this.muzzle.y, tipZ - 0.02);
    this.flashL.position.copy(this.flash.position);
  }

  /** Hide the viewmodel (e.g. while looking through a scope overlay). */
  setHidden(hidden: boolean) {
    this.root.visible = !hidden;
    this.arms.setHidden(hidden);
  }

  /** Your skin on the first-person arms. */
  setArmsSkin(tex: THREE.Texture, slim: boolean) {
    this.arms.setSkin(tex, slim);
  }

  /** Muzzle tip in normalised device coords of the viewmodel camera (for tracer origins). */
  muzzleNDC(out: THREE.Vector3): THREE.Vector3 {
    const flash = this.dual && this.side === 1 ? this.flashL : this.flash; // the Twins: the gun that just fired
    this.camera.updateMatrixWorld();
    flash.updateWorldMatrix(true, false);
    return flash.getWorldPosition(out).project(this.camera);
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  // Grenade: wind-up after the pin pull, cooking hold, throw (owner: a small wind-up).
  private windupT = 99;
  private throwT = 99;
  private cooking = false;

  /** Pin pulled: wind up (arm back and up). */
  onPinPull() {
    this.windupT = 0;
    this.cooking = true;
  }

  /** The grenade leaves the hand: swing forward, then the empty hand drops away. */
  onThrow() {
    this.cooking = false;
    this.throwT = 0;
  }

  /** A knife swing: its own slash / stab motion (not the gun kick). */
  onSwing(stab: boolean) {
    this.swingT = 0;
    this.swingStab = stab;
    if (!stab) this.slashDir = -this.slashDir; // slashes alternate: right-to-left, then back the other way
  }

  onShot() {
    // Firing out of a sprint: snap out of the run pose right away (re-pose this frame with no time passing), so the
    // tracer leaves a barrel that points where the bullet goes (it used to ease out over a few frames, angled left).
    if (this.sprint > 0.01 && this.lastOpts) {
      this.sprint = 0;
      this.update(0, this.lastOpts);
    }
    if (this.dual) {
      // The Twins: the other gun fires, and only that one kicks and flashes.
      this.side = 1 - this.side;
      if (this.side === 0) this.kickR = 1;
      else this.kickL = 1;
      if (this.suppressed) return;
      const f = this.side === 0 ? this.flash : this.flashL;
      if (this.side === 0) this.flashTime = 0.045;
      else this.flashTimeL = 0.045;
      f.rotation.z = Math.random() < 0.5 ? 0 : Math.PI / 4;
      f.scale.setScalar((0.8 + Math.random() * 0.5) * this.flashBase);
      return;
    }
    this.kick = 1;
    // Bolt / pump guns cycle after each shot (shotgun pellets arrive together: count one blast).
    if (this.cycleKind && this.clock - this.lastShot > 0.1) this.cycleT = 0;
    this.lastShot = this.clock;
    if (this.suppressed) return; // no muzzle flash through a suppressor
    this.flashTime = 0.045;
    this.flash.rotation.z = Math.random() < 0.5 ? 0 : Math.PI / 4; // blocky: + or x
    const s = (0.8 + Math.random() * 0.5) * this.flashBase;
    this.flash.scale.set(s, s, s);
  }

  /**
   * Long-gun magazine reload beats, felt through the gun while the hands work just off screen (owner: show the rifle,
   * make the reload feel like it's happening right below the frame): a tug down as the old mag comes out, a push up
   * as the new one seats, the slap, then a twist as the charging handle is racked. Adds to the pose `rp`.
   */
  private magJolts(u: number, rp: typeof RELOAD_MIX, k = 1, roll = -1) {
    const bell = (a: number, b: number) => (u <= a || u >= b ? 0 : Math.sin(((u - a) / (b - a)) * Math.PI));
    const tug = bell(0.3, 0.42);
    const seat = bell(0.58, 0.68);
    const slap = bell(0.68, 0.74);
    const rack = bell(0.8, 0.93);
    // k scales the beats (pistols: smaller gun); roll = which way the reload pose rolls (rifles toward the left hand).
    rp.y += k * (-0.03 * tug + 0.025 * seat + 0.012 * slap);
    rp.rx += k * (-0.08 * tug + 0.06 * seat);
    rp.rz += k * roll * (0.1 * tug - 0.05 * slap + 0.22 * rack);
    rp.z += k * 0.025 * rack;
    rp.ry += k * -roll * 0.08 * rack;
    // Long guns: one thunk where the left hand smacks the side of the rifle (owner: a single beat like the tug, not a
    // shake), pushed away from the hand (see animateHands, same timing).
    if (k === 1) {
      const smack = bell(TAP.hit, TAP.hit + 0.1);
      rp.x += 0.03 * smack;
      rp.rz += -roll * 0.12 * smack;
      rp.ry += 0.06 * smack;
    }
  }

  /** 0..1 bell over a bolt / pump cycle after a shot. */
  private cycleAmount(): number {
    if (!this.cycleKind) return 0;
    const c = this.cycleKind === 'bolt' ? this.bolt : FP_CYCLE.pump;
    const u = (this.cycleT - c.start) / c.time;
    return u <= 0 || u >= 1 ? 0 : Math.sin(u * Math.PI);
  }

  /**
   * Grenade: wind-up = arm back, up and out to the right, tilted back (0.22 s), held there while cooking (a slight
   * tremble as the fuse runs); throw = whip forward and up, release, then the empty hand drops off screen.
   */
  private grenadeOffsets() {
    const o = GRENADE_FP;
    o.x = o.y = o.z = o.rx = o.ry = o.rz = 0;
    if (this.visual?.kind !== 'grenade' || !this.model) return o;
    const T = FP_THROW_TIME;
    let back = 0;
    if (this.cooking) back = ease(this.windupT / 0.22);
    else if (this.throwT < T) back = 1 - ease(this.throwT / (T * 0.3));
    const fwd = this.throwT < T ? (this.throwT < T * 0.3 ? ease(this.throwT / (T * 0.3)) : 1) : 0;
    const drop = this.throwT < T && this.throwT > T * 0.35 ? ease((this.throwT - T * 0.35) / (T * 0.65)) : this.throwT < T ? 0 : 0;
    o.x = 0.07 * back - 0.1 * fwd;
    o.y = 0.12 * back + 0.05 * fwd - 0.4 * drop;
    o.z = 0.08 * back - 0.22 * fwd;
    o.rx = 0.7 * back - 0.5 * fwd - 0.6 * drop;
    o.ry = -0.2 * back + 0.2 * fwd;
    o.rz = -0.35 * back + 0.15 * fwd;
    if (this.cooking && this.windupT > 0.4) {
      o.x += Math.sin(this.clock * 37) * 0.0015;
      o.y += Math.sin(this.clock * 29 + 1) * 0.0015;
    }
    // Released early in the swing (the real grenade is already flying from the eye); hidden until the next weapon comes up.
    this.model.visible = !(this.throwT < 99 && this.throwT > T * 0.1);
    // After the throw the hand stays off screen until the next weapon is drawn.
    if (this.throwT >= T && this.throwT < 99) o.y -= 0.4;
    return o;
  }

  /** Knife: slash = wind up to the right, sweep across to the left and down, recover; stab = pull back, thrust. */
  private swingOffsets() {
    const o = SWING_FP;
    o.x = o.y = o.z = o.rx = o.ry = o.rz = 0;
    if (this.visual?.kind !== 'knife') return o;
    if (this.swingStab) {
      const u = this.swingT / FP_STAB_TIME;
      if (u >= 1) return o;
      const pull = u < 0.3 ? ease(u / 0.3) : 1 - ease((u - 0.3) / 0.15);
      const thrust = u < 0.3 ? 0 : u < 0.55 ? ease((u - 0.3) / 0.25) : 1 - ease((u - 0.55) / 0.45);
      o.z = 0.07 * pull - 0.24 * thrust;
      o.y = 0.02 * thrust;
      o.x = -0.05 * thrust;
      o.rx = 0.15 * pull - 0.35 * thrust;
      return o;
    }
    const u = this.swingT / FP_SLASH_TIME;
    if (u >= 1) return o;
    const wind = u < 0.28 ? ease(u / 0.28) : 1 - ease((u - 0.28) / 0.25);
    const sweep = u < 0.28 ? 0 : u < 0.6 ? ease((u - 0.28) / 0.32) : 1 - ease((u - 0.6) / 0.4);
    // Forehand (wind up right, rip across to the left) and backhand (wind up left, back across to the right) alternate.
    const f = this.slashDir > 0;
    const dir = this.slashDir;
    o.x = (f ? 0.07 : -0.2) * wind + (f ? -0.36 : 0.16) * sweep;
    o.y = 0.08 * wind - 0.11 * sweep;
    o.z = 0.04 * wind - 0.12 * sweep;
    o.rz = dir * (-0.6 * wind + 1.1 * sweep);
    o.ry = dir * (-0.35 * wind + 0.8 * sweep);
    o.rx = 0.4 * wind - 0.25 * sweep;
    return o;
  }

  /**
   * Hands for reloads and bolt / pump cycles (gun-local targets, see FirstPersonArms.leftAt / rightAt / leftAway).
   * Magazine: left hand to the mag well, pull the mag down off screen, bring a new one up, slap it in, back to the
   * handguard. Shells: per shell, the left hand drops off screen and pushes a shell into the loading port.
   */
  private animateHands(reload: number, shell: boolean) {
    const arms = this.arms;
    arms.useLeftAt = arms.useRightAt = false;
    arms.leftAway = 0;
    if (this.dual) return; // the Twins: each hand stays on its own gun (they move the guns)
    const h = arms.holdInfo;
    if (!h) return;
    const box = arms.gunBox;
    const len = box.max.z - box.min.z;
    if (this.magB > 0.01 && !shell && h.support !== h.grip) {
      // Long-gun magazine reload: the left hand leaves the gun and stays off screen (the mag isn't animated), except
      // for the tap (owner): it swings in from the side, knocks the side of the receiver above the mag well, leaves.
      arms.leftAway = this.magB;
      const u = Math.min(1, reload);
      // Reload just finished (pose still blending back): the hand is already on the gun.
      if (reload <= 0) {
        arms.leftAway = 0;
        return;
      }
      if (u > TAP.in) {
        // The side of the gun that faces the camera (owner: the slap is on the player's side, never the far side):
        // the eye's position in gun space says which side that is.
        const eye = this.gun.worldToLocal(this.camera.getWorldPosition(this.tmpB));
        const near = eye.x >= (box.min.x + box.max.x) * 0.5 ? 1 : -1;
        const side = this.tmpA.set(near > 0 ? box.max.x + 0.02 : box.min.x - 0.02, box.min.y * 0.38 + box.max.y * 0.62, box.max.z - (h.grip + 0.3) * len);
        if (u < TAP.hit) {
          // swing in from out to the side and below, so it reads as a swing, not a slide
          const into = ease((u - TAP.in) / (TAP.hit - TAP.in));
          side.x += near * (1 - into) * 0.08;
          side.y -= (1 - into) * 0.06;
          arms.leftAt.copy(side);
          arms.leftAway = this.magB * (1 - into);
        } else {
          // Owner (CS MP5-style slap): the smack flows straight into holding the gun — slide to the handguard and stay.
          const hold = ease((u - TAP.hit) / TAP.settle);
          arms.leftAt.copy(side).lerp(arms.supportPoint(this.tmpB), hold);
          arms.leftAway = 0;
        }
        arms.useLeftAt = true;
      }
      return;
    }
    if ((reload > 0 || shell) && h.support !== null) {
      const well = this.tmpA;
      // Magazine well: just ahead of the grip, under the gun; shells: the loading port under the receiver.
      // Pistols: the magazine goes into the bottom of the grip.
      const pistol = h.support === h.grip;
      well.set(0, box.min.y * (shell ? 0.8 : pistol ? 1.4 : 1.15), box.max.z - (h.grip + (shell ? 0.2 : pistol ? 0 : 0.12)) * len);
      const home = arms.supportPoint(this.tmpB);
      const u = Math.min(1, reload);
      let toWell: number, away: number;
      if (shell) {
        // 0–0.35 down to the shells, 0.35–0.75 up to the port, 0.75–1 push in (stays at the port between shells).
        away = u < 0.35 ? ease(u / 0.35) : u < 0.75 ? 1 - ease((u - 0.35) / 0.4) : 0;
        toWell = 1;
      } else {
        // 0–0.15 handguard → well, 0.15–0.35 at the well, 0.35–0.5 down (mag out), 0.5–0.68 back up (new mag),
        // 0.68–0.8 slap, 0.8–1 back to the handguard.
        toWell = u < 0.15 ? ease(u / 0.15) : u < 0.8 ? 1 : 1 - ease((u - 0.8) / 0.2);
        away = u < 0.35 ? 0 : u < 0.5 ? ease((u - 0.35) / 0.15) : u < 0.68 ? 1 - ease((u - 0.5) / 0.18) : 0;
        if (u > 0.68 && u < 0.8) well.y += Math.sin(((u - 0.68) / 0.12) * Math.PI) * 0.025; // slap it home
      }
      arms.leftAt.copy(home).lerp(well, toWell);
      arms.useLeftAt = true;
      arms.leftAway = away;
      return;
    }
    const cy = this.cycleAmount();
    if (cy <= 0) return;
    const c = this.cycleKind === 'bolt' ? this.bolt : FP_CYCLE.pump;
    const u = (this.cycleT - c.start) / c.time;
    if (this.cycleKind === 'bolt') {
      // Right hand: up to the bolt handle (right side, top of the receiver), back, forward, down.
      const grip = arms.gripPoint(this.tmpA);
      const up = u < 0.25 ? ease(u / 0.25) : u < 0.8 ? 1 : 1 - ease((u - 0.8) / 0.2);
      const back = u < 0.25 ? 0 : u < 0.5 ? ease((u - 0.25) / 0.25) : u < 0.75 ? 1 - ease((u - 0.5) / 0.25) : 0;
      arms.rightAt.copy(grip);
      arms.rightAt.y += (box.max.y * 0.7 - grip.y) * up;
      arms.rightAt.x += box.max.x * 1.5 * up;
      arms.rightAt.z += -0.06 * len * up + 0.12 * len * back;
      arms.useRightAt = true;
    } else {
      // Left hand racks the fore-end back and forward.
      arms.supportPoint(arms.leftAt);
      arms.leftAt.z += Math.sin(u * Math.PI) * 0.12 * len;
      arms.useLeftAt = true;
    }
  }

  onLand(strength: number) {
    this.land = Math.min(1, strength / 12);
  }

  /** Called every render frame. */
  update(dt: number, opts: { ads: number; speed: number; grounded: boolean; mouseDX: number; mouseDY: number; reload: number; shellReload?: boolean; sliding: boolean; sprinting: boolean }) {
    this.lastOpts = opts;
    this.clock += dt;
    this.cycleT += dt;
    this.swingT += dt;
    this.windupT += dt;
    this.throwT += dt;
    this.flashTime -= dt;
    this.flash.visible = this.flashTime > 0;
    this.flashTimeL -= dt;
    this.flashL.visible = this.flashTimeL > 0;
    this.kickR = Math.max(0, this.kickR - dt * 9);
    this.kickL = Math.max(0, this.kickL - dt * 9);
    this.kick = Math.max(0, this.kick - dt * 9);
    // (The Twins' draw twirl runs at half speed while sprinting: owner, 2026-12-17, too fast on the run.)
    this.draw = Math.max(0, this.draw - dt * (this.dual ? 5 - 2.5 * this.sprint : 5));
    this.land = Math.max(0, this.land - dt * 4);

    // Bob while moving on the ground.
    const moving = opts.grounded ? Math.min(1, opts.speed / 7) : 0;
    this.bobT += dt * (6 + opts.speed * 0.9) * (moving > 0.05 ? 1 : 0);
    const bobAmt = moving * (1 - opts.ads * 0.85) * (this.dual ? DUAL_RUN.bob : 1);
    const bobX = Math.sin(this.bobT) * 0.012 * bobAmt;
    const bobY = -Math.abs(Math.cos(this.bobT)) * 0.012 * bobAmt;

    // Sway lags behind mouse movement.
    const swayK = 1 - opts.ads * 0.8;
    this.sway.x += (-opts.mouseDX * 0.00025 * swayK - this.sway.x) * Math.min(1, dt * 10);
    this.sway.y += (opts.mouseDY * 0.00025 * swayK - this.sway.y) * Math.min(1, dt * 10);
    this.sway.clampScalar(-0.04, 0.04);

    this.tilt += ((opts.sliding ? 0.35 : 0) - this.tilt) * Math.min(1, dt * 10);
    this.sprint += ((opts.sprinting && !opts.sliding ? 1 : 0) - this.sprint) * Math.min(1, dt * 10);

    const base = this.root.position.copy(this.hip).lerp(this.adsPos, opts.ads);
    base.x += bobX + this.sway.x;
    base.y += bobY + this.sway.y - this.land * 0.04;
    base.z += this.kick * 0.045 * (1 - opts.ads * 0.5);

    // Reload: dip and roll the gun (shell by shell: a smaller, steady tilt toward the loading port).
    // Reload pose (blends in / out): gun drawn in toward the centre, muzzle up, rolled over so the magazine well /
    // loading port and the hand working it stay on screen (a plain dip hid them under the bottom edge).
    this.reloadB += ((opts.reload > 0 || opts.shellReload ? 1 : 0) - this.reloadB) * Math.min(1, dt * 10);
    const kind = this.visual?.kind;
    const magReload = opts.reload > 0 && !opts.shellReload && kind !== 'pistol' && kind !== 'knife';
    this.magB += ((magReload ? 1 : 0) - this.magB) * Math.min(1, dt * 10);
    const rl = this.dual ? 0 : this.reloadB * (kind === 'pistol' ? 0.7 : 1); // (the Twins: their own reload, poseTwins)
    const rp = RELOAD_MIX;
    const mb = this.magB;
    for (const k of POSE_KEYS) rp[k] = this.reloadPose[k] + (this.magReloadPose[k] - this.reloadPose[k]) * mb;
    if (magReload) this.magJolts(Math.min(1, opts.reload), rp);
    // Pistols get the same beats (owner), a bit smaller; the rack is the slide snapping forward.
    // Not on shell-by-shell reloads (Sixer): a shell is too quick for the beats (owner).
    else if (kind === 'pistol' && !this.dual && opts.reload > 0 && !opts.shellReload) this.magJolts(Math.min(1, opts.reload), rp, 0.8, -1);
    base.x += rl * rp.x;
    base.y += rl * rp.y;
    base.z += rl * rp.z;
    // Sprint: lower the gun and angle it across the body.
    // Primaries swing across to the left; secondaries and the knife point down in front instead (owner).
    // Pistols: tipped down a moderate amount with a subtle turn to the left (owner); knife: lowered straight down.
    const pistolSprint = kind === 'pistol' && !this.dual; // (the Twins: per gun, mirrored, in poseTwins)
    const dualSprint = this.dual ? 0 : 1;
    const lowSprint = kind === 'knife' || kind === 'grenade';
    base.x -= dualSprint * this.sprint * (lowSprint ? 0.0 : pistolSprint ? 0.02 : 0.04);
    base.y -= this.sprint * (lowSprint ? 0.07 : pistolSprint ? 0.06 : this.dual ? 0 : 0.05); // (the Twins: DUAL_RUN)
    // Draw: the new weapon swings up from below.
    const d = this.draw * this.draw;
    base.y -= d * 0.18;
    // Knife swings and bolt / pump cycles move the whole weapon a little too.
    const sw = this.swingOffsets();
    const cy = this.cycleAmount();
    base.x += sw.x;
    base.y += sw.y;
    base.z += sw.z + (this.cycleKind === 'pump' ? cy * 0.025 : 0);
    const gn = this.grenadeOffsets();
    base.x += gn.x;
    base.y += gn.y;
    base.z += gn.z;
    sw.rx += gn.rx;
    sw.ry += gn.ry;
    sw.rz += gn.rz;
    this.root.rotation.set(
      this.kick * 0.06 + rl * rp.rx - dualSprint * this.sprint * (lowSprint ? 0.9 : pistolSprint ? 0.5 : 0.25) - d * 0.6 + sw.rx + (this.cycleKind === 'bolt' ? cy * 0.08 : 0),
      this.sway.x * 2 + dualSprint * this.sprint * (lowSprint ? 0.1 : pistolSprint ? 0.3 : 0.7) + sw.ry + rl * rp.ry,
      rl * rp.rz + this.tilt + dualSprint * this.sprint * (lowSprint ? 0.05 : pistolSprint ? 0.1 : 0.15) + sw.rz + (this.cycleKind === 'bolt' ? cy * 0.22 : 0),
    );
    if (kind === 'knife') {
      // Pulling the karambit out: a full spin around the handle (CS-style flip) as it comes up.
      const spin = this.draw > 0 ? (1 - this.draw) * Math.PI * 2 : 0;
      this.gun.rotation.set(this.knifeRot.x, this.knifeRot.y, this.knifeRot.z + spin);
    }
    if (this.dual) this.poseTwins(opts.reload, dt);
    this.animateHands(opts.reload, !!opts.shellReload);
    this.arms.update(this.gun, this.dual ? this.gunL : null);
  }

  /** The Twins, per frame: each gun's kick, and the reload (DUAL_RELOAD) with the empty mags falling away. */
  private poseTwins(reload: number, dt: number) {
    const u = reload > 0 ? Math.min(1, reload) : -1;
    const R = DUAL_RELOAD;
    // Drawn: each pistol twirls once round its grip in the fist as they come up (the pistols only: the arms hold the
    // gun groups, which stay put; owner: it used to spin the whole arm).
    const twirl = this.draw > 0 ? (1 - ease(1 - this.draw)) * Math.PI * 2 : 0;
    const pivot = this.arms.gripPoint(this.tmpA);
    for (const m of [this.model, this.modelL]) {
      if (!m) continue;
      m.rotation.set(-twirl, 0, 0);
      // Turn about the grip: position = pivot − R·pivot.
      m.position.copy(pivot).sub(this.tmpB.copy(pivot).applyEuler(m.rotation));
    }
    // Sprinting: each gun tips down and turns out to its own side (mirrored: owner, both twisting the same way looked
    // wrong); the root's own sprint turn is off for the Twins.
    const sp = this.sprint;
    const one = (g: THREE.Group, x: number, toe: number, cant: number, kick: number, up: number) => {
      let y = 0, rx = 0, z = 0;
      if (u >= 0) {
        const tilt = bell(u, R.release[0], R.release[1]);
        let dip = u < R.down[0] ? 0 : ease((u - R.down[0]) / (R.down[1] - R.down[0]));
        const rise = ease((u - up) / R.rise);
        dip *= 1 - rise;
        const snap = bell(u, up + R.rise, up + R.rise + R.snap);
        y = -0.34 * dip;
        rx = 0.3 * tilt - 0.6 * dip - 0.12 * snap;
        z = 0.03 * snap;
      }
      const out = Math.sign(x);
      // Running: each hand pumps on its own beat of the stride (opposite phases).
      const pump = Math.sin(this.bobT + (out > 0 ? 0 : Math.PI)) * DUAL_RUN.pump * sp;
      g.position.set(x, y - DUAL_RUN.drop * sp + pump, z + kick * 0.05 + DUAL_RUN.back * sp);
      // Kick: the muzzle flips up and the cant snaps a little further over.
      g.rotation.set(rx + kick * 0.2 - DUAL_RUN.pitch * sp, toe, cant * (1 + kick * 0.18 - DUAL_RUN.cant * sp));
    };
    one(this.gun, DUAL.x, DUAL.toe, DUAL.cant, this.kickR, R.up[1]);
    one(this.gunL, -DUAL.x, -DUAL.toe, -DUAL.cant, this.kickL, R.up[0]);
    // Both empty mags drop out of the grips at the start of the reload.
    if (u >= R.drop && !this.magsOut) {
      this.magsOut = true;
      const box = this.arms.gunBox;
      for (const g of [this.gun, this.gunL]) {
        g.updateWorldMatrix(true, false);
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.055, 0.028), this.magMat);
        m.position.set(0, box.min.y - 0.01, box.max.z - 0.3 * (box.max.z - box.min.z)).applyMatrix4(g.matrixWorld);
        m.quaternion.setFromRotationMatrix(g.matrixWorld);
        this.scene.add(m);
        this.mags.push({ m, vy: -0.4, vx: g === this.gun ? 0.05 : -0.05, t: 0 });
      }
    }
    if (u < 0) this.magsOut = false;
    for (let i = this.mags.length - 1; i >= 0; i--) {
      const mg = this.mags[i]!;
      mg.t += dt;
      mg.vy -= 3.5 * dt;
      mg.m.position.y += mg.vy * dt;
      mg.m.position.x += mg.vx * dt;
      mg.m.rotation.x += dt * 2;
      if (mg.t > 0.7) {
        this.scene.remove(mg.m);
        mg.m.geometry.dispose();
        this.mags.splice(i, 1);
      }
    }
  }
}
