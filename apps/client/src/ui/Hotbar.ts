import * as THREE from 'three';
import type { WeaponVisual } from '../game/WeaponCatalog.ts';
import { WEAPON_MATERIAL, loadWeaponModel } from '../render/WeaponModels.ts';

const PER_PAGE = 9;

/**
 * Minecraft-style hotbar: 9 slots per page, keys 1–9 pick a slot on the current page,
 * the mouse wheel cycles through every weapon (flipping pages automatically).
 * Slot icons are rendered once from the real 3D models with a throwaway renderer.
 */
export class Hotbar {
  readonly el: HTMLElement;
  private slots: HTMLElement[] = [];
  private pageLabel: HTMLElement;
  private nameLabel: HTMLElement;
  private icons: (string | null)[];
  private nameTimer = 0;
  index = 0;

  constructor(private readonly items: WeaponVisual[]) {
    this.icons = items.map(() => null);
    this.el = document.getElementById('hotbar')!;
    this.nameLabel = document.createElement('div');
    this.nameLabel.className = 'hotbar-name';
    const row = document.createElement('div');
    row.className = 'hotbar-row';
    this.pageLabel = document.createElement('div');
    this.pageLabel.className = 'hotbar-page';
    row.append(this.pageLabel);
    for (let i = 0; i < PER_PAGE; i++) {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.innerHTML = `<span class="key">${i + 1}</span><img alt="" />`;
      this.slots.push(slot);
      row.append(slot);
    }
    this.el.append(this.nameLabel, row);
    this.render();
    void this.buildIcons();
  }

  get pages() {
    return Math.ceil(this.items.length / PER_PAGE);
  }

  /** Key 1–9 → slot on the current page. Returns the new index or null if the slot is empty. */
  slotIndex(slot: number): number | null {
    const i = Math.floor(this.index / PER_PAGE) * PER_PAGE + slot;
    return i < this.items.length ? i : null;
  }

  /** Wheel step through all items (wraps). */
  step(dir: number): number {
    const n = this.items.length;
    return (((this.index + dir) % n) + n) % n;
  }

  select(i: number) {
    this.index = i;
    this.render();
    this.nameLabel.textContent = this.items[i]!.name;
    this.nameLabel.classList.add('show');
    clearTimeout(this.nameTimer);
    this.nameTimer = window.setTimeout(() => this.nameLabel.classList.remove('show'), 1400);
  }

  private render() {
    const page = Math.floor(this.index / PER_PAGE);
    this.pageLabel.textContent = this.pages > 1 ? `${page + 1}/${this.pages}` : '';
    this.slots.forEach((slot, s) => {
      const i = page * PER_PAGE + s;
      const item = this.items[i];
      slot.classList.toggle('empty', !item);
      slot.classList.toggle('selected', i === this.index);
      slot.title = item?.name ?? '';
      const img = slot.querySelector('img')!;
      const icon = item ? this.icons[i] : null;
      if (icon) img.src = icon;
      img.style.visibility = icon ? 'visible' : 'hidden';
    });
  }

  /** Side-view thumbnails of every weapon, rendered once and kept as data URLs. */
  private async buildIcons() {
    const W = 160, H = 80;
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(W, H, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x666677, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(2, 3, 1);
    scene.add(key);
    const cam = new THREE.OrthographicCamera(-1, 1, 0.5, -0.5, 0.01, 10);
    // Look from the gun's right side (+X): barrel (−Z) points to the right of the icon.
    cam.position.set(3, 0.35, 0);
    cam.lookAt(0, 0, 0);
    const mesh = new THREE.Mesh(undefined, WEAPON_MATERIAL);
    mesh.rotation.x = -0.12; // slight tilt, Minecraft-ish
    scene.add(mesh);
    try {
      for (let i = 0; i < this.items.length; i++) {
        const v = this.items[i]!;
        const wm = await loadWeaponModel(v.file, v.length);
        mesh.geometry = wm.geometry;
        const half = (v.length * 1.12) / 2;
        cam.left = -half;
        cam.right = half;
        cam.top = half / 2;
        cam.bottom = -half / 2;
        cam.updateProjectionMatrix();
        renderer.render(scene, cam);
        this.icons[i] = renderer.domElement.toDataURL('image/png');
        this.render();
      }
    } catch (err) {
      console.warn('[hotbar] icon render failed', err);
    } finally {
      renderer.dispose();
      renderer.forceContextLoss();
    }
  }
}
