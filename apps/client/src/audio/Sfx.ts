/**
 * Procedural WebAudio sound effects — zero asset files for Milestone 1.
 * Swap for recorded samples later (see docs/ART_PIPELINE.md); the API stays the same.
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

  private noise(dur: number, freq: number, q: number, gain: number, type: BiquadFilterType = 'bandpass', delay = 0) {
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
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.3, dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', endFreq?: number, delay = 0) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private get ok() {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** `vol` < 1 for other players' shots (distance attenuation). */
  shot(vol = 1) {
    if (!this.ok) return;
    this.noise(0.09, 2200, 0.7, 0.55 * vol);
    this.noise(0.22, 600, 0.5, 0.5 * vol, 'lowpass');
    this.tone(150, 0.12, 0.55 * vol, 'triangle', 45);
  }
  hit(head: boolean) {
    if (!this.ok) return;
    this.tone(head ? 1900 : 1250, 0.06, 0.22, 'square');
    if (head) this.tone(2600, 0.08, 0.12, 'sine', undefined, 0.03);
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
