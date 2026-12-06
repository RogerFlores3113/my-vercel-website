"use client";

import { useEffect, useRef, useState } from "react";
import type * as PhaserNS from "phaser";
import { GameLoader } from "./GameLoader";
import { GITHUB_URL, LINKEDIN_URL } from "@/app/lib/socialLinks";
import { Modal, EscMenu, TouchControls } from "./GameOverlays";

// ─── Room config (order = left-to-right in the world) ─────────────────────────
// Walk off the right edge of the grove into the lakeshore, and back.
const ROOMS = [
  { key: "grove" },
  { key: "lakeshore" },
] as const;

// The room is laid out against a logical world at least this wide, so a narrow
// (mobile) viewport doesn't compress everything. The camera follows the player
// and scrolls horizontally to the world edges. Wider screens use their own width.
const MIN_WORLD_WIDTH = 1280;

// ONE pixel density: every sprite, tile, sign, prop and the panda is drawn at
// this integer scale (native asset pixel = S screen pixels). Backgrounds use
// their own integer scale so they cover the sky.
const S = 2;

// All refreshed art lives under /public/game.
const G = "/game";

// Panda animations (68x68 frames, facing east; flipX for west). The sitting
// frames face the camera; they keep the facing's flipX so the sit-down turn
// starts from the side the panda was looking.
// `dy` shifts frames vertically (native px) so the feet of every animation sit
// on the same baseline row (46). Land sinks as the panda sits, so it is
// corrected per frame.
const PANDA_ANIMS: Record<string, {
  dir: string; file?: string; frames: number; frameRate: number; repeat: number;
  repeatDelay?: number; dy: number | number[];
}> = {
  Idle:    { dir: "idle",     frames: 8, frameRate: 8,  repeat: -1, dy: 2 },
  Walk:    { dir: "slow_run", frames: 8, frameRate: 12, repeat: -1, dy: 1 },
  Run:     { dir: "run",      frames: 8, frameRate: 15, repeat: -1, dy: 1 },
  Jump:    { dir: "jump",     frames: 8, frameRate: 10, repeat: 0,  dy: 0 },
  Land:    { dir: "land",     frames: 4, frameRate: 16, repeat: 0,  dy: [0, -3, -3, -4] },
  // Idle for a while: turn to the camera and sit (feet on row 44, like Idle).
  SitDown: { dir: "sit_down", file: "south", frames: 3, frameRate: 7, repeat: 0,  dy: 2 },
  Sit:     { dir: "sit",      file: "south", frames: 8, frameRate: 6, repeat: -1, repeatDelay: 900, dy: 2 },
};
// Normalised panda frame canvas. Source columns >= 57 only ever hold tail
// pixels that wrapped around the frame edge (still the case in a few slow_run
// and jump frames; run's tails were repaired and have nothing there), so they
// are dropped for every animation.
const PANDA_W = 60, PANDA_H = 68, PANDA_SRC_W = 57;

// Falling petals: 16x16 frames, 6-frame tumbling loops (pink petals, green leaves).
const PETAL_FRAMES = 6;

function padN(n: number) { return String(n).padStart(3, "0"); }

// ─── Lakeshore (room 1) art ───────────────────────────────────────────────────
// Walkable parts of the shrine (props/shrine.png, 200x202): the art row a
// plank's walking surface sits on, and the plank's width as a fraction of the
// art's width. Rows were measured on the art; `bare` surfaces get no plank
// (the stone plinth is walkable as drawn).
const SHRINE_TIERS: Array<{ row: number; wFrac: number; bare?: boolean }> = [
  { row: 176, wFrac: 0.76, bare: true },   // plinth top
  { row: 66,  wFrac: 0.5 },                // lower roof, under the upper storey
  { row: 36,  wFrac: 0.34 },               // upper roof
];
// Arrow signposts (props/sign-arrow-{right,left}.png, 48x64): a three-plank
// board on a post. The board is too small for a two-line label, so it is
// grown: KEEP_ROWS more rows in the middle plank (the arrow tip row is
// repeated in the arrowhead columns so the point stays sharp), and columns
// tiled in from a clean strip of planks. Columns and rows are measured on the art.
type ArrowSpec = {
  tipCols: [number, number];    // arrowhead columns (repeat the tip row there)
  tipRow: number;
  plankRows: [number, number];  // middle-plank rows repeated in the board columns
  insertAt: number;             // first inserted column
  chunk: [number, number];      // clean plank columns tiled into the gap
  band: [number, number];       // board rows (top and bottom outline included)
  face: [number, number];       // clear face columns, before widening
  bolts: [number, number, number]; // bolt columns [from, to) and a clean column to copy over them
};
const ARROW_SPECS: Record<"left" | "right", ArrowSpec> = {
  right: { tipCols: [30, 48], tipRow: 29, plankRows: [27, 31], insertAt: 26, chunk: [26, 30],
           band: [21, 37], face: [10, 30], bolts: [20, 26, 14] },
  left:  { tipCols: [0, 18],  tipRow: 29, plankRows: [27, 31], insertAt: 21, chunk: [18, 22],
           band: [21, 37], face: [18, 38], bolts: [22, 28, 28] },
};

// Pixel font for in-game text. layout.tsx puts Pixelify Sans on <body> as the
// CSS variable --font-pixel (next/font hashes the family name), so resolve it
// at runtime and wait for it before Phaser rasterises any text.
const PIXEL_FONT_FALLBACK = '"Pixelify Sans", monospace';
async function loadPixelFont(): Promise<string> {
  let family = PIXEL_FONT_FALLBACK;
  try {
    const v = getComputedStyle(document.body).getPropertyValue("--font-pixel").trim();
    if (v) family = `${v}, monospace`;
    await Promise.race([
      Promise.all([document.fonts.load(`16px ${family}`), document.fonts.ready]),
      new Promise(r => setTimeout(r, 2500)),
    ]);
  } catch { /* fall back silently */ }
  return family;
}

// ─── Crisp pixel text ─────────────────────────────────────────────────────────
// Canvas text is anti-aliased and Pixelify's stems land between pixels, so in-game
// text is rasterised to hard pixels and drawn with nearest filtering. It is
// rasterised at TR times Pixelify's native grid (11px ≈ one font pixel per
// canvas pixel) and drawn at S / TR, so a font pixel is still one art pixel on
// screen, but the threshold keeps counters open (at 1x they merge and letters
// blob) and the outline is one screen pixel instead of a whole art pixel.
// Metrics (w, h, capMid) are in art pixels; canvases are TR times that.
const TEXT_PX   = 11;
const TEXT_ASC  = 8;   // rows above the baseline in a line box (cap height is 7)
const TEXT_DESC = 3;   // rows below it (descenders are 2)
const TEXT_LINE = TEXT_ASC + TEXT_DESC;
const TR        = 2;   // text canvas pixels per art pixel

const CREAM   = "#f5eecc";
const OUTLINE = "#22180f";
const INK     = "#2a2118";

type PixelTextOpts = {
  fill?: string;
  outline?: string | null;
  maxWidth?: number;            // wrap (and balance) lines to this many art px
  align?: "left" | "center";
  shear?: number;               // rows per column, to sit on a tilted board
};
type PixelText = {
  canvas: HTMLCanvasElement;    // TR * w by TR * h
  w: number; h: number;         // art px
  capMid: number;               // art row of the first line's cap-height centre
};

function hexRgb(s: string): [number, number, number] {
  return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
}

// Nearest-neighbour upscale of art-resolution pixels to text resolution, so
// art and text can share one canvas (drawn at S / TR).
function upscaleArt(src: HTMLCanvasElement, f = TR): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.width * f; c.height = src.height * f;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// Pixelify's pixel grid is offset from the pen position by a fraction of a
// pixel, so a glyph drawn at a whole-pixel x smears each stem over three
// pixels and the threshold fattens it. Find, per glyph, the x phase at which
// its edges land on pixel boundaries (fewest partly covered pixels).
const PHASES = [0, 0.25, 0.5, 0.75];
const phaseCache = new Map<string, number>();
function glyphPhase(font: string, ch: string): number {
  const k = `${font}|${ch}`;
  let best = phaseCache.get(k);
  if (best !== undefined) return best;
  best = 0;
  if (ch.trim()) {
    const size = TEXT_PX * TR, cw = size * 2, chh = size * 2;
    const c = document.createElement("canvas");
    c.width = cw; c.height = chh;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    let bestN = Infinity;
    for (const ph of PHASES) {
      ctx.clearRect(0, 0, cw, chh);
      ctx.font = `${size}px ${font}`;
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "#fff";
      ctx.fillText(ch, 4 + ph, size * 1.4);
      const d = ctx.getImageData(0, 0, cw, chh).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 16 && d[i] < 240) n++;
      if (n < bestN) { bestN = n; best = ph; }
    }
  }
  phaseCache.set(k, best);
  return best;
}

// Hand-drawn glyphs (text-resolution rows, '#' = ink) for letters that the
// threshold breaks at this size: Pixelify's "a" has a 1px foot that comes
// loose from the bowl and reads as "o.", its "T" curls at both ends and reads
// as "7", and its apostrophe slants like a backtick. Column 0 is the original
// glyph's left ink edge; `top` is how many rows above the baseline row 0 sits
// (x-height 10, cap height 14).
// `adv` (text px) overrides the advance where the drawn glyph is narrower.
const GLYPH_BITMAPS: Record<string, { top: number; rows: string[]; adv?: number }> = {
  a: { top: 10, rows: [
    "..########..",
    "..########..",
    "###.....##..",
    "##......##..",
    "##......##..",
    "##......##..",
    "##......##..",
    "##......##..",
    "..##########",
    "..##########",
  ] },
  T: { top: 14, rows: [
    "##########",
    "##########",
    ...Array.from({ length: 12 }, () => "....##...."),
  ] },
  "'": { top: 14, rows: ["##", "##", "##", "##", "##", "##"] },
  // C, c, G, S and e: Pixelify's openings are one art pixel, which the
  // outline fills ("ESC" read "ES0", "CLOCK" "OLOOK"); these keep them two or
  // more art pixels open. E: plain bars, no hooked ends (read as a euro sign).
  C: { top: 14, rows: [
    "..########",
    "..########",
    "###.......",
    ...Array.from({ length: 8 }, () => "##........"),
    "###.......",
    "..########",
    "..########",
  ] },
  c: { top: 10, rows: [
    "..######..",
    "..######..",
    "###.......",
    "##........",
    "##........",
    "##........",
    "##........",
    "###.......",
    "..######..",
    "..######..",
  ] },
  E: { top: 14, rows: [
    "##########",
    "##########",
    "##........", "##........", "##........", "##........",
    "########..",
    "########..",
    "##........", "##........", "##........", "##........",
    "##########",
    "##########",
  ] },
  G: { top: 14, rows: [
    "..########",
    "..########",
    "###.......",
    "##........",
    "##........",
    "##........",
    "##....####",
    "##....####",
    "##......##",
    "##......##",
    "##......##",
    "###.....##",
    "..########",
    "..########",
  ] },
  S: { top: 14, rows: [
    "..########",
    "..########",
    "###.......",
    "##........",
    "##........",
    "###.......",
    "..######..",
    "..######..",
    ".......###",
    "........##",
    "........##",
    ".......###",
    "########..",
    "########..",
  ] },
  e: { top: 10, rows: [
    "..######..",
    "..######..",
    "###....###",
    "##......##",
    "##########",
    "##########",
    "##........",
    "###.......",
    "..######..",
    "..######..",
  ] },
  // B: square left corners with the middle bar joined to the stem (Pixelify's
  // rounded corner and loose bar read "Because" as "Gecause"). Z and 5:
  // Pixelify's read as "2" and "S". j: Pixelify's has no dot and no
  // descender, so it reads as a small "J".
  B: { top: 14, rows: [
    "########..",
    "########..",
    "##.....###",
    "##......##",
    "##......##",
    "##.....###",
    "########..",
    "########..",
    "##.....###",
    "##......##",
    "##......##",
    "##.....###",
    "########..",
    "########..",
  ] },
  Z: { top: 14, rows: [
    "##########",
    "##########",
    "........##",
    "........##",
    "......##..",
    "......##..",
    "....##....",
    "....##....",
    "..##......",
    "..##......",
    "##........",
    "##........",
    "##########",
    "##########",
  ] },
  "5": { top: 14, rows: [
    "##########",
    "##########",
    "##........",
    "##........",
    "##........",
    "##........",
    "########..",
    "########..",
    ".......###",
    "........##",
    "##......##",
    "###....###",
    "..######..",
    "..######..",
  ] },
  j: { top: 14, adv: 8, rows: [
    "....##",
    "....##",
    "......",
    "......",
    ...Array.from({ length: 10 }, () => "....##"),
    "##..##",
    "##..##",
    "..###.",
    "..##..",
  ] },
  // Parentheses: Pixelify's zigzag pair reads as "<>" and merges with "-".
  "(": { top: 14, rows: [
    "..##", "..##", "###.",
    ...Array.from({ length: 10 }, () => "##.."),
    "###.", "..##", "..##",
  ] },
  ")": { top: 14, rows: [
    "##..", "##..", ".###",
    ...Array.from({ length: 10 }, () => "..##"),
    ".###", "##..", "##..",
  ] },
  '"': { top: 14, rows: Array.from({ length: 6 }, () => "##..##") },
};
// Left ink edge of a glyph drawn at its phase, in text px from the pen.
const inkLeftCache = new Map<string, number>();
function glyphInkLeft(font: string, ch: string): number {
  const k = `${font}|${ch}`;
  let v = inkLeftCache.get(k);
  if (v !== undefined) return v;
  const size = TEXT_PX * TR, cw = size * 2, chh = size * 2;
  const c = document.createElement("canvas");
  c.width = cw; c.height = chh;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.font = `${size}px ${font}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#fff";
  ctx.fillText(ch, 4 + glyphPhase(font, ch), size * 1.4);
  const d = ctx.getImageData(0, 0, cw, chh).data;
  v = 0;
  outer: for (let x = 0; x < cw; x++) for (let y = 0; y < chh; y++)
    if (d[(y * cw + x) * 4 + 3] >= 128) { v = x - 4; break outer; }
  inkLeftCache.set(k, v);
  return v;
}

function rasterPixelText(font: string, text: string, o: PixelTextOpts = {}): PixelText {
  const ASC = TEXT_ASC * TR, LINE = TEXT_LINE * TR, M = 2 * TR;
  const scratch = document.createElement("canvas");
  const ctx = scratch.getContext("2d", { willReadFrequently: true })!;
  const setFont = () => { ctx.font = `${TEXT_PX * TR}px ${font}`; };
  setFont();
  // Advances snap to whole art pixels (as at 1x), so text keeps its old
  // width; each glyph is then placed at its own sub-pixel phase (glyphPhase).
  const advCache = new Map<string, number>();
  const adv = (ch: string) => {
    let a = advCache.get(ch);
    if (a === undefined) {
      a = GLYPH_BITMAPS[ch]?.adv
        ?? (Math.round(ctx.measureText(ch).width / TR) + (ch === " " ? 1 : 0)) * TR;
      advCache.set(ch, a);
    }
    return a;
  };
  const widthOf = (s: string) => [...s].reduce((a, ch) => a + adv(ch), 0);

  let lines = text.split("\n");
  if (o.maxWidth) {
    const max0 = o.maxWidth * TR;
    const words = text.split(/\s+/).filter(Boolean);
    const wrap = (max: number) => {
      const out: string[] = [];
      let cur = "";
      for (const w of words) {
        const next = cur ? `${cur} ${w}` : w;
        if (cur && widthOf(next) > max) { out.push(cur); cur = w; } else cur = next;
      }
      if (cur) out.push(cur);
      return out;
    };
    const n = wrap(max0).length;
    // Balanced breaks over the same number of lines: the most even line
    // widths, never a line ending on a dangling short word ("…fruit? A /
    // blood orange."), and a light preference for breaking after punctuation.
    const ws = words.map(widthOf), sp = adv(" ");
    const total = ws.reduce((a, b) => a + b, 0) + sp * (words.length - 1);
    const lineW = (j: number, i: number) => {
      let w = sp * (i - j - 1);
      for (let q = j; q < i; q++) w += ws[q];
      return w;
    };
    const DANGLE = /^(a|an|the|to|of|I|&)$/i;
    const cost = (j: number, i: number, last: boolean) => {
      const w = lineW(j, i);
      if (w > max0 && i - j > 1) return Infinity;
      let c = (w / total) ** 2;
      if (!last && DANGLE.test(words[i - 1])) c += 1;
      if (!last && /[?.!,:;]$/.test(words[i - 1])) c -= 0.05;
      return c;
    };
    const m = words.length;
    const best: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(Infinity));
    const from: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(-1));
    best[0][0] = 0;
    for (let k = 1; k <= n; k++) for (let i = 1; i <= m; i++) for (let j = k - 1; j < i; j++) {
      if (!Number.isFinite(best[k - 1][j])) continue;
      const c = best[k - 1][j] + cost(j, i, i === m);
      if (c < best[k][i]) { best[k][i] = c; from[k][i] = j; }
    }
    if (Number.isFinite(best[n][m])) {
      const out: string[] = [];
      for (let k = n, i = m; k > 0; k--) { const j = from[k][i]; out.unshift(words.slice(j, i).join(" ")); i = j; }
      lines = out;
    } else lines = wrap(max0);
  }

  const lw = lines.map(widthOf);
  const maxW = Math.max(1, ...lw);
  // Tilted boards: each glyph steps up/down as a whole, by whole art pixels
  // (pixel-art style), so letters stay intact while the line follows the board.
  const shear = o.shear ?? 0;
  const dyAt = (cx: number) => Math.round(shear * (cx - maxW / 2) / TR) * TR;
  const extra = Math.max(Math.abs(dyAt(0)), Math.abs(dyAt(maxW)));
  const W = maxW + 2 * M;
  const H = lines.length * LINE + 2 * M + 2 * extra;
  scratch.width = W; scratch.height = H;
  setFont();
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "alphabetic";
  lines.forEach((ln, i) => {
    let x = (o.align === "center" ? Math.floor((maxW - lw[i]) / (2 * TR)) * TR : 0);
    const base = M + extra + i * LINE + ASC;
    const chars = [...ln];
    chars.forEach((ch, j) => {
      const a = adv(ch);
      // On a tilted board each glyph steps by itself, which can drop a capital
      // to x-height next to its neighbour ("Projects" read as "projects"): a
      // capital steps with the letter after it.
      const nx = chars[j + 1];
      const dy = /[A-Z]/.test(ch) && nx && /[a-z]/.test(nx)
        ? dyAt(x + a + adv(nx) / 2) : dyAt(x + a / 2);
      const bm = GLYPH_BITMAPS[ch];
      if (bm) {
        const gx = M + x + glyphInkLeft(font, ch), gy = base + dy - bm.top;
        bm.rows.forEach((row, r) => {
          for (let q = 0; q < row.length; q++) if (row[q] === "#") ctx.fillRect(gx + q, gy + r, 1, 1);
        });
      } else ctx.fillText(ch, M + x + glyphPhase(font, ch), base + dy);
      x += a;
    });
  });
  const src = ctx.getImageData(0, 0, W, H).data;
  const mask = new Uint8Array(W * H);
  let l = W, r = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (src[(y * W + x) * 4 + 3] >= 128) {
      mask[y * W + x] = 1;
      if (x < l) l = x;
      if (x > r) r = x;
    }
  }
  if (r < 0) { l = 0; r = 0; }
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? mask[y * W + x] : 0);

  // Crop horizontally to the ink (+1px outline each side), padded to whole art
  // pixels (the spare column split evenly where it can); keep whole line boxes
  // vertically (one art row cropped top and bottom).
  const inkW = r - l + 3;
  const ow = Math.ceil(inkW / TR) * TR, oh = H - 2 * TR;
  const padL = 1 + ((ow - inkW) >> 1);
  const out = document.createElement("canvas");
  out.width = ow; out.height = oh;
  const octx = out.getContext("2d")!;
  const img = octx.createImageData(ow, oh);
  const F = hexRgb(o.fill ?? CREAM);
  const O = o.outline === null ? null : hexRgb(o.outline ?? OUTLINE);
  for (let q = 0; q < ow; q++) {
    for (let y = 0; y < oh; y++) {
      const sx = q + l - padL, sy = y + TR;
      let rgb: [number, number, number] | null = null;
      if (at(sx, sy)) rgb = F;
      // 4-neighbour outline: one screen pixel, with notched corners, so the
      // letters stay light (8-neighbour squares them off and reads heavier).
      else if (O && (at(sx - 1, sy) || at(sx + 1, sy) || at(sx, sy - 1) || at(sx, sy + 1))) rgb = O;
      if (!rgb) continue;
      const k = (y * ow + q) * 4;
      img.data[k] = rgb[0]; img.data[k + 1] = rgb[1]; img.data[k + 2] = rgb[2]; img.data[k + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  // First line's baseline is scratch row M+extra+ASC → out row TR+extra+ASC,
  // i.e. art row 1 + extra/TR + TEXT_ASC; the cap spans 7 art rows above it.
  return { canvas: out, w: ow / TR, h: oh / TR, capMid: extra / TR + 1 + TEXT_ASC - 3.5 };
}

// Text on a dark translucent plate with cut corners (HUD, edge cues), so it
// reads over pale sky or busy dirt. The plate is art pixels (rim and corner
// cuts one art pixel), built at text resolution.
type Plate = { padX?: number; padY?: number; alpha?: number };
function platePixelText(t: PixelText, p: Plate = {}): PixelText {
  const px = p.padX ?? 3, py = p.padY ?? 1, a = p.alpha ?? 0.62;
  const w = t.w + 2 * px, h = t.h + 2 * py;
  const c = document.createElement("canvas");
  c.width = w * TR; c.height = h * TR;
  const ctx = c.getContext("2d")!;
  const rect = (x: number, y: number, rw: number, rh: number) => ctx.fillRect(x * TR, y * TR, rw * TR, rh * TR);
  // Rim one step darker than the fill; corners cut by one pixel.
  ctx.fillStyle = `rgba(20, 14, 10, ${Math.min(1, a + 0.2)})`;
  rect(1, 0, w - 2, 1); rect(1, h - 1, w - 2, 1);
  rect(0, 1, 1, h - 2); rect(w - 1, 1, 1, h - 2);
  ctx.fillStyle = `rgba(20, 14, 10, ${a})`;
  rect(1, 1, w - 2, h - 2);
  ctx.drawImage(t.canvas, px * TR, py * TR);
  return { canvas: c, w, h, capMid: t.capMid + py };
}

// ─── Sign boards, widened so a legible label fits with room to spare ──────────
// The 64x80 sign art has ~30px of clear board, too little for a 7px-cap label.
// Each board is lengthened by tiling a clean strip of its own planks into it
// (following the board's tilt) and sliding the far end, and anything hanging
// from it, outward. The post stays where it was.
type SignSpec = {
  key: string;
  n: number;                                  // columns added
  insertLeft: boolean;                        // grow the left end instead of the right
  split: number;                              // first inserted column (output px)
  chunk: [number, number];                    // source columns tiled into the gap
  band: [number, number];                     // source rows copied for each tiled column
  move: [number, number, number, number];     // source rect that slides with the far end
  slope: number;                              // board tilt, rows per column
  post: number;                               // post centre column (output px)
  label: [number, number];                    // label centre: column, cap-centre row (output px)
  top: number;                                // board's top edge row above the label
  pad: number;                                // transparent rows under the grass tuft
};
const SIGN_SPECS: Record<string, SignSpec> = {
  landing:  { key: "sign-about",    n: 28, insertLeft: false, split: 46, chunk: [47, 50], band: [10, 41],
              move: [46, 0, 64, 55], slope: 0,      post: 32, label: [52, 28], top: 15, pad: 7 },
  projects: { key: "sign-projects", n: 22, insertLeft: false, split: 41, chunk: [41, 46], band: [10, 45],
              move: [41, 0, 64, 50], slope: -0.145, post: 32, label: [41, 25], top: 13, pad: 7 },
  // Clear plank face runs from the left vine (col 22) to the right border;
  // widened 8 columns so the hanging lantern clears the label.
  about:    { key: "sign-now",      n: 8,  insertLeft: false, split: 47, chunk: [42, 47], band: [15, 43],
              move: [47, 0, 64, 55], slope: 0,      post: 32, label: [39, 30], top: 16, pad: 6 },
  reading:  { key: "sign-reading",  n: 22, insertLeft: true,  split: 21, chunk: [22, 27], band: [17, 42],
              move: [0, 0, 21, 52],  slope: -0.2,   post: 54, label: [44, 31], top: 19, pad: 6 },
};

function widenSign(src: CanvasImageSource, s: SignSpec): HTMLCanvasElement {
  const W = 64 + s.n, H = 80;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const A = s.insertLeft ? s.n : 0;            // where the anchored art lands
  const [mx0, my0, mx1, my1] = s.move;
  ctx.drawImage(src, 0, 0, 64, 80, A, 0, 64, 80);
  if (s.n === 0) return c;
  ctx.clearRect(A + mx0, my0, mx1 - mx0, my1 - my0);
  const mdx = s.insertLeft ? mx0 : mx0 + s.n;
  const mdy = my0 + Math.round(s.insertLeft ? -s.slope * s.n : s.slope * s.n);
  ctx.drawImage(src, mx0, my0, mx1 - mx0, my1 - my0, mdx, mdy, mx1 - mx0, my1 - my0);
  const [c0, c1] = s.chunk, [r0, r1] = s.band, k = c1 - c0, bh = r1 - r0 + 1;
  for (let j = 0; j < s.n; j++) {
    let d: number, col: number, home: number;
    if (s.insertLeft) { d = s.split + s.n - 1 - j; col = c1 - 1 - (j % k); home = col + s.n; }
    else              { d = s.split + j;           col = c0 + (j % k);     home = col; }
    const vy = Math.round(s.slope * (d - home));
    ctx.drawImage(src, col, r0, 1, bh, d, r0 + vy, 1, bh);
  }
  return c;
}

type TouchState = { left: boolean; right: boolean; jumpQueued: boolean; actionQueued: boolean };

// Signs whose modal has been opened this session (drives the "unread" marker).
const READ_SIGNS = new Set<string>();
// One-time things that should not repeat when walking back into a room.
const SESSION = { nudged: false, touchHudFaded: false, moreHinted: false };

// ─── PlatformerGame ────────────────────────────────────────────────────────────
export function PlatformerGame() {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef      = useRef<PhaserNS.Game | null>(null);
  // Shared touch-input state read by the Phaser update loop. left/right are
  // held; jumpQueued/actionQueued are one-shots consumed each frame.
  const touchRef = useRef<TouchState>({ left: false, right: false, jumpQueued: false, actionQueued: false });
  // True while a modal or the ESC menu is open: the scene freezes input and
  // the idle dad-joke timer.
  const uiOpenRef = useRef(false);
  const [loading,    setLoading]    = useState(true);
  const [loadError,  setLoadError]  = useState(false);
  const [modal,      setModal]      = useState<string | null>(null);
  const [showEscMenu, setShowEscMenu] = useState(false);
  const [isTouch,    setIsTouch]    = useState(false);
  const modalRef   = useRef<string | null>(null);
  const escMenuRef = useRef(false);

  // Detect touch / small-screen devices so we can show on-screen controls.
  // The Phaser game is keyboard-only otherwise — unplayable on a phone.
  useEffect(() => {
    const check = () => {
      const coarse = window.matchMedia?.("(pointer: coarse)").matches;
      const hasTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
      setIsTouch(Boolean(coarse) || hasTouch || window.innerWidth <= 820);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // Keep refs in sync with overlay state, and hand the keyboard to the page
  // while an overlay is open: Phaser captures (preventDefault) arrows, space
  // and Enter, which would otherwise be swallowed inside the modal.
  useEffect(() => {
    const open = modal !== null || showEscMenu;
    modalRef.current   = modal;
    escMenuRef.current = showEscMenu;
    uiOpenRef.current  = open;
    const game = gameRef.current;
    const kb = game?.input?.keyboard;
    if (game && kb) {
      kb.enabled = !open;
      if (!open) {
        // Keys pressed/released while disabled (e.g. the Enter that opened
        // the modal) would otherwise stay stuck "down".
        for (const s of game.scene.getScenes(true)) s.input.keyboard?.resetKeys();
      }
    }
  }, [modal, showEscMenu]);

  // ESC: "game-esc" closes the modal if open, else closes the ESC menu if open,
  // else opens it. Escape is read here on window (not via Phaser) so it works
  // whatever has focus and whether or not Phaser's keyboard is enabled. The
  // touch pause button dispatches the same event. Reads refs so a second
  // handler for the same keypress is harmless.
  useEffect(() => {
    const onEsc = () => {
      if (modalRef.current !== null) { setModal(null); return; }
      if (escMenuRef.current)        { setShowEscMenu(false); return; }
      setShowEscMenu(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.repeat) window.dispatchEvent(new CustomEvent("game-esc"));
    };
    window.addEventListener("game-esc", onEsc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("game-esc", onEsc);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Open modal event from Phaser
  useEffect(() => {
    const onOpen = (e: Event) =>
      setModal((e as CustomEvent<{ modalId: string }>).detail.modalId);
    window.addEventListener("open-modal", onOpen);
    return () => window.removeEventListener("open-modal", onOpen);
  }, []);

  // Open social link (Phaser can't call window.open directly — popup blockers)
  useEffect(() => {
    const onSocial = (e: Event) => {
      const { url } = (e as CustomEvent<{ url: string }>).detail;
      window.open(url, "_blank", "noopener,noreferrer");
    };
    window.addEventListener("open-social", onSocial);
    return () => window.removeEventListener("open-social", onSocial);
  }, []);

  // ── Phaser ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (gameRef.current) return;
    if (!containerRef.current) return;

    let aborted = false;
    let relayoutTimer = 0;

    Promise.all([import("phaser"), loadPixelFont()]).then(([Phaser, PIXEL_FONT]) => {
      if (aborted || gameRef.current || !containerRef.current) return;

      // ── Room layout ───────────────────────────────────────────────────────────
      // x positions are [fraction of the world width, px offset]: most things
      // hang off the room's centrepiece (x = [0.5, dx]) so the composition is
      // the same on every screen, and wider worlds get more scenery at the edges.
      // `top` is a plank's walking surface, px above the grass line. A jump
      // clears ~90px (JUMP_VY 600, gravity 2000), so each step up is <= 76.
      type X = [number, number];
      // `tree` planks move with the hero tree when it is sunk (see create());
      // `support` draws what holds a plank up: a wooden post down to the grass,
      // or a branch stub reaching back to the trunk on the left or right.
      type PlatformDef = {
        x: X; top: number; w: number; bare?: boolean; tree?: boolean;
        support?: "post" | "stub-l" | "stub-r" | "brace-l" | "brace-r";
      };
      type SignDef   = { x: X; modalId: string };
      type SocialDef = { xFrac: number; url: string; label: string };
      type RoomTheme = {
        name: string;
        platforms: PlatformDef[];
        signs: SignDef[];
        socials?: SocialDef[];
        spawn?: { x: X; top: number };      // first visit only
        exit: { to: number; side: "left" | "right"; label: string };
      };
      const SOCIALS: SocialDef[] = [
        { xFrac: 0.25, url: LINKEDIN_URL, label: "LinkedIn" },
        { xFrac: 0.50, url: GITHUB_URL,   label: "GitHub"   },
        { xFrac: 0.75, url: "mailto:rflores3113@gmail.com", label: "Email" },
      ];

      const THEMES: RoomTheme[] = [
        { // 0 grove — the hero rhododendron at misty dawn
          name: "grove",
          spawn: { x: [0.5, -10], top: 286 },
          platforms: [
            // A low hop in the bamboo by the prayer flags, on a stake
            { x: [0, 72],      top: 66,  w: 84, support: "post" },
            // Up the tree, zigzagging round the trunk (each step <= 72):
            // the root mound, the low left branch, the right dome, the fork
            // (spawn), the middle tier and the perch in the top dome.
            { x: [0.5, 72],    top: 76,  w: 60,  tree: true },
            { x: [0.5, -60],   top: 148, w: 80,  tree: true, support: "stub-r" },
            { x: [0.5, 110],   top: 218, w: 72,  tree: true, support: "stub-l" },
            { x: [0.5, -10],   top: 286, w: 96,  tree: true },
            { x: [0.5, 78],    top: 354, w: 84,  tree: true, support: "stub-l" },
            { x: [0.5, -24],   top: 418, w: 100, tree: true, support: "stub-r" },
          ],
          signs: [
            { x: [0.5, -360], modalId: "landing"  },
            { x: [0.5, 290],  modalId: "projects" },
          ],
          socials: SOCIALS,
          exit: { to: 1, side: "right", label: "Lakeshore" },
        },
        { // 1 lakeshore — a pavilion by the water
          name: "lakeshore",
          platforms: [
            // The plinth and the two roofs are added from SHRINE_TIERS (tops 48,
            // 268, 328). Either side climbs to the lower roof by its eave, up
            // two planks on stilts:
            { x: [0.5, -240],  top: 116, w: 64, support: "post" },
            { x: [0.5, -214],  top: 182, w: 64, support: "post" },
            { x: [0.5, -164],  top: 236, w: 56, support: "brace-r" },   // on the left eave tip
            { x: [0.5, 240],   top: 116, w: 64, support: "post" },
            { x: [0.5, 214],   top: 182, w: 64, support: "post" },
            { x: [0.5, 170],   top: 236, w: 56, support: "brace-l" },  // right eave tip, clear of the lantern
          ],
          signs: [
            { x: [0.5, -380], modalId: "about"   },
            { x: [0.5, 400],  modalId: "reading" },
          ],
          socials: SOCIALS,
          exit: { to: 0, side: "left", label: "Grove" },
        },
      ];
      const atX = (x: X, width: number) => Math.round(x[0] * width + x[1]);

      const SIGN_NAMES: Record<string, string> = {
        landing: "About Me", projects: "Projects", about: "Now", reading: "Reading",
      };
      // 32x32 badges sit in the 56x56 stone frame's opening at (12, 12),
      // i.e. centred on it; both are drawn at S.
      const SOCIAL_BADGE: Record<string, string> = {
        LinkedIn: "badge-linkedin-32", GitHub: "badge-github-32", Email: "badge-email-32",
      };
      // ── RoomScene — all shared room logic ─────────────────────────────────────
      class RoomScene extends Phaser.Scene {
        private player!:  Phaser.Physics.Arcade.Sprite;
        private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
        private wasd!: {
          left:  Phaser.Input.Keyboard.Key;
          right: Phaser.Input.Keyboard.Key;
          up:    Phaser.Input.Keyboard.Key;
          down:  Phaser.Input.Keyboard.Key;
        };
        private jumpKey!:  Phaser.Input.Keyboard.Key;
        private enterKey!: Phaser.Input.Keyboard.Key;
        private shiftKey!: Phaser.Input.Keyboard.Key;

        // Signs (modals)
        private signDefs:  Array<{ x: number; modalId: string; name: string }> = [];
        private signHints: Phaser.GameObjects.Image[] = [];
        private signHintShown: boolean[] = [];
        private unreadMarks: Array<Phaser.GameObjects.Image | null> = [];
        private activeSignIdx = -1;
        // World rects [x0, y0, x1, y1] of each sign's label plus the badge /
        // keycap slot above it, which the speech bubble keeps clear of.
        private signRects: Array<[number, number, number, number]> = [];
        // World rects of the planks' boards (bubbles prefer to leave them clear).
        private plankRects: Array<[number, number, number, number]> = [];
        // World rects of the label text on each sign board (as signDefs).
        private signLabelRects: Array<[number, number, number, number]> = [];
        // Screen y of the top of the touch buttons / contact dock (Infinity
        // without them), re-read from the DOM now and then.
        private touchTop = Infinity;
        private touchTopAt = -Infinity;
        // Off-screen sign cues (narrow screens): "< About Me" / "Reading >"
        private edgeCues: { left: Phaser.GameObjects.Image | null; right: Phaser.GameObjects.Image | null } =
          { left: null, right: null };
        // Same for the social tiles, on the stone row: "< LinkedIn" / "Email >"
        private socialCues: { left: Phaser.GameObjects.Image | null; right: Phaser.GameObjects.Image | null } =
          { left: null, right: null };
        // World y of the sign cues' lane (cap centre), on the soil under the grass.
        private cueLaneY = 0;
        private readonly CUE_H = 13 * S;      // a plated cue's height (world px at zoom 1)
        private readonly LS_CUE_Y = 72;       // landscape: cue lane, screen px under the HUD
        // Builds (once) a plated cue texture for a label; set in create().
        private cueTex: ((key: string, s: string) => void) | null = null;
        // The exit signpost: board centre and extent (world x), its chevron
        // and its keycap.
        private exitPost: {
          x: number; l: number; r: number;
          chevron: Phaser.GameObjects.Image; hint: Phaser.GameObjects.Image; shown: boolean;
        } | null = null;
        // Native px the hero tree is sunk into the grass (tall views).
        private treeSink = 0;
        // The shrine's top roof: its finial's x and the roof plank's surface
        // (world). The panda shuffles off the finial before sitting there.
        private finial: { x: number; y: number } | null = null;
        private roomStart = 0;
        private hintUntil = 0;
        // Social badges
        private socialLinks: Array<{ x: number; url: string; label: string }> = [];
        private activeSocial = -1;
        // HUD
        private hud: Phaser.GameObjects.Image | null = null;
        private hudFadesOnMove = false;
        private hudFaded = false;
        // State
        private transitioning = false;
        private entryFromLeft = true;
        private platforms!: Phaser.Physics.Arcade.StaticGroup;
        private worldW = 0; // logical world width (>= viewport); camera scrolls across it
        private groundY = 0;
        private zoom = 1;
        // Landscape phones (short and wide, touch): the world is laid out as on a
        // taller screen and the camera scrolls vertically. At rest it shows the
        // ground just above the touch buttons; climbing scrolls up to the crown
        // and roofs. Contacts move to a dock between the buttons (DOM) and the
        // edge cues sit at the top, under the HUD.
        private landscape = false;
        private worldH = 0;
        private restScroll = 0;
        private camTarget = 0;        // landscape: the dead-zone's held scroll
        private camY = 0;
        // Top of the hero tree's crown per world column (birds climb over it).
        private crownTops: { x: number; tops: number[] } | null = null;
        private wasOnGround = false;
        private landUntil = 0;
        private textSeq = 0;
        // Ambient
        private butterflies: Array<{ spr: Phaser.GameObjects.Sprite; vx: number; baseY: number; phase: number }> = [];
        // Petals drifting down from the rhododendron canopy; respawn at a
        // random canopy pixel (world px) once they sink into the grass.
        private petals: Array<{
          spr: Phaser.GameObjects.Sprite;
          x0: number; y: number; age: number; wait: number;
          vy: number; drift: number; amp: number; freq: number; phase: number;
        }> = [];
        private petalSpawns: Array<[number, number]> = [];
        // Sky life: swallows (alone or in twos and threes) and now and then a
        // heron cross the top of the sky.
        private birds: Array<{
          spr: Phaser.GameObjects.Sprite; kind: "swallow" | "heron";
          x: number; vx: number; baseY: number; amp: number; freq: number; phase: number;
          mode: "flap" | "glide" | "swoop"; modeLeft: number; dip: number; lift: number;
        }> = [];
        private nextSwallowAt = 0;
        private nextHeronAt = 0;
        private skyBand: [number, number] = [0, 0];      // world y range for bird centres
        private firstVisit = true;
        private sitState: "none" | "down" | "sit" = "none";
        // Dad-joke bubble (also carries the one-time "go read a sign" nudge)
        private jokeBubble: Phaser.GameObjects.Image | null = null;
        private jokeShown  = false;
        private nudge: "pending" | "showing" | "done" = "pending";
        private touchLike = false;
        // Hero-tree alpha (native px) and its world top-left, so the bubble
        // can lean out past the crown into open sky.
        private treeMask: { a: Uint8ClampedArray; w: number; h: number; x: number; y: number } | null = null;

        private lastInputTime = 0;   // ms timestamp of last input (set to scene start in create)
        private readonly IDLE_DELAY  = 3000;  // ms before the panda sits down
        private readonly JOKE_DELAY  = 10000; // ms idle before the dad joke
        private readonly NUDGE_DELAY = 3000;  // ms with no input before the one-time nudge
        private readonly BUBBLE_DY   = 34;    // bubble tail tip: just above the panda's head
        private readonly SPEED   = 180;
        private readonly JUMP_VY = -600;

        constructor(
          config: Phaser.Types.Scenes.SettingsConfig,
          protected readonly roomIndex: number
        ) {
          super(config);
        }

        init(data: Record<string, unknown>) {
          this.entryFromLeft  = (data.fromLeft as boolean) !== false;
          this.firstVisit     = data.fromLeft === undefined;
          this.birds          = [];
          this.nextSwallowAt  = 0;
          this.nextHeronAt    = 0;
          this.sitState       = "none";
          this.transitioning  = false;
          this.lastInputTime  = 0;
          this.jokeBubble     = null;
          this.jokeShown      = false;
          this.nudge          = SESSION.nudged ? "done" : "pending";
          this.treeMask       = null;
          this.signDefs       = [];
          this.signHints      = [];
          this.signHintShown  = [];
          this.unreadMarks    = [];
          this.signRects      = [];
          this.plankRects     = [];
          this.signLabelRects = [];
          this.touchTop       = Infinity;
          this.touchTopAt     = -Infinity;
          this.activeSignIdx  = -1;
          this.edgeCues       = { left: null, right: null };
          this.socialCues     = { left: null, right: null };
          this.cueLaneY       = 0;
          this.cueTex         = null;
          this.exitPost       = null;
          this.treeSink       = 0;
          this.finial         = null;
          this.roomStart      = 0;
          this.hintUntil      = 0;
          this.socialLinks    = [];
          this.activeSocial   = -1;
          this.hud            = null;
          this.hudFadesOnMove = false;
          this.hudFaded       = false;
          this.butterflies    = [];
          this.petals         = [];
          this.petalSpawns    = [];
          this.wasOnGround    = false;
          this.landUntil      = 0;
          this.landscape      = false;
          this.worldH         = 0;
          this.restScroll     = 0;
          this.camY           = 0;
          this.camTarget      = 0;
          this.crownTops      = null;
          this.resumeX        = typeof data.resumeX === "number" ? data.resumeX : null;
          if (this.resumeX !== null) this.firstVisit = false;
        }
        private resumeX: number | null = null;

        preload() {
          const img = (key: string, path: string) => {
            if (!this.textures.exists(key)) this.load.image(key, path);
          };
          // Panda frames (raw; normalised into pd-* canvases in create()).
          for (const a of Object.values(PANDA_ANIMS)) {
            for (let i = 0; i < a.frames; i++)
              img(`pdraw-${a.dir}-${i}`, `${G}/panda/${a.dir}/${a.file ?? "east"}_${padN(i)}.png`);
          }
          // Backgrounds
          img("bg-far",  `${G}/bg/sky-mountains.png`);
          img("bg-mid",  `${G}/bg/mid-forest.png`);
          img("bg-near", `${G}/bg/near-foliage.png`);
          img("bg-mid-lake", `${G}/bg/mid-lake.png`);
          // Tiles
          img("tile-grass",    `${G}/tiles/grass.png`);
          img("tile-dirt",     `${G}/tiles/dirt-dark.png`);
          img("tile-stone",    `${G}/tiles/stone-cobble.png`);
          img("tile-platform", `${G}/tiles/platform.png`);
          // Props
          for (const k of ["hero-tree", "shrine", "cairn", "reeds", "boat",
            "sign-arrow-right", "sign-arrow-left", "sign-about", "sign-projects", "sign-now", "sign-reading",
            "fern-a", "fern-b", "mushrooms", "rocks", "flowers-a", "flowers-b",
            "tall-grass", "stone-lantern", "prayer-flags", "fireflies"])
            img(k, `${G}/props/${k}.png`);
          for (const k of ["bamboo_a", "bamboo_b"]) img(k, `${G}/props/bamboo/${k}.png`);
          // Birds: swallow 18x18 (5-frame flap), heron 36x40 (7-frame flap)
          for (let i = 0; i < 5; i++) img(`swallow-${i}`, `${G}/props/birds/swallow/fly_${padN(i)}.png`);
          for (let i = 0; i < 7; i++) img(`heron-${i}`, `${G}/props/birds/heron/fly_${padN(i)}.png`);
          img("swallow-glide", `${G}/props/birds/swallow/glide_000.png`);
          img("swallow-swoop", `${G}/props/birds/swallow/swoop_000.png`);
          img("heron-glide",   `${G}/props/birds/heron/glide_000.png`);
          for (let i = 0; i < 9; i++)
            img(`butterfly-${i}`, `${G}/props/butterfly/f_${padN(i)}.png`);
          // Falling petals / leaves from the rhododendron (6-frame tumbles)
          for (const kind of ["pink", "leaf"])
            for (let i = 0; i < PETAL_FRAMES; i++)
              img(`petal-${kind}-${i}`, `${G}/props/petal/${kind}_f${i}.png`);
          // UI
          for (const k of ["badge-linkedin-32", "badge-github-32", "badge-email-32", "stone-frame-56", "keycap"])
            img(k, `${G}/ui/${k}.png`);

          // ── Dad jokes ────────────────────────────────────────────────────────
          if (!this.cache.json.exists("dad-jokes"))
            this.load.json("dad-jokes", "/dad-jokes.json");
        }

        // ── Texture helpers ────────────────────────────────────────────────────
        private buildPandaTextures() {
          for (const [name, a] of Object.entries(PANDA_ANIMS)) {
            for (let i = 0; i < a.frames; i++) {
              const key = `pd-${name}-${i}`;
              if (this.textures.exists(key)) continue;
              const src = this.textures.get(`pdraw-${a.dir}-${i}`).getSourceImage() as HTMLImageElement;
              const dy = Array.isArray(a.dy) ? a.dy[i] ?? 0 : a.dy;
              const ct = this.textures.createCanvas(key, PANDA_W, PANDA_H);
              if (!ct) continue;
              ct.context.imageSmoothingEnabled = false;
              ct.context.drawImage(src, 0, 0, PANDA_SRC_W, PANDA_H, 0, dy, PANDA_SRC_W, PANDA_H);
              ct.refresh();
              // Sitting: an in-breath copy with everything above the paws one
              // row higher (row CUT-1 is repeated), swapped in by update().
              if (name === "Sit") {
                const CUT = 39;
                const cb = this.textures.createCanvas(`${key}-b`, PANDA_W, PANDA_H);
                if (!cb) continue;
                cb.context.imageSmoothingEnabled = false;
                cb.context.drawImage(src, 0, CUT - 1, PANDA_SRC_W, PANDA_H - CUT + 1, 0, dy + CUT - 1, PANDA_SRC_W, PANDA_H - CUT + 1);
                cb.context.drawImage(src, 0, 0, PANDA_SRC_W, CUT, 0, dy - 1, PANDA_SRC_W, CUT);
                cb.refresh();
              }
            }
          }
          if (this.anims.exists("Idle")) return; // already built by a prior scene
          for (const [name, a] of Object.entries(PANDA_ANIMS)) {
            this.anims.create({
              key: name,
              frames: Array.from({ length: a.frames }, (_, i) => ({ key: `pd-${name}-${i}` })),
              frameRate: a.frameRate,
              repeat: a.repeat,
              repeatDelay: a.repeatDelay ?? 0,
            });
          }
        }

        // Plank platform of a given native width: left cap, repeated clean
        // middle slice, right cap (platform.png is a single 37x13 plank).
        private plankTexture(nativeW: number): string {
          const key = `plank-${nativeW}`;
          if (this.textures.exists(key)) return key;
          const src = this.textures.get("tile-platform").getSourceImage() as HTMLImageElement;
          const LEFT = 18, MID_X = 18, MID_W = 8, RIGHT_X = 26, RIGHT_W = 11, H = 13;
          const w = Math.max(nativeW, LEFT + RIGHT_W);
          const ct = this.textures.createCanvas(key, w, H)!;
          const ctx = ct.context;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(src, 0, 0, LEFT, H, 0, 0, LEFT, H);
          for (let x = LEFT; x < w - RIGHT_W; x += MID_W) {
            const cw = Math.min(MID_W, w - RIGHT_W - x);
            ctx.drawImage(src, MID_X, 0, cw, H, x, 0, cw, H);
          }
          ctx.drawImage(src, RIGHT_X, 0, RIGHT_W, H, w - RIGHT_W, 0, RIGHT_W, H);
          ct.refresh();
          return key;
        }

        // Register a canvas as a texture (replacing any texture of that key).
        private canvasTexture(key: string, canvas: HTMLCanvasElement): string {
          if (this.textures.exists(key)) this.textures.remove(key);
          this.textures.addCanvas(key, canvas);
          return key;
        }

        // Keycap stretched horizontally by repeating its middle column, with a
        // word printed on its face in crisp pixel text.
        private keycapTexture(word: string): string {
          const key = `keycap-${word}`;
          if (this.textures.exists(key)) return key;
          const src = this.textures.get("keycap").getSourceImage() as HTMLImageElement;
          const t = rasterPixelText(PIXEL_FONT, word, { fill: "#3a2a1c", outline: null });
          const w = Math.max(32, t.w + 22);
          const c = document.createElement("canvas");
          c.width = w; c.height = 32;
          const ctx = c.getContext("2d")!;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(src, 0, 0, 16, 32, 0, 0, 16, 32);
          for (let x = 16; x < w - 16; x++) ctx.drawImage(src, 16, 0, 1, 32, x, 0, 1, 32);
          ctx.drawImage(src, 16, 0, 16, 32, w - 16, 0, 16, 32);
          // Art drawn at art resolution, then upscaled so the text can go on at
          // text resolution. Face is rows 6–18; it sits 1px right of the sprite
          // centre. Shown at S / TR.
          const hi = upscaleArt(c);
          hi.getContext("2d")!.drawImage(t.canvas,
            Math.round(((w - t.w) / 2 + 1) * TR), Math.round((12 - t.capMid) * TR));
          return this.canvasTexture(key, hi);
        }

        // Crisp pixel text as an image (art pixel = font pixel). `origin` is where
        // (x, y) sits on the text; y=0.5 means the first line's cap centre.
        private pixelText(
          x: number, y: number, s: string,
          o: PixelTextOpts & { origin?: [number, number]; key?: string; plate?: Plate } = {},
        ) {
          const raw = rasterPixelText(PIXEL_FONT, s, o);
          const t = o.plate ? platePixelText(raw, o.plate) : raw;
          const key = o.key ?? `ptext-${this.textSeq++}`;
          this.canvasTexture(key, t.canvas);
          const [ox, oy] = o.origin ?? [0, 0];
          const originY = oy === 0.5 ? t.capMid / t.h : oy;
          return this.add.image(x, y, key).setOrigin(ox, originY).setScale(S / TR);
        }

        // An unread marker: a chunky "!" on a cream rounded badge with a dark
        // outline and a little tail pointing at the board (11x14 px, drawn).
        private unreadTexture(): string {
          const key = "unread-mark";
          if (this.textures.exists(key)) return key;
          const c = document.createElement("canvas");
          c.width = 11; c.height = 14;
          const ctx = c.getContext("2d")!;
          const px = (col: string, x: number, y: number, w = 1, h = 1) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };
          // Outline: rounded 11x12 body (2px-cut corners) + tail.
          px(OUTLINE, 2, 0, 7, 1); px(OUTLINE, 1, 1, 9, 1); px(OUTLINE, 0, 2, 11, 8);
          px(OUTLINE, 1, 10, 9, 1); px(OUTLINE, 2, 11, 7, 1);
          px(OUTLINE, 3, 12, 5, 1); px(OUTLINE, 4, 13, 3, 1);
          // Cream face with a warm shade along the bottom edge.
          px(CREAM, 2, 1, 7, 1); px(CREAM, 1, 2, 9, 8); px(CREAM, 2, 10, 7, 1);
          px("#d8c79a", 2, 10, 7, 1); px("#d8c79a", 9, 3, 1, 7);
          px("#d8c79a", 4, 11, 3, 1); px(CREAM, 5, 12, 1, 1);
          px("#fffbe8", 2, 2, 2, 1); px("#fffbe8", 2, 3, 1, 1);
          // The "!" in red-orange with a darker right edge.
          px("#d4492a", 4, 2, 3, 5); px("#d4492a", 4, 8, 3, 2);
          px("#9c2e1a", 6, 2, 1, 5); px("#9c2e1a", 6, 8, 1, 2);
          px("#f07a4a", 4, 2, 1, 2);
          return this.canvasTexture(key, c);
        }

        // Exit marker for the signposts: a chunky cream chevron with a dark
        // outline, pointing the way out (7x11 px, drawn), so a post never
        // looks like a sign with something to read.
        private chevronTexture(dir: "left" | "right"): string {
          const key = `exit-chevron-${dir}`;
          if (this.textures.exists(key)) return key;
          // A double chevron (">>"), so it reads as "this way" at a glance.
          const rows = [
            "##...##....", "###..###...", ".###..###..", "..###..###.", "...###..###",
            "..###..###.", ".###..###..", "###..###...", "##...##....",
          ];
          const RW = rows[0].length, W = RW + 2, H = rows.length + 2;
          const ink = (x: number, y: number) => {
            const r = rows[y - 1], q = dir === "right" ? x - 1 : W - 2 - x;
            return y >= 1 && y <= rows.length && q >= 0 && q < RW && r[q] === "#";
          };
          const c = document.createElement("canvas");
          c.width = W; c.height = H;
          const ctx = c.getContext("2d")!;
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            let col: string | null = null;
            if (ink(x, y)) col = y >= 6 ? "#d8c79a" : CREAM;          // shaded lower stroke
            else if (ink(x - 1, y) || ink(x + 1, y) || ink(x, y - 1) || ink(x, y + 1)) col = OUTLINE;
            if (col) { ctx.fillStyle = col; ctx.fillRect(x, y, 1, 1); }
          }
          return this.canvasTexture(key, c);
        }

        // Wooden stake under a plank, down to the grass (native px; hN rows),
        // with a brace on each side up to the plank's underside. Colours are
        // the plank's own (tiles/platform.png).
        private postTexture(hN: number): string {
          const key = `post-${hN}`;
          if (this.textures.exists(key)) return key;
          const W = 17, mid = 8;
          const body = new Map<string, string>();
          const put = (x: number, y: number, col: string) => body.set(`${x},${y}`, col);
          for (let y = 0; y < hN; y++) {
            const band = y > 4 && y % 16 === 10;
            put(mid - 1, y, band ? "#543a26" : "#815432");
            put(mid,     y, band ? "#3d2818" : "#6d482b");
            put(mid + 1, y, band ? "#342418" : "#543a26");
          }
          for (let i = 0; i < 6; i++) for (const sgn of [-1, 1]) {
            put(mid + sgn * (2 + i), 7 - i, "#7c573a");
            put(mid + sgn * (2 + i), 8 - i, "#543a26");
          }
          // A little moss where the post meets the plank.
          for (const [x, y] of [[mid - 1, 0], [mid, 1], [mid - 1, 2], [mid + 1, 0]] as const) put(x, y, "#4a6121");
          const c = document.createElement("canvas");
          c.width = W; c.height = hN;
          const ctx = c.getContext("2d")!;
          for (let y = 0; y < hN; y++) for (let x = 0; x < W; x++) {
            const col = body.get(`${x},${y}`);
            const near = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([a, b]) => body.has(`${a},${b}`));
            const fill = col ?? (near && y > 0 ? "#2a1f16" : null);
            if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, 1, 1); }
          }
          return this.canvasTexture(key, c);
        }

        // A short branch stub under a tree plank, reaching down and back to the
        // trunk (dir +1: the trunk is to the right). Bark colours from the tree.
        private stubTexture(dir: 1 | -1): string {
          const key = `stub-${dir}`;
          if (this.textures.exists(key)) return key;
          const L = 13, W = L + 2, H = L + 7;
          const body = new Map<string, string>();
          for (let i = 0; i < L; i++) {
            const t = i < 6 ? 4 : 3;
            const x = dir > 0 ? 1 + i : W - 2 - i;
            for (let r = 0; r < t; r++)
              body.set(`${x},${1 + i + r}`, r === 0 ? "#6e5b43" : r === 1 ? "#4a3f33" : "#2b2729");
          }
          const c = document.createElement("canvas");
          c.width = W; c.height = H;
          const ctx = c.getContext("2d")!;
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const col = body.get(`${x},${y}`);
            const near = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([a, b]) => body.has(`${a},${b}`));
            const fill = col ?? (near ? "#0b0c0b" : null);
            if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, 1, 1); }
          }
          return this.canvasTexture(key, c);
        }

        // Transparent rows above a texture's highest opaque pixel (native px).
        private topPad(key: string): number {
          const src = this.textures.get(key).getSourceImage() as HTMLImageElement | HTMLCanvasElement;
          const c = document.createElement("canvas");
          c.width = src.width; c.height = src.height;
          const ctx = c.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(src, 0, 0);
          const a = ctx.getImageData(0, 0, c.width, c.height).data;
          for (let y = 0; y < c.height; y++)
            for (let x = 0; x < c.width; x++) if (a[(y * c.width + x) * 4 + 3] > 0) return y;
          return 0;
        }

        // Transparent rows under a texture's lowest opaque pixel (native px), read
        // from its alpha so every prop sits on the grass line whatever its art.
        private padCache = new Map<string, number>();
        private bottomPad(key: string): number {
          const hit = this.padCache.get(key);
          if (hit !== undefined) return hit;
          const src = this.textures.get(key).getSourceImage() as HTMLImageElement | HTMLCanvasElement;
          const c = document.createElement("canvas");
          c.width = src.width; c.height = src.height;
          const ctx = c.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(src, 0, 0);
          const a = ctx.getImageData(0, 0, c.width, c.height).data;
          let pad = 0;
          outer: for (let y = c.height - 1; y >= 0; y--) {
            for (let x = 0; x < c.width; x++) if (a[(y * c.width + x) * 4 + 3] > 0) break outer;
            pad++;
          }
          this.padCache.set(key, pad);
          return pad;
        }

        // Signpost pointing to the other room: the blank arrow board, grown (see
        // ARROW_SPECS) to carry a two-line label. Returns the texture (at text
        // resolution), its size, post column, transparent rows under it and the
        // label box, in art px.
        private arrowSignTexture(label: string, dir: "left" | "right") {
          const key = `arrow-sign-${dir}`;
          const sp = ARROW_SPECS[dir];
          const t = rasterPixelText(PIXEL_FONT, label, { align: "center" });
          const src = this.textures.get(`sign-arrow-${dir}`).getSourceImage() as HTMLImageElement;
          const W0 = src.width, H0 = src.height;
          // 1. Taller (two-line labels only): repeat the middle plank's rows in
          // the board columns and the tip row in the arrowhead columns;
          // everything below moves down.
          const nLines = label.split("\n").length;
          const K = nLines > 1 ? sp.plankRows[1] - sp.plankRows[0] + 1 : 0;
          const tall = document.createElement("canvas");
          tall.width = W0; tall.height = H0 + K;
          const tc = tall.getContext("2d")!;
          tc.imageSmoothingEnabled = false;
          for (let x = 0; x < W0; x++) {
            const tip = x >= sp.tipCols[0] && x < sp.tipCols[1];
            const cut = tip ? sp.tipRow + 1 : sp.plankRows[1] + 1;   // first row that moves down
            tc.drawImage(src, x, 0, 1, cut, x, 0, 1, cut);
            tc.drawImage(src, x, cut, 1, H0 - cut, x, cut + K, 1, H0 - cut);
            for (let k = 0; k < K; k++) {
              const from = tip ? sp.tipRow : sp.plankRows[0] + k;
              tc.drawImage(src, x, from, 1, 1, x, cut + k, 1, 1);
            }
          }
          // Bolts would sit under the label: plank over them from a clean column.
          const [b0, b1, bsrc] = sp.bolts;
          for (let x = b0; x < b1; x++)
            tc.drawImage(tall, bsrc + (x - b0), sp.band[0] + 1, 1, sp.band[1] + K - sp.band[0] - 1,
              x, sp.band[0] + 1, 1, sp.band[1] + K - sp.band[0] - 1);
          // 2. Wider: tile clean plank columns into the board at insertAt.
          const H = H0 + K;
          const faceW = sp.face[1] - sp.face[0];
          const n = Math.max(0, Math.ceil(t.w) + 8 - faceW);
          const art = document.createElement("canvas");
          art.width = W0 + n; art.height = H;
          const ac = art.getContext("2d")!;
          ac.imageSmoothingEnabled = false;
          const at = sp.insertAt;
          ac.drawImage(tall, 0, 0, at, H, 0, 0, at, H);
          ac.drawImage(tall, at, 0, W0 - at, H, at + n, 0, W0 - at, H);
          const [c0, c1] = sp.chunk, r0 = sp.band[0], bh = sp.band[1] + K - r0 + 1;
          for (let j = 0; j < n; j++)
            ac.drawImage(tall, c0 + (j % (c1 - c0)), r0, 1, bh, at + j, r0, 1, bh);
          const w = art.width, h = art.height;
          // Post: the middle of the post columns (moves with the insert on the left board).
          const post = dir === "right" ? 23 : 25 + n;
          const pad = (() => {
            const d = ac.getImageData(0, 0, w, h).data;
            for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 0) return h - 1 - y;
            return 0;
          })();
          // Label centred on the clear face (and on the board's rows).
          const fl = sp.face[0], fr = sp.face[1] + n;
          const lx = (fl + fr) / 2;
          const midRow = (sp.band[0] + sp.band[1] + K) / 2;       // board centre row
          const ly = midRow - (nLines - 1) * TEXT_LINE / 2 - 0.5;  // first line's cap centre
          const hi = upscaleArt(art);
          const tx = Math.round((lx - t.w / 2) * TR), ty = Math.round((ly - t.capMid) * TR);
          hi.getContext("2d")!.drawImage(t.canvas, tx, ty);
          this.canvasTexture(key, hi);
          return { key, w, h, post, pad, label: [tx / TR, ty / TR, tx / TR + t.w, ty / TR + t.h] as const };
        }

        // Scroll-factor-0 objects are still scaled by the camera zoom about the
        // viewport centre; convert a screen position into their coordinates.
        private hudPos(sx: number, sy: number): [number, number] {
          const { width: W, height: H } = this.scale;
          const z = this.zoom;
          return [(sx - W / 2) / z + W / 2, (sy - H / 2) / z + H / 2];
        }

        create() {
          // Large screens view the room through a 1.5x camera zoom: art at S=2
          // then lands on a 3px grid, so the scene fills the frame with the
          // same integer pixel density. Layout below is in logical px.
          const screenW = this.scale.width, screenH = this.scale.height;
          this.zoom = screenW >= 1700 && screenH >= 1000 ? 1.5 : 1;
          const viewW  = Math.round(screenW / this.zoom);
          const height = Math.round(screenH / this.zoom);
          // World is at least MIN_WORLD_WIDTH so narrow screens scroll instead of
          // cramming the whole room into the viewport. `width` = world width below.
          const width = Math.max(viewW, MIN_WORLD_WIDTH);
          this.worldW = width;
          const theme   = THEMES[this.roomIndex];
          const touchLike =
            window.matchMedia?.("(pointer: coarse)").matches ||
            "ontouchstart" in window ||
            window.innerWidth <= 820;
          this.touchLike = touchLike;
          const landscape = touchLike && screenH < 500 && screenW > screenH;
          this.landscape = landscape;

          // ── Vertical layout: grass row, optional dirt row, then a stone band
          // tall enough for the social frames (+ "click me!") to sit fully in it,
          // clear of the touch controls. The dirt row is dropped before the tree
          // crown would be pushed off the top.
          const T = 32 * S;
          // stone-frame-56 at S: 112px, with 3 clear native rows on each side.
          const FRAME = 56 * S, FRAME_PAD = 3 * S;
          const FRAME_GAP = 2;                            // stone top → frame canvas
          const LABEL_TOP = FRAME - FRAME_PAD + 2;        // "click me!" box under the visible frame
          const LABEL_H = (TEXT_LINE + 2) * S;            // its line box (26px)
          const LABEL_CLEAR = 12;                         // to the screen's bottom edge
          const FRAME_BLOCK = FRAME_GAP + LABEL_TOP + LABEL_H + LABEL_CLEAR;
          const reserve = touchLike ? 96 / this.zoom : 0; // fixed touch buttons
          const want = Math.round(height * 0.72);
          const minGround = Math.min(want, 500);          // keeps the tree crown in frame
          const room = height - reserve - FRAME_BLOCK - T;
          let dirtH = T;
          let groundY = Math.min(want, room - dirtH);
          if (groundY < minGround) { dirtH = 0; groundY = Math.min(want, room); }
          // Touch: the "tap me!" line stays at least 8px above the buttons
          // (their top is ~92px above the bottom edge), even if the tree
          // has to sink a little more for it.
          groundY = Math.max(groundY, touchLike ? Math.min(minGround, room) : minGround);
          // Landscape phone: lay the room out as on a 500px-tall screen; the
          // grass row sits just above the touch buttons at rest.
          const LS_BELOW = 96;
          if (landscape) { dirtH = 0; groundY = Math.max(500, height - LS_BELOW); }
          groundY -= groundY % S;
          this.groundY = groundY;
          const stoneY = groundY + T + dirtH;
          // Sign cues on the soil under the grass; one art px higher when there
          // is no dirt row, so the contact cue under them clears the frames.
          this.cueLaneY = groundY + (dirtH ? 16 : 15) * S;
          const worldH = landscape ? groundY + LS_BELOW : height;
          this.worldH = worldH;
          this.restScroll = Math.max(0, worldH - height);
          this.camY = this.restScroll;
          this.camTarget = this.restScroll;

          // Idle/joke timer starts now, not at 0 (time.now is already large).
          this.lastInputTime = this.time.now;
          this.roomStart = this.time.now;

          // ── Depth order (back → front) ─────────────────────────────────────────
          const D_FAR = 0, D_MID = 1, D_NEAR = 3, D_TREE = 4, D_BGPROP = 5,
                D_COVER = 6, D_SIGN = 7, D_PLATFORM = 12, D_PLAYER = 13,
                D_GROUND = 14, D_SOCIAL = 15, D_HINT = 25, D_UI = 30;
          // Butterflies fly at D_SIGN - 0.5: in front of the grass cover, behind the signs.
          // Birds fly at D_BIRD: over the backgrounds, behind the tree, signs and planks.
          const D_BIRD = D_NEAR + 0.5;
          const c = Math.round(width / 2);               // the room's centrepiece

          // ── Parallax backgrounds ──────────────────────────────────────────────
          // Integer-scaled, tiled with alternating mirrored copies so seams match.
          const addLayer = (
            key: string, scale: number, sf: number, y: number, originY: number, depth: number,
            frame?: string,
          ) => {
            if (!this.textures.exists(key)) return;
            const tex = this.textures.get(key);
            const tw = (frame ? tex.get(frame).width : tex.getSourceImage().width) * scale;
            const need = viewW + Math.ceil(sf * Math.max(0, width - viewW)) + 1;
            // Under camera zoom, layers with scroll factor < 1 render shifted
            // left; start them that much further right so they still cover.
            const x0 = Math.round((screenW / 2) * (this.zoom - 1) * (1 - sf) / this.zoom);
            for (let i = 0, x = x0; x < x0 + need; i++, x += tw) {
              this.add.image(x, y, key, frame).setOrigin(0, originY).setScale(scale)
                .setFlipX(i % 2 === 1).setScrollFactor(sf, 1).setDepth(depth);
            }
          };
          // The far layer's last 48 columns hold a cliff-top bonsai that pokes
          // above the mid forest as a hard-edged patch when it lands on screen,
          // so tile a frame without them (mirrored copies keep the seam clean).
          const farTex = this.textures.get("bg-far");
          if (!farTex.has("crop")) farTex.add("crop", 0, 0, 0, 336, 216);
          const kSky = Math.max(1, Math.ceil(groundY / 216));
          const kFar = Math.max(kSky, Math.ceil((viewW + 0.1 * Math.max(0, width - viewW)) / 384));
          const kMid = Math.max(1, Math.floor(groundY / 300));
          addLayer("bg-far",  kFar, 0.1, 0, 0, D_FAR, "crop");
          // Each room has its own mid layer: forest for the grove, the lake for the lakeshore.
          const lake = this.roomIndex === 1;
          addLayer(lake ? "bg-mid-lake" : "bg-mid", kMid, 0.3, groundY + 2 * kMid, 1, D_MID);
          addLayer("bg-near", S,    0.6, groundY + 4, 1, D_NEAR);

          // ── Ground: grass row → dirt row → stone, one integer scale ───────────
          this.add.tileSprite(0, groundY, width, T, "tile-grass")
            .setOrigin(0, 0).setTileScale(S, S).setDepth(D_GROUND);
          if (dirtH > 0)
            this.add.tileSprite(0, groundY + T, width, dirtH, "tile-dirt")
              .setOrigin(0, 0).setTileScale(S, S).setDepth(D_GROUND);
          if (worldH > stoneY)
            this.add.tileSprite(0, stoneY, width, worldH - stoneY, "tile-stone")
              .setOrigin(0, 0).setTileScale(S, S).setDepth(D_GROUND);

          // Place a prop with its lowest opaque row `sink` native px under the grass line.
          const onGround = (key: string, x: number, depth: number, sink = 2, flipX = false) =>
            this.add.image(Math.round(x), groundY + (this.bottomPad(key) + sink) * S, key)
              .setOrigin(0.5, 1).setScale(S).setDepth(depth).setFlipX(flipX);
          // Bamboo clump (80x176, full height with its leafy top), swaying.
          const bamboo = (x: number, variant: "a" | "b", flip: boolean, depth = D_BGPROP) => {
            const b = onGround(`bamboo_${variant}`, x, depth, 2, flip);
            this.tweens.add({
              targets: b, angle: flip ? -1 : 1,
              duration: 2600 + Math.random() * 1200, ease: "Sine.easeInOut",
              yoyo: true, repeat: -1, delay: Math.random() * 900,
            });
            return b;
          };
          const lanterns: Phaser.GameObjects.Image[] = [];
          const cover: Array<[string, number, boolean]> = [];
          let ffSpots: Array<[number, number]> = [];
          let tree: Phaser.GameObjects.Image | null = null;
          // Shrine plank tiers (lakeshore), added with the other platforms.
          const tierPlanks: PlatformDef[] = [];

          if (!lake) {
            // ── Grove: hero tree (rhododendron) in the middle, planks in its branches
            // Tall views (1920x1080 at 1.5x, phones) would push the crown up
            // under the HUD: sink the tree (its root mound goes behind the
            // grass row) until ~40 screen px of sky stay above the crown for
            // the birds. The tree planks move with it.
            {
              const hudBottom = touchLike && SESSION.touchHudFaded ? 0 : (touchLike ? 12 : 10) + 15 * S;
              const th = (this.textures.get("hero-tree").getSourceImage() as HTMLImageElement).height;
              const crownTop = groundY + 4 * S - (th - this.topPad("hero-tree") - this.bottomPad("hero-tree")) * S;
              const need = (hudBottom + 40) / this.zoom;
              this.treeSink = Math.max(0, Math.min(16, Math.ceil((need - crownTop) / S)));
            }
            tree = onGround("hero-tree", c, D_TREE, 4 + this.treeSink);
            // Bamboo grove with prayer flags strung between two clumps (left
            // edge), and one clump behind the exit post (right edge).
            const flagsX = Math.round(Math.max(48, width * 0.035)) + 101;
            bamboo(flagsX - 101, "a", false);
            bamboo(flagsX + 105, "b", true);
            this.add.image(flagsX, groundY - 236, "prayer-flags")
              .setOrigin(0.5, 0).setScale(S).setDepth(D_BGPROP + 0.1);
            bamboo(width - 44, "a", true);
            // Stone lantern between the Projects sign and the exit post, where
            // there is room for it (not in a 1280-wide world).
            {
              const lx = Math.min(c + 430, width - 250);
              if (lx >= c + 410) lanterns.push(onGround("stone-lantern", lx, D_BGPROP));
            }
            cover.push(
              ["fern-a",     flagsX - 150, false],
              ["rocks",      flagsX + 10,  false],
              ["flowers-a",  flagsX - 62,  false],
              ["tall-grass", c - 232,      false],
              ["flowers-b",  c - 214,      true],
              ["tall-grass", c + 236,      true],
              ["flowers-a",  c + 400,      true],
            );
            onGround("mushrooms", c - 470, D_BGPROP + 0.2, 2, true);
            ffSpots = [
              [flagsX, groundY - 120], [c - 60, groundY - 60],
              [c + 150, groundY - 300], [c + 420, groundY - 140],
            ];
          } else {
            // ── Lakeshore: a pavilion by the water; planks ride its roof tiers
            const shrine = onGround("shrine", c, D_TREE, 2);
            const sh = this.textures.get("shrine").getSourceImage() as HTMLImageElement;
            for (const tier of SHRINE_TIERS) {
              const surfaceY = shrine.y - (sh.height - tier.row) * S;
              if (tier === SHRINE_TIERS[SHRINE_TIERS.length - 1]) this.finial = { x: c, y: surfaceY };
              tierPlanks.push({ x: [0, c], top: groundY - surfaceY,
                w: Math.round(sh.width * tier.wFrac) * S, bare: tier.bare });
            }
            onGround("cairn", c - 242, D_BGPROP);
            onGround("boat", width - 74, D_BGPROP + 0.2);
            bamboo(width - 26, "b", true);
            cover.push(
              ["reeds",      c - 176,       false],
              ["reeds",      c + 172,       true],
              ["reeds",      width - 156,   false],
              ["flowers-a",  c + 236,       false],
            );
            ffSpots = [
              [c - 150, groundY - 170], [c + 160, groundY - 120],
              [c - 300, groundY - 150], [width - 140, groundY - 90],
            ];
          }
          // Wider worlds open gaps at the edges: fill them with plants.
          const fill = (a: number, b: number, keys: string[]) => {
            const n = Math.floor((b - a) / 150);
            for (let i = 0; i < n; i++)
              cover.push([keys[i % keys.length], a + (b - a) * (i + 0.5) / n, i % 2 === 1]);
          };
          if (!lake) {
            fill(Math.round(Math.max(48, width * 0.035)) + 300, c - 440, ["fern-b", "tall-grass"]);
            fill(c + 470, width - 190, ["fern-a", "tall-grass", "flowers-b"]);
          } else {
            fill(190, c - 450, ["fern-a", "flowers-a"]);
            fill(c + 480, width - 170, ["fern-b", "tall-grass"]);
          }
          for (const [key, x, flip] of cover) onGround(key, x, D_COVER, 2, flip);

          // ── Fireflies (pulsing) ────────────────────────────────────────────────
          for (const [fx, fy] of ffSpots) {
            const ff = this.add.image(Math.round(fx), Math.round(fy), "fireflies")
              .setScale(S).setAlpha(0.2).setDepth(D_COVER);
            this.tweens.add({
              targets: ff, alpha: 0.85, duration: 1400 + Math.random() * 900,
              ease: "Sine.easeInOut", yoyo: true, repeat: -1, delay: Math.random() * 1500,
            });
            this.tweens.add({
              targets: ff, y: ff.y - 6 * S, duration: 3200 + Math.random() * 1200,
              ease: "Sine.easeInOut", yoyo: true, repeat: -1,
            });
          }
          // Lantern glow flicker (very subtle)
          for (const l of lanterns)
            this.tweens.add({ targets: l, alpha: 0.9, duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });

          // ── Instructions (pinned to camera) ───────────────────────────────────
          // Desktop: always shown. Touch: until the first move of the session.
          if (!touchLike || !SESSION.touchHudFaded) {
            if (touchLike) {
              // Kept clear of the pause button (top-right, ~56px); fades after
              // the first move.
              const [hx, hy] = this.hudPos((screenW - 56) / 2, 12);
              this.hud = this.pixelText(hx, hy, "< > move · JUMP · READ signs",
                { origin: [0.5, 0], key: "hud-touch", plate: { padX: 4 } });
              this.hudFadesOnMove = true;
            } else {
              const [hx, hy] = this.hudPos(screenW / 2, 10);
              this.hud = this.pixelText(hx, hy,
                "WASD / Arrows move · SHIFT sprint · ENTER read signs · ESC pause",
                { origin: [0.5, 0], key: "hud-desktop", plate: { padX: 5 } });
            }
            // Drawn at 1x under the camera zoom, like at 1440 (and shorter, so
            // the sky above the tree crown stays open on 1920x1080).
            this.hud.setDepth(D_UI).setScrollFactor(0).setScale(S / TR / this.zoom);
          }

          // ── Animations ────────────────────────────────────────────────────────
          this.buildPandaTextures();

          // ── Ground physics ─────────────────────────────────────────────────────
          const groundRect = this.add.rectangle(0, groundY, width, worldH - groundY)
            .setOrigin(0, 0);
          this.physics.add.existing(groundRect, true);

          // ── Floating platforms (mossy planks, one-way) ─────────────────────────
          this.platforms = this.physics.add.staticGroup();
          const PLAT_H = 28; // physics body height (unchanged feel)
          for (const def of [...theme.platforms, ...tierPlanks]) {
            const px = atX(def.x, width);
            const surface = groundY - (def.tree ? def.top - this.treeSink * S : def.top);
            const py = surface + PLAT_H / 2;
            // Invisible physics body
            const body = this.add.rectangle(px, py, def.w, PLAT_H, 0x000000, 0);
            this.physics.add.existing(body, true);
            this.platforms.add(body);
            // One-way: only collide from above — no sideways / bottom bumping
            const platBody = body.body as Phaser.Physics.Arcade.StaticBody;
            platBody.checkCollision.left  = false;
            platBody.checkCollision.right = false;
            platBody.checkCollision.down  = false;
            // Plank: its walking surface (native row 1) sits on the body top.
            if (def.bare) continue;
            const tex = this.plankTexture(Math.round(def.w / S));
            this.plankRects.push([px - def.w / 2 - S, surface - 3 * S, px + def.w / 2 + S, surface + 7 * S]);
            this.add.image(px, py - PLAT_H / 2 - S, tex)
              .setOrigin(0.5, 0).setScale(S).setDepth(D_PLATFORM);
            // Tree planks: the tree's own pixels over the last few columns of
            // each end, so the plank tucks into the foliage (or behind a
            // branch) instead of lying on top of it.
            if (def.tree && tree) {
              const tl = tree.getTopLeft();
              const tt = this.textures.get("hero-tree");
              const src = tt.getSourceImage() as HTMLImageElement;
              const TUCK = 4, ROWS = 10;
              const r0 = Math.round((surface - S - tl.y) / S);
              for (const endX of [px - def.w / 2, px + def.w / 2 - TUCK * S]) {
                const q0 = Math.max(0, Math.min(src.width - TUCK, Math.round((endX - tl.x) / S)));
                if (r0 < 0 || r0 + ROWS > src.height) continue;
                const fname = `tuck-${q0}-${r0}`;
                if (!tt.has(fname)) {
                  tt.add(fname, 0, q0, r0, TUCK, ROWS);
                  // add() makes the first added frame the texture's default;
                  // keep the whole tree as the default for the next visit.
                  tt.firstFrame = "__BASE";
                }
                this.add.image(tl.x + q0 * S, tl.y + r0 * S, "hero-tree", fname)
                  .setOrigin(0, 0).setScale(S).setDepth(D_PLATFORM + 0.1);
              }
            }
            // What holds it up. The plank's boards end 7 native rows under
            // its walking surface; supports tuck in behind them.
            const under = surface + 6 * S;
            if (def.support === "post") {
              const hN = Math.ceil((groundY + 6 * S - under) / S);
              this.add.image(Math.round(px / S) * S, under, this.postTexture(hN))
                .setOrigin(0.5, 0).setScale(S).setDepth(D_COVER - 0.2);
            } else if (def.support) {
              // Stubs reach back to the trunk from a quarter in; braces reach
              // back to the eave from under the plank's overhanging end.
              const dir = def.support === "stub-r" || def.support === "brace-r" ? 1 : -1;
              const brace = def.support.startsWith("brace");
              const sx = Math.round((px - dir * (brace ? def.w / 2 - 5 * S : def.w / 4)) / S) * S;
              this.add.image(sx, under - 2 * S, this.stubTexture(dir))
                .setOrigin(dir > 0 ? 0 : 1, 0).setScale(S).setDepth(D_PLATFORM - 0.5);
            }
          }

          // ── Signs (modal triggers) ────────────────────────────────────────────
          this.signDefs  = [];
          this.signHints = [];
          this.unreadMarks = [];
          this.signRects = [];
          const keycap = this.keycapTexture(touchLike ? "READ" : "ENTER");
          const unread = this.unreadTexture();
          for (const sd of theme.signs) {
            const sx = Math.round(atX(sd.x, width) / S) * S;
            const name = SIGN_NAMES[sd.modalId] ?? "";
            this.signDefs.push({ x: sx, modalId: sd.modalId, name });
            const spec = SIGN_SPECS[sd.modalId];
            const texKey = `${spec.key}-wide`;
            if (!this.textures.exists(texKey))
              this.canvasTexture(texKey, widenSign(this.textures.get(spec.key).getSourceImage() as HTMLImageElement, spec));
            const bottom = groundY + (spec.pad + 2) * S;
            const top = bottom - 80 * S;
            const left = sx - spec.post * S;
            this.add.image(left, top, texKey).setOrigin(0, 0).setScale(S).setDepth(D_SIGN);
            // Label printed on the board (sheared with tilted boards)
            const t = rasterPixelText(PIXEL_FONT, name, { shear: spec.slope });
            const lk = this.canvasTexture(`sign-label-${sd.modalId}`, t.canvas);
            // Centred to the text pixel (S / TR screen px), not the art pixel.
            const lx = left + Math.round((spec.label[0] - t.w / 2) * TR) * S / TR;
            const ly = top + Math.round((spec.label[1] - t.capMid) * TR) * S / TR;
            this.add.image(lx, ly, lk).setOrigin(0, 0).setScale(S / TR).setDepth(D_SIGN + 0.1);
            this.signLabelRects.push([lx, ly, lx + t.w * S, ly + t.h * S]);
            {
              const kw = (this.textures.get(keycap).getSourceImage() as HTMLCanvasElement).width / TR;
              const half = Math.max(t.w / 2, kw / 2) * S;
              const cx = left + spec.label[0] * S;
              this.signRects.push([
                Math.min(lx, cx - half) - 3 * S, top + (spec.top - 34) * S,
                Math.max(lx + t.w * S, cx + half) + 3 * S, ly + t.h * S + 2 * S,
              ]);
            }
            // Unread marker above the board, until the modal is opened once.
            if (!READ_SIGNS.has(sd.modalId)) {
              const mark = this.add.image(left + spec.label[0] * S, top + (spec.top - 1) * S, unread)
                .setOrigin(0.5, 1).setScale(S).setDepth(D_HINT);
              this.tweens.add({ targets: mark, y: mark.y - 2 * S, duration: 650, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
              this.unreadMarks.push(mark);
            } else this.unreadMarks.push(null);
            // Keycap hint over the sign post, shown when the panda stands there.
            // Sits above the board, where the unread "!" is (hidden while the keycap shows),
            // so it covers neither the panda nor the label.
            const hint = this.add.image(left + spec.label[0] * S, top + (spec.top - 1) * S, keycap)
              .setOrigin(0.5, 1).setScale(S / TR).setAlpha(0).setDepth(D_HINT + 0.1);
            this.tweens.add({ targets: hint, y: hint.y - 2, duration: 600, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
            this.signHints.push(hint);
            this.signHintShown.push(false);
          }
          // ── Exit signpost to the other room, at this room's open edge ─────────
          // The board names the other room and points at the edge. A bobbing
          // chevron above it (never the "!" of a readable sign) shows the way;
          // standing at the post shows the keycap, and pressing it walks there.
          {
            const ex = theme.exit;
            const a = this.arrowSignTexture(ex.label, ex.side);
            const visL = (() => {
              const src = this.textures.get(a.key).getSourceImage() as HTMLCanvasElement;
              const ctx = src.getContext("2d", { willReadFrequently: true })!;
              const d = ctx.getImageData(0, 0, src.width, src.height).data;
              let l = src.width, r = 0;
              for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++)
                if (d[(y * src.width + x) * 4 + 3] > 0) { if (x < l) l = x; if (x > r) r = x; }
              return [l / TR, (r + 1) / TR];
            })();
            // Visible board 28 art px in from the world edge, so the whole
            // arrowhead shows on a phone (the camera stops at the world edge).
            const INSET = 28 * S;
            const left = ex.side === "right"
              ? width - INSET - visL[1] * S
              : INSET - visL[0] * S;
            const top = groundY + (a.pad + 2) * S - a.h * S;
            this.add.image(left, top, a.key).setOrigin(0, 0).setScale(S / TR).setDepth(D_SIGN);
            this.signRects.push([left + a.label[0] * S - 3 * S, top + a.label[1] * S - 38 * S,
              left + a.label[2] * S + 3 * S, top + a.label[3] * S + 2 * S]);
            const mx = Math.round((left + ((a.label[0] + a.label[2]) / 2) * S) / S) * S;
            const my = top + a.label[1] * S - 3 * S;
            const chev = this.add.image(mx, my, this.chevronTexture(ex.side))
              .setOrigin(0.5, 1).setScale(S).setDepth(D_HINT);
            const dx = (ex.side === "right" ? 1 : -1) * 2 * S;
            this.tweens.add({ targets: chev, x: mx + dx, duration: 520, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
            const hint = this.add.image(mx, my, keycap)
              .setOrigin(0.5, 1).setScale(S / TR).setAlpha(0).setDepth(D_HINT + 0.1);
            this.tweens.add({ targets: hint, y: hint.y - 2, duration: 600, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
            this.exitPost = {
              x: mx, l: left + visL[0] * S, r: left + visL[1] * S, chevron: chev, hint, shown: false,
            };
          }

          const onModal = (e: Event) => {
            const id = (e as CustomEvent<{ modalId: string }>).detail?.modalId;
            if (!id) return;
            READ_SIGNS.add(id);
            const i = this.signDefs.findIndex(d => d.modalId === id);
            const m = i >= 0 ? this.unreadMarks[i] : null;
            if (m) {
              this.unreadMarks[i] = null;
              this.tweens.killTweensOf(m);
              this.tweens.add({ targets: m, alpha: 0, y: m.y - 6 * S, duration: 300, onComplete: () => m.destroy() });
            }
          };
          window.addEventListener("open-modal", onModal);
          this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => window.removeEventListener("open-modal", onModal));
          this.events.once(Phaser.Scenes.Events.DESTROY,  () => window.removeEventListener("open-modal", onModal));

          // ── Social badges — stone frames sitting fully in the stone band ──────
          // 56px frame + 32px badge at S (112px / 64px on screen), the badge in
          // the frame's opening at native (12, 12). Top-left corners snap to S.
          this.socialLinks = [];
          if (theme.socials && !landscape) {
            const frameTop = stoneY + FRAME_GAP;
            for (const soc of theme.socials) {
              const sx = Math.round(soc.xFrac * width / S) * S;
              const left = sx - FRAME / 2;
              this.socialLinks.push({ x: sx, url: soc.url, label: soc.label });
              this.add.image(left, frameTop, "stone-frame-56")
                .setOrigin(0, 0).setScale(S).setDepth(D_SOCIAL);
              const badgeImg = this.add.image(left + 12 * S, frameTop + 12 * S, SOCIAL_BADGE[soc.label])
                .setOrigin(0, 0).setScale(S).setDepth(D_SOCIAL + 0.1);
              badgeImg.setInteractive({ useHandCursor: true });
              badgeImg.on("pointerdown", () => window.open(soc.url, "_blank"));
              // "click me!" ("tap me!" on touch) directly under the GitHub frame, on the stone
              if (soc.label === "GitHub")
                this.pixelText(sx, frameTop + LABEL_TOP, touchLike ? "tap me!" : "click me!", { origin: [0.5, 0], key: "click-me" })
                  .setDepth(D_SOCIAL + 0.2);
            }
          }

          // ── Off-screen cues for signs, social tiles and the other room ────────
          // Each sits on a small dark plate so the dirt/cobbles don't show
          // through the letters. On a wide screen everything is in view but
          // the other room, so only its cue ("Lakeshore >") shows there.
          {
            const CUE_PLATE: Plate = { padX: 2, padY: 0, alpha: 0.72 };
            const cueTex = (key: string, s: string) => {
              if (!this.textures.exists(key))
                this.canvasTexture(key, platePixelText(rasterPixelText(PIXEL_FONT, s), CUE_PLATE).canvas);
            };
            this.cueTex = cueTex;
            const mk = (s: string, key: string, ox: number) =>
              this.pixelText(0, 0, s, { origin: [ox, 0.5], key, plate: CUE_PLATE })
                .setScrollFactor(0).setDepth(D_UI).setVisible(false);
            // One image per side; its texture is swapped to the nearest hidden item.
            this.edgeCues.left  = mk("<", "edge-cue-left", 0);
            this.edgeCues.right = mk(">", "edge-cue-right", 1);
            for (const d of this.signDefs) {
              cueTex(`edge-l-${d.modalId}`, `< ${d.name}`);
              cueTex(`edge-r-${d.modalId}`, `${d.name} >`);
            }
            // The other room, past this room's exit edge: named as on the post.
            const ex = theme.exit;
            cueTex(ex.side === "right" ? "edge-r-room" : "edge-l-room",
              ex.side === "right" ? `${ex.label} >` : `< ${ex.label}`);
            const cues = [this.edgeCues.left, this.edgeCues.right];
            if (this.socialLinks.length) {
              this.socialCues.left  = mk("<", "soc-cue-left", 0);
              this.socialCues.right = mk(">", "soc-cue-right", 1);
              cues.push(this.socialCues.left, this.socialCues.right);
            }
            for (const cue of cues)
              this.tweens.add({ targets: cue, alpha: 0.7, duration: 800, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
          }

          // ── Butterflies ───────────────────────────────────────────────────────
          if (!this.anims.exists("Butterfly")) {
            this.anims.create({ key: "Butterfly", frameRate: 12, repeat: -1,
              frames: Array.from({ length: 9 }, (_, i) => ({ key: `butterfly-${i}` })) });
          }
          this.butterflies = [];
          for (let b = 0; b < 2; b++) {
            const baseY = groundY - 110 - b * 70;
            const spr = this.add.sprite(Math.round(width * (0.3 + b * 0.4)), baseY, "butterfly-0")
              .setScale(S).setDepth(D_SIGN - 0.5).play({ key: "Butterfly", startFrame: b * 4 });
            this.butterflies.push({ spr, vx: (b ? -1 : 1) * (22 + b * 6), baseY, phase: b * 2 });
          }

          // ── Sky life (birds) ──────────────────────────────────────────────────
          if (!this.anims.exists("Swallow")) {
            this.anims.create({ key: "Swallow", frameRate: 12, repeat: -1,
              frames: Array.from({ length: 5 }, (_, i) => ({ key: `swallow-${i}` })) });
            this.anims.create({ key: "Heron", frameRate: 9, repeat: -1,
              frames: Array.from({ length: 7 }, (_, i) => ({ key: `heron-${i}` })) });
          }
          this.birdDepth = D_BIRD;
          {
            // Bird centres stay in the top third of the sky, below the HUD line
            // (a heron is 80px tall at S, a swallow 36px; bob and swoop add ~20).
            const hudBottom = this.hud ? 10 / this.zoom + this.hud.displayHeight : 0;
            const y0 = Math.round(this.restScroll + hudBottom + 48);
            this.skyBand = [y0, Math.max(y0 + 30, Math.round(this.restScroll + (groundY - this.restScroll) / 3))];
          }
          if (process.env.NODE_ENV !== "production") {
            // Dev only: lets the screenshot script summon birds on cue.
            const w = window as unknown as {
              __spawnBird?: (k: "swallow" | "heron") => void; __room?: string;
              __panda?: (x?: number, top?: number) => { x: number; top: number; onGround: boolean };
            };
            w.__spawnBird = (k) => this.spawnBirds(k);
            w.__room = theme.name;
            // Dev only: put the panda's feet at (x, `top` px above the grass) and/or read where it is.
            w.__panda = (x, top) => {
              const b = this.player.body as Phaser.Physics.Arcade.Body;
              if (x !== undefined && top !== undefined) {
                this.player.setPosition(x, groundY - top - 13 * S);
                b.reset(this.player.x, this.player.y);
              }
              return { x: Math.round(this.player.x), top: Math.round(groundY - b.bottom), onGround: b.blocked.down };
            };
            this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { delete w.__spawnBird; });
          }

          // ── Falling petals (behind the signs, planks and panda) ───────────────
          // Spawn points: opaque pixels of the canopy (above the trunk), every 4th.
          if (tree) {
            const src = this.textures.get("hero-tree").getSourceImage() as HTMLImageElement;
            const cv = document.createElement("canvas");
            cv.width = src.width; cv.height = src.height;
            const ctx = cv.getContext("2d", { willReadFrequently: true })!;
            ctx.drawImage(src, 0, 0);
            const a = ctx.getImageData(0, 0, cv.width, cv.height).data;
            const tl = tree.getTopLeft();
            this.treeMask = { a, w: cv.width, h: cv.height, x: tl.x, y: tl.y };
            const tops: number[] = [];
            for (let x = 0; x < cv.width; x++) {
              let top = Infinity;
              for (let y = 0; y < cv.height; y++) if (a[(y * cv.width + x) * 4 + 3] > 0) { top = tl.y + y * S; break; }
              tops.push(top);
            }
            this.crownTops = { x: tl.x, tops };
            for (let y = 24; y < 172; y += 4) for (let x = 0; x < cv.width; x += 4)
              if (a[(y * cv.width + x) * 4 + 3] > 0)
                this.petalSpawns.push([tl.x + x * S, tl.y + y * S]);
          }
          for (const kind of ["pink", "leaf"]) {
            const key = `Petal-${kind}`;
            if (!this.anims.exists(key))
              this.anims.create({ key, frameRate: 7, repeat: -1,
                frames: Array.from({ length: PETAL_FRAMES }, (_, i) => ({ key: `petal-${kind}-${i}` })) });
          }
          this.petals = [];
          if (this.petalSpawns.length) {
            const kinds = ["pink", "pink", "leaf", "pink", "pink"];
            kinds.forEach((kind, i) => {
              const spr = this.add.sprite(0, 0, `petal-${kind}-0`)
                .setScale(S).setDepth(D_SIGN - 0.5)
                .play({ key: `Petal-${kind}`, startFrame: i % PETAL_FRAMES });
              spr.anims.timeScale = 0.7 + Math.random() * 0.5;
              const p = { spr, x0: 0, y: 0, age: 0, wait: 0, vy: 0, drift: 0, amp: 0, freq: 0, phase: 0 };
              this.respawnPetal(p);
              // Start partway down so the first few aren't all in the canopy.
              p.y += Math.random() * Math.max(0, groundY - p.y);
              p.spr.setAlpha(1);
              this.tweens.killTweensOf(p.spr);
              this.petals.push(p);
            });
          }

          // ── Player (in front of the planks, behind the ground) ─────────────────
          // First visit: the room's spawn (the grove's is in the tree). Walking
          // in from another room: on the ground just past the signpost at the
          // edge it came through, so the post's label stays in view.
          // On a landscape phone the first visit starts on the ground (by the
          // tree), so the view opens at rest with the signs above the buttons.
          const spawn = this.firstVisit && theme.spawn
            ? (this.landscape ? { x: theme.spawn.x, top: this.treeSink * S - 4 } : theme.spawn) : undefined;
          const post = this.exitPost;
          let startX = this.resumeX !== null ? Math.max(40, Math.min(width - 40, this.resumeX))
            : spawn ? atX(spawn.x, width)
            : this.entryFromLeft ? (post && theme.exit.side === "left" ? post.r + 40 : 60)
            : (post && theme.exit.side === "right" ? post.l - 40 : width - 60);
          // Landscape first visit: nudge the spawn (the camera centres on it)
          // so both sign labels open fully in view where they fit (740 wide
          // clipped "Projects").
          if (spawn && this.landscape && this.signLabelRects.length) {
            const L = Math.min(...this.signLabelRects.map(r => r[0])) - 8;
            const R = Math.max(...this.signLabelRects.map(r => r[2])) + 8;
            if (R - L <= viewW) startX = Math.round(Math.max(R - viewW / 2, Math.min(L + viewW / 2, startX)));
          }
          // Body bottom = sprite centre + 13 native rows (26px).
          const startY = groundY - (spawn ? spawn.top - this.treeSink * S + 4 : 0) - 13 * S;
          this.player = this.physics.add.sprite(startX, startY, "pd-Idle-0")
            .setScale(S).setDepth(D_PLAYER);
          // Body in frame px (scaled by S): ~34x42 on screen, bottom on the feet row.
          (this.player.body as Phaser.Physics.Arcade.Body)
            .setSize(17, 21)
            .setOffset(21, 26);
          if (!this.entryFromLeft) this.player.setFlipX(true);

          // Ground collision (solid)
          this.physics.add.collider(this.player, groundRect);

          // Platform collision — one-way: only land when falling
          this.physics.add.collider(
            this.player,
            this.platforms,
            undefined,
            () => (this.player.body as Phaser.Physics.Arcade.Body).velocity.y >= 0
          );

          this.player.play("Idle");

          // ── Input ─────────────────────────────────────────────────────────────
          // Escape is handled by the React wrapper (window keydown → "game-esc").
          this.cursors  = this.input.keyboard!.createCursorKeys();
          this.wasd     = {
            left:  this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
            right: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
            up:    this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
            down:  this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
          };
          this.jumpKey  = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
          this.enterKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER);
          this.shiftKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT);

          // Camera follows the panda across the world. On screens >= world width
          // there's nothing to scroll (bounds == viewport), so desktop is unchanged.
          this.cameras.main.setZoom(this.zoom);
          this.cameras.main.setBounds(0, 0, width, worldH);
          this.cameras.main.setRoundPixels(true);
          // Landscape: vertical scroll is driven by update() (lerpY 0 here).
          this.cameras.main.startFollow(this.player, true, 0.15, landscape ? 0 : 0.15);
          if (landscape) this.cameras.main.setScroll(0, this.restScroll);
          this.cameras.main.fadeIn(200, 0, 0, 0);
        }

        update(time: number, delta: number) {
          if (this.transitioning) return;

          const body     = this.player.body as Phaser.Physics.Arcade.Body;
          const onGround = body.blocked.down;
          const width    = this.worldW; // world width — camera scrolls within it
          const dt       = delta / 1000;
          const uiOpen   = uiOpenRef.current;

          // Touch controls (mobile) feed the same input as the keyboard.
          // jump/action are one-shot: read then clear so a tap fires once.
          const touch = touchRef.current;
          let left  = this.cursors.left.isDown  || this.wasd.left.isDown  || touch.left;
          let right = this.cursors.right.isDown || this.wasd.right.isDown || touch.right;
          const sprint = this.shiftKey.isDown;
          let jumpPressed =
            Phaser.Input.Keyboard.JustDown(this.cursors.up) ||
            Phaser.Input.Keyboard.JustDown(this.wasd.up)    ||
            Phaser.Input.Keyboard.JustDown(this.jumpKey);
          if (touch.jumpQueued) { jumpPressed = true; touch.jumpQueued = false; }
          let actionPressed = Phaser.Input.Keyboard.JustDown(this.enterKey);
          if (touch.actionQueued) { actionPressed = true; touch.actionQueued = false; }

          // While a modal / ESC menu is open: no movement, no joke, idle timer held.
          if (uiOpen) {
            left = right = jumpPressed = actionPressed = false;
            this.lastInputTime = time;
            this.hideJoke();
            if (this.nudge === "showing") this.nudge = "done";
          }

          // HUD: hidden while an overlay is open; the touch hint fades out
          // after the first move.
          if (this.hud) {
            if (this.hudFadesOnMove && !this.hudFaded && (left || right)) {
              this.hudFaded = true;
              SESSION.touchHudFaded = true;
              this.tweens.add({ targets: this.hud, alpha: 0, duration: 600, delay: 1200 });
            }
            this.hud.setVisible(!uiOpen);
          }

          const speed    = sprint ? this.SPEED * 1.75 : this.SPEED;
          const anyInput = left || right || jumpPressed || actionPressed;

          // Any input resets idle timer and hides active joke bubble
          if (anyInput) {
            this.lastInputTime = time;
            if (time >= this.hintUntil) this.hideJoke();
            this.nudge = "done";
            this.sitState = "none";               // stand straight back up
          }
          const idleMs = time - this.lastInputTime;
          // One-time nudge: no input yet ~3s after the scene starts.
          if (this.nudge === "pending" && !uiOpen && onGround && idleMs >= this.NUDGE_DELAY && !this.jokeShown) {
            // Only where it covers no sign or post prompt; else retry.
            if (this.showBubble(this.touchLike
              ? "Psst! Walk to a sign and tap READ"
              : "Psst! Walk to a sign and press ENTER", true, false)) {
              this.nudge = "showing";
              SESSION.nudged = true;
            }
          }

          // One-time hint that the world goes on: once both grove signs are
          // read, or one is and 20 s have passed, or after 30 s in the grove.
          // It never takes the idle pun's slot (it shows only while the panda is
          // active, not sitting, and on the ground, so it is never up among the
          // tree planks), stays up a few seconds even while the panda walks,
          // and goes only where it covers no sign or post prompt.
          if (this.roomIndex === 0 && !SESSION.moreHinted && !uiOpen && onGround && !this.transitioning &&
              this.nudge !== "showing" && !this.jokeBubble && idleMs < this.IDLE_DELAY &&
              body.bottom >= this.groundY - 24) {
            const read = THEMES[0].signs.filter(sd => READ_SIGNS.has(sd.modalId)).length;
            const since = time - this.roomStart;
            if (read === THEMES[0].signs.length || (read > 0 && since >= 20000) || since >= 30000) {
              if (this.showBubble("There's more past the bamboo >", true, false)) {
                SESSION.moreHinted = true;
                this.hintUntil = time + 4500;
              }
            }
          }
          if (this.hintUntil && time >= this.hintUntil) {
            this.hintUntil = 0;
            if (!this.jokeShown) this.hideBubbleImage();
          }

          // ── Normal movement ────────────────────────────────────────────────────
          if (left)       { body.setVelocityX(-speed); this.player.setFlipX(true); }
          else if (right) { body.setVelocityX(speed);  this.player.setFlipX(false); }
          else            { body.setVelocityX(0); }

          if (jumpPressed && onGround) body.setVelocityY(this.JUMP_VY);

          // Landing: short squash when touching down without moving
          if (onGround && !this.wasOnGround && !(left || right)) {
            this.landUntil = time + 250;
            this.player.play("Land", true);
          }
          this.wasOnGround = onGround;

          // Animation state machine
          if (!onGround) {
            this.player.play("Jump", true);
          } else if (left || right) {
            this.landUntil = 0;
            this.player.play(sprint ? "Run" : "Walk", true);
          } else if (time < this.landUntil) {
            // keep playing Land
          } else if (idleMs >= this.IDLE_DELAY) {
            // 3s+ idle — turn to the camera and sit down, then stay sitting.
            // On the shrine's top roof, first shuffle off the finial, so it
            // doesn't poke up between the ears.
            const f = this.finial;
            const offBy = f ? this.player.x - f.x : 0;
            if (this.sitState === "none" && f && Math.abs(body.bottom - f.y) < 6 && Math.abs(offBy) < 30) {
              const dir = offBy !== 0 ? Math.sign(offBy) : (this.player.flipX ? -1 : 1);
              body.setVelocityX(dir * this.SPEED * 0.5);
              this.player.setFlipX(dir < 0);
              this.player.play("Walk", true);
            } else if (this.sitState === "none") {
              this.sitState = "down";
              this.player.play("SitDown");
              this.player.once(Phaser.Animations.Events.ANIMATION_COMPLETE_KEY + "SitDown", () => {
                if (this.sitState === "down") { this.sitState = "sit"; this.player.play("Sit"); }
              });
            }
            if (idleMs >= this.JOKE_DELAY && !uiOpen && (!this.jokeShown || this.nudge === "showing")) {
              // The jokes take over from an unanswered nudge.
              if (this.nudge === "showing") { this.hideJoke(); this.nudge = "done"; }
              this.showJoke();
            }
          } else {
            this.sitState = "none";
            this.player.play("Idle", true);
          }

          // Sitting: breathe, one row up and down every 1.3 s.
          if (this.sitState === "sit" && this.player.anims.currentAnim?.key === "Sit" && this.player.anims.currentFrame) {
            const want = `pd-Sit-${this.player.anims.currentFrame.index - 1}${Math.floor(time / 1300) % 2 ? "-b" : ""}`;
            if (this.player.texture.key !== want && this.textures.exists(want)) this.player.setTexture(want);
          }

          // Keep joke bubble's tail on the panda's head. A bubble the panda
          // carries onto a sign, a post's prompt or (for the hints) a plank is
          // placed again, or dropped if there is no clear spot.
          if (this.jokeBubble) {
            this.jokeBubble.setPosition(Math.round(this.player.x), Math.round(this.player.y - this.BUBBLE_DY));
            const b = this.jokeBubble.getBounds();
            const hits = (r: [number, number, number, number]) =>
              b.right > r[0] && b.left < r[2] && b.bottom > r[1] && b.top < r[3];
            const cur = this.bubbleNow;
            if (cur && (this.signRects.some(hits) || (cur.avoidPlanks && this.plankRects.some(hits)))) {
              if (!this.showBubble(cur.text, true, cur.avoidPlanks)) {
                this.hideBubbleImage();
                this.hintUntil = 0;
              }
            }
          }

          // Landscape phone: rest with the grass just above the touch buttons;
          // scroll up while the panda climbs, so its head stays under the HUD.
          // A dead-zone: the camera holds still while the head stays between
          // 70px under the top and 40px above where it sits at rest, so hops
          // on the ground or a plank don't pan; it returns to rest on landing.
          if (this.landscape) {
            const head = this.player.y - 15 * S;
            const restHead = this.groundY - 28 * S - this.restScroll;   // head's screen y on the grass, at rest
            const lo = Math.max(70, restHead - 40);
            const target = Math.max(0, Math.min(this.restScroll, Math.max(head - lo, Math.min(head - 70, this.camTarget))));
            this.camTarget = target;
            this.camY += (target - this.camY) * Math.min(1, dt * 6);
            if (Math.abs(target - this.camY) < 0.5) this.camY = target;
            this.cameras.main.scrollY = Math.round(this.camY);
          }

          // ── Ambient motion ─────────────────────────────────────────────────────
          const t = time / 1000;
          for (const b of this.butterflies) {
            b.spr.x += b.vx * dt;
            b.spr.y = Math.round(b.baseY + Math.sin(t * 1.6 + b.phase) * 14 + Math.sin(t * 4.1 + b.phase) * 4);
            if (b.vx > 0 && b.spr.x > width + 40) b.spr.x = -40;
            if (b.vx < 0 && b.spr.x < -40)        b.spr.x = width + 40;
          }
          this.updateBirds(time, dt);
          for (const p of this.petals) {
            if (p.wait > 0) {
              p.wait -= dt;
              if (p.wait <= 0) this.respawnPetal(p);
              continue;
            }
            p.age += dt;
            const sway = p.age * p.freq + p.phase;
            // Falls slowest at the ends of each sway, like a real petal.
            p.y += p.vy * (0.7 + 0.3 * Math.abs(Math.cos(sway))) * dt;
            const x = p.x0 + p.drift * p.age + Math.sin(sway) * p.amp;
            p.spr.setPosition(Math.round(x), Math.round(p.y));
            // Sinks into the grass (drawn in front), then waits a moment.
            if (p.y > this.groundY + 10 || x < -20 || x > width + 20) {
              p.spr.setVisible(false);
              p.wait = 0.5 + Math.random() * 3;
            }
          }

          // ── Sign proximity (modal triggers) ────────────────────────────────────
          let nearSignIdx = -1;
          for (let i = 0; i < this.signDefs.length; i++) {
            if (Math.abs(this.player.x - this.signDefs[i].x) < 64) {
              nearSignIdx = i;
              break;
            }
          }
          this.activeSignIdx = nearSignIdx;
          // The keycap shows only when the panda is at the sign, on (or near)
          // the ground — not high in the tree above it.
          const nearGround = body.bottom >= this.groundY - 24;
          for (let i = 0; i < this.signHints.length; i++) {
            const show = i === nearSignIdx && nearGround && !uiOpen;
            const mark = this.unreadMarks[i];
            if (mark) mark.setVisible(!show);
            if (show !== this.signHintShown[i]) {
              this.signHintShown[i] = show;
              this.tweens.add({ targets: this.signHints[i], alpha: show ? 1 : 0, duration: 80 });
            }
          }
          if (nearSignIdx >= 0 && actionPressed) {
            window.dispatchEvent(new CustomEvent("open-modal", {
              detail: { modalId: this.signDefs[nearSignIdx].modalId },
            }));
          }

          // ── Exit signpost: keycap when standing at it; the key walks on ────────
          const ep = this.exitPost;
          if (ep) {
            const at = nearSignIdx < 0 && nearGround && !uiOpen && this.player.x > ep.l - 24 && this.player.x < ep.r + 24;
            if (at !== ep.shown) {
              ep.shown = at;
              ep.chevron.setVisible(!at);
              this.tweens.add({ targets: ep.hint, alpha: at ? 1 : 0, duration: 80 });
            }
            if (at && actionPressed) {
              const ex = THEMES[this.roomIndex].exit;
              this.startTransition(ex.to, ex.side === "right");
              return;
            }
          }

          // ── Off-screen sign / social cues ──────────────────────────────────────
          const view = this.cameras.main.worldView;
          // Top of the touch buttons / dock in screen px, re-read twice a second.
          if (time - this.touchTopAt > 500) {
            this.touchTopAt = time;
            const cr = this.game.canvas.getBoundingClientRect();
            const k = cr.width ? this.scale.width / cr.width : 1;
            let top = Infinity;
            document.querySelectorAll<HTMLElement>(".gm-touch").forEach(el => {
              const r = el.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) top = Math.min(top, (r.top - cr.top) * k);
            });
            this.touchTop = top;
          }
          // A label counts as seen only if it is wholly on screen and above the
          // touch buttons and dock; otherwise its cue shows (on the side of the
          // screen it is nearer when it is in view but covered).
          const z = this.zoom, sw = this.scale.width;
          const hiddenSide = (r: readonly [number, number, number, number]): "l" | "r" | null => {
            const l = (r[0] - view.x) * z, rr = (r[2] - view.x) * z;
            const t = (r[1] - view.y) * z, b = (r[3] - view.y) * z;
            if (l >= 0 && rr <= sw && t >= 0 && b <= this.touchTop - 4) return null;
            return l + rr < sw ? "l" : "r";
          };
          for (let i = 0; i < this.unreadMarks.length; i++) {
            // The "!" over a board sunk behind the buttons would read as the button's.
            const m = this.unreadMarks[i];
            if (m && !this.signHintShown[i]) m.setVisible((m.y - view.y) * z < this.touchTop - 4);
          }
          const updateCues = (
            cues: { left: Phaser.GameObjects.Image | null; right: Phaser.GameObjects.Image | null },
            xs: number[], keyOf: (i: number) => string, worldY: number,
            rects?: Array<readonly [number, number, number, number] | undefined>,
          ) => {
            if (!cues.left || !cues.right) return;
            let li = -1, ri = -1;
            for (let i = 0; i < xs.length; i++) {
              const r = rects?.[i];
              const side = r ? hiddenSide(r)
                : xs[i] + 24 < view.x ? "l" : xs[i] - 24 > view.right ? "r" : null;
              if (side === "l") li = i;                         // nearest to the left
              else if (side === "r" && ri < 0) ri = i;          // nearest to the right
            }
            // Screen px (no vertical scroll), or a fixed lane under the HUD on
            // a landscape phone, where the soil row is behind the buttons.
            const y = this.landscape ? this.LS_CUE_Y : worldY * this.zoom;
            const place = (img: Phaser.GameObjects.Image, idx: number, side: "l" | "r") => {
              const on = idx >= 0 && !uiOpen;
              img.setVisible(on);
              if (!on) return;
              const key = `edge-${side}-${keyOf(idx)}`;
              if (img.texture.key !== key) img.setTexture(key);
              const [hx, hy] = this.hudPos(side === "l" ? 4 : this.scale.width - 4, y);
              img.setPosition(Math.round(hx), Math.round(hy));
            };
            place(cues.left, li, "l");
            place(cues.right, ri, "r");
          };
          // Signs: on the dark soil just under the grass line.
          // The other room counts as one more item just past the exit edge.
          {
            const items: Array<{ x: number; key: string; rect?: readonly [number, number, number, number] }> =
              this.signDefs.map((d, i) => ({ x: d.x, key: d.modalId, rect: this.signLabelRects[i] }));
            const exitRight = THEMES[this.roomIndex].exit.side === "right";
            const past = { x: exitRight ? width + 80 : -80, key: "room" };
            if (exitRight) items.push(past); else items.unshift(past);
            updateCues(this.edgeCues, items.map(d => d.x), i => items[i].key, this.cueLaneY, items.map(d => d.rect));
          }
          // Social tiles: every tile whose centre is out of view is named, in
          // world order ("< LinkedIn · GitHub"), at the screen edge on a second
          // line right under the sign cue's lane, so cues never sit beside a
          // frame (where they read as its caption) or run into each other.
          {
            const sc = this.socialCues, mkTex = this.cueTex;
            if (sc.left && sc.right && mkTex) {
              const links = this.socialLinks;
              const y = (this.cueLaneY + this.CUE_H + 1) * this.zoom;
              const place = (img: Phaser.GameObjects.Image, side: "l" | "r") => {
                const list = links.filter(l => (side === "l" ? l.x < view.x : l.x > view.right));
                const on = list.length > 0 && !uiOpen;
                img.setVisible(on);
                if (!on) return;
                const names = list.map(l => l.label).join(" · ");
                const key = `edge-${side}-soc-${names}`;
                mkTex(key, side === "l" ? `< ${names}` : `${names} >`);
                if (img.texture.key !== key) img.setTexture(key);
                const [hx, hy] = this.hudPos(side === "l" ? 4 : this.scale.width - 4, y);
                img.setPosition(Math.round(hx), Math.round(hy));
              };
              place(sc.left, "l");
              place(sc.right, "r");
            }
          }

          // ── Social proximity (link triggers) ───────────────────────────────────
          let nearSocialIdx = -1;
          for (let i = 0; i < this.socialLinks.length; i++) {
            if (Math.abs(this.player.x - this.socialLinks[i].x) < 64) {
              nearSocialIdx = i;
              break;
            }
          }
          this.activeSocial = nearSocialIdx;
          // Prefer the sign (modal) when standing near both — avoids a single
          // press firing a modal and a social link at the same x position.
          if (nearSocialIdx >= 0 && nearSignIdx < 0 && actionPressed) {
            window.dispatchEvent(new CustomEvent("open-social", {
              detail: { url: this.socialLinks[nearSocialIdx].url },
            }));
          }

          // Room exits
          const half  = (body.width / 2) + 8;
          if (this.player.x < -half + 4 && this.roomIndex > 0) {
            this.startTransition(this.roomIndex - 1, false);
          } else if (this.player.x > width + half - 4 && this.roomIndex < ROOMS.length - 1) {
            this.startTransition(this.roomIndex + 1, true);
          }

          // Clamp at world edges (first and last room)
          if (this.roomIndex === 0)
            this.player.x = Math.max(this.player.x, half + 2);
          if (this.roomIndex === ROOMS.length - 1)
            this.player.x = Math.min(this.player.x, width - half - 2);
        }

        // ── Sky life ─────────────────────────────────────────────────────────────
        // A swallow (or two or three in a loose group) or a heron crosses the
        // top of the sky, from just outside the view, in either direction.
        private spawnBirds(kind: "swallow" | "heron"): void {
          const view = this.cameras.main.worldView;
          const dir = Math.random() < 0.5 ? 1 : -1;
          const [y0, y1] = this.skyBand;
          const n = kind === "heron" ? 1 : 1 + Math.floor(Math.random() * 3);
          const lead = y0 + Math.random() * Math.max(0, y1 - y0);
          const speed = kind === "heron" ? 58 + Math.random() * 12 : 130 + Math.random() * 50;
          for (let i = 0; i < n; i++) {
            const half = kind === "heron" ? 40 : 20;
            // Flock members trail the leader 40-70 px apart and fly at its
            // speed, so they never close up into one blob.
            const gap = i * 40 + (i ? Math.random() * 30 : 0);
            const x = dir > 0 ? view.x - half - gap : view.right + half + gap;
            const baseY = Math.max(y0, Math.min(y1, lead + (i ? (Math.random() * 36 - 18) : 0)));
            const spr = this.add.sprite(Math.round(x), Math.round(baseY), `${kind}-0`)
              .setScale(S).setDepth(this.birdDepth).setFlipX(dir < 0)
              .play({ key: kind === "heron" ? "Heron" : "Swallow", startFrame: Math.floor(Math.random() * 4) });
            this.birds.push({
              spr, kind, x, vx: dir * speed, baseY,
              amp: kind === "heron" ? 4 : 5 + Math.random() * 4, freq: kind === "heron" ? 0.7 : 1.4 + Math.random() * 0.8,
              phase: Math.random() * 6, mode: "flap", modeLeft: 0.6 + Math.random() * 0.8, dip: 0, lift: 0,
            });
          }
        }

        private birdDepth = 3.5;

        private updateBirds(time: number, dt: number): void {
          if (this.nextSwallowAt === 0) {
            this.nextSwallowAt = time + 2500 + Math.random() * 2500;
            this.nextHeronAt   = time + 25000 + Math.random() * 20000;
          }
          if (time >= this.nextSwallowAt) {
            this.nextSwallowAt = time + 9000 + Math.random() * 9000;
            if (this.birds.length < 6) this.spawnBirds("swallow");
          }
          if (time >= this.nextHeronAt) {
            this.nextHeronAt = time + 40000 + Math.random() * 30000;
            if (!this.birds.some(b => b.kind === "heron")) this.spawnBirds("heron");
          }
          const view = this.cameras.main.worldView;
          const t = time / 1000;
          // Swallows from different flocks that drift together ease apart
          // vertically (at least ~28 px across, 20 px up and down).
          for (let i = 0; i < this.birds.length; i++) for (let j = i + 1; j < this.birds.length; j++) {
            const a = this.birds[i], b = this.birds[j];
            if (a.kind !== "swallow" || b.kind !== "swallow") continue;
            const dy = b.spr.y - a.spr.y;
            if (Math.abs(b.x - a.x) < 28 && Math.abs(dy) < 20) {
              const push = (dy >= 0 ? 1 : -1) * 45 * dt;
              const [y0, y1] = this.skyBand;
              b.baseY = Math.max(y0 - 10, Math.min(y1 + 10, b.baseY + push));
              a.baseY = Math.max(y0 - 10, Math.min(y1 + 10, a.baseY - push));
            }
          }
          for (let i = this.birds.length - 1; i >= 0; i--) {
            const b = this.birds[i];
            b.x += b.vx * dt;
            b.spr.x = Math.round(b.x);
            // Flap a while, then glide (swallows sometimes dip in a short swoop).
            b.modeLeft -= dt;
            if (b.modeLeft <= 0) {
              const heron = b.kind === "heron";
              if (b.mode === "flap") {
                b.mode = !heron && Math.random() < 0.3 ? "swoop" : "glide";
                b.modeLeft = heron ? 1.2 + Math.random() * 1.2 : b.mode === "swoop" ? 0.55 : 0.4 + Math.random() * 0.6;
                b.spr.anims.stop();
                b.spr.setTexture(`${b.kind}-${b.mode === "swoop" ? "swoop" : "glide"}`);
              } else {
                b.mode = "flap";
                b.modeLeft = heron ? 2 + Math.random() * 2 : 0.7 + Math.random() * 1;
                b.spr.play(heron ? "Heron" : "Swallow");
              }
            }
            // Swoop: a quick dip and back up over its duration.
            const dipTarget = b.mode === "swoop" ? Math.sin(Math.PI * (1 - b.modeLeft / 0.55)) * 16 : 0;
            b.dip += (dipTarget - b.dip) * Math.min(1, dt * 10);
            const rawY = b.baseY + Math.sin(t * b.freq * Math.PI * 2 * 0.5 + b.phase) * b.amp + b.dip;
            // Climb over the tree crown (looking ahead along the flight path),
            // never across it: the lowest wing tip stays 24px above the top leaf.
            const half = b.kind === "heron" ? 40 : 18;
            const ahead = b.x + Math.sign(b.vx) * 110;
            const top = this.crownTopAt(Math.min(b.x, ahead) - half - 8, Math.max(b.x, ahead) + half + 8);
            const want = Number.isFinite(top) ? Math.max(0, rawY - (top - 24 - half)) : 0;
            b.lift += (want - b.lift) * Math.min(1, dt * 5);
            if (want > b.lift && Number.isFinite(this.crownTopAt(b.x - half, b.x + half))) b.lift = want;
            b.spr.y = Math.round(rawY - b.lift);
            const gone = b.vx > 0 ? b.x > view.right + 120 : b.x < view.x - 120;
            if (gone) { b.spr.destroy(); this.birds.splice(i, 1); }
          }
        }

        // Highest crown pixel (world y) over world columns [x0, x1]; Infinity if none.
        private crownTopAt(x0: number, x1: number): number {
          const c = this.crownTops;
          if (!c) return Infinity;
          let top = Infinity;
          const q0 = Math.max(0, Math.floor((x0 - c.x) / S)), q1 = Math.min(c.tops.length - 1, Math.floor((x1 - c.x) / S));
          for (let q = q0; q <= q1; q++) if (c.tops[q] < top) top = c.tops[q];
          return top;
        }

        // Restart a petal at a random canopy pixel, fading in.
        private respawnPetal(p: RoomScene["petals"][number]): void {
          const [sx, sy] = this.petalSpawns[Math.floor(Math.random() * this.petalSpawns.length)];
          p.x0 = sx; p.y = sy; p.age = 0; p.wait = 0;
          p.vy = 16 + Math.random() * 10;
          p.drift = 2 + Math.random() * 5;              // a light breeze to the right
          p.amp = 8 + Math.random() * 10;
          p.freq = 0.7 + Math.random() * 0.5;
          p.phase = Math.random() * Math.PI * 2;
          p.spr.setFlipX(Math.random() < 0.5).setPosition(Math.round(sx), Math.round(sy))
            .setVisible(true).setAlpha(0);
          this.tweens.add({ targets: p.spr, alpha: 1, duration: 900, ease: "Sine.easeOut" });
        }

        private showJoke(): void {
          if (this.jokeShown) return;
          this.jokeShown = true;
          const jokes: string[] = this.cache.json.get("dad-jokes") ?? [];
          if (!jokes.length) return;
          // On the ground near a sign, skip the joke rather than cover a label.
          this.showBubble(jokes[Math.floor(Math.random() * jokes.length)], true, false);
        }

        // Speech bubble by the panda: balanced crisp text on a cream panel,
        // drawn at native scale with a short stepped tail whose tip sits just
        // above the panda's head. The panel goes above-right of the head where
        // it can (else above-left / centred), always inside the view, and
        // keeps clear of the sign labels and their badge/keycap slot; it
        // prefers the placement that covers the least of the tree crown.
        // Returns false (and shows nothing) when `avoidSigns` is set and no
        // placement clears the signs.
        private showBubble(text: string, avoidSigns = false, avoidPlanks = avoidSigns): boolean {
          this.hideBubbleImage();
          const view = this.cameras.main.worldView;
          const pad = 5;
          const ax = Math.round(this.player.x), ay = Math.round(this.player.y - this.BUBBLE_DY); // tail tip (world)
          const R = 8;                       // tail cream rows, from the panel's border row down to the tip
          const LEAN = 4;                    // most the tail leans sideways (native px)
          const textAt = (maxWidth: number) => {
            const tk = `${maxWidth}|${text}`;
            let t = this.bubbleText.get(tk);
            if (!t) {
              t = rasterPixelText(PIXEL_FONT, text, { fill: INK, outline: null, maxWidth, align: "center" });
              this.bubbleText.set(tk, t);
            }
            return t;
          };
          // The usual wrap width, and a wider, shorter panel (fewer lines) as a
          // fallback: in the tree its top then stays under the crown's top
          // plank, which the usual two-line panel covers.
          const widths = [view.width / S < 260 ? 100 : 128];
          if (view.width / S >= 260) widths.push(200);
          let best: { l: number; score: number; signs: number; txt: PixelText } | null = null;
          for (const [wi, maxWidth] of widths.entries()) {
            const txt = textAt(maxWidth);
            const bw = txt.w + pad * 2, bh = txt.h + pad * 2 - 2;
            if (wi > 0 && (bh >= textAt(widths[0]).h + pad * 2 - 2 || bw * S > view.width - 8)) continue;
            const top = ay - (bh + R) * S;     // panel top (world)
            const clampLeft = (l: number) =>
              Math.round(Math.max(view.x + 4, Math.min(view.right - 4 - bw * S, l)) / S) * S;
            const overlap = (r: [number, number, number, number], l: number) =>
              Math.max(0, Math.min(r[2], l + bw * S) - Math.max(r[0], l)) *
              Math.max(0, Math.min(r[3], top + bh * S) - Math.max(r[1], top));
            const crownCover = (l: number) => {
              const m = this.treeMask;
              if (!m) return 0;
              let n = 0, all = 0;
              for (let y = top; y < top + bh * S; y += 2 * S) for (let x = l; x < l + bw * S; x += 2 * S) {
                all++;
                const q = Math.floor((x - m.x) / S), r = Math.floor((y - m.y) / S);
                if (q >= 0 && r >= 0 && q < m.w && r < m.h && m.a[(r * m.w + q) * 4 + 3] > 0) n++;
              }
              return all ? n / all : 0;
            };
            // Candidates: tip near the panel's left end (above-right), its right
            // end (above-left), or the middle.
            const cands = [
              { l: ax - 9 * S, pref: 0 },
              { l: ax - (bw - 9) * S, pref: 0.15 },
              { l: ax - Math.floor(bw / 2) * S, pref: 0.1 },
            ];
            for (const c of cands) {
              const l = clampLeft(c.l);
              const tipX = Math.round((ax - l) / S);
              const rootC = Math.max(6, Math.min(bw - 7, tipX));
              const lean = Math.abs(rootC - tipX);
              let signs = 0, planks = 0;
              for (const r of this.signRects) signs += overlap(r, l);
              for (const r of this.plankRects) planks += overlap(r, l);
              const score = (signs > 0 ? 1000 + signs / (S * S) : 0) + (planks > 0 ? 100 + planks / (S * S) : 0) +
                crownCover(l) + c.pref + Math.max(0, lean - LEAN) * 0.2 + wi * 0.5;
              if (avoidPlanks) signs += planks;
              if (!best || score < best.score) best = { l, score, signs, txt };
            }
          }
          if (!best || (avoidSigns && best.signs > 0)) return false;
          const left = best.l, txt = best.txt;
          const bw = txt.w + pad * 2, bh = txt.h + pad * 2 - 2;
          this.bubbleNow = { text, avoidPlanks };
          // Native coords relative to the panel's top-left.
          const tipX = Math.round((ax - left) / S);
          // Tail root on the panel's bottom edge, at most LEAN px from the tip.
          const rootC = Math.max(6, Math.min(bw - 7, tipX + Math.max(-LEAN, Math.min(LEAN, 3 * Math.sign(bw / 2 - tipX)))));
          const cx0 = Math.min(0, tipX - 3), cx1 = Math.max(bw, tipX + 4);
          const cw = cx1 - cx0, ch = bh + R;
          const ox = -cx0;                                      // panel offset in the canvas
          const c = document.createElement("canvas");
          c.width = cw; c.height = ch;
          const ctx = c.getContext("2d")!;
          ctx.fillStyle = INK;
          ctx.fillRect(ox + 1, 0, bw - 2, bh); ctx.fillRect(ox, 1, bw, bh - 2);
          ctx.fillStyle = CREAM;
          ctx.fillRect(ox + 2, 1, bw - 4, bh - 2); ctx.fillRect(ox + 1, 2, bw - 2, bh - 4);
          // Tail: a stepped wedge, 6px wide where it opens into the panel and
          // 1px at the tip, cream with a 1px ink outline (same stroke as the
          // panel border). Row 0 is the panel's bottom border row.
          const mask = new Uint8Array(cw * ch);
          for (let i = 0; i < R; i++) {
            const w = Math.max(1, Math.round(6 - 5 * i / (R - 1)));
            const cc = ox + rootC + (tipX - rootC) * i / (R - 1);
            const x0 = Math.round(cc - (w - 1) / 2);
            for (let x = x0; x < x0 + w; x++) if (x >= 0 && x < cw) mask[(bh - 1 + i) * cw + x] = 1;
          }
          const at = (x: number, y: number) => x >= 0 && y >= 0 && x < cw && y < ch && mask[y * cw + x] === 1;
          for (let y = bh - 1; y < ch; y++) for (let x = 0; x < cw; x++) {
            if (at(x, y)) { ctx.fillStyle = CREAM; ctx.fillRect(x, y, 1, 1); continue; }
            if (y < bh) continue;
            if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) ||
                at(x - 1, y - 1) || at(x + 1, y - 1)) { ctx.fillStyle = INK; ctx.fillRect(x, y, 1, 1); }
          }
          // Panel and tail at art resolution, upscaled; text at text resolution.
          const hi = upscaleArt(c);
          hi.getContext("2d")!.drawImage(txt.canvas, (ox + pad) * TR, (pad - 1) * TR);
          const key = this.canvasTexture(`joke-${this.textSeq++}`, hi);
          // Anchor: the ink pixel just under the tip's last cream row.
          this.jokeBubble = this.add.image(ax, ay, key)
            .setOrigin((ox + tipX + 0.5) / cw, 1).setScale(S / TR).setDepth(26);
          return true;
        }

        private bubbleText = new Map<string, PixelText>();
        private bubbleNow: { text: string; avoidPlanks: boolean } | null = null;

        private hideBubbleImage(): void {
          if (!this.jokeBubble) return;
          const key = this.jokeBubble.texture.key;
          this.jokeBubble.destroy();
          if (this.textures.exists(key)) this.textures.remove(key);
          this.jokeBubble = null;
          this.bubbleNow = null;
        }

        private hideJoke(): void {
          this.jokeShown = false;
          this.hideBubbleImage();
        }

        // Restart this room at the new screen size, keeping the panda where it was.
        relayout() {
          if (this.transitioning || !this.player) return;
          this.scene.restart({ fromLeft: this.entryFromLeft, resumeX: this.player.x });
        }

        private startTransition(nextIndex: number, playerEnteredFromLeft: boolean) {
          this.transitioning = true;
          this.cameras.main.fadeOut(180, 0, 0, 0);
          this.cameras.main.once(
            Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE,
            () => this.scene.start(ROOMS[nextIndex].key, { fromLeft: playerEnteredFromLeft })
          );
        }
      }

      // ── Room scene ────────────────────────────────────────────────────────────
      const roomScenes = ROOMS.map((r, i) => new RoomScene({ key: r.key }, i));

      const game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: containerRef.current,
        backgroundColor: "#1c2a26",
        pixelArt: true,
        roundPixels: true,
        scale: {
          mode: Phaser.Scale.RESIZE,
          autoCenter: Phaser.Scale.CENTER_BOTH,
        },
        physics: {
          default: "arcade",
          arcade: { gravity: { x: 0, y: 2000 }, debug: false },
        },
        scene: roomScenes,
      });

      gameRef.current = game;
      game.events.once("ready", () => setLoading(false));
      // The room is laid out once per scene start, so a rotated phone (or a
      // much resized window) restarts the current room in place.
      {
        const kind = (w: number, h: number) => `${w >= 1700 && h >= 1000}|${h < 500 && w > h}`;
        let last = { w: window.innerWidth, h: window.innerHeight };
        game.scale.on(Phaser.Scale.Events.RESIZE, () => {
          window.clearTimeout(relayoutTimer);
          relayoutTimer = window.setTimeout(() => {
            const w = game.scale.width, h = game.scale.height;
            if (kind(w, h) === kind(last.w, last.h) && Math.abs(w - last.w) <= 40 && Math.abs(h - last.h) <= 150) return;
            last = { w, h };
            const sc = game.scene.getScenes(true)[0];
            if (sc instanceof RoomScene) sc.relayout();
          }, 250);
        });
      }
    }).catch((err) => {
      console.error("Phaser failed to load:", err);
      setLoadError(true);
      setLoading(false);
    });

    return () => {
      aborted = true;
      window.clearTimeout(relayoutTimer);
      if (gameRef.current) {
        gameRef.current.destroy(true);
        gameRef.current = null;
      }
    };
  }, []);

  return (
    <div style={{ position: "relative", width: "100%", height: "100vh" }}>
      {loading && !loadError && <GameLoader />}
      {loadError && <GameLoader error />}
      {modal && <Modal modalId={modal} onClose={() => setModal(null)} isTouch={isTouch} />}
      {showEscMenu && <EscMenu onClose={() => setShowEscMenu(false)} />}
      {isTouch && !loading && !loadError && !modal && !showEscMenu && (
        <TouchControls
          touchRef={touchRef}
          onPause={() => window.dispatchEvent(new CustomEvent("game-esc"))}
        />
      )}
      <div
        ref={containerRef}
        style={{
          width: "100%",
          height: "100%",
          opacity: loading ? 0 : 1,
          transition: "opacity 0.3s ease",
        }}
      />
    </div>
  );
}
