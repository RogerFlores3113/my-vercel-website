// Coconut Toss physics: a small, pure simulation for a peg-board shooter
// (the genre where a ball drops through a field of pegs). No Phaser here, so
// it can be unit-tested and stepped at a fixed rate whatever the frame rate.
//
// Units are board pixels (the board art is 384 x 512); y grows downwards.

export const BOARD_W = 384;
export const BOARD_H = 512;
export const WALL_L = 6;
export const WALL_R = 378;
export const LOST_Y = 520;
/** Fixed simulation step (s). */
export const STEP = 1 / 240;

export const PHYS = {
  gravity: 520,
  launchSpeed: 430,
  maxSpeed: 650,
  restPeg: 0.72,
  restWall: 0.8,
  /** Tangential speed kept through a peg contact (slight friction). */
  tangentKeep: 0.97,
  ballR: 7,
  pegR: 7,
  /** Brick half extents (bricks are 28 x 14 inside their 32 x 16 art). */
  brickHW: 14,
  brickHH: 7,
  /** Stuck: moved less than this many units ... */
  stuckDist: 12,
  /** ... within this many seconds. */
  stuckTime: 1.5,
  /** A ball that is nearly still (slower than stuckSlowSpeed units/s) is
   *  resting in a notch or a cradle: pop it sooner. */
  stuckSlowSpeed: 20,
  stuckTimeSlow: 0.8,
  /** Sideways nudge (units/s) for a contact that leaves less than nudgeBelow
   *  tangential speed while closing faster than nudgeMinClosing. */
  nudgeBelow: 5,
  nudgeMinClosing: 20,
  nudgeMin: 10,
  nudgeMax: 20,
} as const;

export type Ball = {
  id: number;
  x: number; y: number;
  vx: number; vy: number;
  r: number;
  alive: boolean;
  /** Stuck detection: where the ball was, and how long it has stayed near it. */
  anchorX: number; anchorY: number; anchorT: number;
  /** Fire Shot: seconds left during which the ball burns through pegs (no bounce). */
  pierce: number;
};

export type Peg = {
  id: number;
  x: number; y: number;
  /** Velocity of a moving peg (rotating rings), used in the bounce. */
  vx: number; vy: number;
  shape: "round" | "brick";
  r: number;           // round
  hw: number; hh: number; angle: number; // brick (angle in radians)
  /** False once popped: no longer collides. */
  active: boolean;
  /** False for solid posts that bounce the ball but never count as hits. */
  hittable: boolean;
};

/** A group of pegs turning around a centre (bricks turn to follow the circle). */
export type Ring = {
  cx: number; cy: number; r: number;
  /** rad/s, positive = clockwise on screen. */
  omega: number;
  phase: number;
  pegIds: number[];
};

/** A group of pegs sliding back and forth together: base + (dx, dy) * sin(phase + omega t). */
export type Slider = {
  dx: number; dy: number; omega: number; phase: number;
  pegs: Array<{ id: number; bx: number; by: number }>;
};

/** The leaf boat sliding along the bottom. */
export type Boat = {
  /** Centre of travel, half the travel distance, angular rate (rad/s), phase. */
  cx: number; amp: number; omega: number; phase: number;
  /** Catch line (a ball crossing it from above inside the catch zone is caught). */
  y: number;
  catchHalf: number;
  /** The two ends bounce like small round pegs. */
  endOffset: number; endY: number; endR: number;
  /** Current x and velocity (set by updateBoat). */
  x: number; vx: number;
};

export type World = {
  t: number;
  balls: Ball[];
  pegs: Peg[];
  rings: Ring[];
  sliders: Slider[];
  boat: Boat | null;
  nextBallId: number;
};

export type PhysEvent =
  | { type: "hit"; ball: Ball; peg: Peg; speed: number }
  | { type: "wall"; ball: Ball }
  | { type: "boat-end"; ball: Ball }
  | { type: "caught"; ball: Ball }
  | { type: "lost"; ball: Ball }
  | { type: "stuck"; ball: Ball };

export function createWorld(): World {
  return { t: 0, balls: [], pegs: [], rings: [], sliders: [], boat: null, nextBallId: 1 };
}

let pegSeq = 1;
export function makePeg(o: {
  x: number; y: number; shape?: "round" | "brick"; angle?: number; r?: number;
  hw?: number; hh?: number; hittable?: boolean; id?: number;
}): Peg {
  return {
    id: o.id ?? pegSeq++,
    x: o.x, y: o.y, vx: 0, vy: 0,
    shape: o.shape ?? "round",
    r: o.r ?? PHYS.pegR,
    hw: o.hw ?? PHYS.brickHW, hh: o.hh ?? PHYS.brickHH,
    angle: o.angle ?? 0,
    active: true,
    hittable: o.hittable ?? true,
  };
}

export function addBall(w: World, x: number, y: number, vx: number, vy: number, r: number = PHYS.ballR): Ball {
  const b: Ball = { id: w.nextBallId++, x, y, vx, vy, r, alive: true, anchorX: x, anchorY: y, anchorT: 0, pierce: 0 };
  w.balls.push(b);
  return b;
}

/** Launch velocity for an aim angle in degrees from straight down (positive = right). */
export function aimVelocity(deg: number, speed: number = PHYS.launchSpeed): { vx: number; vy: number } {
  const a = deg * Math.PI / 180;
  return { vx: Math.sin(a) * speed, vy: Math.cos(a) * speed };
}

export function makeBoat(o: { cx?: number; amp?: number; speed: number; y?: number; phase?: number }): Boat {
  const amp = o.amp ?? 140;
  const b: Boat = {
    cx: o.cx ?? BOARD_W / 2, amp,
    // `speed` is the peak speed (units/s) at the middle of the run.
    omega: amp > 0 ? o.speed / amp : 0,
    phase: o.phase ?? 0,
    y: o.y ?? 486,
    catchHalf: 20,           // middle half of the 76-unit hull
    endOffset: 35, endY: (o.y ?? 486) + 1, endR: 5,
    x: 0, vx: 0,
  };
  updateBoat(b, 0);
  return b;
}

export function updateBoat(b: Boat, t: number) {
  const a = b.phase + b.omega * t;
  // Sine travel eases at both ends.
  b.x = b.cx + b.amp * Math.sin(a);
  b.vx = b.amp * b.omega * Math.cos(a);
}

export function updateRings(w: World) {
  if (!w.rings.length && !w.sliders.length) return;
  const byId = pegIndex(w);
  for (const s of w.sliders) {
    const a = s.phase + s.omega * w.t;
    const k = Math.sin(a), kv = s.omega * Math.cos(a);
    for (const q of s.pegs) {
      const p = byId.get(q.id);
      if (!p) continue;
      p.x = q.bx + s.dx * k; p.y = q.by + s.dy * k;
      p.vx = s.dx * kv; p.vy = s.dy * kv;
    }
  }
  for (const ring of w.rings) {
    const n = ring.pegIds.length;
    ring.pegIds.forEach((id, i) => {
      const p = byId.get(id);
      if (!p) return;
      const a = ring.phase + ring.omega * w.t + (i / n) * Math.PI * 2;
      p.x = ring.cx + ring.r * Math.cos(a);
      p.y = ring.cy + ring.r * Math.sin(a);
      if (p.shape === "brick") p.angle = a + Math.PI / 2;
      // d/dt of the position: omega x r.
      p.vx = -ring.r * ring.omega * Math.sin(a);
      p.vy = ring.r * ring.omega * Math.cos(a);
    });
  }
}

const indexCache = new WeakMap<World, { n: number; map: Map<number, Peg> }>();
function pegIndex(w: World): Map<number, Peg> {
  const c = indexCache.get(w);
  if (c && c.n === w.pegs.length) return c.map;
  const map = new Map(w.pegs.map(p => [p.id, p] as const));
  indexCache.set(w, { n: w.pegs.length, map });
  return map;
}

// Push the ball out along n by `pen` and reflect its velocity relative to the
// obstacle's (ovx, ovy): normal part scaled by -e, tangential part by `keep`.
// Returns the closing speed (0 if the ball was already separating).
function resolve(b: Ball, nx: number, ny: number, pen: number, ovx: number, ovy: number, e: number, keep: number): number {
  b.x += nx * pen;
  b.y += ny * pen;
  const rvx = b.vx - ovx, rvy = b.vy - ovy;
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return 0;
  let tx = rvx - vn * nx, ty = rvy - vn * ny;
  // A dead-centre hit leaves no sideways speed, and the ball would bounce
  // straight up and down on a column of pegs: give it a small sideways nudge.
  // The nudge depends only on where the contact happens, so the long aim
  // guide (Owl Eye) flies exactly the path the real toss will.
  if (-vn > PHYS.nudgeMinClosing && tx * tx + ty * ty < PHYS.nudgeBelow * PHYS.nudgeBelow) {
    const h = Math.abs(Math.round(b.x * 8) * 73856093 ^ Math.round(b.y * 8) * 19349663);
    const kick = (h & 1 ? -1 : 1) * (PHYS.nudgeMin + ((h >> 1) % 1000) / 1000 * (PHYS.nudgeMax - PHYS.nudgeMin));
    tx += -ny * kick;
    ty += nx * kick;
  }
  b.vx = ovx + tx * keep - vn * e * nx;
  b.vy = ovy + ty * keep - vn * e * ny;
  return -vn;
}

/** Contact between a ball at (x, y) radius r and a peg: normal and depth, or null. */
export function contact(x: number, y: number, r: number, p: Peg): { nx: number; ny: number; pen: number } | null {
  if (p.shape === "round") {
    const dx = x - p.x, dy = y - p.y, R = r + p.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R * R) return null;
    const d = Math.sqrt(d2);
    if (d < 1e-6) return { nx: 0, ny: -1, pen: R };
    return { nx: dx / d, ny: dy / d, pen: R - d };
  }
  // Oriented rectangle: work in the brick's frame.
  const dx = x - p.x, dy = y - p.y;
  const reach = Math.hypot(p.hw, p.hh) + r;
  if (dx * dx + dy * dy >= reach * reach) return null;
  const c = Math.cos(p.angle), s = Math.sin(p.angle);
  const lx = dx * c + dy * s, ly = -dx * s + dy * c;
  const qx = Math.max(-p.hw, Math.min(p.hw, lx));
  const qy = Math.max(-p.hh, Math.min(p.hh, ly));
  let nlx = lx - qx, nly = ly - qy, pen: number;
  const d = Math.hypot(nlx, nly);
  if (d >= r) return null;
  if (d > 1e-6) {
    nlx /= d; nly /= d; pen = r - d;
  } else {
    // Centre inside the brick: leave by the nearest face.
    const px = p.hw - Math.abs(lx), py = p.hh - Math.abs(ly);
    if (px < py) { nlx = Math.sign(lx) || 1; nly = 0; pen = px + r; }
    else { nlx = 0; nly = Math.sign(ly) || -1; pen = py + r; }
  }
  return { nx: nlx * c - nly * s, ny: nlx * s + nly * c, pen };
}

/**
 * Advance the world by one fixed step. Events are appended to `events`.
 * Moving pegs (rings) and the boat are moved first, so their velocity is
 * the one used in this step's bounces.
 */
export function step(w: World, dt: number = STEP, events: PhysEvent[] = []): PhysEvent[] {
  w.t += dt;
  updateRings(w);
  const boat = w.boat;
  if (boat) updateBoat(boat, w.t);

  for (const b of w.balls) {
    if (!b.alive) continue;
    const prevBottom = b.y + b.r;
    b.vy += PHYS.gravity * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // Side walls and the ceiling.
    if (b.x - b.r < WALL_L) {
      b.x = WALL_L + b.r;
      if (b.vx < 0) { b.vx = -b.vx * PHYS.restWall; events.push({ type: "wall", ball: b }); }
    } else if (b.x + b.r > WALL_R) {
      b.x = WALL_R - b.r;
      if (b.vx > 0) { b.vx = -b.vx * PHYS.restWall; events.push({ type: "wall", ball: b }); }
    }
    if (b.y - b.r < 0 && b.vy < 0) { b.y = b.r; b.vy = -b.vy * PHYS.restWall; }

    // Pegs and bricks. A burning ball (Fire Shot) passes through the ones
    // that count, lighting them; posts still bounce it.
    if (b.pierce > 0) b.pierce = Math.max(0, b.pierce - dt);
    for (const p of w.pegs) {
      if (!p.active) continue;
      const c = contact(b.x, b.y, b.r, p);
      if (!c) continue;
      if (b.pierce > 0 && p.hittable) { events.push({ type: "hit", ball: b, peg: p, speed: 0 }); continue; }
      const speed = resolve(b, c.nx, c.ny, c.pen, p.vx, p.vy, PHYS.restPeg, PHYS.tangentKeep);
      if (p.hittable) events.push({ type: "hit", ball: b, peg: p, speed });
    }

    // The boat: caught in the middle, bounced by the two ends.
    if (boat) {
      const crossing = b.vy > 0 && prevBottom <= boat.y && b.y + b.r > boat.y;
      if (crossing && Math.abs(b.x - boat.x) <= boat.catchHalf) {
        b.alive = false;
        events.push({ type: "caught", ball: b });
        continue;
      }
      for (const sgn of [-1, 1]) {
        const ex = boat.x + sgn * boat.endOffset, ey = boat.endY;
        const dx = b.x - ex, dy = b.y - ey, R = b.r + boat.endR;
        const d2 = dx * dx + dy * dy;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2) || 1e-6;
        if (resolve(b, dx / d, dy / d, R - d, boat.vx, 0, PHYS.restPeg, PHYS.tangentKeep) > 0)
          events.push({ type: "boat-end", ball: b });
      }
    }

    // Speed cap.
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > PHYS.maxSpeed) { b.vx *= PHYS.maxSpeed / sp; b.vy *= PHYS.maxSpeed / sp; }

    if (b.y - b.r > LOST_Y) {
      b.alive = false;
      events.push({ type: "lost", ball: b });
      continue;
    }

    // Stuck: has not left a 12-unit circle for 1.5 s (0.8 s when nearly still).
    if (Math.hypot(b.x - b.anchorX, b.y - b.anchorY) > PHYS.stuckDist) {
      b.anchorX = b.x; b.anchorY = b.y; b.anchorT = 0;
    } else {
      b.anchorT += dt;
      const limit = Math.hypot(b.vx, b.vy) < PHYS.stuckSlowSpeed ? PHYS.stuckTimeSlow : PHYS.stuckTime;
      if (b.anchorT >= limit) {
        b.anchorT = 0;
        events.push({ type: "stuck", ball: b });
      }
    }
  }
  return events;
}

/**
 * Run whole steps for `dt` seconds of game time (scaled by `timeScale`),
 * carrying the remainder in `acc`. Returns the events and the new remainder.
 */
export function advance(w: World, dt: number, acc: number, timeScale = 1, maxSteps = 60): { events: PhysEvent[]; acc: number } {
  const events: PhysEvent[] = [];
  acc += dt * timeScale;
  let n = 0;
  while (acc >= STEP && n < maxSteps) {
    step(w, STEP, events);
    acc -= STEP;
    n++;
  }
  if (n >= maxSteps) acc = 0;
  return { events, acc };
}

export type PathPrediction = {
  points: Array<[number, number]>;
  /** Where the ghost ball touched something (null if it flew the whole time). */
  hit: { x: number; y: number; pegId: number | null } | null;
};

/**
 * The aim guide: a ghost ball flown from (x, y) with (vx, vy) until it first
 * touches a peg, brick or the boat (side walls bounce it), or `maxT` seconds
 * pass. Turning and sliding pegs move on as it flies. Samples every `every` seconds.
 */
export function predictPath(
  w: World, x: number, y: number, vx: number, vy: number, maxT = 1.1, every = 1 / 30, r: number = PHYS.ballR,
): PathPrediction {
  const points: Array<[number, number]> = [[x, y]];
  let t = 0, nextSample = every;
  const boat = w.boat;
  // Moving pegs keep moving while the ghost flies (in a copy, so the real
  // pegs stay put), so the guide shows where a moving peg will be met.
  const moving = w.rings.length > 0 || w.sliders.length > 0;
  const ghost: World | null = moving
    ? { ...w, balls: [], pegs: w.pegs.map(p => ({ ...p })), rings: w.rings, sliders: w.sliders }
    : null;
  const pegs = ghost ? ghost.pegs : w.pegs;
  while (t < maxT) {
    if (ghost) { ghost.t += STEP; updateRings(ghost); }
    vy += PHYS.gravity * STEP;
    x += vx * STEP;
    y += vy * STEP;
    t += STEP;
    if (x - r < WALL_L) { x = WALL_L + r; if (vx < 0) vx = -vx * PHYS.restWall; }
    else if (x + r > WALL_R) { x = WALL_R - r; if (vx > 0) vx = -vx * PHYS.restWall; }
    for (const p of pegs) {
      if (!p.active) continue;
      if (contact(x, y, r, p)) { points.push([x, y]); return { points, hit: { x, y, pegId: p.id } }; }
    }
    if (boat) {
      const nearEnd = [-1, 1].some(s => Math.hypot(x - (boat.x + s * boat.endOffset), y - boat.endY) < r + boat.endR);
      if (nearEnd || (y + r > boat.y && Math.abs(x - boat.x) <= boat.endOffset)) {
        points.push([x, y]);
        return { points, hit: { x, y, pegId: null } };
      }
    }
    if (y - r > LOST_Y) break;
    if (t >= nextSample) { points.push([x, y]); nextSample += every; }
  }
  return { points, hit: null };
}

/**
 * The long aim guide (Owl Eye): a ghost ball flown through a copy of the
 * world, bouncing off pegs, for up to `maxT` seconds or until it leaves the
 * board or lands in the boat. Moving pegs keep moving in the copy.
 */
export function predictLongPath(
  w: World, x: number, y: number, vx: number, vy: number, maxT = 2.4, every = 1 / 30, r: number = PHYS.ballR,
): Array<[number, number]> {
  const pegs = w.pegs.map(p => ({ ...p }));
  const ghost: World = {
    t: w.t, balls: [], pegs, rings: w.rings.map(g => ({ ...g })),
    sliders: w.sliders.map(s => ({ ...s })), boat: w.boat ? { ...w.boat } : null, nextBallId: 1,
  };
  const b = addBall(ghost, x, y, vx, vy, r);
  const points: Array<[number, number]> = [[x, y]];
  let t = 0, next = every;
  const ev: PhysEvent[] = [];
  while (t < maxT && b.alive) {
    step(ghost, STEP, ev);
    ev.length = 0;
    t += STEP;
    if (t >= next) { points.push([b.x, b.y]); next += every; }
  }
  points.push([b.x, b.y]);
  return points;
}
