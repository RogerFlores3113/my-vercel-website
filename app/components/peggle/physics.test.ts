import { describe, expect, it } from "vitest";
import {
  PHYS, STEP, WALL_L, WALL_R, LOST_Y,
  addBall, aimVelocity, createWorld, makeBoat, makePeg, predictPath, predictLongPath, step, updateRings,
  type PhysEvent, type World,
} from "./physics";

function run(w: World, seconds: number, stopOn?: (e: PhysEvent) => boolean): PhysEvent[] {
  const all: PhysEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) {
    const ev = step(w);
    all.push(...ev);
    if (stopOn && ev.some(stopOn)) break;
  }
  return all;
}

describe("Coconut Toss physics", () => {
  it("bounces a falling ball off a round peg and reports the hit", () => {
    const w = createWorld();
    const peg = makePeg({ x: 192, y: 200 });
    w.pegs.push(peg);
    // Falling straight down, a little left of the peg's centre.
    const b = addBall(w, 188, 120, 0, 200);
    const ev = run(w, 1, e => e.type === "hit");
    const hit = ev.find(e => e.type === "hit");
    expect(hit && hit.type === "hit" && hit.peg.id).toBe(peg.id);
    // Deflected up and to the left.
    expect(b.vy).toBeLessThan(0);
    expect(b.vx).toBeLessThan(0);
    // No longer overlapping the peg.
    expect(Math.hypot(b.x - peg.x, b.y - peg.y)).toBeGreaterThanOrEqual(b.r + peg.r - 1e-6);
  });

  it("loses energy in a head-on bounce by the peg restitution", () => {
    const w = createWorld();
    w.pegs.push(makePeg({ x: 192, y: 300 }));
    const b = addBall(w, 192, 200, 0, 300);
    let before = 0;
    for (let i = 0; i < 2000; i++) {
      const vy = b.vy;
      const ev = step(w);
      if (ev.some(e => e.type === "hit")) { before = vy; break; }
    }
    expect(before).toBeGreaterThan(0);
    expect(-b.vy / before).toBeGreaterThan(PHYS.restPeg - 0.05);
    expect(-b.vy / before).toBeLessThan(PHYS.restPeg + 0.05);
  });

  it("nudges a dead-centre hit sideways, so a straight drop does not stall on a column", () => {
    const w = createWorld();
    // A column of pegs straight under the launcher, as on boards 1 and 3.
    for (const y of [150, 220, 290, 360, 430]) w.pegs.push(makePeg({ x: 192, y }));
    const b = addBall(w, 192, 60, 0, PHYS.launchSpeed);
    let t = 0;
    while (b.alive && t < 20) { step(w); t += STEP; }
    expect(b.alive).toBe(false);
    expect(t).toBeLessThan(6);
  });

  it("bounces off the side walls", () => {
    const w = createWorld();
    const b = addBall(w, 40, 100, -300, 0);
    const ev = run(w, 0.5, e => e.type === "wall");
    expect(ev.some(e => e.type === "wall")).toBe(true);
    expect(b.vx).toBeCloseTo(300 * PHYS.restWall, 0);
    expect(b.x - b.r).toBeGreaterThanOrEqual(WALL_L);
    const w2 = createWorld();
    const b2 = addBall(w2, 340, 100, 300, 0);
    run(w2, 0.5, e => e.type === "wall");
    expect(b2.vx).toBeLessThan(0);
    expect(b2.x + b2.r).toBeLessThanOrEqual(WALL_R);
  });

  it("bounces off a flat brick and deflects off a tilted one", () => {
    const w = createWorld();
    const brick = makePeg({ x: 192, y: 250, shape: "brick", angle: 0 });
    w.pegs.push(brick);
    const b = addBall(w, 192, 150, 0, 100);
    const ev = run(w, 1, e => e.type === "hit");
    expect(ev.some(e => e.type === "hit" && e.peg.id === brick.id)).toBe(true);
    expect(b.vy).toBeLessThan(0);
    // Straight back up, apart from the small sideways nudge a dead-centre hit gets.
    expect(Math.abs(b.vx)).toBeLessThanOrEqual(PHYS.nudgeMax);
    // Ball rests above the brick's top face.
    expect(b.y + b.r).toBeLessThanOrEqual(250 - PHYS.brickHH + 1e-6);

    // Tilted 45 degrees, rising to the right: the ball is sent left.
    const w2 = createWorld();
    w2.pegs.push(makePeg({ x: 192, y: 250, shape: "brick", angle: -Math.PI / 4 }));
    const b2 = addBall(w2, 192, 150, 0, 100);
    run(w2, 1, e => e.type === "hit");
    expect(b2.vx).toBeLessThan(-20);
  });

  it("hits the brick's end when coming in from the side", () => {
    const w = createWorld();
    w.pegs.push(makePeg({ x: 192, y: 250, shape: "brick", angle: 0 }));
    const b = addBall(w, 120, 250, 300, -40);
    run(w, 0.5, e => e.type === "hit");
    expect(b.vx).toBeLessThan(0);
  });

  it("lets a ball fall out of the bottom", () => {
    const w = createWorld();
    const b = addBall(w, 192, 44, 0, 0);
    let t = 0, lost = false;
    while (t < 5 && !lost) { lost = step(w).some(e => e.type === "lost"); t += STEP; }
    expect(lost).toBe(true);
    expect(b.alive).toBe(false);
    // Free fall from 44 to LOST_Y + r.
    const expected = Math.sqrt(2 * (LOST_Y + b.r - 44) / PHYS.gravity);
    expect(t).toBeGreaterThan(expected - 0.05);
    expect(t).toBeLessThan(expected + 0.05);
  });

  it("catches a ball that drops into the middle of the boat", () => {
    const w = createWorld();
    w.boat = makeBoat({ speed: 0, amp: 0 });
    const b = addBall(w, 192 + 10, 300, 0, 0);
    const ev = run(w, 3, e => e.type === "caught" || e.type === "lost");
    expect(ev.some(e => e.type === "caught")).toBe(true);
    expect(ev.some(e => e.type === "lost")).toBe(false);
    expect(b.alive).toBe(false);
  });

  it("bounces a ball off the boat's end instead of catching it", () => {
    const w = createWorld();
    w.boat = makeBoat({ speed: 0, amp: 0 });
    const end = 192 + w.boat.endOffset;
    addBall(w, end + 3, 300, 0, 0);
    const ev = run(w, 3, e => e.type === "caught" || e.type === "lost");
    expect(ev.some(e => e.type === "boat-end")).toBe(true);
    expect(ev.some(e => e.type === "caught")).toBe(false);
    expect(ev.some(e => e.type === "lost")).toBe(true);
  });

  it("misses the boat when it has slid away", () => {
    const w = createWorld();
    w.boat = makeBoat({ speed: 140, amp: 140, phase: Math.PI / 2 }); // at the right end
    addBall(w, 60, 300, 0, 0);
    const ev = run(w, 3, e => e.type === "caught" || e.type === "lost");
    expect(ev.some(e => e.type === "lost")).toBe(true);
  });

  it("reports a ball stuck between two pegs", () => {
    const w = createWorld();
    // A cradle: two pegs closer than a ball's width, the ball resting on both.
    w.pegs.push(makePeg({ x: 182, y: 300 }), makePeg({ x: 202, y: 300 }));
    const b = addBall(w, 192, 280, 0, 0);
    const ev = run(w, 3, e => e.type === "stuck");
    const stuck = ev.findIndex(e => e.type === "stuck");
    expect(stuck).toBeGreaterThanOrEqual(0);
    expect(b.alive).toBe(true);
    // Not reported for a ball that keeps moving.
    const w2 = createWorld();
    addBall(w2, 192, 44, 0, 0);
    expect(run(w2, 1.2).some(e => e.type === "stuck")).toBe(false);
  });

  it("pops a nearly still ball sooner than a slowly moving one", () => {
    // Resting in a cradle: reported after about 0.8 s, not 1.5 s.
    const w = createWorld();
    w.pegs.push(makePeg({ x: 182, y: 300 }), makePeg({ x: 202, y: 300 }));
    const b = addBall(w, 192, 288, 0, 0);
    let at = -1;
    for (let s = 0; s < 3 / STEP && at < 0; s++) if (step(w).some(e => e.type === "stuck")) at = s * STEP;
    expect(at).toBeGreaterThanOrEqual(PHYS.stuckTimeSlow - 0.05);
    expect(at).toBeLessThan(1.1);
    expect(Math.hypot(b.vx, b.vy)).toBeLessThan(PHYS.stuckSlowSpeed);
    // A ball that keeps moving faster than that, inside the same circle, waits the full time.
    const w2 = createWorld();
    const c = addBall(w2, 192, 200, 0, 0);
    let at2 = -1;
    for (let s = 0; s < 3 / STEP && at2 < 0; s++) {
      c.x = 192; c.y = 200; c.vx = 40; c.vy = 0;
      if (step(w2).some(e => e.type === "stuck")) at2 = s * STEP;
    }
    expect(at2).toBeGreaterThanOrEqual(PHYS.stuckTime - 0.05);
  });

  it("uses a moving peg's velocity in the bounce", () => {
    const still = createWorld();
    still.pegs.push(makePeg({ x: 192, y: 250 }));
    const a = addBall(still, 192, 200, 0, 150);
    run(still, 0.6, e => e.type === "hit");

    const moving = createWorld();
    const p = makePeg({ x: 192, y: 250 });
    moving.pegs.push(p);
    moving.rings.push({ cx: 192 - 40, cy: 250, r: 40, omega: -3, phase: 0, pegIds: [p.id] });
    const b = addBall(moving, 192, 200, 0, 150);
    run(moving, 0.6, e => e.type === "hit");
    // The ring turns anticlockwise: the peg at its right moves up, and flings
    // the ball harder upwards than a still peg does.
    expect(b.vy).toBeLessThan(a.vy - 50);
  });

  it("caps the ball speed", () => {
    const w = createWorld();
    const b = addBall(w, 192, 100, 2000, 0);
    step(w);
    expect(Math.hypot(b.vx, b.vy)).toBeLessThanOrEqual(PHYS.maxSpeed + 1e-6);
  });

  it("aims by degrees from straight down", () => {
    const d = aimVelocity(0);
    expect(d.vx).toBeCloseTo(0);
    expect(d.vy).toBeCloseTo(PHYS.launchSpeed);
    expect(aimVelocity(45).vx).toBeGreaterThan(0);
    expect(aimVelocity(-45).vx).toBeLessThan(0);
  });

  it("predicts the aim guide up to the first peg", () => {
    const w = createWorld();
    const p = makePeg({ x: 192, y: 200 });
    w.pegs.push(p);
    const v = aimVelocity(0);
    const path = predictPath(w, 192, 44, v.vx, v.vy);
    expect(path.hit?.pegId).toBe(p.id);
    const last = path.points[path.points.length - 1];
    expect(last[1]).toBeLessThan(200);
    expect(last[1]).toBeGreaterThan(200 - 2 * PHYS.pegR - 1);
    // Nothing in the way: flies for the whole 1.1 s (or out of the board).
    const empty = createWorld();
    const free = predictPath(empty, 192, 44, 100, 0);
    expect(free.hit).toBeNull();
    expect(free.points.length).toBeGreaterThan(20);
    // The prediction does not touch the world.
    expect(w.balls.length).toBe(0);
  });
});

describe("expansion mechanics", () => {
  it("slides pegs back and forth together", () => {
    const w = createWorld();
    const p = makePeg({ x: 100, y: 200 });
    w.pegs.push(p);
    w.sliders.push({ dx: 40, dy: 0, omega: Math.PI, phase: 0, pegs: [{ id: p.id, bx: 100, by: 200 }] });
    w.t = 0.5;
    updateRings(w);
    expect(p.x).toBeCloseTo(140, 5);
    expect(p.y).toBe(200);
    expect(Math.abs(p.vx)).toBeLessThan(1e-6);
  });

  it("turns ring bricks to follow the circle", () => {
    const w = createWorld();
    const p = makePeg({ x: 0, y: 0, shape: "brick" });
    w.pegs.push(p);
    w.rings.push({ cx: 100, cy: 100, r: 40, omega: 0, phase: 0, pegIds: [p.id] });
    updateRings(w);
    expect(p.x).toBeCloseTo(140, 5);
    expect(p.angle).toBeCloseTo(Math.PI / 2, 5);
  });

  it("lets a burning ball pass through pegs, lighting them", () => {
    const w = createWorld();
    const p = makePeg({ x: 100, y: 120 });
    w.pegs.push(p);
    const b = addBall(w, 100, 90, 0, 200);
    b.pierce = 1;
    const ev: PhysEvent[] = [];
    for (let i = 0; i < 120; i++) step(w, STEP, ev);
    expect(ev.some(e => e.type === "hit")).toBe(true);
    expect(b.y).toBeGreaterThan(130);
    expect(b.vy).toBeGreaterThan(0);
  });

  it("flies the long guide exactly as the real ball goes", () => {
    const mk = () => {
      const w = createWorld();
      for (let i = 0; i < 6; i++) w.pegs.push(makePeg({ id: 900 + i, x: 120 + i * 30, y: 180 + (i % 2) * 40 }));
      return w;
    };
    const ghostPts = predictLongPath(mk(), 150, 60, 40, 200, 1.5, 1 / 30);
    const w = mk();
    const b = addBall(w, 150, 60, 40, 200);
    let t = 0, next = 1 / 30;
    const pts: Array<[number, number]> = [[150, 60]];
    while (t < 1.5 && b.alive) { step(w, STEP); t += STEP; if (t >= next) { pts.push([b.x, b.y]); next += 1 / 30; } }
    pts.push([b.x, b.y]);
    expect(ghostPts.length).toBe(pts.length);
    ghostPts.forEach(([x, y], i) => { expect(x).toBeCloseTo(pts[i][0], 6); expect(y).toBeCloseTo(pts[i][1], 6); });
  });
});
