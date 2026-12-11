import * as THREE from 'three';

/**
 * First-person weapon, rendered in its own scene + camera after the world pass
 * (depth cleared in between) so it never clips into walls and keeps a fixed FOV.
 * Built from boxes — a stand-in until we import a Kenney/Quaternius gun model.
 */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  private root = new THREE.Group();
  private gun = new THREE.Group();
  private flash: THREE.Group;
  private flashTime = 0;
  private kick = 0;
  private bobT = 0;
  private sway = new THREE.Vector2();
  private tilt = 0;
  private land = 0;
  private sprint = 0;

  private static HIP = new THREE.Vector3(0.16, -0.17, -0.42);
  private static ADS = new THREE.Vector3(0, -0.062, -0.26);

  constructor(sunDir: THREE.Vector3) {
    const dark = new THREE.MeshLambertMaterial({ color: 0x2b2f36 });
    const mid = new THREE.MeshLambertMaterial({ color: 0x4a515c });
    const accent = new THREE.MeshLambertMaterial({ color: 0xf0c24b });
    const wood = new THREE.MeshLambertMaterial({ color: 0x8a5a33 });
    const part = (mat: THREE.Material, s: [number, number, number], p: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(...s), mat);
      m.position.set(...p);
      this.gun.add(m);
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

    this.gun.scale.setScalar(0.72);
    this.root.add(this.gun);
    this.root.position.copy(Viewmodel.HIP);
    this.camera.add(this.root);
    this.scene.add(this.camera);

    this.scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x5a4a3a, 1.6));
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
    sun.position.copy(sunDir).multiplyScalar(5);
    this.scene.add(sun);
  }

  /** Muzzle tip in normalised device coords of the viewmodel camera (for tracer origins). */
  muzzleNDC(out: THREE.Vector3): THREE.Vector3 {
    this.camera.updateMatrixWorld();
    this.flash.updateWorldMatrix(true, false);
    return this.flash.getWorldPosition(out).project(this.camera);
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  onShot() {
    this.kick = 1;
    this.flashTime = 0.045;
    this.flash.rotation.z = Math.random() < 0.5 ? 0 : Math.PI / 4; // blocky: + or x
    const s = 0.8 + Math.random() * 0.5;
    this.flash.scale.set(s, s, s);
  }

  onLand(strength: number) {
    this.land = Math.min(1, strength / 12);
  }

  /** Called every render frame. */
  update(dt: number, opts: { ads: number; speed: number; grounded: boolean; mouseDX: number; mouseDY: number; reload: number; sliding: boolean; sprinting: boolean }) {
    this.flashTime -= dt;
    this.flash.visible = this.flashTime > 0;
    this.kick = Math.max(0, this.kick - dt * 9);
    this.land = Math.max(0, this.land - dt * 4);

    // Bob while moving on the ground.
    const moving = opts.grounded ? Math.min(1, opts.speed / 7) : 0;
    this.bobT += dt * (6 + opts.speed * 0.9) * (moving > 0.05 ? 1 : 0);
    const bobAmt = moving * (1 - opts.ads * 0.85);
    const bobX = Math.sin(this.bobT) * 0.012 * bobAmt;
    const bobY = -Math.abs(Math.cos(this.bobT)) * 0.012 * bobAmt;

    // Sway lags behind mouse movement.
    const swayK = 1 - opts.ads * 0.8;
    this.sway.x += (-opts.mouseDX * 0.00025 * swayK - this.sway.x) * Math.min(1, dt * 10);
    this.sway.y += (opts.mouseDY * 0.00025 * swayK - this.sway.y) * Math.min(1, dt * 10);
    this.sway.clampScalar(-0.04, 0.04);

    this.tilt += ((opts.sliding ? 0.35 : 0) - this.tilt) * Math.min(1, dt * 10);
    this.sprint += ((opts.sprinting && !opts.sliding ? 1 : 0) - this.sprint) * Math.min(1, dt * 10);

    const base = this.root.position.copy(Viewmodel.HIP).lerp(Viewmodel.ADS, opts.ads);
    base.x += bobX + this.sway.x;
    base.y += bobY + this.sway.y - this.land * 0.04;
    base.z += this.kick * 0.045 * (1 - opts.ads * 0.5);

    // Reload: dip and roll the gun.
    const rl = opts.reload > 0 ? Math.sin(Math.min(1, opts.reload) * Math.PI) : 0;
    base.y -= rl * 0.12;
    // Sprint: lower the gun and angle it across the body.
    base.x -= this.sprint * 0.04;
    base.y -= this.sprint * 0.05;
    this.root.rotation.set(
      this.kick * 0.06 + rl * 0.4 - this.sprint * 0.25,
      this.sway.x * 2 + this.sprint * 0.7,
      rl * 0.6 + this.tilt + this.sprint * 0.15,
    );
  }
}
