/** Gun sound family (from the shared GunClass): rifles boom, pistols crack, snipers thunder, shotguns blast. */
export type ShotKind = 'rifle' | 'pistol' | 'sniper' | 'shotgun' | 'smg' | 'suppressed';

/**
 * Procedural WebAudio sound effects — zero asset files for Milestone 1.
 * Swap for recorded samples later (see docs/ART_PIPELINE.md); the API stays the same.
 * Other players' shots are positional (PannerNode at the shooter + a listener that follows
 * the camera), so you can hear where fire comes from.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private volume = 0.6;

  /** Must be called from a user gesture (browser autoplay policy). */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    void this.ctx.resume();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** Move the listener to the camera (call once per frame). Forward/up are unit vectors. */
  setListener(px: number, py: number, pz: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(px, t);
      l.positionY.setValueAtTime(py, t);
      l.positionZ.setValueAtTime(pz, t);
      l.forwardX.setValueAtTime(fx, t);
      l.forwardY.setValueAtTime(fy, t);
      l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(ux, t);
      l.upY.setValueAtTime(uy, t);
      l.upZ.setValueAtTime(uz, t);
    } else {
      // Older Safari: deprecated setters.
      (l as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(px, py, pz);
      (l as unknown as { setOrientation(...a: number[]): void }).setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  /** A panner at a world position (equal-power: cheap; we do our own distance falloff). */
  private spatial(x: number, y: number, z: number, muffle: number): AudioNode {
    const c = this.ctx!;
    const p = c.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 6;
    p.rolloffFactor = 0.9;
    p.maxDistance = 200;
    if (p.positionX) {
      p.positionX.value = x;
      p.positionY.value = y;
      p.positionZ.value = z;
    } else {
      (p as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z);
    }
    // Far shots lose their high end (air absorption) — also helps judge distance.
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 12000 - 9500 * muffle;
    lp.connect(p).connect(this.master!);
    return lp;
  }

  private noise(dur: number, freq: number, q: number, gain: number, type: BiquadFilterType = 'bandpass', delay = 0, dest?: AudioNode) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest ?? this.master!);
    src.start(t, Math.random() * 0.3, dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', endFreq?: number, delay = 0, dest?: AudioNode) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest ?? this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private get ok() {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** My own shot (centred). */
  shot(kind: ShotKind = 'rifle') {
    if (!this.ok) return;
    this.shotVoice(kind, 1);
  }

  /** Another player's shot at a world position: panned + distance falloff + air muffling. */
  shotAt(x: number, y: number, z: number, dist: number, kind: ShotKind = 'rifle') {
    if (!this.ok) return;
    if (kind === 'suppressed' && dist > 35) return; // suppressed shots don't carry far
    this.shotVoice(kind, 1, this.spatial(x, y, z, Math.min(1, dist / 70)));
  }

  private shotVoice(kind: ShotKind, vol: number, dest?: AudioNode) {
    if (kind === 'suppressed') {
      // A soft "pfft" + mechanical click: carries much less than a normal shot.
      this.noise(0.07, 1300, 0.9, 0.22 * vol, 'bandpass', 0, dest);
      this.noise(0.04, 4200, 2, 0.12 * vol, 'bandpass', 0.01, dest);
      this.tone(420, 0.03, 0.08 * vol, 'square', 200, 0.005, dest);
      return;
    }
    if (kind === 'sniper') {
      this.noise(0.12, 1800, 0.6, 0.7 * vol, 'bandpass', 0, dest);
      this.noise(0.6, 380, 0.4, 0.65 * vol, 'lowpass', 0, dest);
      this.tone(110, 0.35, 0.7 * vol, 'triangle', 30, 0, dest);
      return;
    }
    if (kind === 'shotgun') {
      this.noise(0.1, 1400, 0.5, 0.7 * vol, 'bandpass', 0, dest);
      this.noise(0.4, 450, 0.4, 0.7 * vol, 'lowpass', 0, dest);
      this.tone(90, 0.2, 0.6 * vol, 'triangle', 35, 0, dest);
      return;
    }
    if (kind === 'smg') {
      this.noise(0.06, 2600, 0.8, 0.45 * vol, 'bandpass', 0, dest);
      this.noise(0.14, 750, 0.5, 0.35 * vol, 'lowpass', 0, dest);
      this.tone(200, 0.07, 0.35 * vol, 'triangle', 70, 0, dest);
      return;
    }
    if (kind === 'pistol') {
      this.noise(0.06, 3000, 0.8, 0.5 * vol, 'bandpass', 0, dest);
      this.noise(0.14, 900, 0.5, 0.35 * vol, 'lowpass', 0, dest);
      this.tone(260, 0.07, 0.35 * vol, 'triangle', 90, 0, dest);
      return;
    }
    this.noise(0.09, 2200, 0.7, 0.55 * vol, 'bandpass', 0, dest);
    this.noise(0.22, 600, 0.5, 0.5 * vol, 'lowpass', 0, dest);
    this.tone(150, 0.12, 0.55 * vol, 'triangle', 45, 0, dest);
  }
  /** Grenade explosion at a world position: crack + long low rumble, muffled with distance. */
  explosion(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const dest = this.spatial(x, y, z, Math.min(1, dist / 90));
    const vol = dist < 4 ? 1.2 : 1;
    this.noise(0.15, 1500, 0.5, 0.8 * vol, 'bandpass', 0, dest);
    this.noise(1.1, 260, 0.4, 1.0 * vol, 'lowpass', 0, dest);
    this.tone(70, 0.7, 0.9 * vol, 'triangle', 25, 0, dest);
    this.noise(0.5, 3500, 0.6, 0.12 * vol, 'highpass', 0.08, dest); // debris patter
  }

  /** Smoke grenade popping: a pop and a long hiss. */
  smokePop(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const dest = this.spatial(x, y, z, Math.min(1, dist / 60));
    this.tone(180, 0.08, 0.3, 'triangle', 90, 0, dest);
    this.noise(1.6, 5200, 0.5, 0.18, 'highpass', 0.05, dest);
    this.noise(1.2, 1800, 0.4, 0.12, 'bandpass', 0.1, dest);
  }

  /** Molotov breaking: glass shatter + a whoosh of flame. */
  molotov(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const dest = this.spatial(x, y, z, Math.min(1, dist / 60));
    for (let i = 0; i < 4; i++) this.tone(2600 + Math.random() * 2200, 0.05, 0.12, 'square', 1400, i * 0.025, dest);
    this.noise(0.12, 6000, 1, 0.3, 'highpass', 0, dest);
    this.noise(0.7, 500, 0.5, 0.5, 'lowpass', 0.04, dest);
  }

  /** A crackle from a fire (call now and then while one burns nearby). */
  crackle(x: number, y: number, z: number, dist: number) {
    if (!this.ok || dist > 30) return;
    const dest = this.spatial(x, y, z, Math.min(1, dist / 40));
    this.noise(0.03 + Math.random() * 0.05, 2500 + Math.random() * 3000, 1.2, 0.12 + Math.random() * 0.1, 'bandpass', 0, dest);
    if (Math.random() < 0.3) this.noise(0.25, 400, 0.5, 0.12, 'lowpass', 0, dest);
  }

  /** Flashbang going off: a sharp, bright crack (positional). */
  flashBang(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const dest = this.spatial(x, y, z, Math.min(1, dist / 70));
    this.noise(0.08, 3800, 0.5, 0.9, 'bandpass', 0, dest);
    this.noise(0.35, 900, 0.5, 0.5, 'lowpass', 0.01, dest);
    this.tone(1800, 0.06, 0.25, 'square', 600, 0, dest);
  }

  /**
   * You were flashed: a high ringing for about as long as you're blind, and everything else muffled (ducked) until it
   * fades. The ring bypasses the duck.
   */
  flashRing(seconds: number) {
    if (!this.ok || !this.master) return;
    const c = this.ctx!;
    const t = c.currentTime;
    const strength = Math.min(1, seconds / 3);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(3400, t);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16 * strength * this.volume, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.8);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + seconds + 0.9);
    const m = this.master.gain;
    m.cancelScheduledValues(t);
    m.setValueAtTime(this.volume * (1 - 0.8 * strength), t);
    m.linearRampToValueAtTime(this.volume, t + seconds + 0.6);
  }

  /** Grenade pin pulled: a metallic ping + click. */
  pin() {
    if (!this.ok) return;
    this.tone(2400, 0.05, 0.1, 'triangle', 1800);
    this.noise(0.03, 5000, 2, 0.08, 'bandpass', 0.04);
  }

  /** Grenade thrown: a short whoosh. */
  throwNade() {
    if (!this.ok) return;
    this.noise(0.18, 900, 0.7, 0.18, 'bandpass');
  }

  hit(head: boolean) {
    if (!this.ok) return;
    this.tone(head ? 1900 : 1250, 0.06, 0.22, 'square');
    if (head) this.tone(2600, 0.08, 0.12, 'sine', undefined, 0.03);
  }
  /** Multi-kill / streak stinger: a rising arpeggio, longer and higher for bigger ones (level 2 = double …). */
  streak(level: number) {
    if (!this.ok) return;
    const notes = [523, 659, 784, 1047, 1319, 1568];
    const n = Math.min(notes.length, Math.max(2, level + 1));
    for (let i = 0; i < n; i++) this.tone(notes[i]!, 0.14, 0.12, 'triangle', undefined, 0.09 + i * 0.07);
    this.tone(notes[n - 1]! * 2, 0.3, 0.06, 'sine', undefined, 0.09 + n * 0.07);
  }

  /** A chat line came in: a soft blip. */
  chat() {
    if (!this.ok) return;
    this.tone(1046, 0.05, 0.06, 'sine');
    this.tone(1568, 0.07, 0.05, 'sine', undefined, 0.05);
  }

  kill() {
    if (!this.ok) return;
    this.tone(880, 0.12, 0.18, 'triangle');
    this.tone(1320, 0.18, 0.14, 'triangle', undefined, 0.06);
  }
  dry() {
    if (!this.ok) return;
    this.tone(2400, 0.025, 0.15, 'square');
  }
  /** Screwing a suppressor on/off. */
  attach() {
    if (!this.ok) return;
    this.noise(0.08, 1800, 3, 0.18, 'bandpass');
    this.noise(0.08, 2400, 3, 0.15, 'bandpass', 0.35);
    this.tone(900, 0.03, 0.08, 'square', 500, 0.7);
  }

  /** One round going in (shell-by-shell reloads). */
  shell() {
    if (!this.ok) return;
    this.noise(0.05, 2600, 2, 0.3, 'bandpass');
  }
  reload() {
    if (!this.ok) return;
    this.noise(0.05, 3000, 2, 0.3, 'bandpass', 0.15);
    this.noise(0.05, 2400, 2, 0.35, 'bandpass', 0.9);
    this.tone(700, 0.04, 0.15, 'square', 300, 1.35);
  }
  jump() {
    if (!this.ok) return;
    this.noise(0.08, 500, 1, 0.12, 'lowpass');
  }
  land(strength: number) {
    if (!this.ok) return;
    this.noise(0.12, 300, 1, Math.min(0.4, 0.08 + strength * 0.02), 'lowpass');
  }
  step() {
    if (!this.ok) return;
    this.noise(0.06, 900 + Math.random() * 300, 1.2, 0.07, 'bandpass');
  }
  slide() {
    if (!this.ok) return;
    this.noise(0.5, 1200, 0.6, 0.12, 'bandpass');
  }
}
