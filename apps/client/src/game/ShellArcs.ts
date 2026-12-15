import * as THREE from 'three';

/**
 * Zombies: what the artillery looks like (owner, after the 5-player playtest: more ambience). Every shell comes in as a
 * dark shell on a falling arc, landing where it explodes. Round 7 (owner): no shooting star. Only the nose glows, a
 * small oblong orange glow (not the bullet-tracer yellow), with a short faint trail. During a wave the far-off front
 * also keeps flashing on the horizon (through the fog), with now and then a distant shell arcing down far outside the
 * map. Cheap: a few additive meshes and lines, no lights.
 */

/** Shells fly in from this side (radians, around +Z), give or take SPREAD. */
const BEARING = 0;
const SPREAD = 0.7;
const TRAIL = 6;
/** Where the far barrage lands: this far from the map centre (m). */
const FAR: [number, number] = [120, 230];
/** A horizon flash every [min, max] s during a wave. */
const FLASH_EVERY: [number, number] = [0.8, 3];

interface Arc {
  head: THREE.Mesh;
  trail: THREE.Line;
  pos: Float32Array;
  from: THREE.Vector3;
  to: THREE.Vector3;
  lift: number;
  t: number;
  dur: number;
  live: boolean;
  /** Past positions (ring), newest first in the line. */
  hist: THREE.Vector3[];
}

interface Flash { sprite: THREE.Sprite; t: number; dur: number; size: number }

export class ShellArcs {
  readonly group = new THREE.Group();
  private arcs: Arc[] = [];
  private flashes: Flash[] = [];
  private flashT = 2;
  // The shell points down +Z (lookAt aims +Z along its flight): a 1.9 m body, a 0.5 m nose cone in front.
  private bodyGeo = new THREE.CylinderGeometry(0.16, 0.16, 1.9, 6, 1).rotateX(Math.PI / 2);
  private noseGeo = new THREE.ConeGeometry(0.16, 0.5, 6, 1).rotateX(Math.PI / 2).translate(0, 0, 1.2);
  private bodyMat = new THREE.MeshBasicMaterial({ color: 0x3a2a1e, fog: false });
  /** The glow at the nose: an ellipsoid stretched along the flight, so it reads oblong rather than round. */
  private tipGeo = new THREE.SphereGeometry(1, 8, 6).scale(0.2, 0.2, 0.55).translate(0, 0, 1.25);
  private tipMat = new THREE.MeshBasicMaterial({ color: 0xff6a14, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.8, depthWrite: false, fog: false });
  private haloGeo = new THREE.SphereGeometry(1, 8, 6).scale(0.38, 0.38, 0.95).translate(0, 0, 1.15);
  private haloMat = new THREE.MeshBasicMaterial({ color: 0xff5a10, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.18, depthWrite: false, fog: false });
  private glowMat: THREE.SpriteMaterial;
  private tmp = new THREE.Vector3();
  private prev = new THREE.Vector3();

  /** Called when a distant gun fires (x, y, z far away): the sound of the barrage. */
  onDistant: (x: number, y: number, z: number) => void = () => {};

  constructor() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,220,170,1)');
    grad.addColorStop(0.35, 'rgba(255,150,70,0.45)');
    grad.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    this.glowMat = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
  }

  /** A shell that lands at `to` in `dur` s. `far` = cosmetic, from the far barrage (drawn bigger, seen from far). */
  fire(to: THREE.Vector3, dur: number, far = false) {
    let a = this.arcs.find((x) => !x.live);
    if (!a) {
      const head = new THREE.Mesh(this.bodyGeo, this.bodyMat);
      head.add(new THREE.Mesh(this.noseGeo, this.bodyMat), new THREE.Mesh(this.tipGeo, this.tipMat), new THREE.Mesh(this.haloGeo, this.haloMat));
      const pos = new Float32Array(TRAIL * 3);
      const col = new Float32Array(TRAIL * 3);
      for (let i = 0; i < TRAIL; i++) {
        const k = Math.pow(1 - i / (TRAIL - 1), 1.6);
        col[i * 3] = 0.35 * k; col[i * 3 + 1] = 0.14 * k; col[i * 3 + 2] = 0.03 * k; // faint orange, short
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const trail = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
      trail.frustumCulled = false;
      a = { head, trail, pos, from: new THREE.Vector3(), to: new THREE.Vector3(), lift: 0, t: 0, dur: 1, live: false, hist: Array.from({ length: TRAIL }, () => new THREE.Vector3()) };
      this.arcs.push(a);
    }
    const bear = BEARING + (Math.random() - 0.5) * 2 * SPREAD;
    const dist = far ? 60 + Math.random() * 40 : 75 + Math.random() * 30;
    a.to.copy(to);
    a.from.set(to.x + Math.sin(bear) * dist, to.y + (far ? 55 : 60) + Math.random() * 15, to.z + Math.cos(bear) * dist);
    a.lift = 12 + Math.random() * 10;
    a.t = 0;
    a.dur = dur;
    a.live = true;
    a.head.scale.setScalar(far ? 2.2 : 1); // far ones are seen from far away: bigger, or they vanish
    this.at(a, 0, this.tmp);
    for (const h of a.hist) h.copy(this.tmp);
    a.head.position.copy(this.tmp);
    this.group.add(a.head, a.trail);
  }

  /** The far barrage (only while a wave is on). `center` = the map's middle. */
  update(dt: number, barrage: boolean, center: THREE.Vector3) {
    for (const a of this.arcs) {
      if (!a.live) continue;
      a.t += dt;
      const u = Math.min(1, a.t / a.dur);
      this.prev.copy(a.head.position);
      this.at(a, u, a.head.position);
      a.head.lookAt(this.tmp.copy(a.head.position).sub(this.prev).add(a.head.position));
      // Trail: shift in the newest point.
      const last = a.hist.pop()!;
      a.hist.unshift(last.copy(a.head.position));
      for (let i = 0; i < TRAIL; i++) {
        const h = a.hist[i]!;
        a.pos[i * 3] = h.x; a.pos[i * 3 + 1] = h.y; a.pos[i * 3 + 2] = h.z;
      }
      (a.trail.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      if (u >= 1) {
        a.live = false;
        this.group.remove(a.head, a.trail);
      }
    }
    for (const f of this.flashes) {
      if (f.t >= f.dur) continue;
      f.t += dt;
      const k = Math.max(0, 1 - f.t / f.dur);
      f.sprite.material.opacity = k * k;
      f.sprite.scale.setScalar(f.size * (0.8 + 0.4 * (1 - k)));
      if (f.t >= f.dur) this.group.remove(f.sprite);
    }
    if (!barrage) return;
    this.flashT -= dt;
    if (this.flashT > 0) return;
    this.flashT = FLASH_EVERY[0] + Math.random() * (FLASH_EVERY[1] - FLASH_EVERY[0]);
    const ang = Math.random() * Math.PI * 2;
    const r = FAR[0] + Math.random() * (FAR[1] - FAR[0]);
    this.tmp.set(center.x + Math.sin(ang) * r, center.y + 2 + Math.random() * 6, center.z + Math.cos(ang) * r);
    if (Math.random() < 0.3) {
      // One you can watch fall: it flashes when it lands.
      const to = this.tmp.clone();
      const dur = 2 + Math.random();
      this.fire(to, dur, true);
      setTimeout(() => this.flash(to, 1), dur * 1000);
    } else this.flash(this.tmp, 0.6 + Math.random() * 0.6);
  }

  private flash(p: THREE.Vector3, big: number) {
    let f = this.flashes.find((x) => x.t >= x.dur);
    if (!f) {
      f = { sprite: new THREE.Sprite(this.glowMat.clone()), t: 0, dur: 0, size: 0 };
      this.flashes.push(f);
    }
    f.sprite.position.copy(p);
    f.t = 0;
    f.dur = 0.35 + Math.random() * 0.4;
    f.size = 30 * big + Math.random() * 20;
    f.sprite.material.opacity = 1;
    this.group.add(f.sprite);
    this.onDistant(p.x, p.y, p.z);
  }

  /** A point on the arc (u 0..1): straight from → to, bowed up by `lift`, steepening at the end like a falling shell. */
  private at(a: Arc, u: number, out: THREE.Vector3) {
    const e = u * u * (3 - 2 * u) * 0.35 + u * 0.65;
    out.lerpVectors(a.from, a.to, e);
    out.y += a.lift * 4 * u * (1 - u);
    return out;
  }

  clear() {
    for (const a of this.arcs) if (a.live) { a.live = false; this.group.remove(a.head, a.trail); }
    for (const f of this.flashes) { f.t = f.dur; this.group.remove(f.sprite); }
  }
}
