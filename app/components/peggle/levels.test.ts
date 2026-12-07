import { describe, expect, it } from "vitest";
import { LEVELS, multiplierFor, type PegDef } from "./levels";

// Each peg as one or three circles (bricks are sampled along their length).
const circles = (p: PegDef) => {
  if (p.shape === "round") return [[p.x, p.y]];
  const c = Math.cos(p.angle ?? 0), s = Math.sin(p.angle ?? 0);
  return [-7, 0, 7].map(d => [p.x + c * d, p.y + s * d]);
};

describe("Coconut Toss boards", () => {
  it("has three boards of growing size", () => {
    expect(LEVELS.map(l => l.name)).toEqual(["Bamboo Grove", "Mountain Temple", "Night Lanterns"]);
    expect(LEVELS[0].pegs.length).toBeGreaterThanOrEqual(65);
    expect(LEVELS[1].pegs.length).toBeGreaterThanOrEqual(78);
    expect(LEVELS[2].pegs.length).toBeGreaterThanOrEqual(85);
    expect(LEVELS[1].pegs.some(p => p.shape === "brick")).toBe(true);
    expect(LEVELS[2].rings.length).toBeGreaterThan(0);
  });

  for (const L of LEVELS) {
    it(`${L.name}: pegs stay clear of the launcher, the walls and the boat`, () => {
      for (const p of L.pegs) {
        expect(p.y).toBeGreaterThanOrEqual(90);
        expect(p.y).toBeLessThanOrEqual(445);
        expect(p.x).toBeGreaterThanOrEqual(20);
        expect(p.x).toBeLessThanOrEqual(364);
      }
      expect(L.orangeCount + 2).toBeLessThan(L.pegs.length);
    });
    it(`${L.name}: no two pegs overlap`, () => {
      for (let a = 0; a < L.pegs.length; a++) for (let b = a + 1; b < L.pegs.length; b++) {
        if (L.pegs[a].ring !== undefined && L.pegs[a].ring === L.pegs[b].ring) continue;
        for (const [x1, y1] of circles(L.pegs[a])) for (const [x2, y2] of circles(L.pegs[b]))
          expect(Math.hypot(x1 - x2, y1 - y2)).toBeGreaterThan(15);
      }
    });
  }

  it("keeps still pegs out of the turning rings' path", () => {
    for (const L of LEVELS) L.rings.forEach((r, i) => {
      for (const p of L.pegs) {
        if (p.ring === i) continue;
        const d = Math.hypot(p.x - r.cx, p.y - r.cy);
        expect(Math.abs(d - r.r)).toBeGreaterThan(15);
      }
    });
  });

  it("scales the multiplier thresholds with the orange count", () => {
    expect([0, 9, 10, 14, 15, 18, 19, 21, 22, 25].map(n => multiplierFor(n, 25)))
      .toEqual([1, 1, 2, 2, 3, 3, 5, 5, 10, 10]);
    expect(multiplierFor(8, 20)).toBe(2);
    expect(multiplierFor(7, 20)).toBe(1);
    expect(multiplierFor(18, 20)).toBe(10);
  });
});
