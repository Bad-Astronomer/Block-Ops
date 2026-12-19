/**
 * Zombie Sound Lab (dev tool, /zsounds.html): audition the zombie voices (audio/ZombieVoice.ts) in each style, at a
 * distance, by type and in small scenes, so the owner can pick what plays in the game. "Copy settings" puts the
 * current style on the clipboard.
 */
import { Sfx } from '../audio/Sfx.ts';
import { DARK_STYLES, SHRIEKS, VOICE_TYPES, ZOMBIE_CLIPS, ZombieBank, ZombieVoiceKit, rollRate, type DarkStyle, type VoiceType, type ZPool } from '../audio/ZombieVoice.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const style: DarkStyle = { ...DARK_STYLES.bodycam! };
/** 'per type' = what the game does: every kind its own treatment (VOICE_TYPES). Any other style = that one for all. */
let styleName = 'per type';
const PER_TYPE = 'per type';
/** The game panel always plays each kind's own (game) treatment; the experiments' style only drives "One sound". */
const styleFor = (t: VoiceType) => t.style;

let ctx: AudioContext;
let screamN = 0;
let kit: ZombieVoiceKit;
let master: GainNode;
let reverb: ConvolverNode;

function impulse(c: AudioContext, secs: number): AudioBuffer {
  const len = Math.floor(c.sampleRate * secs);
  const b = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  return b;
}

async function start() {
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = 0.9;
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -4;
  limit.ratio.value = 12;
  master.connect(limit).connect(ctx.destination);
  reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx, 2.2);
  reverb.connect(master);
  const bank = new ZombieBank(ctx);
  kit = new ZombieVoiceKit(ctx, bank);
  $('start').textContent = 'Loading sounds…';
  await bank.load();
  // Number and list every runner scream as it plays, with what it's made of (so one can be pointed at and replayed).
  const torn = kit.tornScream.bind(kit);
  kit.tornScream = (...a: Parameters<typeof torn>) => {
    const d = torn(...a);
    const info = kit.lastScream;
    if (info) {
      const n = ++screamN;
      const b = document.createElement('button');
      b.textContent = `#${n}  ${info.variant}  ·  scream ${info.scream}  ·  throat ${info.throat}${info.dna ? `  ·  g12 under it: ${info.dna}` : ''}`;
      const sv = SHRIEKS.find((x) => x.name === info.variant)!;
      b.onclick = () => {
        kit.bank.forced = info.dna ? [info.scream, info.dna, info.throat] : [info.scream, info.throat];
        torn(a[0], sv, placed(), 1, VOICE_TYPES.sprinter!.gain);
        kit.bank.forced = [];
      };
      $('now').prepend(b);
      while ($('now').children.length > 8) $('now').lastElementChild!.remove();
    }
    return d;
  };
  $('gate').remove();
}
const sfx = new Sfx();
$('start').addEventListener('click', () => {
  sfx.unlock();
  void start();
});

/** Where a sound is: a node chain for a distance (falloff, air, room) and a pan. Built per sound. */
function placed(dist = Number(($('dist') as HTMLInputElement).value), pan = Number(($('pan') as HTMLInputElement).value)): AudioNode {
  const room = Number(($('room') as HTMLInputElement).value);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 12000 - 10500 * Math.min(1, dist / 45);
  const g = ctx.createGain();
  g.gain.value = 1 / (1 + Math.max(0, dist - 2) / 5);
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  lp.connect(g).connect(p).connect(master);
  const send = ctx.createGain();
  send.gain.value = room * Math.min(1, 0.25 + dist / 30);
  g.connect(send).connect(reverb);
  return lp;
}

const log = (s: string) => {
  const el = $('log');
  el.textContent = (s + '\n' + el.textContent).split('\n').slice(0, 6).join('\n');
};

// ---- style picker + knobs ----
type NumKey = 'rate' | 'drive' | 'lp' | 'chest' | 'rattle' | 'creak' | 'reverse';
const KNOBS: [NumKey, string, number, number, number][] = [
  ['rate', 'Pitch / speed', 0.45, 1.2, 0.01],
  ['drive', 'Grit (mic saturation)', 0, 1, 0.05],
  ['lp', 'Brightness (Hz)', 600, 12000, 100],
  ['chest', 'Chest (dB)', 0, 12, 0.5],
  ['rattle', 'Throat rattle', 0, 1.2, 0.05],
  ['creak', 'Torn-throat creak', 0, 1.2, 0.05],
  ['reverse', 'Backwards chance', 0, 1, 0.05],
];
function knobs() {
  const box = $('knobs');
  box.innerHTML = '';
  for (const [k, name, min, max, step] of KNOBS) {
    const l = document.createElement('label');
    l.innerHTML = `${name}<input type="range" min="${min}" max="${max}" step="${step}" value="${style[k]}"><output>${style[k]}</output>`;
    const i = l.querySelector('input')!, o = l.querySelector('output')!;
    i.addEventListener('input', () => {
      style[k] = Number(i.value);
      o.textContent = i.value;
      styleName = 'custom'; // the knobs apply one style to every kind
      styleButtons();
      showJson();
    });
    box.append(l);
  }
}
function styleButtons() {
  const box = $('styles');
  box.innerHTML = '';
  for (const name of [PER_TYPE, ...Object.keys(DARK_STYLES), 'custom']) {
    if (name === 'custom' && styleName !== 'custom') continue;
    const b = document.createElement('button');
    b.textContent = name === PER_TYPE ? 'default' : name;
    b.className = name === styleName ? 'on' : '';
    b.onclick = () => {
      if (name === 'custom') return;
      Object.assign(style, DARK_STYLES[name === PER_TYPE ? 'bodycam' : name]);
      styleName = name;
      styleButtons();
      knobs();
      showJson();
    };
    box.append(b);
  }
}
function showJson() {
  $('json').textContent = styleName === PER_TYPE ? 'style: default (bodycam)' : `style: ${styleName}\n${JSON.stringify(style)}`;
}
$('copy').addEventListener('click', () => void navigator.clipboard.writeText($('json').textContent ?? ''));
for (const id of ['dist', 'pan', 'room']) {
  const i = $(id) as HTMLInputElement;
  i.addEventListener('input', () => ($(id + 'O').textContent = i.value));
}

// ---- buttons ----
function button(boxId: string, text: string, fn: () => void) {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = () => ctx && fn();
  $(boxId).append(b);
  return b;
}
const POOL_NAMES: [ZPool, string][] = [['moan', 'Moan'], ['growl', 'Growl'], ['shriek', 'Runner scream'], ['drone', 'Major drone'], ['death', 'Death'], ['screech', 'Monster screech (old, feral)']];
for (const [pool, name] of POOL_NAMES) button('one', name, () => kit.voice(pool, style, placed()));
button('one', 'Breathing (close)', () => kit.breath(placed(Math.min(2, Number(($('dist') as HTMLInputElement).value))), 0.5));
button('one', 'Rattle only', () => kit.rattle(placed(), 1.8, 0.6));
button('one', 'Creak only', () => kit.creak(placed(), 2, 0.6));

for (const [kind, t] of Object.entries(VOICE_TYPES)) {
  const name = kind[0]!.toUpperCase() + kind.slice(1);
  if (t.idle === t.near) button('types', name, () => kit.voice(t.idle, styleFor(t), placed(), rollRate(t), t.gain));
  else {
    button('types', `${name}`, () => kit.voice(t.idle, styleFor(t), placed(), rollRate(t), t.gain));
    button('types', `${name}, on you`, () => kit.voice(t.near, styleFor(t), placed(), rollRate(t), t.gain));
  }
}

/** Scenes: several voices placed around you over a few seconds. */
const timers: ReturnType<typeof setTimeout>[] = [];
function stopAll() {
  for (const t of timers) clearTimeout(t);
  timers.length = 0;
  for (const b of document.querySelectorAll('#scenes button.on')) b.classList.remove('on');
}
const kinds = Object.keys(VOICE_TYPES).filter((k) => k !== 'major');
function scatter(n: number, over: number, near: [number, number], pools: 'idle' | 'near' | 'mix') {
  for (let i = 0; i < n; i++) {
    timers.push(setTimeout(() => {
      const kind = kinds[Math.floor(Math.random() * kinds.length)]!;
      const t = VOICE_TYPES[kind]!;
      const d = near[0] + Math.random() * (near[1] - near[0]);
      const pool = pools === 'idle' ? t.idle : pools === 'near' ? t.near : Math.random() < 0.6 ? t.idle : t.near;
      kit.voice(pool, styleFor(t), placed(d, Math.random() * 2 - 1), rollRate(t), t.gain);
      log(`${kind} ${pool} at ${d.toFixed(0)} m`);
    }, Math.random() * over * 1000));
  }
}
button('scenes', 'Horde in the distance', () => scatter(12, 5, [20, 45], 'idle'));
button('scenes', 'A surge climbing out', () => scatter(8, 1.2, [13, 17], 'mix'));
button('scenes', 'They are on you', () => scatter(5, 3, [2, 6], 'near'));
button('scenes', 'Something right behind you', () => {
  kit.breath(placed(1.5, -0.7), 0.55);
  timers.push(setTimeout(() => kit.voice('moan', styleFor(VOICE_TYPES.shambler!), placed(1.5, -0.7), 0.85, 0.8), 2600));
});

/** A sound source that can move: set(d, pan) glides its loudness, air and side (the game moves a runner's scream the same way). */
function movingPlace(d0: number, pan0: number) {
  const room = Number(($('room') as HTMLInputElement).value);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  const g = ctx.createGain();
  const p = ctx.createStereoPanner();
  const send = ctx.createGain();
  lp.connect(g).connect(p).connect(master);
  g.connect(send).connect(reverb);
  const set = (d: number, pan: number) => {
    const t = ctx.currentTime;
    lp.frequency.setTargetAtTime(12000 - 10500 * Math.min(1, d / 45), t, 0.05);
    g.gain.setTargetAtTime(1 / (1 + Math.max(0, d - 2) / 5), t, 0.05);
    p.pan.setTargetAtTime(pan, t, 0.05);
    send.gain.setTargetAtTime(room * Math.min(1, 0.25 + d / 30), t, 0.05);
  };
  set(d0, pan0);
  return { input: lp as AudioNode, set };
}

/** A runner coming at you from `from` m on side `pan`, screaming without a break, the scream rushing in with it. */
function runner(pan: number, from: number, delay = 0) {
  const t = VOICE_TYPES.sprinter!;
  const dur = from / 7; // ~7 m/s
  const t0 = performance.now() + delay * 1000;
  const dAt = () => Math.max(1.5, from - ((performance.now() - t0) / 1000 / dur) * from);
  const scream = () => {
    const d = dAt();
    const mp = movingPlace(d, pan);
    const len = kit.voice('shriek', styleFor(t), mp.input, rollRate(t), t.gain);
    const follow = () => {
      mp.set(dAt(), pan);
      if (performance.now() - start < len * 1000) timers.push(setTimeout(follow, 50));
    };
    const start = performance.now();
    follow();
    log(`runner screams from ${d.toFixed(0)} m (${len.toFixed(1)} s)`);
    if (d > 2) timers.push(setTimeout(scream, Math.max(400, len * 850)));
  };
  timers.push(setTimeout(scream, delay * 1000));
  const step = () => {
    const d = dAt();
    if (d < 14) sfx.zombieStep(pan * d * 0.7, 0, -d, d, 0);
    if (d > 1.6) timers.push(setTimeout(step, 160));
  };
  timers.push(setTimeout(step, delay * 1000));
}
button('scenes', 'Runner coming at you', () => runner(Math.random() * 1.6 - 0.8, 40));
button('scenes', 'Two runners, both sides', () => { runner(-0.9, 45); runner(0.9, 35, 1.2); });
button('scenes', 'Runner inside a horde', () => { scatter(10, 5, [12, 40], 'idle'); runner(0, 38, 1.5); });
const amb = button('scenes', 'Wave ambience (start / stop)', () => {
  if (amb.classList.contains('on')) return stopAll();
  amb.classList.add('on');
  const tick = () => {
    if (!amb.classList.contains('on')) return;
    scatter(1, 0, [4, 40], 'mix');
    timers.push(setTimeout(tick, 600 + Math.random() * 1800));
  };
  tick();
});
button('scenes', 'Stop', stopAll);

styleButtons();
knobs();
showJson();

// ---- the game's own zombie sounds (audio/Sfx.ts, the real thing: horns, planks, footsteps) ----
const at = () => Number(($('dist') as HTMLInputElement).value);
button('game', 'Wave start horn', () => sfx.waveHorn(false));
button('game', 'Wave cleared horn', () => sfx.waveHorn(true));
button('game', 'Plank torn off', () => sfx.plankTear(0, 0, -at(), at()));
button('game', 'Zombie footsteps', () => { for (let i = 0; i < 5; i++) setTimeout(() => sfx.zombieStep(0.4, 0, -at(), at(), 0), i * 380); });
button('game', 'Brute footsteps', () => { for (let i = 0; i < 4; i++) setTimeout(() => sfx.zombieStep(0, 0, -at(), at(), 1), i * 600); });
button('game', 'Major footsteps', () => { for (let i = 0; i < 3; i++) setTimeout(() => sfx.zombieStep(0, 0, -at(), at(), 2), i * 950); });
button('game', 'Major club slam (bang, shockwave, tail)', () => sfx.majorSlam(0, 0, -at(), at()));
button('game', 'Major lunge landing (the old heavy thump)', () => sfx.zombieStep(0, 0, -at(), at(), 3));

// ---- the runner's shriek: pick a variant (the game uses B until the owner picks) ----
const shriekBtns: HTMLButtonElement[] = [];
SHRIEKS.forEach((sv, k) => {
  const b = button('shrieks', sv.name, () => {
    VOICE_TYPES.sprinter!.style.shriek = { v: sv, level: VOICE_TYPES.sprinter!.style.shriek?.level ?? 1 };
    shriekBtns.forEach((x, j) => (x.className = j === k ? 'on' : ''));
    const t = VOICE_TYPES.sprinter!;
    kit.voice('shriek', t.style, placed(), rollRate(t), t.gain);
  });
  if (VOICE_TYPES.sprinter!.style.shriek?.v === sv) b.className = 'on';
  shriekBtns.push(b);
});

// ---- each runner scream take on its own (the full runner treatment, that take forced) ----
const TAKE_NAMES: Record<string, string> = { 'scream-g12': 'g12 (original)', 'scream-g12-long': 'g12, ending longer', 'scream-g12-low': 'g12, ending lower', 'scream-g12-high': 'g12, ending higher', 'scream-g12-longlow': 'g12, ending longer + lower' };
for (const take of ZOMBIE_CLIPS.shriek) {
  const label = TAKE_NAMES[take] ?? `other start → g12 end (${take.slice(-2)})`;
  button('takes', label, () => {
    const t = VOICE_TYPES.sprinter!;
    kit.bank.forced = [take];
    kit.voice('shriek', t.style, placed(), rollRate(t), t.gain);
    kit.bank.forced = [];
  });
}
button('takes', 'a rare one: other wail, g12 under it', () => {
  const t = VOICE_TYPES.sprinter!;
  const rare = ZOMBIE_CLIPS.shriekRare;
  kit.bank.forced = [rare[Math.floor(Math.random() * rare.length)]!];
  kit.voice('shriek', t.style, placed(), rollRate(t), t.gain);
  kit.bank.forced = [];
});

// ---- artillery, planes, interactions (all as in the game) ----
button('game', 'Artillery: fire, whistle, impact (20 m)', () => {
  sfx.artilleryFire(0, 60, 90);
  setTimeout(() => sfx.incoming(0, 0, -20, 20, 2.2), 350);
  setTimeout(() => { sfx.shellImpact(0, 0, -20, 20); sfx.explosion(0, 0, -20, 20); }, 350 + 2200);
});
button('game', 'Plane flying over (supply drop, ~35 s)', () => sfx.planeFlyover(-500, -120, 500, 80));
button('inter', 'Buy (ka-chink)', () => sfx.buy());
button('inter', 'Ammo topped up', () => sfx.ammo());
button('inter', 'New gun in hand', () => sfx.weaponGet());
button('inter', 'Not enough points', () => sfx.denied());
button('inter', 'Gate opens', () => sfx.gateOpen('gate', 0, 1, -4, 4));
button('inter', 'Field telephone gets through (the call buzzer, 3 m)', () => sfx.phoneRing(0, 1, -3, 3));
button('inter', 'Generator running (3 m, 8 s)', () => { const g = sfx.generatorHum(0, 1, -3); setTimeout(() => g.stop(), 8000); });
button('inter', 'Wire cut', () => sfx.gateOpen('wire', 0, 1, -4, 4));
button('inter', 'Sandbags cleared', () => sfx.gateOpen('sandbags', 0, 1, -4, 4));
button('inter', 'Barricade smashed', () => sfx.gateOpen('barricade', 0, 1, -4, 4));

// ---- variation (round 11): the same take five times at once, and a big horde with its murmur ----
button('scenes', 'Same recording ×5 at once (should all differ)', () => {
  const t = VOICE_TYPES.shambler!;
  const take = ZOMBIE_CLIPS.moan[Math.floor(Math.random() * ZOMBIE_CLIPS.moan.length)]!;
  log(`five voices from ${take}`);
  for (let i = 0; i < 5; i++) {
    kit.bank.forced = [take];
    kit.voice('moan', t.style, placed(4 + i * 3, i / 2 - 1), rollRate(t), t.gain);
  }
  kit.bank.forced = [];
});
button('scenes', 'Big horde of 40 (murmur + voices, 10 s)', () => {
  const t0 = performance.now();
  const murmur = () => {
    const el = performance.now() - t0;
    if (el > 10000) return;
    kit.grain(placed(6 + Math.random() * 28, Math.random() * 2 - 1), 0.5 + Math.random() * 0.3);
    timers.push(setTimeout(murmur, 140 + Math.random() * 160));
  };
  murmur();
  scatter(14, 10, [4, 34], 'mix');
});
