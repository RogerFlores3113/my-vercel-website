// Coconut Toss boards, as data built from a few small shape helpers.
// Board space is 384 x 512 (the board art); the launcher sits at the top
// centre, so pegs stay below y = 90, and the leaf boat runs along the bottom,
// so they stay above y = 445.

export type PegDef = {
  x: number;
  y: number;
  shape: "round" | "brick";
  /** Bricks: radians, 0 = lying flat. */
  angle?: number;
  /** Index into the level's rings: this peg turns with that ring. */
  ring?: number;
};

export type RingDef = {
  cx: number; cy: number; r: number;
  /** rad/s (positive = clockwise on screen). */
  omega: number;
};

export type LevelDef = {
  name: string;
  /** Board art key: public/game/peggle/boards/<board>.png */
  board: "grove" | "temple" | "lanterns";
  pegs: PegDef[];
  rings: RingDef[];
  orangeCount: number;
  shots: number;
  /** Leaf boat peak speed (board units / s). */
  boatSpeed: number;
};

const DEG = Math.PI / 180;
const round = (x: number, y: number): PegDef => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, shape: "round" });

/** n round pegs along a circular arc (degrees; 90 = straight below the centre). */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, n: number): PegDef[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (a0 + (n === 1 ? 0 : (a1 - a0) * i / (n - 1))) * DEG;
    return round(cx + r * Math.cos(a), cy + r * Math.sin(a));
  });
}

/** n round pegs evenly around a full circle. */
export function ring(cx: number, cy: number, r: number, n: number, start = 0): PegDef[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (start + 360 * i / n) * DEG;
    return round(cx + r * Math.cos(a), cy + r * Math.sin(a));
  });
}

/** n round pegs on a straight line, both ends included. */
export function line(x0: number, y0: number, x1: number, y1: number, n: number): PegDef[] {
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1);
    return round(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
  });
}

/** Rows of round pegs; odd rows shifted by half a step when `stagger`. */
export function grid(x0: number, y0: number, cols: number, rows: number, dx: number, dy: number, stagger = false): PegDef[] {
  const out: PegDef[] = [];
  for (let r = 0; r < rows; r++) {
    const shift = stagger && r % 2 === 1;
    const n = shift ? cols - 1 : cols;
    for (let c = 0; c < n; c++) out.push(round(x0 + c * dx + (shift ? dx / 2 : 0), y0 + r * dy));
  }
  return out;
}

/** n bricks laid along an arc, each turned to follow it (a roof or a bridge). */
export function brickArch(cx: number, cy: number, r: number, a0: number, a1: number, n: number): PegDef[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (a0 + (n === 1 ? 0 : (a1 - a0) * i / (n - 1))) * DEG;
    return {
      x: Math.round((cx + r * Math.cos(a)) * 10) / 10,
      y: Math.round((cy + r * Math.sin(a)) * 10) / 10,
      shape: "brick" as const,
      angle: Math.round((a + Math.PI / 2) * 1000) / 1000,
    };
  });
}

/** Tilt the flat brick at the top of an arch, so a ball can't come to rest on it. */
export function tiltApex(pegs: PegDef[], by = 0.14): PegDef[] {
  return pegs.map(p => (p.shape === "brick" && Math.abs(Math.sin(p.angle ?? 0)) < 0.02
    ? { ...p, angle: Math.round(((p.angle ?? 0) + by) * 1000) / 1000 } : p));
}

/** The same pegs reflected about the board's vertical centre line. */
export function mirror(pegs: PegDef[]): PegDef[] {
  return pegs.map(p => ({ ...p, x: 384 - p.x, angle: p.angle !== undefined ? -p.angle : undefined }));
}

/** Pegs that turn with ring `index` (placed by the physics each step). */
function ringPegs(index: number, def: RingDef, n: number): PegDef[] {
  return ring(def.cx, def.cy, def.r, n).map(p => ({ ...p, ring: index }));
}

// ─── 1. Bamboo Grove: arcs and rows, an easy start ──────────────────────────
const grove: LevelDef = {
  name: "Bamboo Grove",
  board: "grove",
  orangeCount: 20,
  shots: 12,
  boatSpeed: 95,
  rings: [],
  pegs: [
    ...arc(192, 20, 128, 40, 140, 8),                 // a wide smile under the launcher
    ...line(34, 128, 34, 308, 7),                       // bamboo stalks up both sides
    ...line(350, 128, 350, 308, 7),
    ...grid(84, 192, 7, 4, 36, 38, true),               // the middle rows
    ...arc(98, 386, 46, 205, 335, 4),                   // two mossy humps
    ...mirror(arc(98, 386, 46, 205, 335, 4)),
    ...line(192, 336, 192, 392, 3),                     // a short stem between them
    ...grid(48, 428, 9, 1, 36, 0),                      // the last row
    ...[round(70, 150), round(314, 150)],
  ],
};

// ─── 2. Mountain Temple: two brick roofs on pillars ──────────────────────────
const temple: LevelDef = {
  name: "Mountain Temple",
  board: "temple",
  orangeCount: 25,
  shots: 10,
  boatSpeed: 110,
  rings: [],
  pegs: [
    ...arc(192, -40, 160, 58, 122, 6),                  // clouds over the temple
    ...tiltApex(brickArch(192, 262, 120, 237.5, 302.5, 5)),  // upper roof
    ...tiltApex(brickArch(192, 404, 196, 240, 300, 7), -0.14), // lower roof
    ...line(132, 256, 132, 376, 5),                     // pillars
    ...line(252, 256, 252, 376, 5),
    ...arc(192, 330, 32, 210, 330, 4),                  // the bell between them
    ...line(28, 118, 54, 338, 8),                       // cliffs on both sides
    ...mirror(line(28, 118, 54, 338, 8)),
    ...line(92, 262, 92, 342, 3),
    ...mirror(line(92, 262, 92, 342, 3)),
    ...grid(40, 404, 9, 2, 38, 30, true),               // the steps
    ...line(170, 360, 214, 360, 3),
    ...brickArch(70, 372, 0, 0, 0, 1).map(b => ({ ...b, angle: 0.45 })), // ledges
    ...mirror(brickArch(70, 372, 0, 0, 0, 1).map(b => ({ ...b, angle: 0.45 }))),
    round(70, 160), round(314, 160), round(192, 172),
  ],
};

// ─── 3. Night Lanterns: strings of lanterns and two turning rings ────────────
const LANTERN_RINGS: RingDef[] = [
  { cx: 100, cy: 272, r: 40, omega: 0.55 },
  { cx: 284, cy: 272, r: 40, omega: -0.55 },
];
const lanterns: LevelDef = {
  name: "Night Lanterns",
  board: "lanterns",
  orangeCount: 25,
  shots: 10,
  boatSpeed: 125,
  rings: LANTERN_RINGS,
  pegs: [
    ...arc(192, -150, 280, 62, 118, 9),                // the high string
    ...arc(192, -60, 262, 52, 128, 11),                 // the low string
    ...ringPegs(0, LANTERN_RINGS[0], 12),
    ...ringPegs(1, LANTERN_RINGS[1], 12),
    round(100, 272), round(284, 272),                   // ring hubs
    ...ring(192, 276, 34, 6, 30),                       // a still lantern between the rings
    ...line(30, 222, 30, 318, 4),
    ...line(354, 222, 354, 318, 4),
    ...grid(40, 362, 9, 3, 38, 34, true),               // the forest floor
  ],
};

export const LEVELS: LevelDef[] = [grove, temple, lanterns];

/** Multiplier thresholds for 25 orange pegs, scaled to `orangeCount`. */
export function multiplierFor(orangesCleared: number, orangeCount: number): number {
  const steps: Array<[number, number]> = [[22, 10], [19, 5], [15, 3], [10, 2]];
  for (const [at, m] of steps) if (orangesCleared >= Math.round(at * orangeCount / 25)) return m;
  return 1;
}

/** First orange count at which each multiplier starts (for the meter's colours). */
export function multiplierZones(orangeCount: number): Array<{ from: number; mult: number }> {
  return [[0, 1], [10, 2], [15, 3], [19, 5], [22, 10]].map(([at, mult]) => ({
    from: Math.round(at * orangeCount / 25), mult,
  }));
}
