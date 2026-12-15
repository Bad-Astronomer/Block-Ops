import { OPEN_AIR, type AcousticEnv, type Surface } from '@blockops/shared';

/** What a footstep sounds like, by the map surface under it. */
export type StepKind = 'mud' | 'sand' | 'wood' | 'stone' | 'metal' | 'soft';
export function stepKindOf(s: Surface | undefined): StepKind {
  switch (s) {
    case 'mud': case 'grass': return 'mud';
    case 'sandbag': return 'soft';
    case 'sand': return 'sand';
    case 'wood': case 'crate': return 'wood';
    case 'metal': return 'metal';
    default: return 'stone'; // concrete, stone, tile, brick, plaster, flat, unknown
  }
}

/** Gun sound family (from the shared GunClass): rifles boom, pistols crack, snipers thunder, shotguns blast. */
export type ShotKind = 'rifle' | 'pistol' | 'sniper' | 'shotgun' | 'smg' | 'suppressed';

/**
 * One gun's voice, built from layers (all synthesised, no samples):
 *  crack  [Hz, s, gain, Q]   band-passed noise: the sharp report
 *  body   [Hz, s, gain]      low-passed noise: the weight of the blast
 *  thump  [Hz→Hz, s, gain]   falling tone: the punch you feel
 *  tail   [Hz, s, gain]      long low rumble a moment later: the shot ringing off the surroundings
 *  ring   [Hz, s, gain]      metallic ring (bullpup, P90, revolver)
 */
interface GunVoice {
  crack: [number, number, number, number];
  body: [number, number, number];
  thump: [number, number, number, number];
  tail?: [number, number, number];
  ring?: [number, number, number];
  /** Loudness trim so every gun hits its class's target (measured on the master bus, see docs/design/ACOUSTICS.md). */
  level?: number;
  /**
   * The cannon (Longbow, the AWP): extra layers no other gun has (a supersonic snap, a sub boom you feel, echoes
   * rolling back off the map) and it carries across the whole map. Owner: "people should hear it and be scared".
   */
  cannon?: boolean;
}

/** Every gun sounds different (owner, 2026-12-13); families stay recognisable: rifles boom, SMGs snap, snipers thunder. */
const GUN_VOICES: Record<string, GunVoice> = {
  // Rifles: the KV-47 is deep and punchy, the R4 tighter and higher, the BX in between with a bit of ring
  kv47: { crack: [1900, 0.09, 0.6, 0.6], body: [520, 0.26, 0.62], thump: [140, 38, 0.14, 0.65], tail: [300, 0.5, 0.18], level: 1.0 },
  r4: { crack: [2700, 0.07, 0.58, 0.8], body: [760, 0.18, 0.46], thump: [190, 60, 0.09, 0.45], tail: [420, 0.35, 0.12], level: 1.78 },
  bx: { crack: [2300, 0.08, 0.56, 0.7], body: [640, 0.2, 0.5], thump: [165, 50, 0.11, 0.5], tail: [380, 0.4, 0.14], ring: [1150, 0.12, 0.05], level: 1.45 },
  // Snipers: the Longbow is a cannon with a long roll; the Sparrow a sharp, high crack
  longbow: { crack: [1100, 0.14, 0.8, 0.35], body: [260, 0.7, 0.8], thump: [90, 30, 0.35, 0.8], tail: [220, 1.1, 0.3], level: 1.0, cannon: true },
  sparrow: { crack: [2900, 0.09, 0.72, 0.9], body: [600, 0.3, 0.46], thump: [170, 45, 0.16, 0.5], tail: [380, 0.7, 0.18], level: 1.5 },
  // Shotguns: big low blasts; the pump heavier than the auto
  breacher: { crack: [1200, 0.11, 0.7, 0.5], body: [420, 0.45, 0.8], thump: [95, 32, 0.22, 0.7], tail: [260, 0.6, 0.22], level: 0.98 },
  auto12: { crack: [1500, 0.09, 0.66, 0.5], body: [500, 0.32, 0.66], thump: [115, 40, 0.16, 0.6], tail: [300, 0.45, 0.16], level: 1.41 },
  // SMGs: short and papery (Buzz-5) or thin and snappy with a ring (Hornet)
  buzz5: { crack: [3100, 0.05, 0.48, 0.9], body: [980, 0.11, 0.38], thump: [230, 90, 0.06, 0.3], level: 2.43 },
  hornet: { crack: [3700, 0.045, 0.45, 1.2], body: [1250, 0.09, 0.3], thump: [280, 110, 0.05, 0.25], ring: [2400, 0.05, 0.04], level: 2.8 },
  // Pistols: the Service a plain crack, the Whisper a touch heavier, the G-18 high and fast, the Hand Cannon and
  // the Sixer booming (the Sixer rings)
  service: { crack: [3000, 0.06, 0.56, 0.8], body: [900, 0.14, 0.38], thump: [250, 90, 0.07, 0.35], level: 1.9 },
  whisper: { crack: [2600, 0.06, 0.56, 0.7], body: [780, 0.16, 0.42], thump: [210, 75, 0.08, 0.4], level: 1.68 },
  g18: { crack: [3500, 0.045, 0.46, 1], body: [1100, 0.1, 0.3], thump: [300, 120, 0.05, 0.28], level: 2.5 },
  handcannon: { crack: [1700, 0.1, 0.75, 0.6], body: [460, 0.42, 0.75], thump: [120, 34, 0.2, 0.75], tail: [280, 0.6, 0.2], level: 0.9 },
  sixer: { crack: [2000, 0.09, 0.7, 0.6], body: [520, 0.35, 0.65], thump: [140, 40, 0.16, 0.6], tail: [300, 0.5, 0.16], ring: [880, 0.25, 0.06], level: 0.95 },
};
/** Fallback per class (a gun added later without its own voice). */
const CLASS_VOICE: Record<Exclude<ShotKind, 'suppressed'>, string> = { rifle: 'kv47', pistol: 'service', sniper: 'longbow', shotgun: 'breacher', smg: 'buzz5' };

/**
 * Footsteps are RECORDED (Kenney "Impact Sounds", CC0, in /audio/steps/): synthesised ones sounded shrill and fake
 * (owner). The approach follows Minecraft's Presence Footsteps mod (ideas only, none of its files): several takes per
 * surface, never the same take twice in a row, a little pitch / level variation every step, heavier when running and
 * landing, and extra layers on some surfaces (a wet thud in mud when it rains, a clink on metal).
 */
const STEP_SET = (name: string) => [0, 1, 2, 3, 4].map((i) => `${name}_00${i}`);
const STEP_SOUNDS: Record<StepKind, { takes: string[]; rate: number; gain: number; layer?: { takes: string[]; rate: number; gain: number; wetOnly?: boolean } }> = {
  stone: { takes: STEP_SET('footstep_concrete'), rate: 1, gain: 0.33 },
  wood: { takes: STEP_SET('footstep_wood'), rate: 1, gain: 0.18 },
  mud: { takes: STEP_SET('footstep_grass'), rate: 0.86, gain: 0.29, layer: { takes: STEP_SET('impactSoft_medium'), rate: 0.75, gain: 0.3, wetOnly: true } },
  // Sand: the soft grass takes, a touch brighter than mud. NEVER the snow takes: they crackle like a blown speaker (owner).
  sand: { takes: STEP_SET('footstep_grass'), rate: 1.04, gain: 0.3 },
  soft: { takes: STEP_SET('footstep_carpet'), rate: 0.95, gain: 0.35 },
  metal: { takes: STEP_SET('footstep_concrete'), rate: 1.02, gain: 0.28, layer: { takes: STEP_SET('impactMetal_light'), rate: 1.1, gain: 0.18 } },
};

/** Gunfire is this much louder than everything else (owner: shots got lost under the rain). */
const GUN_GAIN = 1.7;

/**
 * Reverb (docs/design/ACOUSTICS.md): three convolution reverbs of different lengths, fed by every sound in
 * proportion to the baked sound map at its source and at the listener. Lengths in seconds.
 */
const REVERB_DECAYS = [0.45, 1.0, 1.9];
/** Overall reverb level. */
const REVERB_GAIN = 0.9;
/**
 * Your footsteps and landings send this much more into the room than other sounds: they're ~16 dB quieter than a
 * shot, so at the normal send their tail fell below hearing (owner: "can't tell the reverb on footsteps"). Out in
 * the open `wet` is ~0.05, so this only shows where there's a room: tunnels, dugouts, the bunker, the workshops.
 */
const FOLEY_SEND = 4;
/** All footsteps and landings (owner: steps drowned out other players' shots; −8 dB). */
const STEP_GAIN = 0.4;
/** Cap on any one send, so a very live room doesn't drown the dry step. */
const MAX_SEND = 4;
/** Weights of the three reverbs for a decay time (smooth blend between neighbours). */
function reverbWeights(decay: number, out: number[]) {
  const d = REVERB_DECAYS;
  out[0] = out[1] = out[2] = 0;
  if (decay <= d[0]!) out[0] = 1;
  else if (decay >= d[2]!) out[2] = 1;
  else {
    const k = decay < d[1]! ? 0 : 1;
    const f = (decay - d[k]!) / (d[k + 1]! - d[k]!);
    out[k] = 1 - f;
    out[k + 1] = f;
  }
  return out;
}
const dbGain = (db: number) => Math.pow(10, db / 20);

/**
 * Procedural WebAudio sound effects — zero asset files for Milestone 1.
 * Swap for recorded samples later (see docs/ART_PIPELINE.md); the API stays the same.
 * Other players' shots are positional (PannerNode at the shooter + a listener that follows
 * the camera), so you can hear where fire comes from.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /**
   * Sounds that happen where you are (your steps, reloads, your own shots): dry to the master + sends into the
   * reverbs set from the sound map at your position (updated in setListener). Loudness boost of tight spaces too.
   */
  private near: GainNode | null = null;
  private nearSends: GainNode[] = [];
  /** Footsteps and landings: like `near`, with a much stronger reverb send (FOLEY_SEND). */
  private foley: GainNode | null = null;
  private foleySends: GainNode[] = [];
  private reverbs: ConvolverNode[] = [];
  /** Where the listener is, and what it sounds like there (for other sounds' reverb + occlusion). */
  private lx = 0;
  private ly = 0;
  private lz = 0;
  private lis: AcousticEnv = { ...OPEN_AIR };
  private lisSent: AcousticEnv = { wet: -1, decay: 0, boost: 0, hard: 0 };
  private tmpEnv: AcousticEnv = { ...OPEN_AIR };
  private tmpW = [0, 0, 0];
  /** The map's sound map (set by Game). */
  envAt: (x: number, y: number, z: number, out: AcousticEnv) => AcousticEnv = (_x, _y, _z, out) => Object.assign(out, OPEN_AIR);
  /** Is the straight line from the listener to (x, y, z) blocked by the map? (set by Game) */
  occludedAt: (x: number, y: number, z: number) => boolean = () => false;
  private noiseBuf: AudioBuffer | null = null;
  private volume = 0.6;
  /** Your footsteps' loudness (rain: half, owner 2026-12-13). */
  private stepGain = 1;
  /** Alternates each step (left / right foot sound a little different). */
  private foot = 0;
  /** Decoded footstep recordings, by file name; the last take used per surface (never repeat it). */
  private stepBufs = new Map<string, AudioBuffer>();
  private lastTake = new Map<string, number>();
  /** It's raining: mud squelches. */
  private wet = false;
  /**
   * Rain (storms): two separate beds, crossfaded by how exposed you are (see rain()).
   *  outside  open rain: broad hiss + the crackle of drops landing around you
   *  inside   under cover: the deep, dull roar of the rain outside + heavier patter on the roof + the odd drip
   */
  private rainNodes: { srcs: AudioBufferSourceNode[]; out: GainNode; outLp: BiquadFilterNode; inside: GainNode } | null = null;
  /** Rain asked for before the audio was unlocked: started in unlock(). */
  private rainWanted: [number] | null = null;
  private dripTimer: ReturnType<typeof setTimeout> | undefined;

  /** Must be called from a user gesture (browser autoplay policy). */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      // Limiter on the way out, so a burst of loud gunfire (or a grenade next to you) doesn't clip
      const limit = this.ctx.createDynamicsCompressor();
      limit.threshold.value = -3; // a safety net for stacked shots / grenades, not a squasher (it was -8)
      limit.knee.value = 3;
      limit.ratio.value = 12;
      limit.attack.value = 0.003;
      limit.release.value = 0.15;
      this.master.connect(limit).connect(this.ctx.destination);
      // Reverbs (generated impulse responses) and the "near" bus that feeds them
      this.near = this.ctx.createGain();
      this.near.connect(this.master);
      this.foley = this.ctx.createGain();
      this.foley.connect(this.master);
      for (const decay of REVERB_DECAYS) {
        const conv = this.ctx.createConvolver();
        conv.buffer = this.impulse(decay);
        conv.connect(this.master);
        this.reverbs.push(conv);
        const send = this.ctx.createGain();
        send.gain.value = 0;
        this.near.connect(send).connect(conv);
        this.nearSends.push(send);
        const fsend = this.ctx.createGain();
        fsend.gain.value = 0;
        this.foley.connect(fsend).connect(conv);
        this.foleySends.push(fsend);
      }
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      if (this.rainWanted) this.rain(true, this.rainWanted[0]);
      this.loadSteps();
    }
    void this.ctx.resume();
  }

  /** For the menu music: the AudioContext and where to plug in (the master, so the main volume applies). */
  musicOut(): { ctx: AudioContext; dest: AudioNode } | null {
    return this.ctx && this.master && this.ctx.state === 'running' ? { ctx: this.ctx, dest: this.master } : null;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** Move the listener to the camera (call once per frame). Forward/up are unit vectors. */
  setListener(px: number, py: number, pz: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) {
    if (!this.ctx) return;
    this.lx = px;
    this.ly = py;
    this.lz = pz;
    this.updateNearEnv();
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

  /** Your surroundings changed: re-aim the reverb sends and loudness of the sounds around you. */
  private updateNearEnv() {
    const e = this.envAt(this.lx, this.ly, this.lz, this.lis);
    const s = this.lisSent;
    if (Math.abs(e.wet - s.wet) < 0.02 && Math.abs(e.decay - s.decay) < 0.05 && Math.abs(e.boost - s.boost) < 0.2) return;
    Object.assign(s, e);
    const t = this.ctx!.currentTime;
    const w = reverbWeights(e.decay, this.tmpW);
    for (let k = 0; k < 3; k++) {
      this.nearSends[k]!.gain.setTargetAtTime(e.wet * w[k]! * REVERB_GAIN, t, 0.2);
      this.foleySends[k]!.gain.setTargetAtTime(Math.min(MAX_SEND, e.wet * w[k]! * REVERB_GAIN * FOLEY_SEND), t, 0.2);
    }
    this.near!.gain.setTargetAtTime(dbGain(e.boost * 0.8), t, 0.2);
    this.foley!.gain.setTargetAtTime(dbGain(e.boost * 0.5), t, 0.2); // tight spaces make steps a little louder too
  }

  /**
   * A generated room impulse response: a few early reflections, then a dense noise tail that decays over `decay`
   * seconds and loses its highs as it goes (stereo, decorrelated).
   */
  private impulse(decay: number): AudioBuffer {
    const c = this.ctx!;
    const sr = c.sampleRate;
    const len = Math.floor(sr * (decay * 1.25 + 0.05));
    const buf = c.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.exp((-6.9 * t) / decay);
        // Highs die first: the smoothing grows with time
        const a = Math.min(0.92, 0.15 + (t / decay) * 0.8);
        lp = lp * a + (Math.random() * 2 - 1) * (1 - a);
        d[i] = lp * env * (t < 0.006 ? t / 0.006 : 1);
      }
      // Early reflections: a handful of distinct echoes, sooner and closer together in small rooms
      for (let k = 0; k < 6; k++) {
        const at = Math.floor(sr * (0.004 + (k + Math.random()) * decay * 0.018));
        if (at < len) d[at]! += (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.06);
      }
    }
    return buf;
  }

  /**
   * A panner at a world position (equal-power: cheap; we do our own distance falloff), plus the room:
   *  - reverb from the sound map at the source and at the listener (a shot in a tunnel booms, wherever you are)
   *  - loudness boost when it's fired in a tight space you're also in
   *  - occlusion: earth or a wall in between → dull and quieter (one ray per sound)
   */
  private spatial(x: number, y: number, z: number, muffle: number): AudioNode {
    const c = this.ctx!;
    const src = this.envAt(x, y, z, this.tmpEnv);
    const lis = this.lis;
    const occluded = this.occludedAt(x, y, z);
    const dist = Math.hypot(x - this.lx, y - this.ly, z - this.lz);
    const wet = Math.min(1, (0.55 * src.wet + 0.45 * lis.wet) * (occluded ? 1.3 : 1)) * REVERB_GAIN;
    const decay = 0.6 * src.decay + 0.4 * lis.decay;
    const boost = src.boost * Math.min(1, lis.wet / 0.45);
    const p = c.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 10; // other players' shots carry: you must hear them over your own steps (owner)
    p.rolloffFactor = 0.8;
    p.maxDistance = 200;
    if (p.positionX) {
      p.positionX.value = x;
      p.positionY.value = y;
      p.positionZ.value = z;
    } else {
      (p as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z);
    }
    // Far shots lose their high end (air absorption) — also helps judge distance. Through earth: much duller.
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = occluded ? Math.min(750, 12000 - 9500 * muffle) : 12000 - 9500 * muffle;
    const g = c.createGain();
    g.gain.value = (occluded ? 0.45 : 1) * dbGain(boost);
    lp.connect(g).connect(p).connect(this.master!);
    // Reverb: the farther away, the more of what you hear is the room (sent before the panner: reverb is diffuse)
    const w = reverbWeights(decay, this.tmpW);
    const far = 1 / (1 + dist / 25);
    for (let k = 0; k < 3; k++) {
      if (w[k]! * wet < 0.01) continue;
      const send = c.createGain();
      send.gain.value = w[k]! * wet * far;
      g.connect(send).connect(this.reverbs[k]!);
    }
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
    src.connect(f).connect(g).connect(dest ?? this.near!);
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
    o.connect(g).connect(dest ?? this.near!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private get ok() {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** My own shot (centred). `gun` = weapon id (each has its own voice). */
  shot(gun: string, suppressed = false) {
    if (!this.ok) return;
    this.shotVoice(gun, suppressed, GUN_GAIN, this.near!);
  }

  /** Another player's shot at a world position: panned + distance falloff + air muffling. */
  shotAt(x: number, y: number, z: number, dist: number, gun: string, suppressed = false) {
    if (!this.ok) return;
    if (suppressed && dist > 35) return; // suppressed shots don't carry far
    // The cannon carries: half the air muffling and a little extra level at range, so you hear it map-wide
    const cannon = !suppressed && !!GUN_VOICES[gun]?.cannon;
    this.shotVoice(gun, suppressed, GUN_GAIN * (cannon ? 1 + Math.min(0.45, dist / 80) : 1), this.spatial(x, y, z, Math.min(1, dist / (cannon ? 140 : 70))));
  }

  private shotVoice(gun: string, suppressed: boolean, vol: number, dest: AudioNode) {
    const v = GUN_VOICES[gun] ?? GUN_VOICES[CLASS_VOICE[gun as Exclude<ShotKind, 'suppressed'>] ?? 'kv47']!;
    vol *= v.level ?? 1;
    if (suppressed) {
      // A soft "pfft" + mechanical click, pitched from the gun's own crack: carries much less than a normal shot.
      this.noise(0.07, v.crack[0] * 0.55, 0.9, 0.22 * vol, 'bandpass', 0, dest);
      this.noise(0.04, 4200, 2, 0.12 * vol, 'bandpass', 0.01, dest);
      this.tone(v.thump[0] * 2.6, 0.03, 0.08 * vol, 'square', v.thump[0] * 1.3, 0.005, dest);
      return;
    }
    const [cf, cd, cg, cq] = v.crack;
    this.noise(cd, cf, cq, cg * vol, 'bandpass', 0, dest);
    const [bf, bd, bg] = v.body;
    this.noise(bd, bf, 0.5, bg * vol, 'lowpass', 0, dest);
    const [t0, t1, td, tg] = v.thump;
    this.tone(t0, td, tg * vol, 'triangle', t1, 0, dest);
    if (v.tail) this.noise(v.tail[1], v.tail[0], 0.4, v.tail[2] * vol, 'lowpass', 0.035, dest);
    if (v.ring) this.tone(v.ring[0], v.ring[1], v.ring[2] * vol, 'sine', v.ring[0] * 0.97, 0.005, dest);
    if (v.cannon) {
      this.noise(0.05, 1700, 0.4, 0.4 * vol, 'bandpass', 0, dest); // the snap, low and wide (no ring)
      this.tone(60, 0.35, 0.7 * vol, 'sine', 38, 0, dest); // sub thump: a short drop, so it doesn't "boing"
      // The wind-down (owner: "a big boom and then a wind down"): one continuous rumble after the bang, sweeping
      // darker as it fades. No pitched tones gliding under it: those made it ring like a banged tin sheet (owner).
      this.windDown(2.1, 1500, 110, 0.6 * vol, 0.03, dest);
    }
  }

  /**
   * A shell coming in (Zombies artillery): a rushing, falling noise that swells for 1.6 s and cuts off at the impact
   * (the explosion is played separately). Band-passed noise sweeping down, no whistle tone (owner: no shrill foley).
   */
  incoming(x: number, y: number, z: number, dist: number, dur = 1.6) {
    if (!this.ok) return;
    const c = this.ctx!;
    const dest = this.spatial(x, y, z, Math.min(1, dist / 120));
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(950, t);
    f.frequency.exponentialRampToValueAtTime(260, t + dur);
    const g = c.createGain();
    const peak = Math.max(0.05, 0.42 - dist / 160);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + dur - 0.05);
    g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  /** The far-off front: a heavy gun or a shell landing miles away. Low, dull, rolling; no crack. */
  distantGun(x: number, y: number, z: number) {
    if (!this.ok) return;
    const dest = this.spatial(x, y, z, 1);
    const v = 1.4 + Math.random() * 0.8; // loud at the source: 150 m+ of distance falloff takes most of it away
    this.noise(1.6 + Math.random(), 140, 0.5, 0.9 * v, 'lowpass', 0, dest);
    this.tone(48 + Math.random() * 14, 1.1, 0.7 * v, 'sine', 30, 0, dest);
    this.noise(2.4, 90, 0.4, 0.35 * v, 'lowpass', 0.25, dest); // the roll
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
    this.tone(head ? 1900 : 1250, 0.06, 0.22, 'square', undefined, 0, this.master!); // interface sounds: dry
    if (head) this.tone(2600, 0.08, 0.12, 'sine', undefined, 0.03, this.master!);
  }
  /** Multi-kill / streak stinger: a rising arpeggio, longer and higher for bigger ones (level 2 = double …). */
  streak(level: number) {
    if (!this.ok) return;
    const notes = [523, 659, 784, 1047, 1319, 1568];
    const n = Math.min(notes.length, Math.max(2, level + 1));
    for (let i = 0; i < n; i++) this.tone(notes[i]!, 0.14, 0.12, 'triangle', undefined, 0.09 + i * 0.07, this.master!);
    this.tone(notes[n - 1]! * 2, 0.3, 0.06, 'sine', undefined, 0.09 + n * 0.07, this.master!);
  }

  /** A chat line came in: a soft blip. */
  chat() {
    if (!this.ok) return;
    this.tone(1046, 0.05, 0.06, 'sine', undefined, 0, this.master!);
    this.tone(1568, 0.07, 0.05, 'sine', undefined, 0.05, this.master!);
  }

  kill() {
    if (!this.ok) return;
    this.tone(880, 0.12, 0.18, 'triangle', undefined, 0, this.master!);
    this.tone(1320, 0.18, 0.14, 'triangle', undefined, 0.06, this.master!);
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
  land(strength: number, kind: StepKind = 'stone') {
    if (!this.ok) return;
    this.noise(0.12, 300, 1, Math.min(0.4, 0.08 + strength * 0.02), 'lowpass');
    // Both feet coming down on the surface: a lower, heavier take
    const def = STEP_SOUNDS[kind];
    this.playTake(def.takes, def.rate * 0.85, def.gain * STEP_GAIN * Math.min(1.4, 0.7 + strength * 0.05));
  }

  private loadSteps() {
    const c = this.ctx!;
    const names = new Set<string>();
    for (const s of Object.values(STEP_SOUNDS)) for (const n of [...s.takes, ...(s.layer?.takes ?? [])]) names.add(n);
    for (const n of names)
      void fetch(`/audio/steps/${n}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(n))))
        .then((b) => c.decodeAudioData(b))
        .then((buf) => this.stepBufs.set(n, buf))
        .catch(() => {}); // missing file: that take is skipped
  }

  /** One take from a set, never the one played last time, at a pitch / level. */
  private playTake(takes: string[], rate: number, gain: number, dest: AudioNode = this.foley!) {
    const c = this.ctx!;
    const key = takes[0]!;
    let i = Math.floor(Math.random() * takes.length);
    if (i === this.lastTake.get(key)) i = (i + 1) % takes.length;
    this.lastTake.set(key, i);
    const buf = this.stepBufs.get(takes[i]!);
    if (!buf) return false;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(g).connect(dest);
    src.start();
    return true;
  }

  /**
   * A footstep by surface (see STEP_SOUNDS). `running`: a heavier, slightly louder step. Rain: half as loud (owner),
   * and mud gets a wet thud under it.
   */
  step(kind: StepKind = 'stone', running = false) {
    if (!this.ok) return;
    this.foot ^= 1;
    const def = STEP_SOUNDS[kind];
    const rate = def.rate * (this.foot ? 1.02 : 0.98) * (0.95 + Math.random() * 0.08);
    const gain = def.gain * STEP_GAIN * this.stepGain * (running ? 1.15 : 0.85) * (0.85 + Math.random() * 0.25);
    if (!this.playTake(def.takes, rate, gain)) this.noise(0.08, 260, 0.8, 0.12 * this.stepGain, 'lowpass', 0, this.foley!); // not loaded yet: a soft thud
    const l = def.layer;
    if (l && (!l.wetOnly || this.wet)) this.playTake(l.takes, l.rate * (0.95 + Math.random() * 0.1), l.gain * gain);
  }

  /**
   * Rain on/off. `exposure` 1 = out in the open … 0 = deep under cover (a tunnel, a dugout, a covered trench); in
   * between near an opening, where you still hear the rain outside, dulled. The two beds crossfade (equal power), so
   * going under cover swaps one soundscape for another instead of just filtering the same sound.
   * Nothing else is muffled (owner, 2026-12-13); footsteps are quieter while it rains.
   */
  rain(on: boolean, exposure = 1) {
    this.stepGain = on ? 0.5 : 1;
    this.wet = on;
    this.rainWanted = on ? [exposure] : null;
    if (!this.ok) return;
    const c = this.ctx!;
    if (!on) {
      const n = this.rainNodes;
      this.rainNodes = null;
      clearTimeout(this.dripTimer);
      if (n) {
        n.out.gain.setTargetAtTime(0, c.currentTime, 0.3);
        n.inside.gain.setTargetAtTime(0, c.currentTime, 0.3);
        for (const s of n.srcs) s.stop(c.currentTime + 1.5);
      }
      return;
    }
    if (!this.rainNodes) this.rainNodes = this.buildRain();
    const n = this.rainNodes;
    const t = c.currentTime;
    const e = Math.max(0, Math.min(1, exposure));
    // Outside a little quieter than before; under cover a little louder (owner)
    n.out.gain.setTargetAtTime(0.07 * Math.sin((e * Math.PI) / 2), t, 0.25);
    n.inside.gain.setTargetAtTime(0.055 * Math.cos((e * Math.PI) / 2), t, 0.25);
    // Heard from just inside an opening, the open rain is still there but dull; step out and it opens up.
    n.outLp.frequency.setTargetAtTime(1100 + 11000 * e * e, t, 0.25);
  }

  private buildRain() {
    const c = this.ctx!;
    const sr = c.sampleRate;
    const srcs: AudioBufferSourceNode[] = [];
    // Each bed plays TWO copies of a long buffer at slightly different speeds: their sum only repeats after minutes,
    // so the ear never catches a loop (the first version looped a 1 s noise buffer and you could hear it).
    const loop = (buf: AudioBuffer, rate: number, dest: AudioNode) => {
      for (const r of [rate, rate * 0.913]) {
        const s = c.createBufferSource();
        s.buffer = buf;
        s.loop = true;
        s.playbackRate.value = r;
        s.connect(dest);
        s.start(c.currentTime, Math.random() * buf.duration);
        srcs.push(s);
      }
    };
    const filter = (type: BiquadFilterType, freq: number, q = 0.7) => {
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      return f;
    };
    const gain = (v: number) => {
      const g = c.createGain();
      g.gain.value = v;
      return g;
    };
    // Long stereo noise (left and right independent: a wide, diffuse wash)
    const wash = c.createBuffer(2, Math.floor(sr * 7.3), sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = wash.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    // Patter: lots of tiny decaying clicks at random times (drops hitting things), stereo, 9.7 s
    const patter = c.createBuffer(2, Math.floor(sr * 9.7), sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = patter.getChannelData(ch);
      for (let k = 0; k < 4200; k++) {
        const at = Math.floor(Math.random() * (d.length - sr * 0.01));
        const len = Math.floor(sr * (0.002 + Math.random() * 0.005));
        const amp = Math.random() ** 2 * 0.9;
        for (let i = 0; i < len; i++) d[at + i]! += (Math.random() * 2 - 1) * amp * Math.exp((-6 * i) / len);
      }
    }
    // Outside bed
    const out = gain(0);
    const outLp = filter('lowpass', 12000);
    out.connect(this.master!);
    outLp.connect(out);
    const hiss = filter('bandpass', 2600, 0.45);
    hiss.connect(gain(0.5)).connect(outLp);
    loop(wash, 1, hiss);
    const drops = filter('highpass', 1600);
    drops.connect(gain(0.4)).connect(outLp);
    loop(patter, 1, drops);
    // Inside bed
    const inside = gain(0);
    inside.connect(this.master!);
    const roar = filter('lowpass', 420);
    roar.connect(gain(0.8)).connect(inside); // the rain outside, through the walls
    loop(wash, 0.97, roar);
    const roof = filter('lowpass', 1300);
    roof.connect(gain(0.55)).connect(inside); // on the roof
    loop(patter, 0.55, roof);
    // Drips: one at a time at random moments (never a loop), only heard under cover (they go through `inside`)
    const drip = () => {
      if (!this.rainNodes || this.rainNodes.inside !== inside) return;
      const f0 = 800 + Math.random() * 1000;
      this.tone(f0, 0.12, 0.12 + Math.random() * 0.15, 'sine', f0 * 0.55, 0, inside);
      this.dripTimer = setTimeout(drip, 300 + Math.random() * 2200);
    };
    this.dripTimer = setTimeout(drip, 800);
    return { srcs, out, outLp, inside };
  }

  /** Thunder `delay` s from now. Near strikes crack first; far ones are a long low rumble. dist 0…1. */
  thunder(dist: number, delay: number) {
    if (!this.ok) return;
    const loud = 0.55 - 0.35 * dist;
    if (dist < 0.4) this.noise(0.25, 1800, 0.7, loud * 0.6, 'bandpass', delay);
    this.rumble(2.2 + dist * 2.2, 90 + 120 * (1 - dist), loud, delay + 0.05);
  }

  /**
   * Noise through a low-pass that sweeps from `f0` down to `f1` over `dur` while it fades: a sound winding down
   * (bright → dull → gone). Starts `delay` s from now.
   */
  private windDown(dur: number, f0: number, f1: number, gain: number, delay: number, dest: AudioNode) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 0.3; // no resonant peak sliding down (that's what sounded metallic)
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
    g.gain.setTargetAtTime(0, t + 0.06, dur / 4);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.3);
  }

  private rumble(dur: number, freq: number, gain: number, delay: number) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.12);
    g.gain.setTargetAtTime(gain * 0.5, t + 0.4, 0.4);
    g.gain.setTargetAtTime(0, t + dur * 0.5, dur * 0.25);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + dur + 1.5);
  }
  slide() {
    if (!this.ok) return;
    this.noise(0.5, 1200, 0.6, 0.12, 'bandpass');
  }
}
