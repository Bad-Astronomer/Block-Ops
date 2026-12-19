import { OPEN_AIR, type AcousticEnv, type Surface } from '@blockops/shared';
import { fetchBytes, takeBytes } from '../assets/Cache.ts';
import { SHRIEKS, VOICE_TYPES, ZombieBank, ZombieVoiceKit, type DarkStyle, type ZPool } from './ZombieVoice.ts';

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
  // The Twins (owner, 2026-12-16): a little lighter and snappier than the Service (one bang per gun, twice as many).
  twins: { crack: [3200, 0.05, 0.52, 0.85], body: [960, 0.12, 0.34], thump: [260, 95, 0.06, 0.3], level: 1.75 },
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
/** Zombie voices: how many ambient ones at once (TRD-006: 6), and their level. */
const ZOMBIE_VOICES = 6;
/**
 * A budget on positional sounds (owner, 2026-12-16: on 6-8 player Zombies servers the audio cut out for some players).
 * Each one is a little graph of its own (panner, filter, gain, up to three reverb sends), and a horde's footsteps plus a
 * squad's automatic fire make hundreds a second: the browser's audio thread falls behind and drops out. Counted as
 * live for LIVE_FOR s after they start; past LIVE_BUSY the least important ones (zombie steps and breaths, far shots)
 * are skipped, past LIVE_MAX everything positional is. Zombie footsteps also have a cap of their own, per STEP_WINDOW s.
 */
const LIVE_FOR = 1.2, LIVE_BUSY = 48, LIVE_MAX = 90;
const STEP_MAX = 6, STEP_WINDOW = 0.5;
/** A zombie voice that can follow its zombie while it plays. */
export interface MovingVoice {
  dur: number;
  move(x: number, y: number, z: number, dist: number): void;
}
/** Runners screaming at once (on top of the ambient voices). */
const RUN_SCREAMS = 3;
/**
 * Event voices at once (swipes, lunges, deaths, a Brute's roar). Each is the full dark chain (shaper, four filters,
 * rattle and creak layers): uncapped, a pile of zombies swiping at you started a dozen a second and the audio thread
 * fell behind and stuttered, even on a fast PC (owner, 2026-12-19). The Major's always play.
 */
const EVENT_VOICES = 4;
/** Cap groups for zombie voices: ambient moans, runners' screams, events. null plays regardless (the Major). */
export type ZGroup = 'amb' | 'run' | 'evt';
const GROUP_CAP: Record<ZGroup, number> = { amb: ZOMBIE_VOICES, run: RUN_SCREAMS, evt: EVENT_VOICES };
/** Horde murmur fragments at once (round 11): enough for a crowd, cheap (one source + filter + gain each). */
const HORDE_GRAINS = 10;
// Mix pass (owner 2026-12-15: "peak zombie volume as loud as guns", nothing drowned by them): measured on the master,
// a rifle shot peaks ~0.6, a shotgun ~1.3; zombie voices were 0.6–1.6 and long. Now the loudest land near 0.6.
// Then (owner, 2026-12-18): still way too loud, about 40% down, all but the Major (VOICE_TYPES.major.gain makes up
// his share, so he's as loud as before).
const ZOMBIE_GAIN = 0.3;
/** The Major's scripted sounds (the stir under the crater, the scream): the level his voice had before the cut. */
const MAJOR_VOICE_GAIN = 0.5;
/** The wave-cleared bell + chord, matched to the wave-start horn (measured on the master). */
const WAVE_CLEARED_GAIN = 4.2;
/** Audio buffer asked for off Windows (s): see unlock(). */
const AUDIO_LATENCY = 0.02;
/** Takes rendered per gun (and per suppressed gun), played in turn so no two shots in a row are the same sample. */
const SHOT_TAKES = 4;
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
      // A bigger audio buffer off Windows (2026-12-17: sound cut out in busy Zombies fights on friends' M4 / M5 Macs).
      // Chrome on a Mac asks for the smallest buffer the hardware takes (128 frames, ~2.7 ms), so one slow moment on the
      // audio thread (a burst of shots, a horde) is a dropout. Windows never goes under 10 ms, which is why it never
      // glitched there. 20 ms gives Macs that slack and more; the delay is too small to notice under a gunshot.
      const win = /Windows/i.test(navigator.userAgent);
      this.ctx = win ? new AudioContext() : new AudioContext({ latencyHint: AUDIO_LATENCY });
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
  /** The panner and air filter the last spatial() made (for sounds that follow their source: a runner's scream). */
  private lastPanner: PannerNode | null = null;
  private lastAir: BiquadFilterNode | null = null;

  /** Start times (ctx seconds) of positional sounds still counted as live, oldest first. */
  private live: number[] = [];
  /** How many positional sounds are live now. */
  private liveCount(): number {
    const now = this.ctx?.currentTime ?? 0;
    let k = 0;
    while (k < this.live.length && this.live[k]! < now - LIVE_FOR) k++;
    if (k) this.live.splice(0, k);
    return this.live.length;
  }
  /** Too much going on for a sound of this kind? (`minor`: zombie steps and breaths, far shots.) */
  private overBudget(minor: boolean): boolean {
    const n = this.liveCount();
    return n >= LIVE_MAX || (minor && n >= LIVE_BUSY);
  }
  /** Zombie footsteps started recently (ctx seconds). */
  private steps: number[] = [];

  private spatial(x: number, y: number, z: number, muffle: number, ref = 10, rolloff = 0.8): AudioNode {
    const c = this.ctx!;
    this.live.push(c.currentTime);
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
    p.refDistance = ref; // other players' shots carry (10): you must hear them over your own steps (owner)
    p.rolloffFactor = rolloff;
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
    this.lastPanner = p;
    this.lastAir = lp;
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
    if (!this.ok || this.overBudget(dist > 30)) return;
    if (suppressed && dist > 35) return; // suppressed shots don't carry far
    // The cannon carries: half the air muffling and a little extra level at range, so you hear it map-wide
    const cannon = !suppressed && !!GUN_VOICES[gun]?.cannon;
    this.shotVoice(gun, suppressed, GUN_GAIN * (cannon ? 1 + Math.min(0.45, dist / 80) : 1), this.spatial(x, y, z, Math.min(1, dist / (cannon ? 140 : 70))));
  }

  /**
   * Gunshots, pre-rendered (2026-12-17). Each shot used to be built live from its layers: 4 to 8 sources, each with its
   * own filter and gain, so a squad on full auto was ~500 new audio nodes a second, and the audio thread on Macs
   * couldn't keep up (sound cut out). Now each gun's voice is rendered once, offline, into SHOT_TAKES short mono takes
   * (the noise in each is different, like before), and a shot is one buffer source and a gain. Same sound, a fraction
   * of the work. Until a gun's takes are ready (the first shot or so) it plays the live way.
   */
  private shotTakes = new Map<string, { bufs: AudioBuffer[]; next: number } | null>();

  private shotVoice(gun: string, suppressed: boolean, vol: number, dest: AudioNode) {
    const key = (GUN_VOICES[gun] ? gun : CLASS_VOICE[gun as Exclude<ShotKind, 'suppressed'>] ?? 'kv47') + (suppressed ? '|s' : '');
    const takes = this.shotTakes.get(key);
    if (takes === undefined) this.renderShot(key, gun, suppressed);
    if (!takes) return this.shotSynth(gun, suppressed, vol, dest);
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = takes.bufs[takes.next]!;
    takes.next = (takes.next + 1) % takes.bufs.length;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(g).connect(dest);
    src.start();
  }

  /** Render one gun's takes in the background (see shotTakes). */
  private renderShot(key: string, gun: string, suppressed: boolean) {
    const live = this.ctx!;
    if (typeof OfflineAudioContext === 'undefined') return void this.shotTakes.set(key, null);
    this.shotTakes.set(key, null); // in progress: live shots until it's done
    const v = GUN_VOICES[gun] ?? GUN_VOICES[CLASS_VOICE[gun as Exclude<ShotKind, 'suppressed'>] ?? 'kv47']!;
    // Long enough for the longest layer (the cannon's wind-down is ~2.1 s), plus a little.
    const len = suppressed ? 0.15 : Math.max(v.crack[1], v.body[1], v.thump[2], v.tail ? v.tail[1] + 0.035 : 0, v.ring ? v.ring[1] : 0, v.cannon ? 2.5 : 0) + 0.1;
    const sr = live.sampleRate;
    const step = Math.ceil(len * sr);
    let off: OfflineAudioContext;
    try {
      off = new OfflineAudioContext(1, step * SHOT_TAKES, sr);
    } catch {
      return;
    }
    // The layers are built with this class's own noise() / tone(), pointed at the offline context for the moment
    // (all synchronous, so nothing live can slip in between). Takes sit end to end in one render, then get cut apart.
    const ctx = this.ctx;
    this.ctx = off as unknown as AudioContext;
    try {
      for (let k = 0; k < SHOT_TAKES; k++) {
        const g = off.createGain();
        g.connect(off.destination);
        this.shotSynthAt(gun, suppressed, 1, g, (k * step) / sr);
      }
    } finally {
      this.ctx = ctx;
    }
    void off
      .startRendering()
      .then((all) => {
        if (this.ctx !== live) return; // (a different context by now)
        const data = all.getChannelData(0);
        const bufs: AudioBuffer[] = [];
        for (let k = 0; k < SHOT_TAKES; k++) {
          const b = live.createBuffer(1, step, sr);
          const d = data.slice(k * step, (k + 1) * step);
          for (let i = 0, f = Math.min(256, step); i < f; i++) d[step - 1 - i]! *= i / f; // (no click at the cut)
          b.copyToChannel(d, 0);
          bufs.push(b);
        }
        this.shotTakes.set(key, { bufs, next: 0 });
      })
      .catch(() => {});
  }

  private shotSynth(gun: string, suppressed: boolean, vol: number, dest: AudioNode) {
    this.shotSynthAt(gun, suppressed, vol, dest, 0);
  }

  /** A gun's voice built from its layers, starting `at` s from now (see GunVoice). */
  private shotSynthAt(gun: string, suppressed: boolean, vol: number, dest: AudioNode, at: number) {
    const v = GUN_VOICES[gun] ?? GUN_VOICES[CLASS_VOICE[gun as Exclude<ShotKind, 'suppressed'>] ?? 'kv47']!;
    vol *= v.level ?? 1;
    if (suppressed) {
      // A soft "pfft" + mechanical click, pitched from the gun's own crack: carries much less than a normal shot.
      this.noise(0.07, v.crack[0] * 0.55, 0.9, 0.22 * vol, 'bandpass', at, dest);
      this.noise(0.04, 4200, 2, 0.12 * vol, 'bandpass', at + 0.01, dest);
      this.tone(v.thump[0] * 2.6, 0.03, 0.08 * vol, 'square', v.thump[0] * 1.3, at + 0.005, dest);
      return;
    }
    const [cf, cd, cg, cq] = v.crack;
    this.noise(cd, cf, cq, cg * vol, 'bandpass', at, dest);
    const [bf, bd, bg] = v.body;
    this.noise(bd, bf, 0.5, bg * vol, 'lowpass', at, dest);
    const [t0, t1, td, tg] = v.thump;
    this.tone(t0, td, tg * vol, 'triangle', t1, at, dest);
    if (v.tail) this.noise(v.tail[1], v.tail[0], 0.4, v.tail[2] * vol, 'lowpass', at + 0.035, dest);
    if (v.ring) this.tone(v.ring[0], v.ring[1], v.ring[2] * vol, 'sine', v.ring[0] * 0.97, at + 0.005, dest);
    if (v.cannon) {
      this.noise(0.05, 1700, 0.4, 0.4 * vol, 'bandpass', at, dest); // the snap, low and wide (no ring)
      this.tone(60, 0.35, 0.7 * vol, 'sine', 38, at, dest); // sub thump: a short drop, so it doesn't "boing"
      // The wind-down (owner: "a big boom and then a wind down"): one continuous rumble after the bang, sweeping
      // darker as it fades. No pitched tones gliding under it: those made it ring like a banged tin sheet (owner).
      this.windDown(2.1, 1500, 110, 0.6 * vol, at + 0.03, dest);
    }
  }

  /**
   * A shell coming in (Zombies artillery). Owner (2026-12-15): a classic mortar / artillery whistle, not arcade-y. So no
   * clean tone: an airy whistle (noise through a very narrow band) falling from ~2.4 to ~0.7 kHz with a faint flutter
   * (the shell tumbling), a rush of air growing under it, swelling hard in the last moments (it's nearly on you) and cut
   * dead at the impact (the bang is played separately).
   */
  incoming(x: number, y: number, z: number, dist: number, dur = 1.6) {
    if (!this.ok) return;
    const c = this.ctx!;
    const dest = this.spatial(x, y, z, Math.min(1, dist / 160), 30, 0.8); // owner: it must be heard
    const t = c.currentTime, end = t + dur;
    const level = Math.max(0.5, 1.4 - dist / 90);
    // Loudness over the fall: quiet far off, then rising steeply (about 1 / distance left), cut at the end.
    const N = 32, curve = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      curve[i] = level * Math.min(1, 0.13 / (1.06 - u)) * (u > 0.985 ? 0 : 1);
    }
    const env = c.createGain();
    env.gain.setValueCurveAtTime(curve, t, dur);
    // Tumble: a faint, slightly uneven flutter on the whistle.
    const trem = c.createGain();
    trem.gain.value = 0.85;
    const lfo = c.createOscillator();
    lfo.frequency.setValueAtTime(13, t);
    lfo.frequency.linearRampToValueAtTime(19, end);
    const lg = c.createGain();
    lg.gain.value = 0.15;
    lfo.connect(lg).connect(trem.gain);
    trem.connect(env).connect(dest);
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    // The whistle: two narrow bands (the note and its octave), falling together.
    for (const [mul, q, g0] of [[1, 28, 22], [2, 30, 6]] as const) {
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = q;
      bp.frequency.setValueAtTime(2400 * mul, t);
      bp.frequency.exponentialRampToValueAtTime(1500 * mul, t + dur * 0.5);
      bp.frequency.exponentialRampToValueAtTime(700 * mul, end);
      const g = c.createGain();
      g.gain.value = g0;
      src.connect(bp).connect(g).connect(trem);
    }
    // The rush of air under it, darkening as it falls.
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(900, end);
    const rg = c.createGain();
    rg.gain.value = 0.7;
    src.connect(lp).connect(rg).connect(env);
    src.start(t, Math.random() * 0.5);
    src.stop(end + 0.02);
    lfo.start(t);
    lfo.stop(end + 0.02);
  }

  /** Our own artillery firing far off (owner: "artillery fire sound"): a deep boom rolling in from the guns. */
  artilleryFire(x: number, y: number, z: number) {
    if (!this.ok) return;
    const dest = this.boosted(this.spatial(x, y, z, 0.8, 60, 0.8), 1.4);
    this.tone(44, 1.5, 1.4, 'sine', 24, 0, dest);
    this.noise(1.8, 170, 0.5, 1.3, 'lowpass', 0, dest);
    this.noise(0.22, 700, 0.7, 0.45, 'bandpass', 0, dest);
    this.noise(2.6, 75, 0.4, 0.6, 'lowpass', 0.22, dest); // the roll
  }

  /** A shell landing (owner: a loud bang): crack, a deep blast you feel, mud raining down. On top of the 'boom'. */
  shellImpact(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const dest = this.spatial(x, y, z, Math.min(1, dist / 140), 22, 0.8);
    this.noise(0.22, 1800, 0.6, 1.1, 'bandpass', 0, dest);
    this.noise(1.5, 300, 0.4, 1.4, 'lowpass', 0, dest);
    this.tone(62, 1.1, 1.5, 'sine', 22, 0, dest);
    this.tone(40, 1.5, 0.9, 'sine', 18, 0.04, dest);
    this.noise(0.9, 3200, 0.6, 0.28, 'highpass', 0.15, dest);
  }

  /**
   * A plane passing over (the supply drops): a droning radial engine with the prop's chop, moving across the sky from
   * (x0, z0) to (x1, z1) at height y over `dur` s (owner: tens of seconds: heard coming from far off, overhead, then
   * fading away); the pitch drops as it passes.
   */
  planeFlyover(x0: number, z0: number, x1: number, z1: number, y = 90, dur = 35) {
    if (!this.ok) return;
    const c = this.ctx!;
    const t = c.currentTime;
    const p = c.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 55;
    p.rolloffFactor = 0.9;
    if (p.positionX) {
      p.positionX.setValueAtTime(x0, t); p.positionX.linearRampToValueAtTime(x1, t + dur);
      p.positionY.setValueAtTime(y, t);
      p.positionZ.setValueAtTime(z0, t); p.positionZ.linearRampToValueAtTime(z1, t + dur);
    }
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.linearRampToValueAtTime(1300, t + dur * 0.5);
    lp.frequency.linearRampToValueAtTime(450, t + dur);
    const chop = c.createGain();
    chop.gain.value = 0.7;
    const prop = c.createOscillator();
    prop.frequency.value = 23;
    const pg = c.createGain();
    pg.gain.value = 0.3;
    prop.connect(pg).connect(chop.gain);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.9, t + dur * 0.15); // distance does the swell; this just fades the ends
    env.gain.setValueAtTime(0.9, t + dur * 0.85);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const boost = c.createGain();
    boost.gain.value = 3.2;
    lp.connect(chop).connect(env).connect(boost).connect(p).connect(this.master!);
    const oscs: OscillatorNode[] = [prop];
    for (const [f, det, lvl] of [[74, 0, 0.35], [74, 9, 0.3], [111, -5, 0.2], [148, 4, 0.12]] as const) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 1.04, t);
      o.frequency.linearRampToValueAtTime(f * 1.04, t + dur * 0.45);
      o.frequency.linearRampToValueAtTime(f * 0.95, t + dur * 0.6); // Doppler: lower once it's gone over
      o.detune.value = det;
      const g = c.createGain();
      g.gain.value = lvl;
      o.connect(g).connect(lp);
      oscs.push(o);
    }
    // The air it pushes (looped: the plain noise() burst is only a second long).
    const air = c.createBufferSource();
    air.buffer = this.noiseBuf;
    air.loop = true;
    const af = c.createBiquadFilter();
    af.type = 'lowpass';
    af.frequency.value = 380;
    const ag = c.createGain();
    ag.gain.value = 0.3;
    air.connect(af).connect(ag).connect(lp);
    air.start(t);
    air.stop(t + dur + 0.1);
    for (const o of oscs) { o.start(t); o.stop(t + dur + 0.1); }
  }

  /** A gain stage in front of `dest` (for sounds that must stand out: interactions, the guns far off, planes). */
  private boosted(dest: AudioNode, k: number): AudioNode {
    const g = this.ctx!.createGain();
    g.gain.value = k;
    g.connect(dest);
    return g;
  }

  // ---- interactions (owner: loud, never drowned by the zombies) ----

  /** Spending points (a buy): a bright metal ka-chink. */
  buy() {
    if (!this.ok) return;
    const d = this.boosted(this.near!, 2.2);
    this.noise(0.04, 4200, 2, 0.55, 'bandpass', 0, d);
    this.tone(2350, 0.1, 0.28, 'triangle', 2200, 0, d);
    this.tone(3150, 0.32, 0.32, 'sine', 3100, 0.06, d);
    this.tone(4700, 0.25, 0.12, 'sine', 4650, 0.07, d);
    this.noise(0.05, 2600, 2, 0.45, 'bandpass', 0.06, d);
  }

  /** Ammo topped up: magazines and rounds rattling into a pouch, a clunk. */
  ammo() {
    if (!this.ok) return;
    const d = this.boosted(this.near!, 2.2);
    for (let k = 0; k < 4; k++) this.noise(0.035, 1700 + Math.random() * 1500, 2.5, 0.5, 'bandpass', k * 0.055, d);
    this.tone(190, 0.12, 0.45, 'triangle', 120, 0.24, d);
    this.noise(0.08, 600, 1, 0.4, 'bandpass', 0.24, d);
  }

  /** A new gun in your hands (bought, picked up, caught): the bolt racked. */
  weaponGet() {
    if (!this.ok) return;
    const d = this.boosted(this.near!, 2.2);
    this.noise(0.05, 1500, 1.8, 0.6, 'bandpass', 0, d);
    this.tone(320, 0.07, 0.35, 'square', 180, 0, d);
    this.noise(0.07, 950, 1.6, 0.65, 'bandpass', 0.17, d);
    this.tone(240, 0.09, 0.4, 'square', 130, 0.17, d);
  }

  /** Can't do that (not enough points, already full): a low double buzz. */
  denied() {
    if (!this.ok) return;
    const d = this.boosted(this.near!, 2.2);
    this.tone(150, 0.16, 0.35, 'square', 140, 0, d);
    this.tone(115, 0.22, 0.35, 'square', 105, 0.14, d);
  }

  /** A way opened: a gate swung, wire cut, sandbags pulled down, a barricade smashed (positional, loud). */
  gateOpen(kind: string, x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const dest = this.boosted(this.spatial(x, y, z, Math.min(1, dist / 60), 10, 0.9), 2);
    if (kind === 'wire') {
      for (let k = 0; k < 3; k++) {
        this.noise(0.03, 6500, 2, 0.8, 'bandpass', k * 0.14, dest);
        this.tone(3100 + k * 220, 0.25, 0.14, 'sine', 2900, k * 0.14, dest);
      }
      this.noise(0.5, 2200, 0.8, 0.3, 'bandpass', 0.42, dest); // the coil springing loose
    } else if (kind === 'sandbags') {
      for (let k = 0; k < 3; k++) {
        this.noise(0.35, 260, 0.7, 0.9, 'lowpass', k * 0.18, dest);
        this.tone(80, 0.25, 0.5, 'sine', 50, k * 0.18, dest);
      }
    } else if (kind === 'barricade') {
      this.noise(0.08, 2400, 1.5, 0.9, 'bandpass', 0, dest);
      this.noise(0.3, 800, 1, 0.8, 'bandpass', 0.03, dest);
      this.playTake(STEP_SOUNDS.wood.takes, 0.6, 1.8, dest);
      this.tone(95, 0.3, 0.6, 'sine', 55, 0, dest);
    } else {
      // A timber gate: the creak as it swings, then it bangs back.
      const c = this.ctx!;
      const t = c.currentTime;
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(70, t);
      o.frequency.linearRampToValueAtTime(110, t + 0.6);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 4;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      o.connect(bp).connect(g).connect(dest);
      o.start(t);
      o.stop(t + 0.7);
      this.tone(85, 0.4, 0.8, 'sine', 50, 0.62, dest);
      this.noise(0.25, 500, 0.8, 0.7, 'bandpass', 0.62, dest);
    }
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
    for (const n of stepNames())
      void takeBytes(stepUrl(n))
        .then((b) => (b ? c.decodeAudioData(b) : Promise.reject(new Error(n))))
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

  // ---- Zombies (docs/design/ZOMBIES.md → Sound; audio/ZombieVoice.ts; owner: deep, dark, disturbing, like Bodycam) ----

  private zkit: ZombieVoiceKit | null = null;
  /** Zombie voices playing now, per cap group: ambient moans (ZOMBIE_VOICES) and runners' screams (RUN_SCREAMS). */
  private zActive: Record<ZGroup, number> = { amb: 0, run: 0, evt: 0 };

  private zLoad: Promise<void> | null = null;
  /**
   * Load the zombie recordings (only in a Zombies game: ~0.9 MB). Safe to call often; resolves once decoded. Then the
   * voices are pre-mixed in the background (ZombieVoiceKit.premixAll: a few seconds; live voices until then).
   */
  zombiesOn(): Promise<void> {
    if (!this.ctx) return Promise.resolve();
    if (this.zLoad) return this.zLoad;
    const bank = new ZombieBank(this.ctx);
    const kit = (this.zkit = new ZombieVoiceKit(this.ctx, bank));
    return (this.zLoad = bank.load().then(() => kit.premixAll()));
  }

  /**
   * A zombie voice at a world position. `capped`: ambient moans / growls, at most ZOMBIE_VOICES at once (the nearest
   * ones win because the caller only asks for far ones now and then); events (swipes, deaths, a sprinter's scream)
   * always play.
   */
  zombieVoice(pool: ZPool, style: DarkStyle, x: number, y: number, z: number, dist: number, rate: number, gain: number, group: ZGroup | null): MovingVoice | null {
    const k = this.zkit;
    if (!this.ok || !k?.bank.ready) return null;
    if (group && this.zActive[group] >= GROUP_CAP[group]) return null;
    if (this.overBudget(group === 'amb')) return null;
    // Screams carry further than moans (they must be heard from behind and far off).
    const run = group === 'run';
    const reach = run ? 80 : 45;
    const dest = this.spatial(x, y, z, Math.min(1, dist / reach), run ? 5 : 4, run ? 1.25 : 1);
    const p = this.lastPanner!, air = this.lastAir!;
    const dur = k.say(pool, style, dest, rate, gain * ZOMBIE_GAIN);
    if (dur <= 0) return null;
    if (group) {
      this.zActive[group]++;
      setTimeout(() => this.zActive[group]--, dur * 1000);
    }
    const c = this.ctx!;
    return {
      dur,
      // Follow the source while it plays: it gets louder (and brighter) as it closes in.
      move: (nx: number, ny: number, nz: number, nd: number) => {
        const t = c.currentTime;
        if (p.positionX) {
          p.positionX.setTargetAtTime(nx, t, 0.05);
          p.positionY.setTargetAtTime(ny, t, 0.05);
          p.positionZ.setTargetAtTime(nz, t, 0.05);
        }
        air.frequency.setTargetAtTime(12000 - 9500 * Math.min(1, nd / reach), t, 0.08);
      },
    };
  }

  /** Crowd grains playing now (capped: HORDE_GRAINS). */
  private grains = 0;

  /**
   * One fragment of the horde's murmur from (x, y, z) (ZombiesClient scatters these over the zombies near you when there
   * are many): a short random slice of a moan or growl, dark and quiet. Its own cap, under the voices.
   */
  zombieGrain(x: number, y: number, z: number, dist: number, gain: number) {
    const k = this.zkit;
    if (!this.ok || !k?.bank.ready || this.grains >= HORDE_GRAINS || this.overBudget(true)) return;
    const dur = k.grain(this.spatial(x, y, z, Math.min(1, dist / 40), 4, 1), gain * ZOMBIE_GAIN);
    if (dur > 0) {
      this.grains++;
      setTimeout(() => this.grains--, dur * 1000);
    }
  }

  /** Ragged breathing from one that's right next to you. */
  zombieBreath(x: number, y: number, z: number) {
    if (!this.ok || !this.zkit || this.overBudget(true)) return;
    this.zkit.breathe(this.spatial(x, y, z, 0, 2, 1.4), 0.5 * ZOMBIE_GAIN);
  }

  /** A zombie's footstep: mud, quiet; `heavy` (Brute 1, the Major 2) adds weight and a thump you feel. */
  zombieStep(x: number, y: number, z: number, dist: number, heavy: number) {
    if (!this.ok || this.overBudget(heavy < 3)) return;
    if (!heavy) {
      // At most STEP_MAX zombie steps per STEP_WINDOW s: a crowd reads as a crowd without one each.
      const now = this.ctx!.currentTime;
      while (this.steps.length && this.steps[0]! < now - STEP_WINDOW) this.steps.shift();
      if (this.steps.length >= STEP_MAX) return;
      this.steps.push(now);
    }
    const dest = this.spatial(x, y, z, Math.min(1, dist / 40), heavy ? 10 : 3, heavy ? 0.8 : 1);
    const def = STEP_SOUNDS.mud;
    if (heavy < 3) this.playTake(def.takes, def.rate * (heavy ? 0.62 - 0.08 * heavy : 0.9 + Math.random() * 0.15), def.gain * (heavy ? 1.8 + heavy * 0.6 : 1.15), dest);
    if (heavy >= 3) {
      // The Major's club slamming the ground (owner: a lot louder and bassier, a big thump).
      this.tone(56, 1.3, 1.5, 'sine', 20, 0, dest);
      this.tone(38, 1.6, 1.0, 'sine', 18, 0.03, dest);
      this.noise(1.1, 190, 0.5, 1.3, 'lowpass', 0, dest);
      this.noise(0.14, 900, 0.8, 0.55, 'bandpass', 0, dest); // the crack of it
      this.noise(0.8, 2800, 0.6, 0.16, 'highpass', 0.12, dest); // mud and stones coming down
    } else if (heavy) {
      // Brute (1) / the Major (2): a thump you feel (owner: more thump, more bass).
      this.tone(50 - heavy * 5, 0.45 + 0.2 * heavy, 0.42 * heavy, 'sine', 24, 0, dest);
      this.noise(0.4 + 0.1 * heavy, 130, 0.7, 0.32 * heavy, 'lowpass', 0, dest);
    }
  }

  /**
   * The Major's slam (owner, 2026-12-19: louder and punchier, the shockwave through the ground, a tail fading with it):
   * the bang (a kick dropping in pitch, a sharp click, the crack of the club), the shockwave (a sub boom and a rumble
   * that swells for a moment as the ring goes out, then rolls away), and the tail (a long low rumble fading over ~4 s,
   * mud and stones coming down). `size` < 1 for his smaller ones.
   */
  majorSlam(x: number, y: number, z: number, dist: number, size = 1) {
    if (!this.ok) return;
    const dest = this.spatial(x, y, z, Math.min(0.7, dist / 70), 16, 0.55);
    // The bang.
    this.tone(150, 0.24, 2.2 * size, 'sine', 36, 0, dest);
    this.noise(0.05, 2400, 0.5, 1.2 * size, 'highpass', 0, dest);
    this.noise(0.2, 700, 0.9, 1.0 * size, 'bandpass', 0, dest);
    // The shockwave in the ground.
    this.tone(46, 1.9, 1.8 * size, 'sine', 20, 0.02, dest);
    this.swell(150, 'lowpass', 0.8, 1.5 * size, 0.1, 2.4, 0.03, dest);
    // The tail.
    this.swell(70, 'lowpass', 0.7, 1.1 * size, 0.35, 4.2, 0.1, dest);
    this.noise(1.3, 2600, 0.6, 0.2 * size, 'highpass', 0.18, dest); // mud and stones coming down
    this.noise(0.9, 420, 0.8, 0.35 * size, 'bandpass', 0.25, dest); // the ground cracking as it rolls out
  }

  /** Filtered noise that rises to `peak` over `attack` s and dies away over `dur` (a rumble that swells, then fades). */
  private swell(freq: number, type: BiquadFilterType, q: number, peak: number, attack: number, dur: number, delay: number, dest: AudioNode) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq * 1.4, t);
    f.frequency.exponentialRampToValueAtTime(freq * 0.6, t + dur); // (it darkens as it rolls away)
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  /**
   * The finale: something big stirring under the crater, `dur` s before the Major climbs out (owner, 2026-12-18: a cue
   * from where he is, so everyone looks). Heard from right across the map: the earth groaning (a swelling low rumble),
   * stones cracking, deep thuds like something pounding up from below, and a hollow groan under it all.
   */
  majorStir(x: number, y: number, z: number, dist: number, dur: number) {
    if (!this.ok) return;
    const c = this.ctx!;
    const t = c.currentTime;
    const dest = this.spatial(x, y, z, Math.min(0.6, dist / 120), 30, 0.45);
    // The rumble: low noise swelling the whole time, a slow wobble in it.
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(90, t);
    lp.frequency.linearRampToValueAtTime(240, t + dur);
    lp.Q.value = 1.2;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(2.2, t + dur * 0.85);
    g.gain.setValueAtTime(2.2, t + dur);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 2.5);
    const wob = c.createOscillator();
    wob.frequency.value = 3.1;
    const wg = c.createGain();
    wg.gain.value = 0.35;
    const mod = c.createGain();
    mod.gain.value = 1;
    wob.connect(wg).connect(mod.gain);
    src.connect(lp).connect(mod).connect(g).connect(dest);
    src.start(t);
    src.stop(t + dur + 2.6);
    wob.start(t);
    wob.stop(t + dur + 2.6);
    // A sub you feel, sliding down.
    this.tone(48, dur + 1.5, 0.9, 'sine', 31, 0, dest);
    // Thuds from below, closer together as he comes; stones and mud cracking between them.
    let at = 0.6;
    for (let k = 0; at < dur; k++) {
      const w = 0.4 + 0.6 * (at / dur);
      this.tone(62, 0.9, 1.4 * w, 'sine', 30, at, dest);
      this.noise(0.6, 160, 0.7, 0.9 * w, 'lowpass', at, dest);
      if (k % 2) this.noise(0.12, 1100 + Math.random() * 600, 1.4, 0.35 * w, 'bandpass', at + 0.15 + Math.random() * 0.3, dest);
      at += Math.max(0.45, 1.5 - k * 0.18);
    }
    // A hollow groan from deep down, twice.
    const k = this.zkit;
    if (k?.bank.ready) {
      const style = VOICE_TYPES.major!.style;
      const mg = c.createGain();
      mg.gain.value = 0.9;
      const glp = c.createBiquadFilter();
      glp.type = 'lowpass';
      glp.frequency.value = 700; // under the earth
      mg.connect(glp).connect(dest);
      k.voice('drone', style, mg, 0.8, 2.4 * MAJOR_VOICE_GAIN, 0.8);
      k.voice('growl', style, mg, 0.72, 2.6 * MAJOR_VOICE_GAIN, dur * 0.6);
    }
  }

  /**
   * The Major, up out of the crater, screams (owner, 2026-12-18: "a large scream, a new type, scripted"). Not one of the
   * horde's voices: three of them stacked at once, way down (his hollow drone, a growl and a runner's torn scream
   * slowed to a bellow), a sub drop and a roar of breath, long reverb. It carries across the whole map.
   */
  majorScream(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const k = this.zkit;
    const dest = this.spatial(x, y, z, Math.min(0.5, dist / 140), 35, 0.4);
    const c = this.ctx!;
    const t = c.currentTime;
    const bus = c.createGain();
    bus.gain.value = 1;
    bus.connect(dest);
    const wet = c.createGain();
    wet.gain.value = 0.9;
    bus.connect(wet).connect(this.reverbs[this.reverbs.length - 1]!);
    if (k?.bank.ready) {
      const style = VOICE_TYPES.major!.style;
      k.voice('growl', style, bus, 0.78, 2.4 * MAJOR_VOICE_GAIN, 0);
      k.voice('drone', style, bus, 0.85, 2.0 * MAJOR_VOICE_GAIN, 0.05);
      k.tornScream('shriek', SHRIEKS[1]!, bus, 0.42, 1.3 * MAJOR_VOICE_GAIN, 0.12);
      k.tornScream('shriek', SHRIEKS[0]!, bus, 0.36, 0.9 * MAJOR_VOICE_GAIN, 0.2);
    }
    // His breath behind it, and the ground answering.
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, t);
    bp.frequency.exponentialRampToValueAtTime(220, t + 2.6);
    bp.Q.value = 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.7, t + 0.25);
    g.gain.setValueAtTime(0.7, t + 1.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
    src.connect(bp).connect(g).connect(bus);
    src.start(t);
    src.stop(t + 3.1);
    this.tone(70, 2.8, 1.3, 'sine', 28, 0, bus);
    this.tone(35, 3.2, 0.9, 'sine', 24, 0.05, bus);
    this.noise(1.6, 150, 0.6, 0.9, 'lowpass', 0.05, bus);
  }

  /**
   * The Major's machete through the air (his second phase): a falling whoosh of air, heavy and fast; `big` (the wide
   * slash) longer and deeper than a quick cut of the combo.
   */
  majorSlash(x: number, y: number, z: number, dist: number, big: boolean) {
    if (!this.ok) return;
    const c = this.ctx!;
    const dest = this.spatial(x, y, z, Math.min(0.7, dist / 60), 14, 0.7);
    const t = c.currentTime + (big ? 0.55 : 0.08); // (with the blow: the wind-up first)
    const dur = big ? 0.42 : 0.26;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(big ? 1800 : 2400, t);
    bp.frequency.exponentialRampToValueAtTime(big ? 260 : 420, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(big ? 1.1 : 0.8, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(dest);
    src.start(t, Math.random() * 1.5, dur + 0.05);
    this.tone(big ? 110 : 150, dur, big ? 0.5 : 0.3, 'sine', big ? 55 : 80, t - c.currentTime, dest);
  }

  /** The Major heaving himself out of the mud: a deep wet tearing and a thud. */
  majorClimb(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const dest = this.spatial(x, y, z, Math.min(0.6, dist / 100), 25, 0.5);
    this.tone(55, 1.4, 1.5, 'sine', 26, 0, dest);
    this.noise(1.2, 220, 0.7, 1.1, 'lowpass', 0, dest);
    this.noise(0.5, 700, 1.1, 0.5, 'bandpass', 0.1, dest);
    this.playTake(STEP_SOUNDS.mud.takes, 0.45, 3, dest);
    this.playTake(STEP_SOUNDS.mud.takes, 0.5, 2.5, dest);
  }

  /** A plank torn off a barricade: a splintering crack. */
  plankTear(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const dest = this.spatial(x, y, z, Math.min(1, dist / 50), 8, 1);
    this.noise(0.07, 2600, 1.6, 0.85, 'bandpass', 0, dest);
    this.noise(0.2, 900, 1.2, 0.6, 'bandpass', 0.02, dest);
    this.tone(120, 0.15, 0.35, 'triangle', 70, 0, dest);
    this.playTake(STEP_SOUNDS.wood.takes, 0.7, 1.5, dest);
  }

  /**
   * Wave cleared. Owner: "drastically different from the start", "a sense of accomplishment, peace" (the old falling
   * horn could pass for a plane); then "too upbeat", and the bright rising notes were off for the tone. Now: a deep,
   * distant bell tolling twice (one note, real bell partials: no tune to sound off) over a low open chord (roots and
   * fifths, no third: solemn, neither happy nor sad), under a long reverb. Relief, not a celebration.
   */
  private waveCleared() {
    const c = this.ctx!;
    const t = c.currentTime;
    const out = c.createGain();
    out.gain.value = WAVE_CLEARED_GAIN; // owner: as loud as the wave start
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600; // the bell's upper ring carries it (low tones alone read quiet)
    lp.connect(out).connect(this.master!);
    const wet = c.createGain();
    wet.gain.value = 1.3;
    out.connect(wet).connect(this.reverbs[this.reverbs.length - 1]!);
    // The open chord: D and A, low, breathing in slowly and fading long.
    const pad = c.createGain();
    pad.gain.setValueAtTime(0.0001, t);
    pad.gain.exponentialRampToValueAtTime(0.42, t + 2.4);
    pad.gain.setValueAtTime(0.42, t + 3.6);
    pad.gain.exponentialRampToValueAtTime(0.0001, t + 8.5);
    const padLp = c.createBiquadFilter();
    padLp.type = 'lowpass';
    padLp.frequency.value = 900;
    pad.connect(padLp).connect(lp);
    for (const [f, lvl] of [[73.4, 0.2], [110, 0.24], [146.8, 0.18], [220, 0.1]] as const) {
      for (const d of [-4, 4]) {
        const o = c.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        o.detune.value = d;
        const g = c.createGain();
        g.gain.value = lvl * 0.5;
        o.connect(g).connect(pad);
        o.start(t);
        o.stop(t + 8.6);
      }
    }
    // The bell: D3, struck twice, far off. Church-bell partials (hum, prime, minor third, fifth, octave), the low ones
    // ringing longest.
    for (const [at, vel] of [[0.5, 1], [2.9, 0.8]] as const) {
      const bt = t + at;
      for (const [mul, lvl, ring] of [[0.5, 0.28, 6], [1, 0.7, 4.5], [1.183, 0.32, 3], [1.5, 0.22, 2.4], [2, 0.2, 2], [2.66, 0.08, 1.2]] as const) {
        const o = c.createOscillator();
        o.frequency.value = 146.8 * mul;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, bt);
        g.gain.exponentialRampToValueAtTime(0.3 * lvl * vel, bt + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, bt + ring);
        o.connect(g).connect(lp);
        o.start(bt);
        o.stop(bt + ring + 0.05);
      }
      this.noise(0.05, 900, 1.2, 0.12 * vel, 'bandpass', at, lp); // the clapper
    }
  }

  /**
   * The finale's sirens (the telephone got through): hand-cranked air-raid sirens wailing over the whole front, two of
   * them a little out of step and far off (mostly the long reverb), rising, holding, falling, twice. Not positional.
   */
  sirens() {
    if (!this.ok) return;
    const c = this.ctx!;
    const t = c.currentTime;
    const cycle = 7.5, n = 2;
    const dur = cycle * n;
    for (const [lag, det, lvl] of [[0, 0, 0.34], [1.3, -38, 0.22]] as const) {
      const t0 = t + lag;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      // Swell on each rise, dip at the bottom of each fall.
      for (let k = 0; k < n; k++) {
        const a = t0 + k * cycle;
        g.gain.exponentialRampToValueAtTime(lvl, a + 2.6);
        g.gain.setValueAtTime(lvl, a + 4.4);
        g.gain.exponentialRampToValueAtTime(lvl * 0.12, a + cycle - 0.05);
      }
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.5);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      lp.connect(g);
      g.connect(this.master!);
      const wet = c.createGain();
      wet.gain.value = 1.1;
      g.connect(wet).connect(this.reverbs[this.reverbs.length - 1]!);
      // The rotor's note: the fundamental and the chopped overtone a fifth up, sliding together.
      for (const [mul, type, amp] of [[1, 'sawtooth', 0.5], [1.5, 'square', 0.18], [2, 'triangle', 0.3]] as const) {
        const o = c.createOscillator();
        o.type = type;
        o.detune.value = det;
        o.frequency.setValueAtTime(140 * mul, t0);
        for (let k = 0; k < n; k++) {
          const a = t0 + k * cycle;
          o.frequency.exponentialRampToValueAtTime(560 * mul, a + 3.0);
          o.frequency.setValueAtTime(560 * mul, a + 4.4);
          o.frequency.exponentialRampToValueAtTime(150 * mul, a + cycle);
        }
        const og = c.createGain();
        og.gain.value = amp;
        o.connect(og).connect(lp);
        o.start(t0);
        o.stop(t0 + dur + 0.6);
      }
    }
  }

  /** A stim going in (owner, 2026-12-17): the injector's click, a sharp hiss, and a heavy heartbeat or two after it. */
  stim(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const dest = this.boosted(this.spatial(x, y, z, Math.min(1, dist / 50), 6, 1), 1.4);
    this.noise(0.03, 3200, 2, 0.5, 'bandpass', 0, dest);
    this.noise(0.45, 5200, 0.8, 0.35, 'highpass', 0.03, dest);
    for (const at of [0.55, 0.8, 1.35, 1.6]) this.tone(52, 0.16, 0.55, 'sine', 38, at, dest);
  }

  /**
   * The field telephone getting through (owner, 2026-12-19: military, not a house phone): an army field set's call
   * buzzer, a harsh electromechanical rasp (a low reed vibrating ~22 times a second, coarse and nasal), in three short
   * urgent bursts, with the dull clank of the iron case under it. No bright twin bells.
   */
  phoneRing(x: number, y: number, z: number, dist: number) {
    if (!this.ok) return;
    const c = this.ctx!;
    const dest = this.boosted(this.spatial(x, y, z, Math.min(1, dist / 60), 8, 0.9), 1.6);
    const t = c.currentTime;
    // A hard-clipping curve: the buzzer's reed slapping its stop.
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const v = i / 127.5 - 1; curve[i] = Math.tanh(v * 4); }
    for (const [start, len] of [[0, 0.55], [0.75, 0.55], [1.5, 1.0]] as const) {
      const at = t + start;
      // The buzz: a sawtooth at the reed's pitch, chopped by the reed's own beat, clipped, then through the case's
      // nasal resonance.
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(168, at);
      o.frequency.linearRampToValueAtTime(162, at + len);
      const chop = c.createGain();
      chop.gain.value = 0.5;
      const lfo = c.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = 22;
      const lfoAmt = c.createGain();
      lfoAmt.gain.value = 0.5;
      lfo.connect(lfoAmt).connect(chop.gain);
      const clip = c.createWaveShaper();
      clip.curve = curve;
      const nasal = c.createBiquadFilter();
      nasal.type = 'bandpass';
      nasal.frequency.value = 1150;
      nasal.Q.value = 2.2;
      const body = c.createBiquadFilter();
      body.type = 'peaking';
      body.frequency.value = 420;
      body.gain.value = 6;
      const env = c.createGain();
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(0.22, at + 0.012);
      env.gain.setValueAtTime(0.22, at + len - 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, at + len);
      o.connect(chop).connect(clip).connect(nasal).connect(body).connect(env).connect(dest);
      o.start(at);
      lfo.start(at);
      o.stop(at + len + 0.02);
      lfo.stop(at + len + 0.02);
      // The iron case clanking as the buzzer starts: a short, dull, inharmonic knock.
      for (const [f, g0] of [[310, 0.12], [742, 0.06], [1213, 0.03]] as const) {
        const k = c.createOscillator();
        k.type = 'triangle';
        k.frequency.value = f;
        const kg = c.createGain();
        kg.gain.setValueAtTime(g0, at);
        kg.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
        k.connect(kg).connect(dest);
        k.start(at);
        k.stop(at + 0.14);
      }
    }
  }

  /**
   * The helicopter (the finale): the rotor's beat (air chopped about 19 times a second: a thudding band of noise), the
   * turbine's whine over it, and the low rumble of the downwash. Runs until stop(); move() puts it where it is.
   */
  /**
   * A generator running (owner, 2026-12-19): a low-revving petrol engine at (x, y, z), its slow chug (about 13 firings a
   * second), the alternator's hum under it and a loose-panel rattle. Fades in; runs until stop() (fades out). Heard
   * only close by (a few metres to a room's length).
   */
  generatorHum(x: number, y: number, z: number): { stop(): void } {
    const none = { stop() {} };
    if (!this.ok) return none;
    const c = this.ctx!;
    const t = c.currentTime;
    const p = c.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 2.5;
    p.rolloffFactor = 1.8;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.5, t + 1.5);
    out.connect(p).connect(this.master!);
    const wet = c.createGain();
    wet.gain.value = 0.25;
    out.connect(wet).connect(this.reverbs[0]!);
    // The engine: a low sawtooth chugged by its firing pulse, through a dull low-pass.
    const eng = c.createOscillator();
    eng.type = 'sawtooth';
    eng.frequency.value = 26;
    const chug = c.createGain();
    chug.gain.value = 0.45;
    const fire = c.createOscillator();
    fire.type = 'square';
    fire.frequency.value = 13;
    const fireAmt = c.createGain();
    fireAmt.gain.value = 0.4;
    fire.connect(fireAmt).connect(chug.gain);
    const low = c.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 170;
    low.Q.value = 0.8;
    eng.connect(chug).connect(low).connect(out);
    // The alternator's hum.
    const hum = c.createOscillator();
    hum.frequency.value = 50;
    const hg = c.createGain();
    hg.gain.value = 0.12;
    hum.connect(hg).connect(out);
    // The rattle: noise through a mid band, beaten by the same firing pulse.
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 340;
    band.Q.value = 1.4;
    const rat = c.createGain();
    rat.gain.value = 0.05;
    const ratAmt = c.createGain();
    ratAmt.gain.value = 0.05;
    fire.connect(ratAmt).connect(rat.gain);
    src.connect(band).connect(rat).connect(out);
    for (const o of [eng, fire, hum]) o.start(t);
    src.start(t);
    let stopped = false;
    return {
      stop: () => {
        if (stopped) return;
        stopped = true;
        const now = c.currentTime;
        out.gain.cancelScheduledValues(now);
        out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), now);
        out.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
        for (const o of [eng, fire, hum, src]) o.stop(now + 1.3);
      },
    };
  }

  helicopter(): { move(x: number, y: number, z: number): void; stop(): void } {
    const none = { move() {}, stop() {} };
    if (!this.ok) return none;
    const c = this.ctx!;
    const t = c.currentTime;
    const p = c.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 22;
    p.rolloffFactor = 0.9;
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(2.6, t + 4);
    out.connect(p).connect(this.master!);
    const wet = c.createGain();
    wet.gain.value = 0.35;
    out.connect(wet).connect(this.reverbs[this.reverbs.length - 1]!);
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    // The blades: noise through a low band, its loudness beaten by a pulse (sharp attacks: each blade slapping by).
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 260;
    band.Q.value = 0.9;
    const beat = c.createGain();
    beat.gain.value = 0.1;
    const lfo = c.createOscillator();
    lfo.type = 'sawtooth';
    lfo.frequency.value = 19;
    const shape = c.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const u = i / 255; curve[i] = Math.pow(1 - u, 3) * 1.2; } // (a sharp attack, quick decay)
    shape.curve = curve;
    lfo.connect(shape).connect(beat.gain);
    src.connect(band).connect(beat).connect(out);
    // The thump under each slap.
    const thump = c.createOscillator();
    thump.frequency.value = 58;
    const tg = c.createGain();
    tg.gain.value = 0;
    const shape2 = c.createWaveShaper();
    shape2.curve = curve;
    lfo.connect(shape2).connect(tg.gain);
    const tl = c.createGain();
    tl.gain.value = 0.5;
    thump.connect(tg).connect(tl).connect(out);
    // The turbine's whine and the downwash rumble.
    const whine = c.createOscillator();
    whine.type = 'triangle';
    whine.frequency.value = 1320;
    const wg = c.createGain();
    wg.gain.value = 0.018;
    whine.connect(wg).connect(out);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 140;
    const rg = c.createGain();
    rg.gain.value = 0.35;
    src.connect(lp).connect(rg).connect(out);
    src.start(t);
    for (const o of [lfo, thump, whine]) o.start(t);
    let stopped = false;
    return {
      move: (x, y, z) => {
        if (stopped) return;
        const now = c.currentTime;
        if (p.positionX) {
          p.positionX.setTargetAtTime(x, now, 0.05);
          p.positionY.setTargetAtTime(y, now, 0.05);
          p.positionZ.setTargetAtTime(z, now, 0.05);
        }
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        const now = c.currentTime;
        out.gain.cancelScheduledValues(now);
        out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), now);
        out.gain.exponentialRampToValueAtTime(0.0001, now + 2.5);
        for (const o of [src, lfo, thump, whine]) o.stop(now + 2.6);
      },
    };
  }

  /**
   * Wave start: a far-off, low horn swelling over the line, and a drum. `cleared`: the wave's over, the same horn
   * softer and falling. Not positional: it's the whole front.
   */
  waveHorn(cleared: boolean) {
    if (!this.ok) return;
    if (cleared) return this.waveCleared();
    const c = this.ctx!;
    const t = c.currentTime;
    const dur = cleared ? 5 : 6.5; // owner: louder and longer
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(160, t);
    lp.frequency.linearRampToValueAtTime(cleared ? 520 : 820, t + dur * 0.4);
    lp.frequency.linearRampToValueAtTime(200, t + dur);
    const g = c.createGain();
    const peak = cleared ? 0.45 : 0.4; // measured: ~0.7 on the master with the reverb, under a rifle shot (~0.8)
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.35);
    g.gain.setValueAtTime(peak, t + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lp.connect(g).connect(this.master!);
    const wet = c.createGain();
    wet.gain.value = 0.9;
    g.connect(wet).connect(this.reverbs[this.reverbs.length - 1]!); // far away: mostly the long reverb
    const base = cleared ? 49 : 55;
    for (const [mul, det] of [[1, 0], [1, 7], [1.5, -4], [0.5, 3]] as const) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(base * mul, t);
      if (cleared) o.frequency.linearRampToValueAtTime(base * mul * 0.84, t + dur);
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.1);
    }
    if (!cleared) {
      this.tone(60, 1.6, 0.5, 'sine', 30, 0, this.master!);
      this.noise(1.3, 110, 0.8, 0.4, 'lowpass', 0, this.master!);
      this.tone(58, 1.4, 0.35, 'sine', 30, 1.9, this.master!); // a second drum as the horn peaks
      this.noise(1.1, 110, 0.8, 0.28, 'lowpass', 1.9, this.master!);
    } else {
      this.tone(52, 1.8, 0.55, 'sine', 28, 0, this.master!);
    }
  }
}

const stepUrl = (n: string) => `/audio/steps/${n}.mp3`;
function stepNames(): Set<string> {
  const names = new Set<string>();
  for (const s of Object.values(STEP_SOUNDS)) for (const n of [...s.takes, ...(s.layer?.takes ?? [])]) names.add(n);
  return names;
}

/** Downloads the footstep recordings before the audio is unlocked (decoded on unlock). Never rejects. */
export function preloadSteps(): Promise<void> {
  return Promise.all([...stepNames()].map((n) => fetchBytes(stepUrl(n)))).then(() => {});
}
