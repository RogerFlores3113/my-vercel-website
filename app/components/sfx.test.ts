import { describe, expect, it } from "vitest";
import {
  MUTE_KEY, PEG_BASE_HZ, PEG_MAX_STEP, VoiceGate,
  isMuted, pegPitch, play, readMuted, setMuted, writeMuted,
} from "./sfx";

const memStore = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    raw: m,
  };
};
const semitones = (f: number) => Math.round(12 * Math.log2(f / PEG_BASE_HZ));

describe("sfx: peg pitch", () => {
  it("starts on the base note and climbs a major pentatonic scale", () => {
    expect(pegPitch(0)).toBeCloseTo(PEG_BASE_HZ, 6);
    const steps = Array.from({ length: 15 }, (_, n) => semitones(pegPitch(n)));
    expect(steps).toEqual([0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33]);
  });

  it("gives 15 distinct notes from C4 up to A6", () => {
    expect(PEG_BASE_HZ).toBeCloseTo(261.63, 2);
    expect(new Set(Array.from({ length: 30 }, (_, n) => pegPitch(n))).size).toBe(15);
    expect(pegPitch(PEG_MAX_STEP)).toBeCloseTo(1760, 0);
  });

  it("rises with every hit until the cap, then holds", () => {
    for (let n = 1; n <= PEG_MAX_STEP; n++) expect(pegPitch(n)).toBeGreaterThan(pegPitch(n - 1));
    expect(pegPitch(PEG_MAX_STEP + 1)).toBe(pegPitch(PEG_MAX_STEP));
    expect(pegPitch(40)).toBe(pegPitch(PEG_MAX_STEP));
    expect(pegPitch(40)).toBeLessThan(2000);
  });

  it("treats bad input as the first hit", () => {
    expect(pegPitch(-3)).toBe(pegPitch(0));
    expect(pegPitch(Number.NaN)).toBe(pegPitch(0));
    expect(pegPitch(2.7)).toBe(pegPitch(2));
  });
});

describe("sfx: mute persistence", () => {
  it("defaults to sound on", () => {
    expect(readMuted(memStore())).toBe(false);
    expect(readMuted(null)).toBe(false);
    expect(readMuted(undefined)).toBe(false);
  });

  it("round-trips through the store under sfx-muted", () => {
    const s = memStore();
    writeMuted(s, true);
    expect(MUTE_KEY).toBe("sfx-muted");
    expect(s.raw.get("sfx-muted")).toBe("1");
    expect(readMuted(s)).toBe(true);
    writeMuted(s, false);
    expect(s.raw.get("sfx-muted")).toBe("0");
    expect(readMuted(s)).toBe(false);
  });

  it("never throws when storage does", () => {
    const broken = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("quota"); },
    };
    expect(readMuted(broken)).toBe(false);
    expect(() => writeMuted(broken, true)).not.toThrow();
  });
});

describe("sfx: voice gate", () => {
  it("keeps the same sound a minimum gap apart", () => {
    const g = new VoiceGate(10, { peg: 0.03 });
    expect(g.tryStart("peg", 0, 0.2)).toBe(true);
    expect(g.tryStart("peg", 0.01, 0.2)).toBe(false);
    expect(g.tryStart("peg", 0.031, 0.2)).toBe(true);
    expect(g.tryStart("launch", 0.032, 0.1)).toBe(true);
  });

  it("caps the voices ringing at once", () => {
    const g = new VoiceGate(4, {}, 0);
    const started = Array.from({ length: 30 }, (_, k) => g.tryStart(`s${k}`, 0, 1)).filter(Boolean).length;
    expect(started).toBe(4);
    // Once they have rung out, new ones start again.
    expect(g.tryStart("late", 1.5, 1)).toBe(true);
  });
});

describe("sfx: without Web Audio", () => {
  it("plays nothing and never throws (SSR / node)", () => {
    expect(() => play("peg", { n: 3 })).not.toThrow();
    expect(play("rehit", { n: 3 })).toBe(false);
    expect(() => play("win")).not.toThrow();
    expect(() => setMuted(true)).not.toThrow();
    expect(isMuted()).toBe(true);
    setMuted(false);
    expect(isMuted()).toBe(false);
  });
});
