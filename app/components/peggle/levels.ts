// Coconut Toss boards, as data built from a few small shape helpers.
// Board space is 384 x 512 (the board art); the launcher sits at the top
// centre, so pegs stay below y = 90, and the leaf boat runs along the bottom,
// so they stay above y = 445.

import type { PowerKey } from "./powers";

export type PegDef = {
  x: number;
  y: number;
  shape: "round" | "brick";
  /** Bricks: radians, 0 = lying flat. */
  angle?: number;
  /** Index into the level's rings: this peg turns with that ring. */
  ring?: number;
  /** Index into the level's sliders: this peg slides with that group. */
  slide?: number;
  /** Round pegs: radius (default 7, the small peg). */
  r?: number;
};

export type SlideDef = {
  /** Travel each way from the pegs' place (board units). */
  dx: number; dy: number;
  /** rad/s. */
  omega: number;
  phase?: number;
};

export type RingDef = {
  cx: number; cy: number; r: number;
  /** rad/s (positive = clockwise on screen). */
  omega: number;
};

export type LevelDef = {
  name: string;
  /** Board art key: public/game/peggle/boards/<board>.png */
  board: BoardArt;
  /** What a green peg does on this board. */
  power: PowerKey;
  /** Board scores (before the bonus pot) for the second and third star (clearing it is the first). */
  stars: readonly [number, number];
  pegs: PegDef[];
  rings: RingDef[];
  sliders?: SlideDef[];
  orangeCount: number;
  shots: number;
  /** Leaf boat peak speed (board units / s). */
  boatSpeed: number;
};

export type BoardArt = "grove" | "temple" | "lanterns" | "pond" | "blossom" | "falls" | "maples" | "summit";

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

/** Bricks that turn with ring `index`, each lying along the circle (a wheel). */
function ringBricks(index: number, def: RingDef, n: number): PegDef[] {
  return ring(def.cx, def.cy, def.r, n).map(p => ({ ...p, shape: "brick" as const, angle: 0, ring: index }));
}

/** The same pegs, sliding with group `index`. */
function sliding(index: number, pegs: PegDef[]): PegDef[] {
  return pegs.map(p => ({ ...p, slide: index }));
}

/** A big round peg (a lotus, a rock, a hub). */
function big(x: number, y: number, r = 10): PegDef {
  return { ...round(x, y), r };
}

/** n bricks on a straight line, each lying along it. */
export function brickLine(x0: number, y0: number, x1: number, y1: number, n: number): PegDef[] {
  const angle = Math.round(Math.atan2(y1 - y0, x1 - x0) * 1000) / 1000;
  return line(x0, y0, x1, y1, n).map(p => ({ ...p, shape: "brick" as const, angle }));
}

/** n round pegs on a spiral out from (cx, cy): radius r0 to r1 over `turns`. */
export function spiral(cx: number, cy: number, r0: number, r1: number, turns: number, n: number, start = 0): PegDef[] {
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const a = (start + 360 * turns * t) * DEG, r = r0 + (r1 - r0) * t;
    return round(cx + r * Math.cos(a), cy + r * Math.sin(a));
  });
}

// ─── 1. Bamboo Grove: arcs and rows, an easy start ──────────────────────────
const grove: LevelDef = {
  name: "Bamboo Grove",
  board: "grove",
  power: "split",
  stars: [35000, 65000],
  orangeCount: 20,
  shots: 13,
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
  power: "pop",
  stars: [30000, 60000],
  orangeCount: 25,
  shots: 13,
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
  power: "owl",
  stars: [30000, 55000],
  orangeCount: 25,
  shots: 11,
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

// ─── 4. Lotus Pond: rows of lily pads drifting side to side ──────────────────
const POND_SLIDES: SlideDef[] = [
  { dx: 26, dy: 0, omega: 0.9 },
  { dx: -26, dy: 0, omega: 0.9 },
  { dx: 26, dy: 0, omega: 0.9, phase: Math.PI / 2 },
];
const pond: LevelDef = {
  name: "Lotus Pond",
  board: "pond",
  power: "bounce",
  stars: [30000, 55000],
  orangeCount: 22,
  shots: 12,
  boatSpeed: 105,
  rings: [],
  sliders: POND_SLIDES,
  pegs: [
    ...arc(192, 10, 150, 45, 135, 9),                   // willow fronds under the launcher
    ...sliding(0, line(60, 210, 324, 210, 7)),          // three drifting rows
    ...sliding(1, line(82, 270, 302, 270, 6)),
    ...sliding(2, line(60, 330, 324, 330, 7)),
    ...line(24, 190, 24, 350, 5),                       // reeds at the edges
    ...mirror(line(24, 190, 24, 350, 5)),
    big(110, 392), big(274, 392),                       // two lotus flowers
    ...ring(110, 392, 26, 6, 30),
    ...mirror(ring(110, 392, 26, 6, 30)),
    ...line(192, 384, 192, 418, 2),
    ...grid(48, 438, 9, 1, 36, 0),                      // the shallows
  ],
};

// ─── 5. Cherry Bridge: a long brick bridge under two blossom trees ──────────
const blossom: LevelDef = {
  name: "Cherry Bridge",
  board: "blossom",
  power: "fire",
  stars: [30000, 58000],
  orangeCount: 24,
  shots: 12,
  boatSpeed: 115,
  rings: [],
  sliders: [{ dx: 34, dy: 0, omega: 0.7 }],
  pegs: [
    ...sliding(0, line(120, 106, 264, 106, 5)),         // drifting petals
    big(100, 158, 9), big(284, 158, 9),                 // two blossom clusters
    ...ring(100, 158, 30, 7, -90),
    ...mirror(ring(100, 158, 30, 7, -90)),
    ...grid(60, 214, 8, 1, 38, 0),                      // a row of falling petals
    ...tiltApex(brickArch(192, 420, 170, 225, 315, 9)), // the bridge
    ...line(110, 336, 110, 414, 3),                     // its posts
    ...mirror(line(110, 336, 110, 414, 3)),
    ...arc(192, 330, 40, 200, 340, 5),                  // its reflection
    ...line(28, 120, 28, 400, 8),                       // tree trunks
    ...mirror(line(28, 120, 28, 400, 8)),
    ...line(70, 270, 70, 330, 2),
    ...mirror(line(70, 270, 70, 330, 2)),
    ...grid(48, 440, 9, 1, 36, 0),
  ],
};

// ─── 6. Misty Falls: three streams of pegs bobbing up and down ──────────────
const FALLS_SLIDES: SlideDef[] = [
  { dx: 0, dy: 18, omega: 1.1 },
  { dx: 0, dy: 18, omega: 1.1, phase: Math.PI * 2 / 3 },
  { dx: 0, dy: 18, omega: 1.1, phase: Math.PI * 4 / 3 },
];
const falls: LevelDef = {
  name: "Misty Falls",
  board: "falls",
  power: "split",
  stars: [30000, 55000],
  orangeCount: 25,
  shots: 11,
  boatSpeed: 120,
  rings: [],
  sliders: FALLS_SLIDES,
  pegs: [
    ...arc(192, 0, 130, 50, 130, 7),                    // mist under the launcher
    ...sliding(0, line(150, 172, 150, 332, 5)),         // the falling water
    ...sliding(1, line(192, 172, 192, 332, 5)),
    ...sliding(2, line(234, 172, 234, 332, 5)),
    ...brickLine(36, 128, 66, 368, 6),                  // the cliffs
    ...mirror(brickLine(36, 128, 66, 368, 6)),
    ...ring(102, 250, 20, 5, -90),                      // rocks
    ...mirror(ring(102, 250, 20, 5, -90)),
    ...arc(192, 250, 160, 55, 125, 7),                  // the pool's rim
    ...grid(48, 438, 9, 1, 36, 0),
    big(108, 168, 9), big(276, 168, 9),
  ],
};

// ─── 7. Maple Hollow: two turning leaf wheels and a spiral ──────────────────
const MAPLE_RINGS: RingDef[] = [
  { cx: 110, cy: 236, r: 44, omega: 0.5 },
  { cx: 274, cy: 236, r: 44, omega: -0.5 },
];
const maples: LevelDef = {
  name: "Maple Hollow",
  board: "maples",
  power: "pop",
  stars: [25000, 50000],
  orangeCount: 25,
  shots: 10,
  boatSpeed: 125,
  rings: MAPLE_RINGS,
  sliders: [{ dx: 24, dy: 0, omega: 0.8 }],
  pegs: [
    ...arc(192, -40, 175, 60, 120, 7),                  // leaves under the launcher
    ...sliding(0, line(120, 160, 264, 160, 5)),         // a drifting branch
    ...ringBricks(0, MAPLE_RINGS[0], 8),                // the leaf wheels
    ...ringBricks(1, MAPLE_RINGS[1], 8),
    big(110, 236), big(274, 236),                       // their hubs
    ...spiral(192, 326, 22, 62, 1.25, 11, -90),         // a whirl of leaves
    ...line(26, 140, 26, 330, 6),
    ...mirror(line(26, 140, 26, 330, 6)),
    ...grid(44, 420, 9, 2, 37, 24, true),               // the leaf pile
  ],
};

// ─── 8. Snowy Summit: a wheel within a wheel, pines and drifting snow ───────
const SUMMIT_RINGS: RingDef[] = [
  { cx: 192, cy: 250, r: 70, omega: 0.32 },
  { cx: 192, cy: 250, r: 34, omega: -0.7 },
];
const summit: LevelDef = {
  name: "Snowy Summit",
  board: "summit",
  power: "fire",
  stars: [25000, 45000],
  orangeCount: 25,
  shots: 10,
  boatSpeed: 135,
  rings: SUMMIT_RINGS,
  sliders: [{ dx: 0, dy: 16, omega: 1 }, { dx: 0, dy: -16, omega: 1 }],
  pegs: [
    ...arc(192, -100, 230, 62, 118, 9),                 // the aurora
    ...ringPegs(0, SUMMIT_RINGS[0], 14),                // the outer wheel
    ...ringBricks(1, SUMMIT_RINGS[1], 6),               // the inner wheel, turning back
    big(192, 250),
    ...sliding(0, line(36, 160, 36, 280, 4)),           // snow drifting at the edges
    ...sliding(1, line(348, 160, 348, 280, 4)),
    round(110, 172), round(274, 172), round(96, 238), round(288, 238),   // stars
    round(60, 340), round(44, 370), round(76, 370), round(30, 400), round(60, 400), round(90, 400), // a pine
    ...mirror([round(60, 340), round(44, 370), round(76, 370), round(30, 400), round(60, 400), round(90, 400)]),
    ...grid(120, 410, 5, 2, 36, 28, true),              // snowbanks
  ],
};

export const LEVELS: LevelDef[] = [grove, temple, lanterns, pond, blossom, falls, maples, summit];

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
