// The trail: which Coconut Toss boards are cleared, each board's best score
// and stars. Kept in localStorage, so a cleared board stays cleared on the
// next visit. Pure functions over a plain object, so they can be tested.

export const TRAIL_KEY = "rflor-coconut-toss-trail";

export type TrailState = {
  /** One entry per board. */
  cleared: boolean[];
  best: number[];
  stars: number[];
  /** The board the toss scene opens on (the last one played). */
  current: number;
};

type KV = Pick<Storage, "getItem" | "setItem">;

export function emptyTrail(n: number): TrailState {
  return { cleared: new Array(n).fill(false), best: new Array(n).fill(0), stars: new Array(n).fill(0), current: 0 };
}

/** Read the trail for `n` boards; anything missing or malformed reads as not played. */
export function readTrail(n: number, store: KV | null = safeLocal()): TrailState {
  const t = emptyTrail(n);
  try {
    const v = JSON.parse(store?.getItem(TRAIL_KEY) ?? "null");
    if (!v || typeof v !== "object") return t;
    for (let i = 0; i < n; i++) {
      t.cleared[i] = v.cleared?.[i] === true;
      const b = Number(v.best?.[i]);
      t.best[i] = Number.isFinite(b) && b > 0 ? Math.round(b) : 0;
      const s = Number(v.stars?.[i]);
      t.stars[i] = Number.isFinite(s) ? Math.max(0, Math.min(3, Math.round(s))) : 0;
      if (!t.cleared[i]) t.stars[i] = 0;
    }
    const c = Number(v.current);
    t.current = Number.isFinite(c) ? Math.max(0, Math.min(n - 1, Math.round(c))) : 0;
    if (!isUnlocked(t, t.current)) t.current = 0;
  } catch { /* bad JSON or private mode */ }
  return t;
}

export function writeTrail(t: TrailState, store: KV | null = safeLocal()) {
  try { store?.setItem(TRAIL_KEY, JSON.stringify(t)); } catch { /* private mode */ }
}

/** Board 1 is always open; every other one opens when the one before it is cleared. */
export function isUnlocked(t: TrailState, i: number): boolean {
  return i === 0 || t.cleared[i - 1] === true;
}

/** Stars for a cleared board: 1 for clearing it, 2 and 3 at the board's two score marks. */
export function starsFor(score: number, marks: readonly [number, number]): number {
  return score >= marks[1] ? 3 : score >= marks[0] ? 2 : 1;
}

/** A cleared board's result: returns the new state, whether the score is a new best, and the stars before. */
export function recordWin(t: TrailState, i: number, score: number, stars: number) {
  const next: TrailState = { cleared: [...t.cleared], best: [...t.best], stars: [...t.stars], current: t.current };
  const prevStars = t.cleared[i] ? t.stars[i] : 0;
  const newBest = score > t.best[i];
  next.cleared[i] = true;
  next.best[i] = Math.max(t.best[i], score);
  next.stars[i] = Math.max(prevStars, stars);
  return { state: next, newBest, prevStars };
}

/** The sum of every board's best score. */
export function trailScore(t: TrailState): number { return t.best.reduce((a, b) => a + b, 0); }
export function totalStars(t: TrailState): number { return t.stars.reduce((a, b) => a + b, 0); }

function safeLocal(): KV | null {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
}
