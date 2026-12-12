import * as THREE from 'three';
import { PLAYER } from '@blockops/shared';
import { WEAPON_MATERIAL, loadWeaponModel } from './WeaponModels.ts';

/**
 * Blocky player avatar for other players: legs, torso, head, arms holding a gun,
 * plus a name tag. Shared geometry; one coloured material per avatar for the shirt.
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
  private tag: THREE.Sprite;
  private shirt: THREE.MeshLambertMaterial;
  private walkPhase = 0;
  private crouch = 0;

  constructor(name: string, color: number) {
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
    // Swap the box for the real (shared, baked) AK model once loaded.
    void loadWeaponModel('assault-rifle-a', 0.72).then((wm) => {
      gun.geometry = wm.geometry;
      gun.material = WEAPON_MATERIAL;
      gun.position.set(0.12, 0.02, -0.3);
    });
    this.arms.add(armL, armR, gun);
    this.arms.position.y = 0.5;

    this.upper.add(torso, this.head, this.arms);
    this.hips.add(this.upper);
    this.body.add(this.hips);
    this.root.add(this.body);

    this.tag = makeNameTag(name, color);
    this.root.add(this.tag);
  }

  setIdentity(name: string, color: number) {
    this.shirt.color.setHex(color);
    this.root.remove(this.tag);
    disposeTag(this.tag);
    this.tag = makeNameTag(name, color);
    this.root.add(this.tag);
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
    this.tag.position.y = PLAYER.standHeight + 0.35 - drop;
  }

  dispose() {
    this.shirt.dispose();
    disposeTag(this.tag);
  }
}

function makeNameTag(name: string, color: number): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 30px "Segoe UI", system-ui, sans-serif';
  const w = Math.min(248, ctx.measureText(name).width + 28);
  ctx.fillStyle = 'rgba(15,18,24,0.7)';
  ctx.fillRect((256 - w) / 2, 10, w, 44);
  ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
  ctx.fillRect((256 - w) / 2, 50, w, 4);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  sprite.scale.set(1.2, 0.3, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function disposeTag(s: THREE.Sprite) {
  s.material.map?.dispose();
  s.material.dispose();
}
