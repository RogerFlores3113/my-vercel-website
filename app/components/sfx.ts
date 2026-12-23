// Sound effects for the game, synthesized with the Web Audio API: no audio
// files, no packages. Short, soft tones (sine / triangle with quick
// envelopes) and a little filtered noise, under one master gain.
//
// Nothing plays before the visitor's first click, tap or key press: the
// AudioContext is only created (or resumed) inside one of those gestures.
// Every entry point is safe to call during SSR or where Web Audio is
// missing; it just does nothing. A voice cap and a per-sound minimum gap
// keep a cascade of peg hits from clipping.

export type SfxName =
  // Rooms
  | "jump" | "land" | "sign" | "whoosh" | "tick"
  // Coconut Toss
  | "launch" | "peg" | "rehit" | "clear" | "catch" | "pot" | "zoom" | "win" | "lose"
  // Coconut Toss powers, style shots and the trail map
  | "power" | "split" | "pop" | "burn" | "bounce" | "style" | "mult" | "star" | "button";

/** Per-call details: `n` the peg hit's index in the shot, `i` a pop's index, `level` a pot's size (0-2). */
export type SfxOpts = { n?: number; i?: number; level?: number };

export const MUTE_KEY = "sfx-muted";
/**
 * Master level. Rendered offline, the loudest pile-up (a festival: zoom, win,
 * pegs, the big pot, a catch, a launch and a land together) peaks near
 * -10 dBFS and a 20-peg cascade near -15, so nothing clips.
 */
export const MASTER_VOLUME = 0.8;

// ─── Pure helpers (unit tested) ─────────────────────────────────────────────

/** Major pentatonic steps, in semitones from the root. */
const PENTATONIC = [0, 2, 4, 7, 9];
/** The first peg of a shot (C4); each new peg in the same shot climbs one step. */
export const PEG_BASE_HZ = 261.63;
/** The climb stops here (15 notes, C4 up to A6 ~1.76 kHz), so long shots stay soft. */
export const PEG_MAX_STEP = 14;

/** Pitch of the `n`th peg hit in a shot (0 = first), on a rising major pentatonic scale. */
export function pegPitch(n: number): number {
  const k = Math.max(0, Math.min(PEG_MAX_STEP, Math.floor(Number.isFinite(n) ? n : 0)));
  const semis = Math.floor(k / 5) * 12 + PENTATONIC[k % 5];
  return PEG_BASE_HZ * Math.pow(2, semis / 12);
}

type KV = { getItem(k: string): string | null; setItem(k: string, v: string): void };

/** Sound is on unless the visitor turned it off ("1" under MUTE_KEY). */
export function readMuted(store: Pick<KV, "getItem"> | null | undefined): boolean {
  try { return store?.getItem(MUTE_KEY) === "1"; } catch { return false; }
}

export function writeMuted(store: Pick<KV, "setItem"> | null | undefined, muted: boolean): void {
  try { store?.setItem(MUTE_KEY, muted ? "1" : "0"); } catch { /* private mode, quota */ }
}

/**
 * Decides whether a sound may start now: at most `maxVoices` at once, and the
 * same sound no sooner than its minimum gap after the last one. Times in seconds.
 */
export class VoiceGate {
  private ends: number[] = [];
  private last = new Map<string, number>();
  constructor(
    private readonly maxVoices = 10,
    private readonly gaps: Partial<Record<string, number>> = {},
    private readonly defaultGap = 0.04,
  ) {}
  tryStart(name: string, now: number, dur: number): boolean {
    this.ends = this.ends.filter(e => e > now);
    if (this.ends.length >= this.maxVoices) return false;
    const prev = this.last.get(name);
    if (prev !== undefined && now - prev < (this.gaps[name] ?? this.defaultGap)) return false;
    this.last.set(name, now);
    this.ends.push(now + dur);
    return true;
  }
}

// ─── Runtime ────────────────────────────────────────────────────────────────

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let unlocked = false;
let muted = false;
let started = false;
const subs = new Set<(muted: boolean) => void>();
const gate = new VoiceGate(10, {
  peg: 0.03, rehit: 0.05, clear: 0.025, tick: 0.05, land: 0.15, jump: 0.08, whoosh: 0.2,
  catch: 0.3, pot: 0.15, zoom: 1.2, win: 1, lose: 1,
  power: 0.3, split: 0.2, pop: 0.3, burn: 0.04, bounce: 0.3, style: 0.25, mult: 0.3, star: 0.12, button: 0.06,
});
const devLog: string[] = [];

const hasWindow = () => typeof window !== "undefined";

function store(): Storage | null {
  try { return hasWindow() ? window.localStorage : null; } catch { return null; }
}

function createContext(): AudioContext | null {
  if (ctx || !hasWindow()) return ctx;
  const AC = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER_VOLUME;
    master.connect(ctx.destination);
  } catch {
    ctx = null; master = null;
  }
  return ctx;
}

/**
 * Called from a user gesture: create or resume the context. Mobile browsers
 * only count touchend / pointerup / click as activation (not touchstart), so
 * all of them are listened to; a context made on a non-activating event stays
 * suspended until the next one resumes it. Sounds only play once it runs.
 */
function unlock() {
  const c = createContext();
  if (!c) return;
  unlocked = true;
  // "suspended", or iOS's "interrupted" after a call: try again on every gesture.
  if (c.state !== "running" && c.state !== "closed")
    c.resume().catch(() => { /* still blocked; try on the next gesture */ });
}

const UNLOCK_EVENTS = ["pointerdown", "pointerup", "touchstart", "touchend", "click", "keydown"] as const;

/**
 * Sets up the gesture listeners (once) and the dev hook. Safe to call from
 * several components; returns nothing to clean up, as the context is shared.
 */
export function initSfx(): void {
  if (!hasWindow() || started) return;
  started = true;
  muted = readMuted(store());
  for (const ev of UNLOCK_EVENTS)
    window.addEventListener(ev, unlock, { capture: true, passive: true });
  if (process.env.NODE_ENV !== "production") {
    (window as unknown as { __sfx?: unknown }).__sfx = { log: devLog, muted: () => muted };
  }
}

export function isMuted(): boolean { return muted; }

export function setMuted(m: boolean): void {
  muted = m;
  writeMuted(store(), m);
  // Silence anything still ringing, with a 15 ms fade so it doesn't click.
  if (ctx && master) {
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(master.gain.value, t);
    master.gain.setTargetAtTime(m ? 0 : MASTER_VOLUME, t, 0.015);
  }
  for (const fn of subs) fn(m);
}

export function toggleMuted(): boolean { setMuted(!muted); return muted; }

export function onMuteChange(fn: (muted: boolean) => void): () => void {
  subs.add(fn);
  return () => { subs.delete(fn); };
}

// ── Building blocks ─────────────────────────────────────────────────────────

type ToneOpts = {
  type?: OscillatorType; f0: number; f1?: number; at?: number; dur: number; vol: number;
  attack?: number; lowpass?: number;
};
type NoiseOpts = {
  at?: number; dur: number; vol: number; filter: BiquadFilterType; f0: number; f1?: number; f2?: number; q?: number;
  attack?: number;
};

function envelope(g: GainNode, t0: number, attack: number, dur: number, vol: number) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
}

function tone(c: AudioContext, out: AudioNode, t: number, o: ToneOpts) {
  const t0 = t + (o.at ?? 0);
  const osc = c.createOscillator();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.f0, t0);
  if (o.f1 !== undefined) osc.frequency.exponentialRampToValueAtTime(o.f1, t0 + o.dur);
  const g = c.createGain();
  envelope(g, t0, Math.min(o.attack ?? 0.005, o.dur / 2), o.dur, o.vol);
  let node: AudioNode = osc;
  if (o.lowpass) {
    const f = c.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = o.lowpass;
    osc.connect(f); node = f;
  }
  node.connect(g); g.connect(out);
  osc.start(t0); osc.stop(t0 + o.dur + 0.02);
}

function noise(c: AudioContext, out: AudioNode, t: number, o: NoiseOpts) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 0.5), c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = t + (o.at ?? 0);
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = o.filter;
  f.Q.value = o.q ?? 1;
  f.frequency.setValueAtTime(o.f0, t0);
  if (o.f1 !== undefined && o.f2 !== undefined) {
    f.frequency.exponentialRampToValueAtTime(o.f1, t0 + o.dur * 0.55);
    f.frequency.exponentialRampToValueAtTime(o.f2, t0 + o.dur);
  } else if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(o.f1, t0 + o.dur);
  const g = c.createGain();
  envelope(g, t0, Math.min(o.attack ?? 0.004, o.dur / 2), o.dur, o.vol);
  src.connect(f); f.connect(g); g.connect(out);
  src.start(t0); src.stop(t0 + o.dur + 0.02);
}

// ── The sounds ──────────────────────────────────────────────────────────────
// Each returns how long it rings (s), for the voice gate.

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, E6 = 1318.5, G6 = 1568, C7 = 2093;

type Recipe = { dur: number; play: (c: AudioContext, out: AudioNode, t: number, o: SfxOpts) => void };

const RECIPES: Record<SfxName, Recipe> = {
  // A soft hop: a short upward triangle slide.
  jump: { dur: 0.14, play: (c, out, t) => {
    tone(c, out, t, { type: "triangle", f0: 300, f1: 560, dur: 0.13, vol: 0.2, attack: 0.01 });
  } },
  // A soft thud on landing, with a mid-range tap so small speakers hear it.
  land: { dur: 0.12, play: (c, out, t) => {
    tone(c, out, t, { f0: 150, f1: 62, dur: 0.11, vol: 0.16 });
    tone(c, out, t, { type: "triangle", f0: 320, f1: 170, dur: 0.07, vol: 0.2 });
    noise(c, out, t, { dur: 0.035, vol: 0.28, filter: "bandpass", f0: 520, q: 1.5, attack: 0.003 });
  } },
  // Two gentle knocks on wood, then a little chime.
  sign: { dur: 0.8, play: (c, out, t) => {
    for (const at of [0, 0.1]) {
      tone(c, out, t, { at, type: "triangle", f0: 230, f1: 150, dur: 0.07, vol: 0.22 });
      noise(c, out, t, { at, dur: 0.035, vol: 0.07, filter: "bandpass", f0: 900, q: 2 });
    }
    tone(c, out, t, { at: 0.2, f0: C6, dur: 0.6, vol: 0.1, attack: 0.008 });
    tone(c, out, t, { at: 0.2, f0: G6, dur: 0.42, vol: 0.045, attack: 0.008 });
  } },
  // A soft whoosh: filtered noise swelling up and away.
  whoosh: { dur: 0.42, play: (c, out, t) => {
    noise(c, out, t, { dur: 0.4, vol: 0.45, filter: "bandpass", f0: 320, f1: 1500, f2: 520, q: 1.2, attack: 0.14 });
  } },
  // A small tick.
  tick: { dur: 0.05, play: (c, out, t) => {
    tone(c, out, t, { type: "triangle", f0: 1700, f1: 1400, dur: 0.035, vol: 0.2 });
    noise(c, out, t, { dur: 0.018, vol: 0.08, filter: "highpass", f0: 3000 });
  } },
  // Coconut Toss: the barrel's pop / thunk.
  // A low sine for weight, plus a mid-range pop and an octave triangle so the
  // cannon still speaks on phone and laptop speakers.
  launch: { dur: 0.14, play: (c, out, t) => {
    tone(c, out, t, { f0: 190, f1: 70, dur: 0.12, vol: 0.22 });
    tone(c, out, t, { type: "triangle", f0: 380, f1: 150, dur: 0.09, vol: 0.2 });
    noise(c, out, t, { dur: 0.03, vol: 0.3, filter: "bandpass", f0: 900, q: 1.5, attack: 0.002 });
    noise(c, out, t, { dur: 0.05, vol: 0.08, filter: "bandpass", f0: 1300, f1: 400, q: 1.5 });
  } },
  // A bright plink, one pentatonic step higher for each new peg in the shot.
  peg: { dur: 0.24, play: (c, out, t, o) => {
    const f = pegPitch(o.n ?? 0);
    tone(c, out, t, { f0: f, dur: 0.22, vol: 0.13, attack: 0.003 });
    tone(c, out, t, { type: "triangle", f0: f * 2, dur: 0.07, vol: 0.05, attack: 0.002 });
  } },
  // A ball touching a peg that is already lit: a duller, shorter tick at the
  // shot's current pitch, an octave down.
  rehit: { dur: 0.05, play: (c, out, t, o) => {
    const f = pegPitch(o.n ?? 0) / 2;
    tone(c, out, t, { type: "triangle", f0: f, dur: 0.045, vol: 0.2, attack: 0.002, lowpass: 1800 });
    tone(c, out, t, { f0: f * 2, dur: 0.03, vol: 0.05, attack: 0.002 });
  } },
  // A quick soft pop as a lit peg clears.
  clear: { dur: 0.06, play: (c, out, t, o) => {
    const f = 820 + Math.min(12, o.i ?? 0) * 28 + Math.random() * 40;
    tone(c, out, t, { f0: f, f1: f * 0.45, dur: 0.05, vol: 0.16, attack: 0.002 });
  } },
  // Caught in the boat / a free toss: a short rising chime.
  catch: { dur: 0.45, play: (c, out, t) => {
    [C6, E6, G6, C7].forEach((f, k) => tone(c, out, t, { at: k * 0.055, f0: f, dur: 0.24, vol: 0.085, attack: 0.004 }));
  } },
  // A bonus pot: a warm chime, brighter for a bigger pot.
  pot: { dur: 0.75, play: (c, out, t, o) => {
    const lv = Math.max(0, Math.min(2, o.level ?? 0));
    const notes = [[C5, E5], [E5, G5, C6], [G5, C6, E6, G6]][lv];
    notes.forEach((f, k) => tone(c, out, t, {
      at: k * 0.035, type: lv === 2 && k === notes.length - 1 ? "triangle" : "sine",
      f0: f, dur: 0.7 - k * 0.06, vol: 0.1 - k * 0.012, attack: 0.006,
    }));
  } },
  // The last lantern: a soft rising swell with a hushed roll under it.
  zoom: { dur: 0.95, play: (c, out, t) => {
    tone(c, out, t, { type: "triangle", f0: 196, f1: 523, dur: 0.9, vol: 0.09, attack: 0.55, lowpass: 1400 });
    noise(c, out, t, { dur: 0.9, vol: 0.05, filter: "lowpass", f0: 300, f1: 1200, attack: 0.6 });
  } },
  // Lantern Festival: a short happy fanfare (~1.3 s).
  win: { dur: 1.35, play: (c, out, t) => {
    [C5, E5, G5].forEach((f, k) => {
      tone(c, out, t, { at: k * 0.11, type: "triangle", f0: f, dur: 0.16, vol: 0.11 });
      tone(c, out, t, { at: k * 0.11, f0: f * 2, dur: 0.12, vol: 0.03 });
    });
    for (const [f, v] of [[C6, 0.09], [E6, 0.06], [G6, 0.05]] as const) {
      tone(c, out, t, { at: 0.36, type: "triangle", f0: f, dur: 0.95, vol: v, attack: 0.01 });
    }
  } },
  // Out of tosses: a few gentle falling notes.
  lose: { dur: 1.05, play: (c, out, t) => {
    [784, 659.25, 523.25, 392].forEach((f, k) =>
      tone(c, out, t, { at: k * 0.17, f0: f, dur: k === 3 ? 0.5 : 0.26, vol: 0.1, attack: 0.01 }));
  } },
  // A green peg's power wakes: a bright upward sweep with a sparkle on top.
  power: { dur: 0.5, play: (c, out, t) => {
    tone(c, out, t, { type: "triangle", f0: 330, f1: 990, dur: 0.28, vol: 0.11, attack: 0.02 });
    [G5, C6, E6].forEach((f, k) => tone(c, out, t, { at: 0.16 + k * 0.05, f0: f, dur: 0.22, vol: 0.06 }));
  } },
  // Coconut Split: a crack and two notes that part.
  split: { dur: 0.3, play: (c, out, t) => {
    noise(c, out, t, { dur: 0.04, vol: 0.3, filter: "bandpass", f0: 1800, q: 2, attack: 0.002 });
    tone(c, out, t, { at: 0.03, f0: E5, f1: C5, dur: 0.2, vol: 0.08 });
    tone(c, out, t, { at: 0.03, f0: E5, f1: G5, dur: 0.2, vol: 0.08 });
  } },
  // Pepper Pop: a soft firecracker, a low thump under a noisy burst.
  pop: { dur: 0.45, play: (c, out, t) => {
    tone(c, out, t, { f0: 160, f1: 50, dur: 0.22, vol: 0.24 });
    noise(c, out, t, { dur: 0.32, vol: 0.32, filter: "lowpass", f0: 3200, f1: 500, attack: 0.002 });
    for (let k = 0; k < 4; k++) noise(c, out, t, { at: 0.06 + k * 0.05, dur: 0.02, vol: 0.12, filter: "highpass", f0: 2500 });
  } },
  // Fire Shot burning through a peg: a short hiss.
  burn: { dur: 0.08, play: (c, out, t, o) => {
    noise(c, out, t, { dur: 0.07, vol: 0.12, filter: "bandpass", f0: 1400 + Math.min(10, o.n ?? 0) * 120, q: 1.2 });
  } },
  // Bounce Back: the toss returns from the top, a springy rise.
  bounce: { dur: 0.4, play: (c, out, t) => {
    tone(c, out, t, { type: "triangle", f0: 220, f1: 660, dur: 0.18, vol: 0.13 });
    tone(c, out, t, { at: 0.14, type: "triangle", f0: 440, f1: 880, dur: 0.18, vol: 0.09 });
  } },
  // A style shot: two quick bright notes.
  style: { dur: 0.35, play: (c, out, t) => {
    tone(c, out, t, { f0: G5, dur: 0.12, vol: 0.09 });
    tone(c, out, t, { at: 0.08, f0: C6, dur: 0.24, vol: 0.09 });
    tone(c, out, t, { at: 0.08, type: "triangle", f0: C7, dur: 0.1, vol: 0.025 });
  } },
  // The multiplier steps up: a short climbing triad.
  mult: { dur: 0.35, play: (c, out, t, o) => {
    const up = Math.pow(2, Math.min(4, o.level ?? 0) * 2 / 12);
    [C5, E5, G5].forEach((f, k) => tone(c, out, t, { at: k * 0.05, type: "triangle", f0: f * up, dur: 0.16, vol: 0.08 }));
  } },
  // A star on the results card, one step higher for each (i = 0, 1, 2).
  star: { dur: 0.4, play: (c, out, t, o) => {
    const f = [C6, E6, G6][Math.max(0, Math.min(2, o.i ?? 0))];
    tone(c, out, t, { f0: f, dur: 0.36, vol: 0.1, attack: 0.004 });
    tone(c, out, t, { type: "triangle", f0: f * 2, dur: 0.1, vol: 0.03 });
  } },
  // A panel button: a soft wooden click.
  button: { dur: 0.06, play: (c, out, t) => {
    tone(c, out, t, { type: "triangle", f0: 520, f1: 340, dur: 0.05, vol: 0.16 });
    noise(c, out, t, { dur: 0.02, vol: 0.08, filter: "bandpass", f0: 1200, q: 2 });
  } },
};

/**
 * Plays a sound now, if sound is on and the visitor has interacted with the
 * page (and the browser has let the context run: nothing is queued while it
 * is still suspended). Returns whether it played, so a caller can tell a note
 * the voice gate dropped.
 */
export function play(name: SfxName, opts: SfxOpts = {}): boolean {
  if (muted || !unlocked || !ctx || !master || ctx.state !== "running") return false;
  const r = RECIPES[name];
  if (!r) return false;
  try {
    const t = ctx.currentTime;
    if (!gate.tryStart(name, t, r.dur)) return false;
    r.play(ctx, master, t + 0.005, opts);
    if (process.env.NODE_ENV !== "production") {
      devLog.push(name);
      if (devLog.length > 500) devLog.splice(0, devLog.length - 500);
    }
    return true;
  } catch { return false; /* a closed or broken context: stay silent */ }
}
