/**
 * Main-menu music: original 8-bit pieces, synthesised live with NES-style voices (no audio files):
 *   pulse (50 % / 25 %)  lead, arpeggios, gritty bass
 *   triangle             bass / drone / toms
 *   noise                kick, snare, hats, wind
 * A look-ahead scheduler (25 ms timer, 0.25 s ahead) keeps the timing tight. Everything goes through a low-pass and
 * an echo, so nothing is shrill (owner's ears: docs/design/ACOUSTICS.md).
 *
 * Two themes share one melody (the owner loved it):
 *   'dawn'   the first theme: warm, nostalgic, D major maj7/9 chords, 88 BPM. Kept, not used (owner, 2026-12-13:
 *            "I like it, save it, but it's not for a game that's turning into a dark zombie shooter").
 *   'dread'  the menu theme now: the same melody turned to D minor over darker chords (with the ♭II and a
 *            dominant that never resolves), 76 BPM, a driving distorted bass, a low drone, broken heavy drums, a
 *            doubled lead an octave down, dark wind underneath. Still distinctly 8-bit.
 */

export type ThemeId = 'dawn' | 'dread' | 'victory' | 'defeat' | 'boss' | 'boss2';
/** Which theme the menu plays. */
export const MENU_THEME: ThemeId = 'dread';

const BAR = 16;

/** Chord per bar: arpeggio tones (MIDI) + bass root (MIDI). `dominant`: keep the leading tone (C♯) in the melody. */
interface Chord { arp: number[]; root: number; dominant?: boolean }
/** Lead phrases over 4 bars: [step 0–63, MIDI note, length in steps]. */
type Phrase = [number, number, number][];
interface Section { prog: Chord[]; lead: Phrase | null; drums: 'soft' | 'full' }
/** `style`: which voices / drums (warm = 'dawn', dark = 'dread'). `intro`: played once, then `sections` loop. */
/** `hard`: the boss theme's second-phase take (faster, the melody up an octave, driving 8th-note kicks, more hats). */
interface Theme { bpm: number; style: 'warm' | 'dark' | 'boss'; hard?: boolean; intro?: Section[]; sections: Section[] }

// ───────────────────────────── The melody (shared) ─────────────────────────────
// Written for 'dawn' in D major; 'dread' turns it minor (toMinor) and plays it an octave down, doubled.
const LEAD_1: Phrase = [[0, 74, 6], [6, 76, 2], [8, 78, 8], [16, 81, 4], [20, 78, 4], [24, 76, 8], [32, 74, 6], [38, 71, 2], [40, 74, 4], [44, 78, 4], [48, 76, 12], [60, 74, 4]];
const LEAD_2: Phrase = [[0, 71, 4], [4, 74, 4], [8, 79, 8], [16, 78, 6], [22, 76, 2], [24, 73, 8], [32, 74, 4], [36, 78, 4], [40, 81, 8], [48, 79, 6], [54, 76, 2], [56, 74, 8]];
const LEAD_3: Phrase = [[0, 78, 4], [4, 81, 4], [8, 85, 8], [16, 83, 6], [22, 81, 2], [24, 78, 8], [32, 79, 6], [38, 78, 2], [40, 74, 8], [48, 76, 8], [56, 78, 4], [60, 76, 4]];
const LEAD_4: Phrase = [[0, 79, 8], [8, 78, 4], [12, 76, 4], [16, 73, 8], [24, 76, 8], [32, 74, 12], [44, 71, 4], [48, 73, 8], [56, 69, 8]];

// ───────────────────────────── 'dawn' (saved) ─────────────────────────────
const D: Record<string, Chord> = {
  Dmaj9: { arp: [62, 66, 69, 73, 76], root: 38 },
  Bm9: { arp: [59, 62, 66, 69, 73], root: 47 },
  Gmaj7: { arp: [55, 59, 62, 66, 69], root: 43 },
  A6sus: { arp: [57, 62, 64, 66, 69], root: 45 },
  Em9: { arp: [52, 55, 59, 62, 66], root: 40 },
  Fsm7: { arp: [54, 57, 61, 64, 69], root: 42 },
  A7sus: { arp: [57, 62, 64, 67, 69], root: 45 },
};
const DAWN_A = [D.Dmaj9!, D.Bm9!, D.Gmaj7!, D.A6sus!];
const DAWN_B = [D.Em9!, D.Fsm7!, D.Gmaj7!, D.A7sus!];

// ───────────────────────────── 'dread' ─────────────────────────────
const M: Record<string, Chord> = {
  Dm9: { arp: [62, 65, 69, 72, 76], root: 38 },
  Bbmaj7: { arp: [58, 62, 65, 69, 72], root: 46 },
  Gm9: { arp: [55, 58, 62, 65, 69], root: 43 },
  A7b9: { arp: [57, 61, 64, 67, 70], root: 45, dominant: true },
  Ebmaj7: { arp: [51, 55, 58, 62, 65], root: 39 }, // the ♭II: the darkest colour in the piece
};
const DREAD_A = [M.Dm9!, M.Bbmaj7!, M.Gm9!, M.A7b9!];
const DREAD_B = [M.Ebmaj7!, M.Gm9!, M.Bbmaj7!, M.A7b9!];

/** A phrase already written for its key (no conversion). */
const toMinorNone = (p: Phrase): Phrase => p;

/** D major → D minor: F♯→F, B→B♭, C♯→C (but C♯ stays over the dominant, for the pull back home). */
function toMinor(p: Phrase, prog: Chord[]): Phrase {
  return p.map(([at, m, len]) => {
    const pc = ((m % 12) + 12) % 12;
    const dom = prog[Math.floor(at / BAR)]?.dominant;
    const shift = pc === 6 || pc === 11 || (pc === 1 && !dom) ? -1 : 0;
    return [at, m + shift - 12, len];
  });
}

// ───────────────────────────── Results screen: victory / defeat ─────────────────────────────
// Victory: a fanfare on the ♭VI → ♭VII → I lift (B♭ → C → D) built from the melody's first notes, then the warm
// 'dawn' theme returns (quietly) until the next match. Defeat: a slow falling phrase down to D minor, then the dark
// bed of 'dread' (drone, arpeggio, heartbeat) with no melody.
const V: Record<string, Chord> = {
  Bb: { arp: [58, 62, 65, 70, 74], root: 46 },
  C: { arp: [60, 64, 67, 72, 76], root: 48 },
  D: { arp: [62, 66, 69, 74, 78], root: 38 },
};
const FANFARE: Phrase = [
  [0, 70, 2], [2, 74, 2], [4, 77, 4], [8, 74, 4], [12, 77, 4], // B♭: up the chord
  [16, 72, 2], [18, 76, 2], [20, 79, 4], [24, 76, 4], [28, 79, 4], // C: the same, a step higher
  [32, 74, 4], [36, 76, 4], [40, 78, 4], [44, 81, 4], // D: the melody's opening, D E F♯ A
  [48, 86, 12], [60, 81, 4], // home, held high
];
const FALL: Phrase = [
  [0, 77, 6], [6, 76, 2], [8, 74, 8], // B♭maj7: F E D
  [16, 70, 8], [24, 72, 4], [28, 70, 4], // Gm9: B♭ C B♭
  [32, 69, 8], [40, 73, 4], [44, 70, 4], // A7♭9: A C♯ B♭ (it hurts)
  [48, 62, 16], // Dm: down to D, low, held
];

// ───────────────────────────── 'boss': the Major ─────────────────────────────
// The finale's fight (owner, 2026-12-18: "a cool dark boss theme, the same 8-bit tone, epic chords"). D minor like the
// rest, 132 BPM. It opens while the crater shakes (4 bars: drone, heartbeat, a tom roll building), then the riff: the
// i ♭VI ♭III ♭VII climb (Dm B♭ F C) with power-chord stabs on the off-beats, a galloping gritty bass in 16ths, a held
// chord pad under it like a choir, and a heroic minor melody high on top; then the dark answer through the ♭II
// (Gm E♭ B♭ A7♭9, the dominant that hangs) and a break with no melody where only the stabs and drums drive.
const B: Record<string, Chord> = {
  Dm: { arp: [62, 65, 69, 74, 77], root: 38 },
  Bb: { arp: [58, 62, 65, 70, 74], root: 46 },
  F: { arp: [60, 65, 69, 72, 77], root: 41 },
  C: { arp: [60, 64, 67, 72, 76], root: 48 },
  Gm: { arp: [55, 58, 62, 67, 70], root: 43 },
  Eb: { arp: [58, 63, 67, 70, 75], root: 39 },
  A7b9: { arp: [57, 61, 64, 67, 70], root: 45, dominant: true },
};
const BOSS_A = [B.Dm!, B.Bb!, B.F!, B.C!];
const BOSS_B = [B.Gm!, B.Eb!, B.Bb!, B.A7b9!];
const BOSS_C = [B.Dm!, B.Bb!, B.Gm!, B.A7b9!];
/** The call: up the D minor chord, a leap to B♭, falling back through F to C. */
const BOSS_CALL: Phrase = [
  [0, 74, 4], [4, 77, 4], [8, 81, 6], [14, 79, 2],
  [16, 77, 4], [20, 74, 4], [24, 82, 8],
  [32, 81, 6], [38, 79, 2], [40, 77, 4], [44, 72, 4],
  [48, 76, 8], [56, 79, 4], [60, 76, 4],
];
/** The answer: down through the dark chords, up again, and left hanging on A. */
const BOSS_ANSWER: Phrase = [
  [0, 79, 6], [6, 77, 2], [8, 74, 8],
  [16, 75, 6], [22, 74, 2], [24, 70, 8],
  [32, 74, 4], [36, 77, 4], [40, 82, 8],
  [48, 81, 12], [60, 73, 4],
];

const THEMES: Record<ThemeId, Theme> = {
  // The Major's second phase (owner, 2026-12-18): the same piece, harder: faster, higher, the kick driving 8ths.
  boss2: {
    bpm: 150,
    style: 'boss',
    hard: true,
    intro: [{ prog: [B.Dm!, B.Dm!, B.Bb!, B.A7b9!], lead: null, drums: 'soft' }],
    sections: [
      { prog: BOSS_A, lead: BOSS_CALL, drums: 'full' },
      { prog: BOSS_B, lead: BOSS_ANSWER, drums: 'full' },
      { prog: BOSS_C, lead: null, drums: 'full' },
      { prog: BOSS_A, lead: BOSS_CALL, drums: 'full' },
    ],
  },
  boss: {
    bpm: 132,
    style: 'boss',
    intro: [{ prog: [B.Dm!, B.Dm!, B.Bb!, B.A7b9!], lead: null, drums: 'soft' }],
    sections: [
      { prog: BOSS_A, lead: BOSS_CALL, drums: 'full' },
      { prog: BOSS_B, lead: BOSS_ANSWER, drums: 'full' },
      { prog: BOSS_A, lead: BOSS_CALL, drums: 'full' },
      { prog: BOSS_C, lead: null, drums: 'full' }, // the break: stabs and drums
    ],
  },
  victory: {
    bpm: 112,
    style: 'warm',
    intro: [{ prog: [V.Bb!, V.C!, V.D!, V.D!], lead: FANFARE, drums: 'full' }],
    sections: [
      { prog: DAWN_A, lead: LEAD_1, drums: 'soft' },
      { prog: DAWN_B, lead: LEAD_2, drums: 'soft' },
    ],
  },
  defeat: {
    bpm: 64,
    style: 'dark',
    intro: [{ prog: [M.Bbmaj7!, M.Gm9!, M.A7b9!, M.Dm9!], lead: toMinorNone(FALL), drums: 'soft' }],
    sections: [{ prog: DREAD_A, lead: null, drums: 'soft' }],
  },
  dawn: {
    bpm: 88,
    style: 'warm',
    sections: [
      { prog: DAWN_A, lead: null, drums: 'soft' },
      { prog: DAWN_A, lead: LEAD_1, drums: 'soft' },
      { prog: DAWN_B, lead: LEAD_2, drums: 'full' },
      { prog: DAWN_A, lead: LEAD_3, drums: 'full' },
      { prog: DAWN_B, lead: LEAD_4, drums: 'full' },
    ],
  },
  dread: {
    bpm: 76,
    style: 'dark',
    sections: [
      { prog: DREAD_A, lead: null, drums: 'soft' }, // drone, heartbeat, arpeggio
      { prog: DREAD_A, lead: toMinor(LEAD_1, DREAD_A), drums: 'soft' },
      { prog: DREAD_B, lead: toMinor(LEAD_2, DREAD_B), drums: 'full' },
      { prog: DREAD_A, lead: toMinor(LEAD_3, DREAD_A), drums: 'full' },
      { prog: DREAD_B, lead: toMinor(LEAD_4, DREAD_B), drums: 'full' },
    ],
  },
};

/** Arpeggio order within a bar (indexes into the chord's 5 tones): up and back down, twice. */
const ARP = [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1];

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class MenuMusic {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private bus: GainNode | null = null;
  /** Gritty bass goes through a soft-clipper first. */
  private grit: AudioNode | null = null;
  private pulse50: PeriodicWave | null = null;
  private pulse25: PeriodicWave | null = null;
  private noise: AudioBuffer | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private nextTime = 0;
  private step = 0;
  private playing = false;
  private volume = 0.5;
  private readonly theme: Theme;
  private readonly stepDur: number;
  private readonly songSteps: number;
  /** Steps of the play-once opening (0 if none); the loop goes back to here, not to 0. */
  private readonly introSteps: number;

  /** `audio()` returns the game's AudioContext + where music should go (null until audio is unlocked). */
  constructor(private readonly audio: () => { ctx: AudioContext; dest: AudioNode } | null, theme: ThemeId = MENU_THEME) {
    this.theme = THEMES[theme];
    this.stepDur = 60 / this.theme.bpm / 4;
    this.introSteps = (this.theme.intro?.length ?? 0) * 4 * BAR;
    this.songSteps = this.introSteps + this.theme.sections.length * 4 * BAR;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.out && this.playing) this.out.gain.setTargetAtTime(v * 0.9, this.ctx!.currentTime, 0.1);
  }

  private get allSections(): Section[] {
    return this.theme.intro ? [...this.theme.intro, ...this.theme.sections] : this.theme.sections;
  }

  /** Back to the start (the play-once opening plays again): for the results screen, each time it comes up. `skipIntro`: straight into the loop. */
  restart(skipIntro = false) {
    this.step = skipIntro ? this.introSteps : 0;
    if (this.ctx) this.nextTime = this.ctx.currentTime + 0.1;
  }

  /** Fade in / out (menu shown / match started). Safe to call often. `fadeOut`: how long the fade out takes (s). */
  setPlaying(on: boolean, fadeOut = 1, fadeIn = 0.6) {
    if (on === this.playing) return;
    if (on && !this.init()) return; // audio not unlocked yet: try again later
    this.playing = on;
    const c = this.ctx!;
    this.out!.gain.cancelScheduledValues(c.currentTime);
    this.out!.gain.setTargetAtTime(on ? this.volume * 0.9 : 0, c.currentTime, on ? fadeIn : 0.35 * fadeOut);
    if (on && this.timer === undefined) {
      this.nextTime = c.currentTime + 0.1;
      this.timer = setInterval(() => this.schedule(), 25);
    }
    if (!on) {
      // Let the fade finish, then stop scheduling (it resumes from the same place next time)
      setTimeout(() => {
        if (!this.playing && this.timer !== undefined) {
          clearInterval(this.timer);
          this.timer = undefined;
        }
      }, 1600 * fadeOut);
    }
  }

  private init(): boolean {
    if (this.ctx) return true;
    const a = this.audio();
    if (!a) return false;
    const c = (this.ctx = a.ctx);
    const dark = this.theme.style !== 'warm';
    // Output: everything → low-pass (no harsh highs) → gain; plus an echo that darkens as it repeats
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.out.connect(a.dest);
    const tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = dark ? 4200 : 5200;
    tone.Q.value = 0.5;
    tone.connect(this.out);
    const echo = c.createDelay(1);
    echo.delayTime.value = this.stepDur * 3;
    const fb = c.createGain();
    fb.gain.value = dark ? 0.38 : 0.32;
    const dim = c.createBiquadFilter();
    dim.type = 'lowpass';
    dim.frequency.value = dark ? 1600 : 2400;
    echo.connect(dim).connect(fb).connect(echo);
    const wet = c.createGain();
    wet.gain.value = 0.35;
    dim.connect(wet).connect(tone);
    this.bus = c.createGain();
    this.bus.connect(tone);
    this.bus.connect(echo);
    // Gritty bass: soft-clip, then keep it low (crunch without fizz)
    const clip = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 3.2) / Math.tanh(3.2);
    }
    clip.curve = curve;
    clip.oversample = '2x';
    const bassLp = c.createBiquadFilter();
    bassLp.type = 'lowpass';
    bassLp.frequency.value = 900;
    clip.connect(bassLp).connect(this.bus);
    this.grit = clip;
    // NES-ish pulse waves (Fourier series of a pulse of duty d)
    const pulse = (d: number) => {
      const n = 32;
      const real = new Float32Array(n), imag = new Float32Array(n);
      for (let k = 1; k < n; k++) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * d);
      return c.createPeriodicWave(real, imag);
    };
    this.pulse50 = pulse(0.5);
    this.pulse25 = pulse(0.25);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // 'dread': a dark wind under everything, slowly swelling (a looped low-passed noise with a slow LFO)
    if (dark) {
      const src = c.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      src.playbackRate.value = 0.6;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      const g = c.createGain();
      g.gain.value = 0.05;
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.07;
      const depth = c.createGain();
      depth.gain.value = 0.035;
      lfo.connect(depth).connect(g.gain);
      src.connect(lp).connect(g).connect(this.bus);
      src.start();
      lfo.start();
    }
    return true;
  }

  private schedule() {
    const c = this.ctx!;
    while (this.nextTime < c.currentTime + 0.25) {
      if (this.theme.style === 'boss') this.bossStep(this.step, this.nextTime);
      else if (this.theme.style === 'dark') this.dreadStep(this.step, this.nextTime);
      else this.dawnStep(this.step, this.nextTime);
      this.nextTime += this.stepDur;
      this.step = this.step + 1 >= this.songSteps ? this.introSteps : this.step + 1;
    }
  }

  private at(step: number) {
    const all = this.allSections;
    const sec = all[Math.floor(step / (4 * BAR))]!;
    const inSec = step % (4 * BAR);
    const bar = Math.floor(inSec / BAR);
    return { sec, inSec, bar, s: inSec % BAR, chord: sec.prog[bar]! };
  }

  /** The saved warm theme, exactly as first written. */
  private dawnStep(step: number, t: number) {
    const { sec, inSec, s, chord } = this.at(step);
    const T = this.stepDur;
    this.note(this.pulse25!, midiHz(chord.arp[ARP[s]!]! + 12), t, T * 0.9, 0.045);
    const bassAt: Record<number, number> = { 0: 0, 6: 7, 8: 0, 12: 12 };
    if (s in bassAt) this.note('triangle', midiHz(chord.root + bassAt[s]!), t, T * (s === 0 ? 5.5 : 3.5), 0.2);
    if (sec.lead) for (const [at, m, len] of sec.lead) if (at === inSec) this.note(this.pulse50!, midiHz(m), t, T * len * 0.95, 0.085, true);
    if (s === 0 || s === 10) this.kick(t, 0.32);
    if (sec.drums === 'full' && (s === 4 || s === 12)) this.hit(t, 1700, 0.12, 0.05);
    if (s % 4 === 2) this.hit(t, 7000, 0.03, sec.drums === 'full' ? 0.025 : 0.015, 'highpass');
  }

  /** The dark theme. */
  private dreadStep(step: number, t: number) {
    const { sec, inSec, bar, s, chord } = this.at(step);
    const T = this.stepDur;
    const full = sec.drums === 'full';
    // Drone: the root held under the whole bar
    if (s === 0) this.note('triangle', midiHz(chord.root), t, T * 15.5, 0.13);
    // Arpeggio: 8ths in the chord's own register (lower, darker than 'dawn')
    if (s % 2 === 0) this.note(this.pulse25!, midiHz(chord.arp[ARP[s]!]!), t, T * 1.7, 0.04);
    // Gritty bass: driving 8ths on the root, the octave kicked up on the off-beats (from the second section)
    if (inSec >= 0 && (step >= 4 * BAR || s % 8 === 0) && s % 2 === 0) {
      const oct = s === 6 || s === 14 ? 12 : 0;
      this.note(this.pulse25!, midiHz(chord.root + 12 + oct), t, T * 1.6, 0.11, false, this.grit!);
    }
    // Lead: the melody in minor an octave down, doubled an octave up, quietly, for an eerie edge
    if (sec.lead)
      for (const [at, m, len] of sec.lead)
        if (at === inSec) {
          this.note(this.pulse50!, midiHz(m), t, T * len * 0.95, 0.09, true);
          this.note(this.pulse25!, midiHz(m + 12), t, T * len * 0.95, 0.03, true);
        }
    // Drums: a heartbeat in the intro; then a broken, heavy pattern
    if (!full) {
      if (s === 0 || s === 3) this.kick(t, s === 0 ? 0.36 : 0.22);
    } else {
      if (s === 0 || s === 3 || s === 8 || s === 11) this.kick(t, s === 0 || s === 8 ? 0.4 : 0.28);
      if (s === 4 || s === 12) this.snare(t);
      if (s % 2 === 1) this.hit(t, 6500, 0.025, 0.012, 'highpass');
      // Tom fill down into each new section
      if (bar === 3 && s >= 12) this.tom(t, [190, 160, 135, 110][s - 12]!);
    }
  }

  /** The Major's theme. */
  private bossStep(step: number, t: number) {
    const { sec, inSec, bar, s, chord } = this.at(step);
    const T = this.stepDur;
    const intro = step < this.introSteps;
    // Drone: the root, low, held under each bar.
    if (s === 0) this.note('triangle', midiHz(chord.root), t, T * 15.5, 0.14);
    if (intro) {
      // The crater shaking: a heartbeat speeding up, the chord rising out of the dark, a roll into the riff.
      if (s === 0 || s === 3 || (bar >= 2 && (s === 8 || s === 11))) this.kick(t, s === 0 || s === 8 ? 0.4 : 0.26);
      if (s === 0) for (const k of [1, 2, 3]) this.note(this.pulse25!, midiHz(chord.arp[k]!), t, T * 15, 0.02 + bar * 0.006);
      if (bar === 3 && s >= 8) this.tom(t, [220, 200, 180, 165, 150, 135, 120, 105][s - 8]!);
      if (bar === 3 && s === 15) this.hit(t + T * 0.9, 5200, 0.9, 0.06, 'highpass'); // the crash into it
      return;
    }
    // Gritty bass: a gallop in 16ths on the root, the octave jumping on the off-beats.
    const oct = s % 4 === 2 ? 12 : 0;
    this.note(this.pulse25!, midiHz(chord.root + 12 + oct), t, T * 0.8, s % 4 === 0 ? 0.12 : 0.085, false, this.grit!);
    // Power-chord stabs on the beat and the off-beats (root, fifth, octave): the epic weight.
    if (s === 0 || s === 6 || s === 10 || s === 12) {
      const r = chord.root + 24;
      for (const [iv, g] of [[0, 0.05], [7, 0.04], [12, 0.035]] as const) this.note(this.pulse50!, midiHz(r + iv), t, T * (s === 0 ? 3.5 : 1.6), g);
    }
    // The pad: the chord held through the bar, quiet, like a choir behind it.
    if (s === 0) for (const k of [1, 2, 3, 4]) this.note(this.pulse25!, midiHz(chord.arp[k]!), t, T * 15.5, 0.018);
    // A fast arpeggio high up, only under the break (no melody to carry it).
    if (!sec.lead) this.note(this.pulse25!, midiHz(chord.arp[ARP[s]!]! + 12), t, T * 0.8, 0.03);
    // Lead: high and proud, doubled an octave down for weight (the second phase: up an octave, doubled at pitch).
    const hard = !!this.theme.hard;
    if (sec.lead)
      for (const [at, m, len] of sec.lead)
        if (at === inSec) {
          this.note(this.pulse50!, midiHz(m + (hard ? 12 : 0)), t, T * len * 0.95, hard ? 0.06 : 0.085, true);
          this.note(this.pulse25!, midiHz(hard ? m : m - 12), t, T * len * 0.95, hard ? 0.06 : 0.04, true);
        }
    // Drums: a driving kick, snare on 2 and 4, 16th hats, a crash at each section (harder: the kick on every 8th).
    if (hard ? s % 2 === 0 || s === 3 || s === 11 : s === 0 || s === 3 || s === 6 || s === 8 || s === 10 || s === 11) this.kick(t, s === 0 || s === 8 ? 0.42 : 0.3);
    if (hard && s % 4 === 2) this.hit(t, 9000, 0.03, 0.02, 'highpass');
    if (s === 4 || s === 12) this.snare(t);
    this.hit(t, 7000, 0.02, s % 2 ? 0.008 : 0.014, 'highpass');
    if (inSec === 0) this.hit(t, 5200, 0.9, 0.05, 'highpass');
    // A snare fill into each new section.
    if (bar === 3 && s >= 13) this.snare(t);
  }

  private note(wave: PeriodicWave | OscillatorType, hz: number, t: number, dur: number, gain: number, vibrato = false, dest?: AudioNode) {
    const c = this.ctx!;
    const o = c.createOscillator();
    if (typeof wave === 'string') o.type = wave as OscillatorType;
    else o.setPeriodicWave(wave);
    o.frequency.setValueAtTime(hz, t);
    if (vibrato && dur > 0.3) {
      // Delayed vibrato on held lead notes (a classic chiptune touch)
      const lfo = c.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = c.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(hz * 0.006, t + Math.min(0.35, dur * 0.6));
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.1);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.setTargetAtTime(gain * 0.7, t + 0.02, 0.15);
    g.gain.setTargetAtTime(0, t + dur, 0.03);
    o.connect(g).connect(dest ?? this.bus!);
    o.start(t);
    o.stop(t + dur + 0.2);
  }

  private kick(t: number, gain: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g).connect(this.bus!);
    o.start(t);
    o.stop(t + 0.25);
  }

  /** Heavy 8-bit snare: a noise crack over a short falling body. */
  private snare(t: number) {
    this.hit(t, 1200, 0.16, 0.09);
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(110, t + 0.08);
    const g = c.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(this.bus!);
    o.start(t);
    o.stop(t + 0.15);
  }

  private tom(t: number, hz: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(hz, t);
    o.frequency.exponentialRampToValueAtTime(hz * 0.6, t + 0.16);
    const g = c.createGain();
    g.gain.setValueAtTime(0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(this.bus!);
    o.start(t);
    o.stop(t + 0.22);
  }

  private hit(t: number, freq: number, dur: number, gain: number, type: BiquadFilterType = 'bandpass') {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.bus!);
    src.start(t, Math.random() * 1.5, dur + 0.02);
  }
}
