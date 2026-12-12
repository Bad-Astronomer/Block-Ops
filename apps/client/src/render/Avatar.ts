import * as THREE from 'three';
import { PLAYER } from '@blockops/shared';
import { WEAPON_MATERIAL, loadWeaponModel } from './WeaponModels.ts';
import { visualFor } from '../game/WeaponCatalog.ts';
import { mountGrip, mountOptic, mountRail } from './Optics.ts';

/** How each weapon class sits in an avatar's hands (third person: a bit bigger than the viewmodel for readability). */
const HOLD: Record<string, { length: number; pos: [number, number, number] }> = {
  rifle: { length: 0.72, pos: [0.12, 0.02, -0.3] },
  sniper: { length: 0.9, pos: [0.12, 0.02, -0.34] },
  shotgun: { length: 0.8, pos: [0.12, 0.02, -0.32] },
  smg: { length: 0.55, pos: [0.12, 0.02, -0.36] },
  pistol: { length: 0.24, pos: [0.08, 0.05, -0.54] },
  knife: { length: 0.32, pos: [0.2, 0.02, -0.56] },
};

/**
 * Blocky player avatar for other players: legs, torso, head, arms holding their current weapon.
 * (Name tags are screen-space DOM, see ui/NameTags.ts.) Shared geometry; one coloured material per avatar for the shirt.
 * Height matches the 1.8 m capsule so what you see is what you hit (M3 hitboxes).
 */
const geo = {
  leg: new THREE.BoxGeometry(0.22, 0.8, 0.24).translate(0, -0.4, 0), // pivot at hip
  torso: new THREE.BoxGeometry(0.56, 0.62, 0.3),
  head: new THREE.BoxGeometry(0.42, 0.42, 0.42),
  visor: new THREE.BoxGeometry(0.34, 0.1, 0.05),
  arm: new THREE.BoxGeometry(0.16, 0.16, 0.5).translate(0, 0, -0.22), // pivot at shoulder, points forward
  gun: new THREE.BoxGeometry(0.1, 0.13, 0.62).translate(0, 0, -0.32),
};
const mats = {
  pants: new THREE.MeshLambertMaterial({ color: 0x2f3542 }),
  skin: new THREE.MeshLambertMaterial({ color: 0xf1c27d }),
  dark: new THREE.MeshLambertMaterial({ color: 0x23262c }),
  visor: new THREE.MeshLambertMaterial({ color: 0x1b1e23 }),
};

export class Avatar {
  readonly root = new THREE.Group();
  private body = new THREE.Group(); // yaw-rotated
  private hips = new THREE.Group(); // lowered when crouching
  private legL: THREE.Mesh;
  private legR: THREE.Mesh;
  private upper = new THREE.Group(); // torso + head + arms, pitched slightly
  private head: THREE.Mesh;
  private arms = new THREE.Group(); // pitched with aim
  private gun: THREE.Mesh;
  private weaponId = '';
  private suppressor: THREE.Mesh | null = null;
  private suppressedOn = false;
  private opticId: string | null = null;
  private opticGroup: THREE.Group | null = null;
  private muzzle = new THREE.Vector3();
  private shirt: THREE.MeshLambertMaterial;
  private walkPhase = 0;
  private crouch = 0;

  constructor(color: number) {
    this.shirt = new THREE.MeshLambertMaterial({ color });
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const x = new THREE.Mesh(g, m);
      x.castShadow = true;
      return x;
    };

    this.legL = mesh(geo.leg, mats.pants);
    this.legR = mesh(geo.leg, mats.pants);
    this.legL.position.set(-0.13, 0, 0);
    this.legR.position.set(0.13, 0, 0);
    this.hips.add(this.legL, this.legR);
    this.hips.position.y = 0.8;

    const torso = mesh(geo.torso, this.shirt);
    torso.position.y = 0.31;
    this.head = mesh(geo.head, mats.skin);
    this.head.position.y = 0.62 + 0.23;
    const visor = mesh(geo.visor, mats.visor);
    visor.position.set(0, 0.04, -0.22);
    this.head.add(visor);

    const armL = mesh(geo.arm, this.shirt);
    const armR = mesh(geo.arm, this.shirt);
    armL.position.set(-0.2, 0, 0);
    armL.rotation.y = -0.35;
    armR.position.set(0.2, 0, 0);
    const gun = mesh(geo.gun, mats.dark);
    gun.position.set(0.12, 0.06, -0.25);
    this.gun = gun;
    this.setWeapon('kv47');
    this.arms.add(armL, armR, gun);
    this.arms.position.y = 0.5;

    this.upper.add(torso, this.head, this.arms);
    this.hips.add(this.upper);
    this.body.add(this.hips);
    this.root.add(this.body);
  }

  setColor(color: number) {
    this.shirt.color.setHex(color);
  }

  /** Show the model of the weapon this player holds (shared, cached geometry). */
  setWeapon(id: string) {
    if (id === this.weaponId) return;
    this.weaponId = id;
    const visual = visualFor(id);
    const hold = HOLD[visual.kind] ?? HOLD.rifle!;
    void loadWeaponModel(visual.file, hold.length).then((wm) => {
      if (this.weaponId !== id) return; // switched again while loading
      this.muzzle.copy(wm.muzzle);
      this.applySuppressor();
      this.applyGrip();
      this.applyRail();
      this.applyOptic();
      this.gun.geometry = wm.geometry;
      this.gun.material = WEAPON_MATERIAL;
      this.gun.position.set(...hold.pos);
    });
  }

  /** The optic on this player's current gun (roster attachments), or null for iron sights. */
  setOptic(id: string | null) {
    if (id === this.opticId) return;
    this.opticId = id;
    this.applyOptic();
  }

  private applyOptic() {
    if (this.opticGroup) {
      this.gun.remove(this.opticGroup);
      this.opticGroup = null;
    }
    const v = visualFor(this.weaponId);
    const mount = v.mounts?.optic;
    if (!this.opticId || !mount) return;
    const hold = HOLD[v.kind] ?? HOLD.rifle!;
    const id = this.opticId, weapon = this.weaponId;
    void mountOptic(id, mount, hold.length / v.length, false, v.attTheme, v.opticScale).then((o) => {
      if (!o || this.opticId !== id || this.weaponId !== weapon || this.opticGroup) return;
      this.opticGroup = o.group;
      this.gun.add(o.group);
    });
  }

  private gripId: string | null = null;
  private gripGroup: THREE.Group | null = null;

  /** The foregrip on this player's current gun (roster attachments), or null. */
  setGrip(id: string | null) {
    if (id === this.gripId) return;
    this.gripId = id;
    this.applyGrip();
  }

  private applyGrip() {
    if (this.gripGroup) {
      this.gun.remove(this.gripGroup);
      this.gripGroup = null;
    }
    const v = visualFor(this.weaponId);
    const mount = v.mounts?.underbarrel;
    if (!this.gripId || !mount) return;
    const hold = HOLD[v.kind] ?? HOLD.rifle!;
    const id = this.gripId, weapon = this.weaponId;
    void mountGrip(id, mount, hold.length / v.length, v.attTheme).then((g) => {
      if (!g || this.gripId !== id || this.weaponId !== weapon || this.gripGroup) return;
      this.gripGroup = g;
      this.gun.add(g);
    });
  }

  private railId: string | null = null;
  private railGroup: THREE.Group | null = null;
  private railEmitter: THREE.Vector3 | null = null;

  /** The laser / flashlight on this player's current gun (roster attachments), or null. */
  setRail(id: string | null) {
    if (id === this.railId) return;
    this.railId = id;
    this.applyRail();
  }

  private applyRail() {
    if (this.railGroup) {
      this.gun.remove(this.railGroup);
      this.railGroup = null;
      this.railEmitter = null;
    }
    const v = visualFor(this.weaponId);
    const mount = v.mounts?.rail;
    if (!this.railId || !mount) return;
    const hold = HOLD[v.kind] ?? HOLD.rifle!;
    const id = this.railId, weapon = this.weaponId;
    void mountRail(id, mount, hold.length / v.length, v.attTheme).then((r) => {
      if (!r || this.railId !== id || this.weaponId !== weapon || this.railGroup) return;
      this.railGroup = r.group;
      this.railEmitter = r.emitter;
      this.gun.add(r.group);
    });
  }

  /** World direction the gun's barrel points (follows run / reload poses). */
  barrelDirWorld(out: THREE.Vector3): THREE.Vector3 {
    this.gun.updateWorldMatrix(true, false);
    return out.set(0, 0, -1).transformDirection(this.gun.matrixWorld);
  }

  /** World position of the rail emitter (beam / light origin); false without one. */
  railEmitterWorld(out: THREE.Vector3): boolean {
    if (!this.railEmitter) return false;
    this.gun.updateWorldMatrix(true, false);
    out.copy(this.railEmitter).applyMatrix4(this.gun.matrixWorld);
    return true;
  }

  /** Show/hide the suppressor on this player's gun (snapshot flag). */
  setSuppressed(on: boolean) {
    if (on === this.suppressedOn) return;
    this.suppressedOn = on;
    this.applySuppressor();
  }

  private applySuppressor() {
    if (this.suppressor) {
      this.gun.remove(this.suppressor);
      this.suppressor = null;
    }
    const v = visualFor(this.weaponId);
    if (!this.suppressedOn || !v.suppressor) return;
    const hold = HOLD[v.kind] ?? HOLD.rifle!;
    const len = v.suppressor.length * (hold.length / v.length);
    const id = this.weaponId;
    void loadWeaponModel(v.suppressor.file, len).then((sm) => {
      if (this.weaponId !== id || !this.suppressedOn || this.suppressor) return;
      this.suppressor = new THREE.Mesh(sm.geometry, WEAPON_MATERIAL);
      this.suppressor.position.set(this.muzzle.x, this.muzzle.y, this.muzzle.z - len / 2 + 0.006);
      this.gun.add(this.suppressor);
    });
  }

  /** Pose for this frame. */
  update(dt: number, pos: THREE.Vector3, yaw: number, pitch: number, speed: number, crouched: boolean, grounded: boolean, sliding: boolean) {
    this.root.position.copy(pos);
    this.body.rotation.y = yaw;

    this.crouch += ((crouched ? 1 : 0) - this.crouch) * Math.min(1, dt * 14);
    const drop = this.crouch * (PLAYER.standHeight - PLAYER.crouchHeight);
    this.hips.position.y = 0.8 - drop;

    // Legs: swing with distance travelled; fold when crouched; tuck in the air.
    const moving = grounded && !sliding ? Math.min(1, speed / 6) : 0;
    this.walkPhase += dt * speed * 1.7;
    const swing = Math.sin(this.walkPhase) * 0.7 * moving;
    const fold = this.crouch * 0.9 + (grounded ? 0 : 0.5) + (sliding ? 0.4 : 0);
    this.legL.rotation.x = swing - fold;
    this.legR.rotation.x = -swing - fold;
    this.legL.scale.y = this.legR.scale.y = 1 - this.crouch * 0.25;

    this.upper.rotation.x = sliding ? 0.35 : 0;
    this.head.rotation.x = pitch * 0.6;
    this.arms.rotation.x = pitch;
  }

  dispose() {
    this.shirt.dispose();
  }
}
