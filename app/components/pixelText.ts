// Crisp pixel text shared by the game scenes (rooms and Coconut Toss).
// Moved out of PlatformerGame.tsx unchanged so every scene rasterises text the
// same way. Browser-only (uses canvas and document.fonts).

// Pixel font for in-game text. layout.tsx puts Pixelify Sans on <body> as the
// CSS variable --font-pixel (next/font hashes the family name), so resolve it
// at runtime and wait for it before Phaser rasterises any text.
export const PIXEL_FONT_FALLBACK = '"Pixelify Sans", monospace';
export async function loadPixelFont(): Promise<string> {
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
export const TEXT_PX   = 11;
export const TEXT_ASC  = 8;   // rows above the baseline in a line box (cap height is 7)
export const TEXT_DESC = 3;   // rows below it (descenders are 2)
export const TEXT_LINE = TEXT_ASC + TEXT_DESC;
export const TR        = 2;   // text canvas pixels per art pixel

export const CREAM   = "#f5eecc";
export const OUTLINE = "#22180f";
export const INK     = "#2a2118";

export type PixelTextOpts = {
  fill?: string;
  outline?: string | null;
  maxWidth?: number;            // wrap (and balance) lines to this many art px
  align?: "left" | "center";
  shear?: number;               // rows per column, to sit on a tilted board
};
export type PixelText = {
  canvas: HTMLCanvasElement;    // TR * w by TR * h
  w: number; h: number;         // art px
  capMid: number;               // art row of the first line's cap-height centre
};

export function hexRgb(s: string): [number, number, number] {
  return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
}

// Nearest-neighbour upscale of art-resolution pixels to text resolution, so
// art and text can share one canvas (drawn at S / TR).
export function upscaleArt(src: HTMLCanvasElement, f = TR): HTMLCanvasElement {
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
export function glyphPhase(font: string, ch: string): number {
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
export const GLYPH_BITMAPS: Record<string, { top: number; rows: string[]; adv?: number }> = {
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
export function glyphInkLeft(font: string, ch: string): number {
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

export function rasterPixelText(font: string, text: string, o: PixelTextOpts = {}): PixelText {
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
export type Plate = { padX?: number; padY?: number; alpha?: number };
export function platePixelText(t: PixelText, p: Plate = {}): PixelText {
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
