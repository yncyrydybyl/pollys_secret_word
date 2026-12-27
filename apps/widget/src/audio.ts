/*
 * Polly's voice and the ship's sounds, all synthesised in code (GAME.md §8). Every clip is rendered
 * once with an OfflineAudioContext after the first tap and cached as an AudioBuffer; playing is
 * just a buffer source (cheap on old phones). No samples, no speech synthesis, own melody.
 *
 * Squawks: a sawtooth/pulse source through two band-pass "formant" filters (a parrot vowel), a
 * pitch glide and a short noise burst. crisp = bright and rising, wobbly = 9 Hz vibrato and a bend,
 * swallowed = low, muffled, with a crunchy "bawk".
 */
export type Clip =
  | "crisp" | "wobbly" | "swallowed" | "crunch" | "tick" | "hm" | "solve" | "sulk" | "shanty"
  | "pass" | "medal" | "evening" | "pop" | "del";

const MUTE_KEY = "polly.mute";
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } })();
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const buffers = new Map<Clip, AudioBuffer>();
let rendering: Promise<void> | null = null;
let unlocked = false;
const listeners = new Set<() => void>();
const lastPlay = new Map<Clip, number>();
let voices = 0;
const MAX_VOICES = 8;

export const isMuted = () => muted;
export const isUnlocked = () => unlocked;
export const onAudio = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
const fire = () => listeners.forEach((f) => f());

export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? "1" : "0"); } catch { /* blocked */ }
  if (!m) unlock();
  fire();
}

/** Call inside a user gesture: creates the context (iOS needs a sound inside the gesture) and renders the clips. */
export function unlock() {
  if (muted) return;
  try {
    if (!ctx) {
      const lowEnd = ((navigator as { deviceMemory?: number }).deviceMemory ?? 4) <= 2 || (navigator.hardwareConcurrency ?? 4) <= 2;
      ctx = new AudioContext({ latencyHint: lowEnd ? "playback" : "interactive", ...(lowEnd ? { sampleRate: 32000 } : {}) });
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      const b = ctx.createBuffer(1, 1, ctx.sampleRate);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(ctx.destination);
      s.start();
      document.addEventListener("visibilitychange", () => {
        if (!ctx) return;
        if (document.hidden) void ctx.suspend().catch(() => undefined);
        else if (!muted) void ctx.resume().catch(() => undefined);
      });
    }
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    if (!rendering) rendering = renderAll(ctx.sampleRate).then(() => { unlocked = true; fire(); });
  } catch { /* no audio: the game stays fully playable */ }
}

/** Plays a clip (rate shifts the pitch; letters of one word get slightly different pitches). */
export function play(clip: Clip, opts: { rate?: number; delay?: number; vol?: number } = {}) {
  if (muted || !ctx || !master) return;
  const buf = buffers.get(clip);
  if (!buf) return;
  const now = performance.now();
  if (now - (lastPlay.get(clip) ?? -1e9) < 25 || voices >= MAX_VOICES) return;
  lastPlay.set(clip, now);
  if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.playbackRate.value = opts.rate ?? 1;
  const g = ctx.createGain();
  g.gain.value = opts.vol ?? 1;
  s.connect(g).connect(master);
  voices++;
  s.onended = () => { voices--; s.disconnect(); g.disconnect(); };
  s.start(ctx.currentTime + (opts.delay ?? 0));
}

// ---------------------------------------------------------------- rendering

type Off = OfflineAudioContext;

/** Deterministic noise (no Math.random needed, same sound every time). */
function noiseBuffer(c: Off, dur: number, seed = 7): AudioBuffer {
  const n = Math.max(1, Math.ceil(c.sampleRate * dur));
  const b = c.createBuffer(1, n, c.sampleRate);
  const d = new Float32Array(n);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; d[i] = ((x >>> 0) / 4294967296) * 2 - 1; }
  b.copyToChannel(d, 0);
  return b;
}

function env(g: GainNode, t: number, a: number, peak: number, hold: number, r: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.setValueAtTime(peak, t + a + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + r);
}

function formants(c: Off, src: AudioNode, out: AudioNode, f1: number, f2: number, q = 5, mix2 = 0.7) {
  const b1 = c.createBiquadFilter(); b1.type = "bandpass"; b1.frequency.value = f1; b1.Q.value = q;
  const b2 = c.createBiquadFilter(); b2.type = "bandpass"; b2.frequency.value = f2; b2.Q.value = q;
  const g2 = c.createGain(); g2.gain.value = mix2;
  src.connect(b1).connect(out);
  src.connect(b2).connect(g2).connect(out);
}

function noiseHit(c: Off, out: AudioNode, t: number, dur: number, type: BiquadFilterType, f: number, vol: number, seed = 3, q = 1) {
  const s = c.createBufferSource(); s.buffer = noiseBuffer(c, dur, seed);
  const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
  const g = c.createGain(); env(g, t, 0.004, vol, 0, dur);
  s.connect(fl).connect(g).connect(out);
  s.start(t);
}

/** One parrot syllable. */
function squawk(c: Off, out: AudioNode, t: number, o: { f0: number; f1: number; dur: number; f1F: number; f2F: number; vol: number; vib?: number; vibDepth?: number; type?: OscillatorType; lowpass?: number }) {
  const osc = c.createOscillator();
  osc.type = o.type ?? "sawtooth";
  osc.frequency.setValueAtTime(o.f0, t);
  osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur * 0.8);
  if (o.vib) {
    const lfo = c.createOscillator(); lfo.frequency.value = o.vib;
    const lg = c.createGain(); lg.gain.value = o.vibDepth ?? 40;
    lfo.connect(lg).connect(osc.frequency);
    lfo.start(t); lfo.stop(t + o.dur + 0.05);
  }
  const g = c.createGain(); env(g, t, 0.012, o.vol, o.dur * 0.45, o.dur * 0.5);
  let tail: AudioNode = g;
  if (o.lowpass) { const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = o.lowpass; g.connect(lp); tail = lp; }
  formants(c, osc, g, o.f1F, o.f2F);
  tail.connect(out);
  osc.start(t); osc.stop(t + o.dur + 0.05);
  noiseHit(c, out, t, 0.04, "bandpass", o.f2F, o.vol * 0.5, 11, 2);
}

/** A reedy "accordion" note: two detuned saws and a soft square an octave down, through a warm low-pass. */
function reed(c: Off, out: AudioNode, t: number, f: number, dur: number, vol: number) {
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1900; lp.Q.value = 0.7;
  const g = c.createGain(); env(g, t, 0.025, vol, dur * 0.6, dur * 0.35);
  for (const [type, mul, det, v] of [["sawtooth", 1, -6, 0.5], ["sawtooth", 1, 6, 0.5], ["square", 0.5, 0, 0.25]] as const) {
    const o = c.createOscillator(); o.type = type; o.frequency.value = f * mul; o.detune.value = det;
    const og = c.createGain(); og.gain.value = v;
    o.connect(og).connect(lp);
    o.start(t); o.stop(t + dur + 0.05);
  }
  lp.connect(g).connect(out);
}

/** A soft whistle note with a little vibrato (the hummed shanty). */
function whistle(c: Off, out: AudioNode, t: number, f: number, dur: number, vol: number) {
  const o = c.createOscillator(); o.type = "sine"; o.frequency.value = f;
  const lfo = c.createOscillator(); lfo.frequency.value = 5.5;
  const lg = c.createGain(); lg.gain.value = f * 0.012;
  lfo.connect(lg).connect(o.frequency);
  const g = c.createGain(); env(g, t, 0.05, vol, dur * 0.5, dur * 0.45);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + dur + 0.05); lfo.start(t); lfo.stop(t + dur + 0.05);
}

function pluck(c: Off, out: AudioNode, t: number, f: number, dur: number, vol: number, type: OscillatorType = "triangle") {
  const o = c.createOscillator(); o.type = type; o.frequency.value = f;
  const g = c.createGain(); env(g, t, 0.006, vol, 0, dur);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + dur + 0.05);
}

/** The Gull's Luck shanty (an original tune): [semitones from G4, beats]. 4 bars sting + 4 bars more for the hum. */
export const TUNE: readonly [number, number][] = [
  [7, 1], [4, 0.5], [0, 0.5], [4, 1], [7, 1],
  [9, 1], [7, 0.5], [4, 0.5], [2, 2],
  [4, 1], [5, 0.5], [4, 0.5], [2, 1], [0, 1],
  [2, 0.5], [4, 0.5], [2, 0.5], [-1, 0.5], [0, 2],
  [7, 1], [9, 0.5], [11, 0.5], [12, 1], [11, 1],
  [9, 1], [7, 1], [4, 2],
  [5, 1], [4, 0.5], [2, 0.5], [4, 1], [-1, 1],
  [0, 3], [-5, 1],
];
const G4 = 392;
const hz = (semi: number) => G4 * 2 ** (semi / 12);
/** Oom-pah bass roots per bar (semitones from G2). */
const BASS = [0, -5, 0, 2, 0, -3, 2, 0];

async function render(rate: number, dur: number, build: (c: Off, out: AudioNode) => void): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(1, Math.ceil(rate * dur), rate);
  const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 30;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -10; comp.ratio.value = 4;
  hp.connect(comp).connect(c.destination);
  build(c, hp);
  return c.startRendering();
}

const RECIPES: Record<Clip, [number, (c: Off, out: AudioNode) => void]> = {
  crisp: [0.34, (c, o) => squawk(c, o, 0.005, { f0: 760, f1: 1180, dur: 0.24, f1F: 1500, f2F: 3200, vol: 0.55, type: "sawtooth" })],
  wobbly: [0.42, (c, o) => squawk(c, o, 0.005, { f0: 640, f1: 520, dur: 0.32, f1F: 950, f2F: 2300, vol: 0.45, vib: 9, vibDepth: 70, type: "square" })],
  swallowed: [0.36, (c, o) => {
    squawk(c, o, 0.005, { f0: 300, f1: 190, dur: 0.2, f1F: 520, f2F: 1100, vol: 0.5, lowpass: 900 });
    noiseHit(c, o, 0.13, 0.16, "bandpass", 1800, 0.35, 29, 0.8);
    noiseHit(c, o, 0.2, 0.1, "bandpass", 2600, 0.25, 31, 0.8);
  }],
  crunch: [0.42, (c, o) => { for (let i = 0; i < 4; i++) noiseHit(c, o, i * 0.085, 0.07, "bandpass", 2100 + i * 350, 0.45 - i * 0.06, 40 + i, 1.2); }],
  tick: [0.06, (c, o) => noiseHit(c, o, 0, 0.035, "highpass", 3500, 0.28, 5)],
  del: [0.08, (c, o) => { noiseHit(c, o, 0, 0.05, "bandpass", 1400, 0.25, 9); pluck(c, o, 0, 330, 0.05, 0.08, "sine"); }],
  hm: [0.5, (c, o) => {
    squawk(c, o, 0.0, { f0: 330, f1: 300, dur: 0.16, f1F: 700, f2F: 1400, vol: 0.3, type: "triangle" });
    squawk(c, o, 0.2, { f0: 300, f1: 420, dur: 0.22, f1F: 700, f2F: 1500, vol: 0.32, type: "triangle" });
  }],
  pop: [0.16, (c, o) => pluck(c, o, 0, 880, 0.12, 0.22, "sine")],
  pass: [0.5, (c, o) => { [0, 4, 7].forEach((s, i) => pluck(c, o, i * 0.08, hz(s + 12), 0.25, 0.2)); noiseHit(c, o, 0, 0.15, "bandpass", 2500, 0.1, 13); }],
  medal: [0.9, (c, o) => { [0, 4, 7, 12, 16].forEach((s, i) => pluck(c, o, i * 0.07, hz(s + 12), 0.4, 0.18)); pluck(c, o, 0.35, hz(24), 0.5, 0.12, "sine"); }],
  evening: [1.2, (c, o) => { [12, 7, 4, 7, 12].forEach((s, i) => whistle(c, o, i * 0.2, hz(s), 0.3, 0.18)); }],
  sulk: [1.1, (c, o) => {
    squawk(c, o, 0, { f0: 320, f1: 140, dur: 0.75, f1F: 600, f2F: 1200, vol: 0.4, vib: 6, vibDepth: 25, lowpass: 1200 });
    noiseHit(c, o, 0.75, 0.25, "lowpass", 500, 0.2, 21);
  }],
  solve: [3.0, (c, o) => {
    const beat = 0.2; // 150 bpm in eighths of a quick 4/4
    let t = 0.02;
    for (const [s, b] of TUNE.slice(0, 19)) { reed(c, o, t, hz(s), b * beat * 0.95, 0.22); t += b * beat; }
    for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {
      const tt = 0.02 + (i * 4 + k) * beat;
      if (k % 2 === 0) pluck(c, o, tt, hz(BASS[i]! - 24), beat * 0.9, 0.3, "triangle");
      else pluck(c, o, tt, hz(BASS[i]! - 12 + 7), beat * 0.5, 0.12, "square");
    }
  }],
  shanty: [9.0, (c, o) => {
    const beat = 0.26;
    let t = 0.05;
    for (const [s, b] of TUNE) { whistle(c, o, t, hz(s), b * beat * 0.92, 0.14); t += b * beat; }
    for (let i = 0; i < 8; i++) pluck(c, o, 0.05 + i * 4 * beat, hz(BASS[i]! - 24), beat * 3, 0.12, "sine");
  }],
};

async function renderAll(rate: number) {
  // the clips needed first come first
  const order: Clip[] = ["tick", "crisp", "wobbly", "swallowed", "crunch", "hm", "del", "pop", "pass", "medal", "sulk", "solve", "evening", "shanty"];
  for (const k of order) {
    try {
      const [dur, build] = RECIPES[k];
      buffers.set(k, await render(rate, dur, build));
    } catch { /* this clip stays silent */ }
  }
}

/** The pitch of the j-th letter of a squawked word (a little melody across the word). */
export const letterRate = (j: number) => [1, 1.06, 0.97, 1.1, 1.03][j % 5]!;
