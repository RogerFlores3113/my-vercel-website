import { describe, expect, it } from "vitest";
import { LEVELS, multiplierFor, type LevelDef, type PegDef } from "./levels";

// Where each peg is at time t (rings turn, sliders slide), as in the physics.
function placed(L: LevelDef, t: number): PegDef[] {
  const ringIdx = new Map<number, number>();
  const counts = L.rings.map((_, i) => L.pegs.filter(p => p.ring === i).length);
  return L.pegs.map(p => {
    if (p.ring !== undefined) {
      const R = L.rings[p.ring];
      const i = ringIdx.get(p.ring) ?? 0;
      ringIdx.set(p.ring, i + 1);
      const a = R.omega * t + (i / counts[p.ring]) * Math.PI * 2;
      return { ...p, x: R.cx + R.r * Math.cos(a), y: R.cy + R.r * Math.sin(a), angle: p.shape === "brick" ? a + Math.PI / 2 : p.angle };
    }
    if (p.slide !== undefined) {
      const S = L.sliders![p.slide];
      const k = Math.sin((S.phase ?? 0) + S.omega * t);
      return { ...p, x: p.x + S.dx * k, y: p.y + S.dy * k };
    }
    return p;
  });
}

// Each peg as circles: a round peg is one (its radius), a brick three of radius 7 along its length.
const circles = (p: PegDef): Array<[number, number, number]> => {
  if (p.shape === "round") return [[p.x, p.y, p.r ?? 7]];
  const c = Math.cos(p.angle ?? 0), s = Math.sin(p.angle ?? 0);
  return [-7, 0, 7].map(d => [p.x + c * d, p.y + s * d, 7]);
};
const group = (p: PegDef) => (p.ring !== undefined ? `r${p.ring}` : p.slide !== undefined ? `s${p.slide}` : null);

describe("Coconut Toss boards", () => {
  it("has eight boards, each with a power and two star marks", () => {
    expect(LEVELS.map(l => l.name)).toEqual([
      "Bamboo Grove", "Mountain Temple", "Night Lanterns", "Lotus Pond",
      "Cherry Bridge", "Misty Falls", "Maple Hollow", "Snowy Summit",
    ]);
    expect(new Set(LEVELS.map(l => l.board)).size).toBe(8);
    expect(new Set(LEVELS.map(l => l.power)).size).toBe(5);
    for (const L of LEVELS) {
      expect(L.stars[1]).toBeGreaterThan(L.stars[0]);
      expect(L.pegs.length).toBeGreaterThanOrEqual(55);
    }
    expect(LEVELS[1].pegs.some(p => p.shape === "brick")).toBe(true);
    expect(LEVELS[2].rings.length).toBeGreaterThan(0);
    expect(LEVELS.filter(l => l.sliders?.length).length).toBeGreaterThanOrEqual(4);
  });

  for (const L of LEVELS) {
    const times = Array.from({ length: 48 }, (_, i) => i * 0.37);
    it(`${L.name}: pegs stay clear of the launcher, the walls and the boat`, () => {
      for (const t of times) for (const p of placed(L, t)) {
        const r = p.shape === "brick" ? 14 : (p.r ?? 7);
        expect(p.y).toBeGreaterThanOrEqual(90);
        expect(p.y).toBeLessThanOrEqual(445);
        expect(p.x - r).toBeGreaterThanOrEqual(13);
        expect(p.x + r).toBeLessThanOrEqual(371);
      }
      expect(L.orangeCount + 2).toBeLessThan(L.pegs.length);
    });
    it(`${L.name}: no two pegs overlap, moving or not`, () => {
      for (const t of times) {
        const ps = placed(L, t);
        for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) {
          const ga = group(ps[a]);
          if (ga && ga === group(ps[b]) && t > 0) continue;
          for (const [x1, y1, r1] of circles(ps[a])) for (const [x2, y2, r2] of circles(ps[b]))
            expect(Math.hypot(x1 - x2, y1 - y2), `${a}/${b} at t=${t}`).toBeGreaterThan(r1 + r2 + 1);
        }
      }
    });
  }

  it("scales the multiplier thresholds with the orange count", () => {
    expect([0, 9, 10, 14, 15, 18, 19, 21, 22, 25].map(n => multiplierFor(n, 25)))
      .toEqual([1, 1, 2, 2, 3, 3, 5, 5, 10, 10]);
    expect(multiplierFor(8, 20)).toBe(2);
    expect(multiplierFor(7, 20)).toBe(1);
    expect(multiplierFor(18, 20)).toBe(10);
  });
});
