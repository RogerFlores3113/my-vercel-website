import { describe, expect, it } from "vitest";
import { emptyTrail, isUnlocked, readTrail, recordWin, starsFor, trailScore, TRAIL_KEY, writeTrail } from "./trail";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
};

describe("Coconut Toss trail", () => {
  it("opens board 1 only, then each board after a clear", () => {
    const t = emptyTrail(4);
    expect([0, 1, 2, 3].map(i => isUnlocked(t, i))).toEqual([true, false, false, false]);
    const r = recordWin(t, 0, 5000, 1);
    expect([0, 1, 2, 3].map(i => isUnlocked(r.state, i))).toEqual([true, true, false, false]);
  });

  it("keeps the best score and the most stars", () => {
    let t = emptyTrail(2);
    let r = recordWin(t, 0, 9000, 2);
    expect(r.newBest).toBe(true);
    expect(r.prevStars).toBe(0);
    t = r.state;
    r = recordWin(t, 0, 4000, 1);
    expect(r.newBest).toBe(false);
    expect(r.state.best[0]).toBe(9000);
    expect(r.state.stars[0]).toBe(2);
    expect(r.prevStars).toBe(2);
    expect(trailScore(r.state)).toBe(9000);
  });

  it("gives stars at the board's two marks", () => {
    expect(starsFor(100, [1000, 2000])).toBe(1);
    expect(starsFor(1000, [1000, 2000])).toBe(2);
    expect(starsFor(2500, [1000, 2000])).toBe(3);
  });

  it("round-trips and ignores junk", () => {
    const s = mem();
    const t = recordWin(emptyTrail(3), 0, 1234, 3).state;
    t.current = 1;
    writeTrail(t, s);
    expect(readTrail(3, s)).toEqual(t);
    s.setItem(TRAIL_KEY, JSON.stringify({ cleared: [false, true], best: ["x", -4], stars: [9, 9], current: 2 }));
    expect(readTrail(3, s).current).toBe(2);
    s.setItem(TRAIL_KEY, JSON.stringify({ cleared: [], current: 2 }));
    expect(readTrail(3, s).current).toBe(0);
    s.setItem(TRAIL_KEY, JSON.stringify({ cleared: [false, true], best: ["x", -4], stars: [9, 9], current: 2 }));
    const r = readTrail(3, s);
    expect(r.stars).toEqual([0, 3, 0]);
    expect(r.best).toEqual([0, 0, 0]);
    expect(r.current).toBe(2); // board 2 is cleared, so board 3 is open
    s.setItem(TRAIL_KEY, "{nope");
    expect(readTrail(3, s)).toEqual(emptyTrail(3));
  });
});
