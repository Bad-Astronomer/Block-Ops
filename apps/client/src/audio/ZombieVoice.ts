import { fetchBytes, takeBytes } from '../assets/Cache.ts';
/**
 * Zombie voices (owner 2026-12-15: disturbing and creepy, deep and dark, "like Bodycam", NOT cliché groans).
 *
 * The recordings (public/audio/zombies, CC0, see License.txt) are raw material only. Every voice goes through a dark
 * chain so it stops sounding like a person doing a zombie: pitched down, saturated like a cheap body-cam mic, the
 * brightness cut and a heavy chest boost, and now and then played backwards. On top of that, layers made right here:
 *  - creak: vocal fry from a torn throat (a slow, wobbling pulse through throat formants)
 *  - rattle: a wet gurgle (noise through a narrow throat resonance, chopped at a fluttering rate)
 *  - breath: ragged, stuttering inhales and wet exhales, for when one is right behind you
 *
 * Shared by the game (audio/Sfx.ts, positional) and the sound lab (/zsounds.html), so what's picked in the lab is what
 * plays in the match. Pure WebAudio: no three.js. Nodes are made per voice and let go when they end (voices are rare:
 * a few per second at most, capped by the caller).
 */

/**
 * Pools of takes. Round 2 (owner): less "feral creature", more zombie: the human recordings carry it, and the screams
 * (`shriek`) are human voices driven hard and sped up, not the monster pack (`screech`, kept for comparison in the lab).
 */
export const ZOMBIE_CLIPS = {
  moan: ['moan-g1', 'moan-g2', 'moan-g3', 'moan-g4', 'moan-g5', 'moan-g6', 'moan-g7', 'moan-g8', 'moan-g9', 'moan-g10', 'moan-g11', 'moan-g12', 'moan-d1', 'moan-d2', 'moan-d3', 'moan-z16', 'moan-z17', 'moan-z18', 'moan-z21', 'moan-y6', 'moan-y7', 'moan-n1', 'moan-n2'],
  /** The long, tonal undead moans: the Major's. */
  drone: ['moan-u1', 'moan-u2', 'moan-u3', 'moan-u4', 'moan-d2', 'moan-d3'],
  /**
   * A runner's scream (owner round 3: higher and longer): the long human wails, played high and driven hard, so each
   * scream lasts 1–3 s and the next one starts just before it ends.
   */
  // Owner, round 8: only moan-g12 ("whenever that shows up I like the end"), and round 9: more takes with that ending.
  // scream-g12-s1…s6 = another wail's first second cross-faded into g12's ending (from ~1.05 s, where it falls away);
  // -long / -low / -high / -longlow = g12 with its ending stretched or pitched (rubberband). Made by
  // scripts/make-g12-screams.sh. Each scream still differs: pitch, the throat snarl under it, the random cracking.
  /**
   * Now and then (owner, round 10: "they all sound a little same-y; some can still use non-g12 ones, rarely, with a
   * little g12 DNA mixed in"): a different wail, with a g12 take quietly under it. RARE_SCREAM of runner screams.
   */
  shriekRare: ['moan-g1', 'moan-g2', 'moan-g3', 'moan-g4', 'moan-g5', 'moan-g6', 'moan-g11', 'moan-d1'],
  shriek: ['scream-g12', 'scream-g12-s1', 'scream-g12-s2', 'scream-g12-s3', 'scream-g12-s4', 'scream-g12-s5', 'scream-g12-s6', 'scream-g12-long', 'scream-g12-low', 'scream-g12-high', 'scream-g12-longlow'],
  growl: ['growl-z1', 'growl-z2', 'growl-z4', 'growl-z7', 'growl-z8', 'growl-z9', 'growl-z10', 'growl-z12', 'growl-z14', 'growl-z15', 'growl-z19', 'growl-z20', 'growl-z22', 'growl-z23', 'growl-y1', 'growl-y2', 'growl-y3', 'growl-y4'],
  screech: ['screech-m1', 'screech-m3', 'screech-m5', 'screech-m9', 'screech-m10', 'screech-m11', 'screech-m12', 'screech-m13', 'screech-m14', 'screech-m17', 'screech-f1'],
  death: ['death-z3', 'death-z5', 'death-z6', 'death-z11', 'death-z13', 'death-z24'],
} as const;
export type ZPool = keyof typeof ZOMBIE_CLIPS;
/** A take that started this recently (ms) isn't picked again while another is free (no two alike in a horde). */
const RECENT_MS = 1500;
/**
 * Variation made at playback (owner, round 11: "tonnes and tonnes of samples while keeping it light"): no new files, but
 * every voice is its own: a random slice of its take (`slice`: start up to this share in, length this share of the
 * rest), a random mouth shape (a formant peak at [Hz] of ±gain dB), a random pitch contour (± cents), and now and then
 * (`splice` chance) a second take's slice cross-faded onto the end of the first.
 */
export const VARIATION = { slice: { startMax: 0.35, lenMin: 0.55 }, formant: [450, 2400], formantGain: 6, contour: 170, splice: 0.35 } as const;
/** Share of runner screams that are a different wail (with some g12 under it), and how loud that g12 is. */
const RARE_SCREAM = 0.25;
const G12_DNA = 0.35;

/** How a voice is treated. All of it is per-voice randomised a little by the caller (rate especially). */
export interface DarkStyle {
  /** Playback rate (pitch and length together): < 1 = deeper and slower. */
  rate: number;
  /** Saturation, 0 (clean) … 1 (torn speaker). */
  drive: number;
  /** Low-pass cutoff (Hz): how dark. */
  lp: number;
  /** Chest boost at ~150 Hz (dB). */
  chest: number;
  /** Throat rattle layer level (0 = none). */
  rattle: number;
  /** Vocal-fry creak layer level (0 = none). */
  creak: number;
  /** Chance a recording is played backwards. */
  reverse: number;
  /** Presence boost at ~2.4 kHz (dB): a scream that cuts through everything. */
  presence?: number;
  /** Wheezing breath under every voice (a Gasser behind its mask), level. */
  wheeze?: number;
  /** The runner's shriek layer on top (owner: like a Sculk Shrieker, but zombified): which variant, and its level. */
  shriek?: { v: ShriekVariant; level: number };
}

/**
 * The runner's scream (owner, round 5: "a zombie tearing out its vocal cords", NOT a ghost-hunter up-and-down siren).
 * No made tone, no vibrato, no pitch sweep: real human screams, played high, torn up. Two copies of the take a little
 * out of tune with each other (`chorus`: the cords grinding), a different snarl from lower in the throat under it
 * (`throat`), a random, irregular chopping (`chaos`: no steady flutter, so it cracks and breaks), hard saturation
 * (`drive`) and a tearing hiss (`hiss`).
 */
export interface ShriekVariant {
  name: string;
  /** Playback rate of the scream (higher = higher and shorter). */
  rate: number;
  chorus: number;
  throat: number;
  chaos: number;
  drive: number;
  hiss: number;
}
export const SHRIEKS: ShriekVariant[] = [
  { name: 'A: torn', rate: 1.55, chorus: 0.035, throat: 0.35, chaos: 0.5, drive: 0.75, hiss: 0.18 },
  { name: 'B: shredded', rate: 1.45, chorus: 0.06, throat: 0.5, chaos: 0.8, drive: 1, hiss: 0.28 },
  { name: 'C: high and raw', rate: 1.75, chorus: 0.025, throat: 0.2, chaos: 0.4, drive: 0.65, hiss: 0.14 },
];

/**
 * Styles to compare in the lab. Round 2 (owner): the dark ones were liked but went too far toward feral creatures;
 * `bodycam` is the base (a little dark, raw, mic grit, nearly no backwards takes or creak), and each kind gets its own
 * treatment in VOICE_TYPES so they're told apart by ear.
 */
export const DARK_STYLES: Record<string, DarkStyle> = {
  raw: { rate: 1, drive: 0, lp: 12000, chest: 0, rattle: 0, creak: 0, reverse: 0 },
  bodycam: { rate: 0.9, drive: 0.22, lp: 4200, chest: 3, rattle: 0.18, creak: 0.08, reverse: 0.03, presence: 1.5 },
  dark: { rate: 0.8, drive: 0.35, lp: 2600, chest: 5, rattle: 0.35, creak: 0.25, reverse: 0.15 },
  wretched: { rate: 0.7, drive: 0.6, lp: 1900, chest: 7, rattle: 0.6, creak: 0.45, reverse: 0.3 },
  hollow: { rate: 0.62, drive: 0.25, lp: 1400, chest: 8, rattle: 0.2, creak: 0.6, reverse: 0.45 },
};

/** Decoded recordings, plus a reversed copy of each. */
export class ZombieBank {
  private bufs = new Map<string, AudioBuffer>();
  /** Reversed copies, made on first use only (few voices play backwards: half the decoded memory). */
  private revs = new Map<string, AudioBuffer>();
  /** When each take last started (ms): a horde never starts on the same take twice at once. */
  private usedAt = new Map<string, number>();
  private loading: Promise<void> | null = null;
  /** The take the last pick() chose (the lab shows it). */
  lastName = '';

  constructor(readonly ctx: AudioContext, private base = '/audio/zombies/') {}

  load(): Promise<void> {
    this.loading ??= Promise.all(
      [...new Set(Object.values(ZOMBIE_CLIPS).flat())].map((n) =>
        takeBytes(`${this.base}${n}.mp3`)
          .then((b) => (b ? this.ctx.decodeAudioData(b) : Promise.reject(new Error(n))))
          .then((buf) => {
            this.bufs.set(n, buf);
          })
          .catch(() => {}), // a missing take is just skipped
      ),
    ).then(() => {});
    return this.loading;
  }

  get ready() {
    return this.bufs.size > 0;
  }

  /** Takes to use for the next picks, in order (the lab's replay of one exact scream). */
  forced: string[] = [];

  /**
   * A take from a pool, or null if none are loaded yet. Round 11 (owner: hordes repeat the same audio): never one that
   * started in the last RECENT_MS if any other is free; otherwise the one used longest ago.
   */
  pick(pool: ZPool, reversed: boolean): AudioBuffer | null {
    const takes = ZOMBIE_CLIPS[pool];
    const f = this.forced.shift();
    let name = f && this.bufs.has(f) ? f : '';
    if (!name) {
      const now = performance.now();
      let best = '', bestAt = Infinity, free = 0;
      const start = Math.floor(Math.random() * takes.length);
      for (let k = 0; k < takes.length; k++) {
        const n = takes[(start + k) % takes.length]!;
        if (!this.bufs.has(n)) continue;
        const at = this.usedAt.get(n) ?? -Infinity;
        if (now - at > RECENT_MS) {
          // A free one: take it with a chance, so the order isn't fixed.
          free++;
          if (Math.random() * free < 1) { best = n; bestAt = -Infinity; }
        } else if (!free && at < bestAt) { best = n; bestAt = at; }
      }
      name = best;
    }
    if (!name) return null;
    this.usedAt.set(name, performance.now());
    this.lastName = name;
    return reversed ? this.reversedOf(name) : this.bufs.get(name)!;
  }

  private reversedOf(name: string): AudioBuffer | null {
    let rev = this.revs.get(name);
    const buf = this.bufs.get(name);
    if (!rev && buf) {
      rev = this.ctx.createBuffer(1, buf.length, buf.sampleRate);
      const src = buf.getChannelData(0), dst = rev.getChannelData(0);
      for (let i = 0, n = buf.length; i < n; i++) dst[i] = src[n - 1 - i]!;
      this.revs.set(name, rev);
    }
    return rev ?? null;
  }
}

/** Shared bits a voice needs: the context, white noise, and the saturation curves (made once). */
/**
 * Pre-mixed voices (owner, 2026-12-19: a pile of zombies made the audio stutter even on a fast PC). Every live voice
 * is the whole dark chain (saturation, four filters, rattle and creak layers), built and run per voice on the audio
 * thread. Instead, PREMIX_TAKES takes per kind and sound are rendered through that same chain ahead of time (an
 * OfflineAudioContext, off the audio thread, in the background once the recordings are in), and a voice in the game
 * is one buffer played at its own pitch. The live chain stays as the fallback until a sound's takes are ready, and for
 * the Major (rare, and he should never repeat).
 */
const PREMIX_TAKES = 6;
/** Sample rate of the pre-mixed takes: the voices are dark (cut at 1–5 kHz, the screams' hiss at ~4), so 24 kHz holds
 *  all of it at half the memory (~20 MB for the lot). */
const PREMIX_RATE = 24000;
/** Longest a take can run (s): a slice plus a splice, or a scream with its throat snarl. Trailing silence is cut. */
const PREMIX_LEN = 7;
/** Renders at once while the takes are being made. */
const PREMIX_PARALLEL = 2;
/** The key a breath is filed under (it has no style or pool). */
const BREATH = 'breath';
interface Premix { bufs: AudioBuffer[]; last: number }

export class ZombieVoiceKit {
  readonly noise: AudioBuffer;
  private curves = new Map<number, Float32Array<ArrayBuffer>>();

  constructor(readonly ctx: BaseAudioContext, readonly bank: ZombieBank) {
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  /** Pre-mixed takes per style, per pool (or BREATH under null). */
  private premix = new Map<DarkStyle | null, Map<string, Premix>>();
  /** Sounds waiting for takes, in the order they were asked for. */
  private wanted: { style: DarkStyle | null; key: string; busy: number }[] = [];
  private renders = 0;

  /**
   * Start pre-mixing every kind's sounds (all but the Major's), in passes so each gets a take or two quickly. Call once
   * the bank is loaded. Sounds not listed here are added the first time they're asked for.
   */
  premixAll() {
    for (const [kind, t] of Object.entries(VOICE_TYPES)) {
      if (kind === 'major') continue;
      for (const p of new Set<ZPool>([t.idle, t.near, 'growl', 'death', ...(kind === 'lunger' ? ['shriek' as const] : [])])) this.want(t.style, p);
    }
    this.want(null, BREATH);
  }

  private slot(style: DarkStyle | null, key: string): Premix {
    let m = this.premix.get(style);
    if (!m) this.premix.set(style, (m = new Map()));
    let e = m.get(key);
    if (!e) m.set(key, (e = { bufs: [], last: -1 }));
    return e;
  }

  private want(style: DarkStyle | null, key: string) {
    if (this.wanted.some((w) => w.style === style && w.key === key)) return;
    this.wanted.push({ style, key, busy: 0 });
    this.pump();
  }

  /** Keep up to PREMIX_PARALLEL renders going: the sound with the fewest takes next, until each has PREMIX_TAKES. */
  private pump() {
    while (this.renders < PREMIX_PARALLEL) {
      let w: (typeof this.wanted)[number] | null = null, n = PREMIX_TAKES;
      for (const x of this.wanted) {
        const have = this.slot(x.style, x.key).bufs.length + x.busy;
        if (have < n) { n = have; w = x; }
      }
      if (!w) return;
      const job = w;
      job.busy++;
      this.renders++;
      this.renderTake(job.style, job.key)
        .then((buf) => { if (buf) this.slot(job.style, job.key).bufs.push(buf); })
        .catch(() => {})
        .finally(() => {
          job.busy--;
          this.renders--;
          // One that can't be made (nothing loaded for it) is dropped, or it would be tried forever.
          if (!this.slot(job.style, job.key).bufs.length && !job.busy) this.wanted.splice(this.wanted.indexOf(job), 1);
          else this.pump();
        });
    }
  }

  /** One take of a sound, rendered through the live chain at rate 1 and level 1, trailing silence cut. */
  private async renderTake(style: DarkStyle | null, key: string): Promise<AudioBuffer | null> {
    const oc = new OfflineAudioContext(1, PREMIX_RATE * PREMIX_LEN, PREMIX_RATE);
    const kit = new ZombieVoiceKit(oc, this.bank);
    kit.curves = this.curves;
    const dur = style ? kit.voice(key as ZPool, style, oc.destination, 1, 1) : kit.breath(oc.destination, 1);
    if (dur <= 0) return null;
    const out = (await oc.startRendering()).getChannelData(0);
    let end = out.length;
    while (end > 0 && Math.abs(out[end - 1]!) < 1e-4) end--;
    if (end < PREMIX_RATE * 0.1) return null;
    end = Math.min(out.length, end + 64);
    const buf = this.bank.ctx.createBuffer(1, end, PREMIX_RATE);
    buf.copyToChannel(out.subarray(0, end), 0);
    return buf;
  }

  /** Play one pre-made take (never the one before it) into `dest`. Returns its length (s), 0 if none is ready. */
  private playPremix(style: DarkStyle | null, key: string, dest: AudioNode, rate: number, gain: number, delay: number): number {
    const e = this.premix.get(style)?.get(key);
    if (!e?.bufs.length) {
      if (style !== VOICE_TYPES.major?.style) this.want(style, key);
      return 0;
    }
    const n = e.bufs.length;
    let i = Math.floor(Math.random() * n);
    if (n > 1 && i === e.last) i = (i + 1 + Math.floor(Math.random() * (n - 1))) % n;
    e.last = i;
    const c = this.ctx, t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = e.bufs[i]!;
    src.playbackRate.value = rate;
    src.detune.value = (Math.random() - 0.5) * 80; // a little more apart than the takes already are
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(g).connect(dest);
    src.start(t);
    return e.bufs[i]!.duration / rate;
  }

  /** A voice: a pre-mixed take if there is one, else the live chain (voice()). */
  say(pool: ZPool, style: DarkStyle, dest: AudioNode, rate = 1, gain = 1, delay = 0): number {
    return this.playPremix(style, pool, dest, rate, gain, delay) || this.voice(pool, style, dest, rate, gain, delay);
  }

  /** Breathing: a pre-mixed take if there is one, else made live (breath()). */
  breathe(dest: AudioNode, gain: number): number {
    return this.playPremix(null, BREATH, dest, 1, gain, 0) || this.breath(dest, gain);
  }

  /** tanh saturation, k from drive (rounded so the curve is reused). */
  curve(drive: number): Float32Array<ArrayBuffer> {
    const key = Math.round(drive * 20);
    let c = this.curves.get(key);
    if (!c) {
      const k = 1 + key * 1.4;
      c = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) {
        const x = (i / 1023) * 2 - 1;
        c[i] = Math.tanh(k * x) / Math.tanh(k);
      }
      this.curves.set(key, c);
    }
    return c;
  }

  /**
   * One voice from a pool through the dark chain, into `dest`. `rate`/`gain` multiply the style's. Returns its length
   * in seconds (0 if nothing was loaded yet).
   */
  voice(pool: ZPool, style: DarkStyle, dest: AudioNode, rate = 1, gain = 1, delay = 0): number {
    if (style.shriek) return this.tornScream(pool, style.shriek.v, dest, rate, gain * style.shriek.level, delay);
    const c = this.ctx;
    const reversed = pool !== 'death' && Math.random() < style.reverse;
    const buf = this.bank.pick(pool, reversed);
    if (!buf) return 0;
    const t = c.currentTime + delay;
    const r = style.rate * rate;
    // The chain every slice goes through: saturation, chest, the mouth (a random formant), presence, darkness, level.
    const head = c.createGain();
    let node: AudioNode = head;
    if (style.drive > 0.01) {
      const pre = c.createGain();
      pre.gain.value = 1 + style.drive * 2;
      const ws = c.createWaveShaper();
      ws.curve = this.curve(style.drive);
      ws.oversample = 'none';
      node.connect(pre).connect(ws);
      node = ws;
    }
    const chest = c.createBiquadFilter();
    chest.type = 'peaking';
    chest.frequency.value = 150;
    chest.Q.value = 0.9;
    chest.gain.value = style.chest;
    node.connect(chest);
    node = chest;
    const mouth = c.createBiquadFilter();
    mouth.type = 'peaking';
    mouth.frequency.value = VARIATION.formant[0] * Math.pow(VARIATION.formant[1] / VARIATION.formant[0], Math.random());
    mouth.Q.value = 1.2 + Math.random() * 1.5;
    mouth.gain.value = (Math.random() * 2 - 0.8) * VARIATION.formantGain;
    node.connect(mouth);
    node = mouth;
    if (style.presence) {
      const pr = c.createBiquadFilter();
      pr.type = 'peaking';
      pr.frequency.value = 2400;
      pr.Q.value = 0.8;
      pr.gain.value = style.presence;
      node.connect(pr);
      node = pr;
    }
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = style.lp;
    lp.Q.value = 0.5;
    const g = c.createGain();
    g.gain.value = gain * (1 - style.drive * 0.35); // saturation adds level: keep it even
    node.connect(lp).connect(g).connect(dest);
    // The first slice: anywhere in the first third of the take, most of the rest of it (short takes play whole).
    let dur = this.slice(buf, head, t, r, pool === 'death' ? 0 : VARIATION.slice.startMax);
    // Now and then a second take carries on from it (cross-faded): two takes, one voice.
    if (pool !== 'death' && Math.random() < VARIATION.splice) {
      const b2 = this.bank.pick(pool, false);
      if (b2 && b2 !== buf) {
        const at = dur * (0.55 + Math.random() * 0.2);
        dur = at + this.slice(b2, head, t + at, r * (0.94 + Math.random() * 0.12), 0.5, true);
      }
    }
    if (style.rattle > 0.01) this.rattle(dest, Math.min(dur, 2.4), gain * style.rattle, delay);
    if (style.creak > 0.01) this.creak(dest, Math.min(dur * 0.9, 2.6), gain * style.creak, delay + Math.random() * 0.15);
    if (style.wheeze) dur = Math.max(dur, dur * 0.6 + this.breath(dest, gain * style.wheeze, delay + dur * 0.6));
    return dur;
  }

  /**
   * Play a random slice of `buf` into `dest` from time `t` at rate `r`: start up to `startMax` of the way in, run most of
   * the rest, with short fades so cuts don't click and a random pitch contour. `from` = it's the back half of a splice
   * (starts from the middle of its take and fades in over 0.12 s). Returns its length (s, at that rate).
   */
  private slice(buf: AudioBuffer, dest: AudioNode, t: number, r: number, startMax: number, from = false): number {
    const c = this.ctx;
    const len = buf.duration;
    const off = len > 0.9 ? Math.random() * startMax * len : 0;
    const rest = len - off;
    const play = len > 0.9 ? rest * (VARIATION.slice.lenMin + Math.random() * (1 - VARIATION.slice.lenMin)) : rest;
    const dur = play / r;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = r;
    // Pitch contour: start, middle and end each off by up to ±contour cents (rising, falling, wavering…).
    const k = VARIATION.contour;
    src.detune.setValueAtTime((Math.random() - 0.5) * k, t);
    src.detune.linearRampToValueAtTime((Math.random() - 0.5) * k, t + dur * 0.5);
    src.detune.linearRampToValueAtTime((Math.random() - 0.6) * k * 1.4, t + dur);
    const env = c.createGain();
    const fin = from ? 0.12 : off > 0 ? 0.03 : 0.004;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + fin);
    env.gain.setValueAtTime(1, t + Math.max(fin, dur - 0.12));
    env.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(env).connect(dest);
    src.start(t, off, play + 0.02);
    return dur;
  }

  /**
   * A crowd grain (owner: a horde shouldn't be a few full moans on repeat): a short random fragment (0.25–0.7 s) of any
   * moan or growl, at a random pitch, dark and quiet, with fades. Many of these scattered over where the horde is make
   * a murmur that never repeats. Cheap: one source, one filter, one gain.
   */
  grain(dest: AudioNode, gain: number, rate = 1, delay = 0): number {
    const c = this.ctx;
    const buf = this.bank.pick(Math.random() < 0.65 ? 'moan' : 'growl', false);
    if (!buf) return 0;
    const t = c.currentTime + delay;
    const r = (0.78 + Math.random() * 0.3) * rate;
    const play = Math.min(buf.duration * 0.8, 0.25 + Math.random() * 0.45);
    const off = Math.random() * Math.max(0, buf.duration - play);
    const dur = play / r;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = r;
    src.detune.value = (Math.random() - 0.5) * 200;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400 + Math.random() * 1600;
    const env = c.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(gain, t + dur * 0.35);
    env.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(lp).connect(env).connect(dest);
    src.start(t, off, play + 0.02);
    return dur;
  }

  /** A runner's scream, torn (see ShriekVariant). Returns its length (s). */
  tornScream(pool: ZPool, sv: ShriekVariant, dest: AudioNode, rate = 1, gain = 1, delay = 0): number {
    const c = this.ctx;
    // A runner scream is usually a g12 take; now and then another wail with some g12 under it (see shriekRare).
    const rare = pool === 'shriek' && (this.bank.forced.length ? this.bank.forced[0]!.startsWith('moan-') : Math.random() < RARE_SCREAM);
    const buf = this.bank.pick(rare ? 'shriekRare' : pool, false);
    if (!buf) return 0;
    const info = { variant: sv.name, scream: this.bank.lastName, throat: '', dna: '' };
    const t = c.currentTime + delay;
    const r = sv.rate * rate;
    const dur = buf.duration / r;
    // Everything into: saturation → presence → random chopping → out.
    const pre = c.createGain();
    pre.gain.value = 1.4 + sv.drive * 2.2;
    const ws = c.createWaveShaper();
    ws.curve = this.curve(sv.drive);
    const pres = c.createBiquadFilter();
    pres.type = 'peaking';
    pres.frequency.value = 2600;
    pres.Q.value = 0.7;
    pres.gain.value = 6;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 220;
    const chop = c.createGain();
    chop.gain.value = 1 - sv.chaos * 0.45;
    const out = c.createGain();
    out.gain.value = gain * 0.7;
    pre.connect(ws).connect(pres).connect(hp).connect(chop).connect(out).connect(dest);
    // Random, irregular chopping: low-passed noise wobbling the level (no steady flutter: it cracks and breaks).
    const mod = c.createBufferSource();
    mod.buffer = this.noise;
    mod.loop = true;
    const mlp = c.createBiquadFilter();
    mlp.type = 'lowpass';
    mlp.frequency.value = 55;
    const mg = c.createGain();
    mg.gain.value = sv.chaos * 4.5;
    mod.connect(mlp).connect(mg).connect(chop.gain);
    // The scream, twice, a little out of tune and a hair apart: the cords grinding against each other.
    const srcs: AudioScheduledSourceNode[] = [mod];
    // Its start varies (round 11), its ending (the part the owner loves) doesn't: skip up to a fifth of the take's
    // opening, bend the pitch a little differently, and give it its own mouth shape.
    const skip = this.bank.forced.length ? 0 : Math.random() * 0.2 * buf.duration;
    const bend = (Math.random() - 0.5) * 120;
    const mouth = c.createBiquadFilter();
    mouth.type = 'peaking';
    mouth.frequency.value = 900 * Math.pow(3, Math.random());
    mouth.Q.value = 1.5;
    mouth.gain.value = (Math.random() * 2 - 0.8) * 5;
    mouth.connect(pre);
    for (const [mul, off, lvl] of [[1, 0, 0.8], [1 + sv.chorus, 0.013, 0.65]] as const) {
      const s1 = c.createBufferSource();
      s1.buffer = buf;
      s1.playbackRate.value = r * mul;
      s1.detune.setValueAtTime(bend, t);
      s1.detune.linearRampToValueAtTime(bend * 0.3, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0, t + off);
      g.gain.linearRampToValueAtTime(lvl, t + off + (skip ? 0.04 : 0.004));
      s1.connect(g).connect(mouth);
      s1.start(t + off, skip);
      srcs.push(s1);
    }
    // Sometimes another wail's opening leads into it (a runtime version of the pre-made splices).
    if (!this.bank.forced.length && Math.random() < 0.35) {
      const head = this.bank.pick('shriekRare', false);
      if (head) {
        const hs = c.createBufferSource();
        hs.buffer = head;
        hs.playbackRate.value = r;
        const hg = c.createGain();
        const hl = Math.min(head.duration / r, 0.35 + Math.random() * 0.35);
        hg.gain.setValueAtTime(0.7, t);
        hg.gain.linearRampToValueAtTime(0, t + hl);
        hs.connect(hg).connect(mouth);
        hs.start(t);
        hs.stop(t + hl + 0.02);
        srcs.push(hs);
      }
    }
    // From lower in the throat: a different snarl, slower, dark, under it.
    // The g12 DNA in a rare one: a g12 take quietly under it, a beat behind, so its dying fall bleeds through.
    if (rare) {
      const dna = this.bank.pick('shriek', false);
      info.dna = this.bank.lastName;
      if (dna) {
        const s4 = c.createBufferSource();
        s4.buffer = dna;
        s4.playbackRate.value = r;
        const g = c.createGain();
        g.gain.value = G12_DNA;
        s4.connect(g).connect(pre);
        s4.start(t + 0.08);
        srcs.push(s4);
      }
    }
    const low = this.bank.pick('growl', false);
    info.throat = this.bank.lastName;
    if (low && sv.throat > 0) {
      const s2 = c.createBufferSource();
      s2.buffer = low;
      s2.playbackRate.value = 0.8 * rate;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      const g = c.createGain();
      g.gain.value = sv.throat;
      s2.connect(lp).connect(g).connect(pre);
      s2.start(t);
      srcs.push(s2);
    }
    // The tear: harsh hiss riding the scream.
    const h = c.createBufferSource();
    h.buffer = this.noise;
    h.loop = true;
    const hf = c.createBiquadFilter();
    hf.type = 'bandpass';
    hf.frequency.value = 3800;
    hf.Q.value = 0.9;
    const he = c.createGain();
    he.gain.setValueAtTime(0.0001, t);
    he.gain.exponentialRampToValueAtTime(sv.hiss, t + 0.06);
    he.gain.setValueAtTime(sv.hiss, t + dur * 0.6);
    he.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    h.connect(hf).connect(he).connect(pre);
    srcs.push(h);
    mod.start(t);
    h.start(t);
    mod.stop(t + dur + 0.1);
    h.stop(t + dur + 0.1);
    this.lastScream = info;
    return dur;
  }

  /** What the last runner scream was made of (the lab shows it so the owner can point at one). */
  lastScream: { variant: string; scream: string; throat: string; dna: string } | null = null;

  /** Wet gurgle: noise through a narrow throat resonance, chopped at a fluttering 9–16 Hz, swelling and dying. */
  rattle(dest: AudioNode, dur: number, gain: number, delay = 0) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(380 + Math.random() * 260, t);
    bp.frequency.linearRampToValueAtTime(260 + Math.random() * 200, t + dur);
    bp.Q.value = 7;
    const chop = c.createGain();
    chop.gain.value = 0;
    const lfo = c.createOscillator();
    lfo.type = 'square';
    lfo.frequency.setValueAtTime(9 + Math.random() * 7, t);
    lfo.frequency.linearRampToValueAtTime(6 + Math.random() * 6, t + dur);
    const depth = c.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(chop.gain);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain * 1.6, t + dur * 0.3);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(chop).connect(env).connect(dest);
    src.start(t, Math.random(), dur + 0.1);
    lfo.start(t);
    lfo.stop(t + dur + 0.1);
  }

  /** Vocal fry from a wrecked throat: a slow, wobbling pulse (30–55 Hz) through two throat formants. */
  creak(dest: AudioNode, dur: number, gain: number, delay = 0) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    const f0 = 30 + Math.random() * 25;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * (0.7 + Math.random() * 0.25), t + dur);
    // Irregular pulses: wobble the pitch fast and a little (jitter).
    const jit = c.createOscillator();
    jit.type = 'triangle';
    jit.frequency.value = 5 + Math.random() * 6;
    const jg = c.createGain();
    jg.gain.value = f0 * 0.18;
    jit.connect(jg).connect(o.frequency);
    const f1 = c.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.value = 420 + Math.random() * 160;
    f1.Q.value = 4;
    const f2 = c.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.value = 1000 + Math.random() * 300;
    f2.Q.value = 6;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain * 2.2, t + Math.min(0.25, dur * 0.3));
    env.gain.setValueAtTime(gain * 2.2, t + dur * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const mix = c.createGain();
    mix.gain.value = 1;
    o.connect(f1).connect(mix);
    o.connect(f2).connect(mix);
    mix.connect(env).connect(dest);
    o.start(t);
    jit.start(t);
    o.stop(t + dur + 0.05);
    jit.stop(t + dur + 0.05);
  }

  /**
   * Ragged breathing, close up: a stuttering inhale (2–4 catches) and a wet, shaking exhale. Returns its length (s).
   */
  breath(dest: AudioNode, gain: number, delay = 0): number {
    const c = this.ctx;
    const t0 = c.currentTime + delay;
    const inhale = 0.7 + Math.random() * 0.5, gap = 0.08 + Math.random() * 0.15, exhale = 0.9 + Math.random() * 0.6;
    // Inhale: higher, airy, catching.
    const a = c.createBufferSource();
    a.buffer = this.noise;
    const abp = c.createBiquadFilter();
    abp.type = 'bandpass';
    abp.frequency.setValueAtTime(900, t0);
    abp.frequency.linearRampToValueAtTime(1500, t0 + inhale);
    abp.Q.value = 1.4;
    const ag = c.createGain();
    ag.gain.setValueAtTime(0.0001, t0);
    const catches = 2 + Math.floor(Math.random() * 3);
    for (let k = 0; k < catches; k++) {
      const s = t0 + (inhale * k) / catches, e = t0 + (inhale * (k + 0.8)) / catches;
      ag.gain.exponentialRampToValueAtTime(gain * (0.5 + (0.5 * k) / catches), s + 0.04);
      ag.gain.exponentialRampToValueAtTime(gain * 0.08, e);
    }
    ag.gain.exponentialRampToValueAtTime(0.0001, t0 + inhale + 0.02);
    a.connect(abp).connect(ag).connect(dest);
    a.start(t0, Math.random(), inhale + 0.1);
    // Exhale: lower, wet, shaking (a rattle under it).
    const t1 = t0 + inhale + gap;
    const b = c.createBufferSource();
    b.buffer = this.noise;
    const bbp = c.createBiquadFilter();
    bbp.type = 'bandpass';
    bbp.frequency.setValueAtTime(700, t1);
    bbp.frequency.linearRampToValueAtTime(420, t1 + exhale);
    bbp.Q.value = 1.1;
    const shake = c.createGain();
    shake.gain.value = 0.6;
    const lfo = c.createOscillator();
    lfo.frequency.value = 7 + Math.random() * 5;
    const lg = c.createGain();
    lg.gain.value = 0.4;
    lfo.connect(lg).connect(shake.gain);
    const bg = c.createGain();
    bg.gain.setValueAtTime(0.0001, t1);
    bg.gain.exponentialRampToValueAtTime(gain * 1.1, t1 + 0.12);
    bg.gain.exponentialRampToValueAtTime(0.0001, t1 + exhale);
    b.connect(bbp).connect(shake).connect(bg).connect(dest);
    b.start(t1, Math.random(), exhale + 0.1);
    lfo.start(t1);
    lfo.stop(t1 + exhale + 0.1);
    this.rattle(dest, exhale * 0.8, gain * 0.35, delay + inhale + gap);
    return inhale + gap + exhale;
  }
}

/**
 * How each kind sounds (owner, round 2: the kinds must sound clearly different; runners scream as they come so people
 * look round in a panic). Each has its own treatment (`style`), pitch range (× the style's rate), level, what it says
 * when it's just shambling about (`idle`) and when it's on you (`near`), and how often it makes a sound (s).
 * Sprinters also scream over and over while they run at you (ZombiesClient: `RUN_SCREAM`).
 */
export interface VoiceType {
  style: DarkStyle;
  rate: [number, number];
  gain: number;
  idle: ZPool;
  near: ZPool;
  every: [number, number];
}
const BODYCAM = DARK_STYLES.bodycam!;
export const VOICE_TYPES: Record<string, VoiceType> = {
  // The ordinary dead: human moans, a little dark.
  shambler: { style: BODYCAM, rate: [0.95, 1.08], gain: 1, idle: 'moan', near: 'growl', every: [5, 11] },
  // Runners: raw, bright, driven screams. They stand out over everything.
  // Runners (owner, rounds 4–5): a scream like nothing else on the map, a zombie tearing its vocal cords out: the torn
  // scream (SHRIEKS, A by default until the owner picks in the lab).
  sprinter: { style: { rate: 1, drive: 0, lp: 12000, chest: 0, rattle: 0, creak: 0, reverse: 0, shriek: { v: SHRIEKS[0]!, level: 1 } }, rate: [0.9, 1.12], gain: 1.16 /* owner 2026-12-19: 20% down from 1.45 */, idle: 'shriek', near: 'shriek', every: [2.5, 4.5] },
  // Lungers: tense snarls, sharper than a Shambler; a scream as they leap.
  lunger: { style: { rate: 1.05, drive: 0.35, lp: 5200, chest: 1, rattle: 0.1, creak: 0, reverse: 0, presence: 3.5 }, rate: [0.95, 1.05], gain: 1, idle: 'growl', near: 'growl', every: [4, 8] },
  // Crawlers: low and wet, mostly gurgle, close to the ground.
  crawler: { style: { rate: 0.95, drive: 0.15, lp: 2200, chest: 2, rattle: 0.85, creak: 0.1, reverse: 0, presence: 0 }, rate: [1, 1.12], gain: 0.75, idle: 'moan', near: 'growl', every: [5, 10] },
  // Gassers: muffled behind a mask, wheezing.
  gasser: { style: { rate: 0.9, drive: 0.1, lp: 1100, chest: 4, rattle: 0.3, creak: 0, reverse: 0, presence: 0, wheeze: 0.45 }, rate: [0.9, 1], gain: 1, idle: 'moan', near: 'growl', every: [4, 8] },
  // Sappers: quick, clipped snarls.
  sapper: { style: { rate: 1.08, drive: 0.3, lp: 3800, chest: 2, rattle: 0.2, creak: 0.05, reverse: 0, presence: 2.5 }, rate: [0.95, 1.08], gain: 0.9, idle: 'growl', near: 'growl', every: [5, 10] },
  // Brutes: the dark one. Huge, deep, saturated.
  brute: { style: { rate: 0.72, drive: 0.5, lp: 2400, chest: 8, rattle: 0.3, creak: 0.2, reverse: 0, presence: 0 }, rate: [0.95, 1.05], gain: 1.15, idle: 'growl', near: 'growl', every: [5, 9] },
  // The Major: hollow, slow, tonal: not quite a voice any more. (2.5: the horde was cut 40% on 2026-12-18 and he
  // wasn't, so this makes up for it.)
  major: { style: { rate: 0.58, drive: 0.3, lp: 1600, chest: 9, rattle: 0.2, creak: 0.5, reverse: 0.2, presence: 0 }, rate: [0.95, 1.05], gain: 2.5, idle: 'drone', near: 'growl', every: [6, 10] },
};
export const rollRate = (t: VoiceType) => t.rate[0] + Math.random() * (t.rate[1] - t.rate[0]);

/** Downloads the horde's recordings ahead of a Zombies game (decoded when the game starts). Never rejects. */
export function preloadZombieVoices(base = '/audio/zombies/'): Promise<void> {
  return Promise.all([...new Set(Object.values(ZOMBIE_CLIPS).flat())].map((n) => fetchBytes(`${base}${n}.mp3`))).then(() => {});
}
