// Coconut Toss: the third scene, a peg-board shooter in the spirit of the
// genre (aim, drop a ball through a field of pegs, light every orange one).
// The red panda sits at the top and tosses themed items from a bamboo barrel.
//
// Rendering: three cameras. The main camera draws the darkened backdrop at
// screen scale; the board camera draws the board (art, pegs, balls, panda,
// effects) in board space (384 x 512) at one scale k, clipped to the board's
// rectangle on screen; the UI camera draws the HUD and all text at screen
// scale, so text stays as crisp as on the rest of the site.
import type * as PhaserNS from "phaser";
import {
  BOARD_W, BOARD_H, WALL_L, WALL_R, STEP, PHYS,
  addBall, advance, aimVelocity, createWorld, makeBoat, makePeg, predictLongPath, predictPath, updateRings,
  type Ball, type Peg, type PhysEvent, type World,
} from "./physics";
import { LEVELS, multiplierFor, multiplierZones, type BoardArt, type LevelDef } from "./levels";
import { FIRE_TIME, OWL_GUIDE_T, OWL_SHOTS, POP_RADIUS, POWERS, type PowerKey } from "./powers";
import { isUnlocked, readTrail, recordWin, starsFor, totalStars, trailScore, writeTrail, type TrailState } from "./trail";
import { ALL_ITEMS, FALLBACK_ITEM, FREE_ITEM, itemForShot, type ShotItem } from "./items";
import {
  rasterPixelText, platePixelText, TR, CREAM,
  type PixelTextOpts, type Plate,
} from "../pixelText";
import { play as sfx } from "../sfx";

export const COCONUT_TOSS_KEY = "coconut-toss";

/** One board as the trail map shows it. */
export type TrailBoard = {
  name: string;
  /** Board art URL (384 x 512, drawn small with pixelated scaling). */
  art: string;
  powerName: string;
  /** Power icon URL (16 x 16). */
  powerIcon: string;
  unlocked: boolean;
  cleared: boolean;
  stars: number;
  best: number;
};

/** Panels the scene asks React to show (window event "peggle-panel"). */
export type PegglePanel =
  | { kind: "intro" }
  | {
      kind: "won"; board: string; last: boolean; nextBoard?: string;
      /**
       * The board score: pegs, style shots and tosses left (10,000 each). Stars,
       * Best and the trail score all count this; the bonus pot is extra.
       */
      boardScore: number;
      /** Stars this clear earned (1-3), the board's stars before it, and its best board score now. */
      stars: number; prevStars: number; best: number; newBest: boolean;
      /** The board score that earns the next star (absent at 3 stars). */
      nextStar?: number;
      /** The bonus pot the last toss landed in (absent when none), and the total with it. */
      potBonus?: number; total?: number;
      /** Style bonuses earned on the board ("Long Shot" and so on), in order. */
      styles: Array<{ name: string; points: number }>;
    }
  | { kind: "lost"; board: string; score: number; left: number }
  | {
      kind: "map"; boards: TrailBoard[];
      /** The board in play (highlighted). */
      current: number;
      trailScore: number; totalStars: number;
      /** True when a board is in play under the map (a Close button returns to it). */
      canClose: boolean;
    };
/** What the panels and the buttons send back (window event "peggle-action"). */
export type PeggleAction = "play" | "next" | "retry" | "again" | "back" | "map" | "close-map" | `board:${number}`;

export type PeggleDeps = {
  /** Resolved pixel font family (see loadPixelFont). */
  font: string;
  /** Scene key of the room the back button returns to. */
  backKey: string;
  /** True when that room is entered from its left edge (Coconut Toss lies past it). */
  backFromLeft: boolean;
  /** True while a React overlay (pause menu, panel) is open: the board freezes. */
  isUiOpen: () => boolean;
  /**
   * True while the game is paused (the ESC menu or a modal is up, not a
   * Coconut Toss panel): the scene clock and tweens stop, so pops, sounds and
   * the end-of-shot panel wait for it to close.
   */
  isPaused?: () => boolean;
};

const G = "/game/peggle";
const SEEN_KEY = "rflor-coconut-toss-seen";
const PIVOT = { x: 192, y: 44 };          // barrel pivot (board space), just under the panda's chin
const MUZZLE = 28;                         // ball spawn distance from the pivot
const PANDA_Y = 50;                        // the seated panda's feet (board space)
const LAUNCH_H = 92;                       // board rows the launcher camera keeps in view
const AIM_MAX = 85;
const POT_VALUES = [10000, 25000, 100000, 25000, 10000];
/** One toss worth this much (the purple peg's bonus left out) earns a free toss. */
const FREE_BALL_SCORE = 1750;
const SHOT_BONUS = 10000;
const PEG_POINTS = { blue: 10, orange: 100, purple: 500, green: 10 } as const;
/** Style shots: an orange lit this far (board units) from the toss's last new peg. */
const LONG_SHOT_DIST = 220;
/** Style shots: an orange lit within this long (s) of a wall bounce, touching nothing between. */
const OFF_WALL_T = 0.6;
/** Style shots: this many new pegs lit by one toss. */
const PEG_PARTY = 25;
const STYLE_POINTS = { long: 2500, wall: 1000, party: 5000 } as const;
const STYLE_NAMES = { long: "Long Shot", wall: "Off the Wall", party: "Peg Party" } as const;
/** Frame colours per board (body, highlight, node). */
const FRAME_COLORS: Record<BoardArt, readonly [number, number, number]> = {
  grove: [0x8e9a45, 0xc4c76d, 0x4c5624],
  temple: [0x66704a, 0x9da47a, 0x383f26],
  lanterns: [0x56603a, 0x8c9562, 0x2e3420],
  pond: [0x7f9a6a, 0xb8cfa0, 0x445a38],
  blossom: [0x9a6a58, 0xd6a291, 0x553226],
  falls: [0x4f6a4a, 0x86a37c, 0x2a3a28],
  maples: [0x9a6430, 0xd29a58, 0x52321a],
  summit: [0x5a6078, 0x9aa2bc, 0x30344a],
};
/** A soft shadow (or, on dark boards, a soft light) under every peg, where the art competes with them. */
const PEG_BACKING: Partial<Record<BoardArt, { tint: number; alpha: number }>> = {
  pond: { tint: 0x14202a, alpha: 0.32 },
  blossom: { tint: 0x2a1418, alpha: 0.34 },
  maples: { tint: 0x1a0e06, alpha: 0.5 },
  summit: { tint: 0xd8e4ff, alpha: 0.3 },
};
// Panda frames: 68 x 68 source, columns >= 57 only hold wrapped tail pixels.
const PANDA_W = 60, PANDA_H = 68, PANDA_SRC_W = 57;
/** Ink centre column and feet row of the seated frames. */
const PANDA_CX = 34, PANDA_FEET = 44;
/** Desktop controls: a short list under the score panel (one line where there is no room). */
const DESKTOP_HINT_LINES = ["Mouse: aim", "Click: toss", "ESC: pause", "M: sound"];
const TOUCH_HINT = "Tap to aim, tap again to toss (or drag).";
/** Shown in the hint's place after a tap that only aimed, until the toss. */
const TAP_AGAIN_HINT = "Tap again to toss";
/** How long a second tap at the same spot still tosses, while the aim is unchanged. */
const SECOND_TAP_MS = 5000;
/** Set after the first toss of the visit: the touch hints have done their job. */
const TOSSED_KEY = "rflor-coconut-toss-tossed";

/** True on phones and tablets (the same test the rooms use). */
const isTouchLike = () =>
  window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window || window.innerWidth <= 820;

type PegKind = "blue" | "orange" | "green" | "purple";
type PegObj = {
  phys: Peg;
  kind: PegKind;
  lit: boolean;
  popped: boolean;
  points: number;
  litOrder: number;
  img: PhaserNS.GameObjects.Image;
  glow: PhaserNS.GameObjects.Image | null;   // bricks: additive overlay when lit
  halo: PhaserNS.GameObjects.Image | null;   // soft light under a lit peg
  /** Image scale at rest (big pegs are drawn larger). */
  base: number;
  /** The soft backing under the peg on busy boards. */
  back: PhaserNS.GameObjects.Image | null;
  /** Turns or slides (its image follows the physics every frame). */
  moving: boolean;
};
type State = "intro" | "aim" | "flight" | "popping" | "bonus" | "done";
type Layout = {
  W: number; H: number; k: number;
  bx: number; by: number; bw: number; bh: number;
  mode: "wide" | "narrow";
  /** HUD text scale (1 = one font pixel per two screen px) and the big-number scale. */
  ts: number; big: number;
};

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
/** Blend two 0xRRGGBB colours (t = 0 gives a, 1 gives b). */
const mixColor = (a: number, b: number, t: number) => {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
  return ch(16) | ch(8) | ch(0);
};

export function makePeggleScene(Phaser: typeof PhaserNS, deps: PeggleDeps) {
  const ZONE_COLORS: Record<number, number> = { 1: 0xd9772b, 2: 0xf0a531, 3: 0xf3d54a, 5: 0x8fd14f, 10: 0xd27cf2 };
  const ZONE_CSS: Record<number, string> = { 1: "#f0b27a", 2: "#f7c25a", 3: "#f7e07a", 5: "#b4e57e", 10: "#e3a8f7" };

  return class CoconutTossScene extends Phaser.Scene {
    // ── Run state ───────────────────────────────────────────────────────────
    private levelIndex = 0;
    private trail!: TrailState;
    /** Owl Eye: tosses left with the long guide. */
    private owlShots = 0;
    /** Bounce Back: this toss may still come back from the top once. */
    private bounceArmed = false;
    /** Style shots: where the toss's last new peg was lit, the last wall bounce per ball, and what this toss earned. */
    private lastLitAt = new Map<number, { x: number; y: number }>();
    /** Points from the festival pots (a bonus: stars count the score without them). */
    private potScore = 0;
    /** Tosses left when the board was cleared (10,000 each). */
    private tossesLeft = 0;
    private wallAt = new Map<number, number>();
    private shotStyles = new Set<keyof typeof STYLE_POINTS>();
    /** Every style shot on this board, for the results card. */
    private styles: Array<{ name: string; points: number }> = [];
    private trailT = 0;
    /** New pegs lit by this toss (Peg Party counts them). */
    private shotNew = 0;
    private skipIntro = false;
    private level!: LevelDef;
    private world!: World;
    private acc = 0;
    private state: State = "aim";
    private pegs: PegObj[] = [];
    private pegById = new Map<number, PegObj>();
    private queue: ShotItem[] = [];
    private regularShots = 0;
    private shotItem: ShotItem = FALLBACK_ITEM;
    private ballImgs = new Map<number, PhaserNS.GameObjects.Image>();
    private aimDeg = 0;
    private score = 0;
    private shotScore = 0;
    /** This toss's points without the purple peg's (what the free toss by score counts). */
    private shotFreeScore = 0;
    /** New pegs lit this shot: each one's plink is a step higher. */
    private shotHits = 0;
    private orangesHit = 0;
    private orangeTotal = 0;
    private litSeq = 0;
    private purple: PegObj | null = null;
    private festival = false;
    private timeScale = 1;
    private zoomF = 1;
    private focus = { x: BOARD_W / 2, y: BOARD_H / 2 };
    private lastLantern = false;
    /** The touch in progress: where it started, the aim before it, and whether it moved (a drag). */
    private touchAim: { t0: number; moved: boolean; x0: number; y0: number; aim0: number; offBoard: boolean } | null = null;
    /** The last tap that only aimed (screen px, time, the aim it set): a second tap there tosses. */
    private lastTap: { x: number; y: number; t: number; aim: number } | null = null;
    /** The peg a tap aimed at: on moving boards the aim follows it until the toss. */
    private tapTarget: PegObj | null = null;
    private tapSolveAt = 0;
    private transitioning = false;
    private panelOpen: PegglePanel | null = null;

    // ── Display ─────────────────────────────────────────────────────────────
    private L!: Layout;
    private bgLayer!: PhaserNS.GameObjects.Layer;
    private boardLayer!: PhaserNS.GameObjects.Layer;
    private uiLayer!: PhaserNS.GameObjects.Layer;
    /** The panda and barrel: drawn by their own camera, so a zoomed board never pushes them out of view. */
    private launchLayer!: PhaserNS.GameObjects.Layer;
    private boardCam!: PhaserNS.Cameras.Scene2D.Camera;
    private launchCam!: PhaserNS.Cameras.Scene2D.Camera;
    private uiCam!: PhaserNS.Cameras.Scene2D.Camera;
    private ballHalos = new Map<number, PhaserNS.GameObjects.Image>();
    private dim: PhaserNS.GameObjects.Rectangle | null = null;
    private potAppear = 0;
    private touchUi = false;
    /** The score text the HUD shows right now (checked against the panels by the capture script). */
    private hudScore = "";
    private backdrop: PhaserNS.GameObjects.Image | null = null;
    private frame!: PhaserNS.GameObjects.Graphics;
    private guide!: PhaserNS.GameObjects.Graphics;
    private ghost!: PhaserNS.GameObjects.Image;
    private panda!: PhaserNS.GameObjects.Sprite;
    private barrel!: PhaserNS.GameObjects.Image;
    private loaded!: PhaserNS.GameObjects.Image;
    private paws!: PhaserNS.GameObjects.Image;
    /** The dark disc behind the panda (stronger while the board is zoomed in). */
    private disc!: PhaserNS.GameObjects.Image;
    private discAlpha = 0.5;
    private boatImg: PhaserNS.GameObjects.Image | null = null;
    private potGfx: PhaserNS.GameObjects.Graphics | null = null;
    private potLabels: PhaserNS.GameObjects.Image[] = [];
    private potFlash: number[] = [0, 0, 0, 0, 0];
    private hud: PhaserNS.GameObjects.GameObject[] = [];
    private hudDyn: {
      score?: PhaserNS.GameObjects.Image; mult?: PhaserNS.GameObjects.Image;
      left?: PhaserNS.GameObjects.Image; shots?: PhaserNS.GameObjects.Image;
      meter?: PhaserNS.GameObjects.Graphics; meterRect?: [number, number, number, number];
      tube?: { x: number; y: number; s: number; imgs: PhaserNS.GameObjects.Image[] };
      shotIcon?: PhaserNS.GameObjects.Image;
      next?: PhaserNS.GameObjects.Image;
      /** Side-column HUD (hidden under a panel on short landscape screens). */
      side: PhaserNS.GameObjects.GameObject[];
      hint?: PhaserNS.GameObjects.Image;
      /** "Tap again to toss", in the hint's place while a tap's aim waits. */
      tapHint?: PhaserNS.GameObjects.Image;
      /** Phones: what the green pegs do, in the touch hint's place once it has gone. */
      powerHint?: PhaserNS.GameObjects.Image;
      /** The board's power: icon and name (the pair is centred on cx). */
      power?: { icon: PhaserNS.GameObjects.Image; text: PhaserNS.GameObjects.Image; cx: number; gap: number };
    } = { side: [] };
    private hudDirty = true;
    private hudAt = 0;
    private textMeta = new Map<string, { w: number; h: number; capMid: number }>();
    private textSeq = 0;
    /** What each live HUD field shows (key -> text), to skip redraws. */
    private hudText = new Map<string, string>();
    private keys!: {
      left: PhaserNS.Input.Keyboard.Key; right: PhaserNS.Input.Keyboard.Key;
      a: PhaserNS.Input.Keyboard.Key; d: PhaserNS.Input.Keyboard.Key;
      space: PhaserNS.Input.Keyboard.Key; enter: PhaserNS.Input.Keyboard.Key;
      shift: PhaserNS.Input.Keyboard.Key;
    };
    private resizeTimer = 0;

    constructor() {
      super({ key: COCONUT_TOSS_KEY });
    }

    init(data: { level?: number; skipIntro?: boolean }) {
      // Entered from the grove (no level given): open the board last played.
      this.trail = readTrail(LEVELS.length);
      const want = Math.max(0, Math.min(LEVELS.length - 1, data?.level ?? this.trail.current));
      this.levelIndex = isUnlocked(this.trail, want) ? want : 0;
      this.owlShots = 0;
      this.bounceArmed = false;
      this.lastLitAt = new Map();
      this.potScore = 0;
      this.tossesLeft = 0;
      this.wallAt = new Map();
      this.shotStyles = new Set();
      this.styles = [];
      this.trailT = 0;
      this.skipIntro = Boolean(data?.skipIntro) || data?.level !== undefined;
      this.level = LEVELS[this.levelIndex];
      this.acc = 0;
      this.state = "aim";
      this.pegs = [];
      this.pegById = new Map();
      this.queue = [];
      this.regularShots = 0;
      this.ballImgs = new Map();
      // A few degrees off centre: straight down is a dull first shot.
      this.aimDeg = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 3);
      this.score = 0;
      this.shotScore = 0;
      this.orangesHit = 0;
      this.litSeq = 0;
      this.purple = null;
      this.festival = false;
      this.timeScale = 1;
      this.zoomF = 1;
      this.focus = { x: BOARD_W / 2, y: BOARD_H / 2 };
      this.lastLantern = false;
      this.touchAim = null;
      this.lastTap = null;
      this.transitioning = false;
      this.panelOpen = null;
      this.backdrop = null;
      this.boatImg = null;
      this.potGfx = null;
      this.potLabels = [];
      this.potFlash = [0, 0, 0, 0, 0];
      this.hud = [];
      this.hudDyn = { side: [] };
      this.hudDirty = true;
      this.ballHalos = new Map();
      this.dim = null;
      this.potAppear = 0;
      this.hudScore = "";
      this.dbgHoldZoom = false;
      this.dbgHeld = false;
      this.hudText = new Map();
    }

    preload() {
      const img = (key: string, path: string) => { if (!this.textures.exists(key)) this.load.image(key, path); };
      img(`pg-board-${this.level.board}`, `${G}/boards/${this.level.board}.png`);
      for (const pw of Object.values(POWERS)) img(`pg-power-${pw.key}`, pw.icon);
      for (const k of ["blue", "orange", "green", "purple"]) {
        img(`pg-peg-${k}`, `${G}/pegs/${k}.png`);
        img(`pg-brick-${k}`, `${G}/pegs/brick-${k}.png`);
      }
      img("pg-peg-blue-lit", `${G}/pegs/blue-lit.png`);
      img("pg-peg-orange-lit", `${G}/pegs/orange-lit.png`);
      img("pg-peg-green-lit", `${G}/pegs/green-lit-24.png`);
      img("pg-peg-purple-lit", `${G}/pegs/purple-lit-24.png`);
      for (let i = 0; i < 9; i++) img(`pg-burst-${i}`, `${G}/fx/burst_${String(i).padStart(3, "0")}.png`);
      for (let i = 0; i < 8; i++) img(`pg-sparkle-${i}`, `${G}/fx/sparkle_${String(i).padStart(3, "0")}.png`);
      for (let i = 0; i < 9; i++) img(`pg-splash-${i}`, `${G}/fx/splash_${String(i).padStart(3, "0")}.png`);
      for (const f of ["a", "b", "c", "d"]) img(`pg-firework-${f}`, `${G}/fx/firework-${f}.png`);
      img("pg-glow", `${G}/fx/glow.png`);
      img("pg-catch", `${G}/fx/catch.png`);
      for (const u of ["launcher", "boat", "tube", "star", "trophy"]) img(`pg-${u}`, `${G}/ui/${u}.png`);
      img("pg-panel-wood", "/game/ui/panel-wood.png");
      // Items: a file that is not there yet falls back to the coconut.
      for (const it of ALL_ITEMS) img(`pg-item-${it.key}`, it.file);
      // The homepage panda's seated frames (raw; cropped in create()).
      for (let i = 0; i < 8; i++) {
        img(`pdraw-sit-${i}`, `/game/panda/sit/south_${String(i).padStart(3, "0")}.png`);
      }
    }

    // ── Helpers ─────────────────────────────────────────────────────────────
    private itemTex(it: ShotItem): string {
      const k = `pg-item-${it.key}`;
      return this.textures.exists(k) ? k : `pg-item-${FALLBACK_ITEM.key}`;
    }

    private toBoard<T extends PhaserNS.GameObjects.GameObject>(o: T): T { this.boardLayer.add(o); return o; }
    private toUi<T extends PhaserNS.GameObjects.GameObject>(o: T): T { this.uiLayer.add(o); return o; }

    /** Pixel text texture (cached by content unless `key` is given, which is replaced). */
    private textTex(s: string, o: PixelTextOpts & { plate?: Plate; key?: string } = {}) {
      const key = o.key ?? `pgt|${o.fill ?? ""}|${o.outline ?? ""}|${o.plate ? JSON.stringify(o.plate) : ""}|${o.maxWidth ?? ""}|${o.align ?? ""}|${s}`;
      if (!o.key) {
        const m = this.textMeta.get(key);
        if (m && this.textures.exists(key)) return { key, ...m };
      }
      const raw = rasterPixelText(deps.font, s, o);
      const t = o.plate ? platePixelText(raw, o.plate) : raw;
      if (this.textures.exists(key)) this.textures.remove(key);
      this.textures.addCanvas(key, t.canvas);
      const meta = { w: t.w, h: t.h, capMid: t.capMid };
      this.textMeta.set(key, meta);
      return { key, ...meta };
    }

    /**
     * Crisp text on the UI camera. `scale` 1 = one font pixel per two screen
     * pixels, as on the homepage. Origin y 0.5 means the cap-height centre.
     */
    private uiText(
      x: number, y: number, s: string, scale = 1,
      o: PixelTextOpts & { plate?: Plate; key?: string } = {}, origin: [number, number] = [0.5, 0.5],
    ) {
      const t = this.textTex(s, o);
      const oy = origin[1] === 0.5 ? t.capMid / t.h : origin[1];
      const im = this.add.image(Math.round(x), Math.round(y), t.key).setOrigin(origin[0], oy).setScale(scale * 2 / TR);
      return this.toUi(im);
    }

    /** Board point to screen point (through the board camera, zoom included). */
    private toScreen(x: number, y: number): [number, number] {
      const cam = this.boardCam;
      const v = cam.worldView;
      return [cam.x + (x - v.x) * cam.zoom, cam.y + (y - v.y) * cam.zoom];
    }

    private muzzle(): { x: number; y: number } {
      const a = this.aimDeg * Math.PI / 180;
      return { x: PIVOT.x + Math.sin(a) * MUZZLE, y: PIVOT.y + Math.cos(a) * MUZZLE };
    }

    private emit(name: string, detail: unknown) {
      window.dispatchEvent(new CustomEvent(name, { detail }));
    }

    private showPanel(p: PegglePanel | null) {
      this.panelOpen = p;
      this.emit("peggle-panel", p);
      this.applyHudVisibility();
      // Portrait: the card sits over the bottom of the board, so the festival
      // pots and their labels fade out rather than peek out from under it.
      if (p && this.potGfx && this.L?.mode === "narrow") {
        this.tweens.add({ targets: [this.potGfx, ...this.potLabels], alpha: 0, duration: 250 });
      }
    }

    // ── Build ───────────────────────────────────────────────────────────────
    /**
     * The board art. The temple's crescent moon sits right behind the panda,
     * where it read through the dark disc, so it is painted out with the sky
     * (each row's most common colour; the sky there is flat horizontal bands).
     */
    private boardTexture(): string {
      const key = `pg-board-${this.level.board}`;
      if (this.level.board !== "temple" || !this.textures.exists(key)) return key;
      const out = `${key}-nomoon`;
      if (this.textures.exists(out)) return out;
      const src = this.textures.get(key).getSourceImage() as HTMLImageElement;
      const ct = this.textures.createCanvas(out, src.width, src.height);
      if (!ct) return key;
      const c = ct.context;
      c.imageSmoothingEnabled = false;
      c.drawImage(src, 0, 0);
      const X0 = 160, X1 = 204, Y0 = 8, Y1 = 50;
      const row = c.getImageData(100, Y0, 170, Y1 - Y0);
      const patch = c.getImageData(X0, Y0, X1 - X0, Y1 - Y0);
      for (let y = 0; y < Y1 - Y0; y++) {
        const count = new Map<number, number>();
        for (let x = 0; x < row.width; x++) {
          const i = (y * row.width + x) * 4, d = row.data;
          const v = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
          count.set(v, (count.get(v) ?? 0) + 1);
        }
        let sky = 0, n = -1;
        for (const [v, m] of count) if (m > n) { n = m; sky = v; }
        for (let x = 0; x < patch.width; x++) {
          const i = (y * patch.width + x) * 4;
          patch.data[i] = sky >> 16; patch.data[i + 1] = (sky >> 8) & 255; patch.data[i + 2] = sky & 255; patch.data[i + 3] = 255;
        }
      }
      c.putImageData(patch, X0, Y0);
      ct.refresh();
      return out;
    }

    private buildPandaTextures() {
      for (const [dir, n] of [["sit", 8]] as const) {
        for (let i = 0; i < n; i++) {
          const key = `pg-pd-${dir}-${i}`;
          if (this.textures.exists(key) || !this.textures.exists(`pdraw-${dir}-${i}`)) continue;
          const src = this.textures.get(`pdraw-${dir}-${i}`).getSourceImage() as HTMLImageElement;
          const ct = this.textures.createCanvas(key, PANDA_W, PANDA_H);
          if (!ct) continue;
          ct.context.imageSmoothingEnabled = false;
          ct.context.drawImage(src, 0, 0, PANDA_SRC_W, PANDA_H, 0, 0, PANDA_SRC_W, PANDA_H);
          ct.refresh();
        }
      }
      // Flying items get a one-pixel dark outline, so a brown coconut still
      // reads against the dark trunks (a soft light halo goes under it too).
      for (const it of ALL_ITEMS) {
        const base = this.itemTex(it), key = `${base}-ol`;
        if (this.textures.exists(key)) continue;
        const src = this.textures.get(base).getSourceImage() as HTMLImageElement;
        const w = src.width + 2, h = src.height + 2;
        const ct = this.textures.createCanvas(key, w, h);
        if (!ct) continue;
        const c = ct.context;
        c.imageSmoothingEnabled = false;
        c.drawImage(src, 1, 1);
        const d = c.getImageData(0, 0, w, h);
        const a = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d.data[(y * w + x) * 4 + 3]);
        const out = c.createImageData(w, h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (a(x, y) > 0) { for (let k = 0; k < 4; k++) out.data[i + k] = d.data[i + k]; continue; }
          if (a(x - 1, y) > 96 || a(x + 1, y) > 96 || a(x, y - 1) > 96 || a(x, y + 1) > 96) {
            out.data[i] = 0x1a; out.data[i + 1] = 0x12; out.data[i + 2] = 0x0c; out.data[i + 3] = 235;
          }
        }
        c.putImageData(out, 0, 0);
        ct.refresh();
      }
      // Fire Shot: an orange-hot copy of each outlined item (light pixels go
      // yellow, mid tones orange, dark ones deep red; the outline stays).
      for (const it of ALL_ITEMS) {
        const base = `${this.itemTex(it)}-ol`, key = `${base}-fire`;
        if (this.textures.exists(key) || !this.textures.exists(base)) continue;
        const src = this.textures.get(base).getSourceImage() as HTMLCanvasElement;
        const ct = this.textures.createCanvas(key, src.width, src.height);
        if (!ct) continue;
        const c = ct.context;
        c.drawImage(src, 0, 0);
        const d = c.getImageData(0, 0, src.width, src.height);
        for (let i = 0; i < d.data.length; i += 4) {
          if (d.data[i + 3] === 0) continue;
          const l = (d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11) / 255;
          if (l < 0.12) continue;
          const [r, g, b] = l > 0.5 ? [255, 216, 74] : l > 0.28 ? [240, 122, 26] : [168, 52, 20];
          d.data[i] = r; d.data[i + 1] = g; d.data[i + 2] = b;
        }
        c.putImageData(d, 0, 0);
        ct.refresh();
      }
      // A soft round light (white, stepped alpha): halos and the panda's backing, tinted.
      if (!this.textures.exists("pg-soft")) {
        const ct = this.textures.createCanvas("pg-soft", 32, 32);
        if (ct) {
          const c = ct.context;
          for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
            const r = Math.hypot(x + 0.5 - 16, y + 0.5 - 16);
            const a = r <= 6 ? 1 : r <= 10 ? 0.62 : r <= 13 ? 0.34 : r <= 16 ? 0.14 : 0;
            if (a) { c.fillStyle = `rgba(255,255,255,${a})`; c.fillRect(x, y, 1, 1); }
          }
          ct.refresh();
        }
      }
      // The panda's paws, gripping the top of the barrel (turns with it).
      if (!this.textures.exists("pg-paws")) {
        const ct = this.textures.createCanvas("pg-paws", 24, 6);
        if (ct) {
          const c = ct.context;
          const paw = (x: number) => {
            c.fillStyle = "#1e120b"; c.fillRect(x, 0, 5, 5); c.clearRect(x, 0, 1, 1); c.clearRect(x + 4, 0, 1, 1);
            c.clearRect(x, 4, 1, 1); c.clearRect(x + 4, 4, 1, 1);
            c.fillStyle = "#4a2a1a"; c.fillRect(x + 1, 1, 3, 3);
            c.fillStyle = "#6b3f24"; c.fillRect(x + 1, 1, 2, 1);
          };
          paw(2); paw(17);
          ct.refresh();
        }
      }
      const anim = (key: string, prefix: string, n: number, rate: number, repeat: number, delay = 0) => {
        if (this.anims.exists(key)) return;
        this.anims.create({
          key, frameRate: rate, repeat, repeatDelay: delay,
          frames: Array.from({ length: n }, (_, i) => ({ key: `${prefix}-${i}` })),
        });
      };
      anim("pg-sit", "pg-pd-sit", 8, 6, -1, 900);
      anim("pg-burst", "pg-burst", 9, 24, 0);
      anim("pg-sparkle", "pg-sparkle", 8, 22, 0);
      anim("pg-splash", "pg-splash", 9, 18, 0);
    }

    create() {
      // A restart (resize, next board) starts unfrozen.
      this.frozen = false;
      this.time.paused = false;
      this.tweens.resumeAll();
      this.buildPandaTextures();
      this.touchUi = isTouchLike();
      this.bgLayer = this.add.layer();
      this.boardLayer = this.add.layer();
      this.launchLayer = this.add.layer();
      this.uiLayer = this.add.layer();
      const main = this.cameras.main;
      // Drawn in this order: backdrop, board, launcher, HUD.
      this.boardCam = this.cameras.add(0, 0, 10, 10, false, "board");
      this.launchCam = this.cameras.add(0, 0, 10, 10, false, "launcher");
      this.uiCam = this.cameras.add(0, 0, this.scale.width, this.scale.height, false, "ui");
      main.ignore([this.boardLayer, this.launchLayer, this.uiLayer]);
      this.boardCam.ignore([this.bgLayer, this.launchLayer, this.uiLayer]);
      this.launchCam.ignore([this.bgLayer, this.boardLayer, this.uiLayer]);
      this.uiCam.ignore([this.bgLayer, this.boardLayer, this.launchLayer]);
      main.setBackgroundColor("#10140f");
      for (const c of [main, this.boardCam, this.launchCam, this.uiCam]) c.setRoundPixels(true);

      const boardKey = this.boardTexture();
      this.toBoard(this.add.image(0, 0, boardKey).setOrigin(0, 0).setDepth(0));
      this.backdrop = this.add.image(0, 0, boardKey).setTint(0x6c6c6c);
      this.bgLayer.add(this.backdrop);
      this.frame = this.toUi(this.add.graphics().setDepth(1));

      this.buildWorld();

      // Boat.
      this.boatImg = this.toBoard(this.add.image(0, 0, "pg-boat").setDepth(12));
      // Launcher: the seated panda (face and paws in view) over a soft dark
      // backing, so busy board art (the temple moon) never sits right behind
      // it; the barrel hangs from just under its chin.
      const toLaunch = <T extends PhaserNS.GameObjects.GameObject>(o: T): T => { this.launchLayer.add(o); return o; };
      this.discAlpha = ({ grove: 0.36, temple: 0.62, pond: 0.4, blossom: 0.4, maples: 0.35 } as Partial<Record<BoardArt, number>>)[this.level.board] ?? 0.5;
      // Light boards get a warm light backing instead of the dark disc.
      const lightBoard = ["pond", "blossom", "maples"].includes(this.level.board);
      this.disc = toLaunch(this.add.image(PIVOT.x, PANDA_Y - 14, "pg-soft").setTint(lightBoard ? 0xfff3dc : 0x0a0806)
        .setAlpha(this.discAlpha).setScale(1.75).setDepth(29));
      this.panda = toLaunch(this.add.sprite(PIVOT.x, PANDA_Y, "pg-pd-sit-0")
        .setOrigin(PANDA_CX / PANDA_W, PANDA_FEET / PANDA_H).setDepth(30));
      this.panda.play("pg-sit");
      this.barrel = toLaunch(this.add.image(PIVOT.x, PIVOT.y, "pg-launcher")
        .setOrigin(16 / 32, 10 / 48).setDepth(32));
      this.loaded = toLaunch(this.add.image(0, 0, this.itemTex(FALLBACK_ITEM)).setDepth(33));
      this.paws = toLaunch(this.add.image(PIVOT.x, PIVOT.y, "pg-paws").setOrigin(0.5, 0).setDepth(34));
      this.guide = this.toBoard(this.add.graphics().setDepth(16));
      this.ghost = this.toBoard(this.add.image(0, 0, this.itemTex(FALLBACK_ITEM)).setAlpha(0.45).setDepth(16).setVisible(false));

      // Shots.
      for (let i = 0; i < this.level.shots; i++) this.queue.push(itemForShot(i));
      this.regularShots = this.level.shots;
      this.choosePurple();
      if (this.trail.current !== this.levelIndex) { this.trail.current = this.levelIndex; writeTrail(this.trail); }

      this.setupInput();
      this.layout();
      this.scale.on("resize", this.onResize, this);

      const onAction = (e: Event) => this.onAction((e as CustomEvent<{ action: PeggleAction }>).detail?.action);
      window.addEventListener("peggle-action", onAction);
      this.game.events.on(Phaser.Core.Events.PRE_STEP, this.syncFrozen, this);
      const cleanup = () => {
        this.game.events.off(Phaser.Core.Events.PRE_STEP, this.syncFrozen, this);
        window.removeEventListener("peggle-action", onAction);
        this.scale.off("resize", this.onResize, this);
        window.clearTimeout(this.resizeTimer);
        const w = window as unknown as { __peggle?: unknown; __room?: string };
        delete w.__peggle;
        this.emit("peggle-panel", null);
        this.emit("game-scene", { kind: "room" });
      };
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
      this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
      this.emit("game-scene", { kind: COCONUT_TOSS_KEY });
      this.installDebugHooks();

      let seen = false;
      try { seen = sessionStorage.getItem(SEEN_KEY) === "1"; } catch { /* private mode */ }
      if (!seen && !this.skipIntro) {
        this.state = "intro";
        this.showPanel({ kind: "intro" });
      } else {
        this.state = "aim";
        this.time.delayedCall(300, () => { if (this.state === "aim" && !this.panelOpen) this.powerIntro(); });
      }
      this.updateLauncher();
      for (const c of this.cameras.cameras) c.fadeIn(250, 0, 0, 0);
    }

    private buildWorld() {
      const w = createWorld();
      this.world = w;
      const L = this.level;
      L.pegs.forEach(d => {
        const phys = makePeg({ x: d.x, y: d.y, shape: d.shape, angle: d.angle, r: d.r });
        w.pegs.push(phys);
      });
      L.rings.forEach((r, i) => w.rings.push({
        cx: r.cx, cy: r.cy, r: r.r, omega: r.omega, phase: 0,
        pegIds: L.pegs.map((d, j) => (d.ring === i ? w.pegs[j].id : -1)).filter(id => id >= 0),
      }));
      (L.sliders ?? []).forEach((sd, i) => w.sliders.push({
        dx: sd.dx, dy: sd.dy, omega: sd.omega, phase: sd.phase ?? 0,
        pegs: L.pegs.flatMap((d, j) => (d.slide === i ? [{ id: w.pegs[j].id, bx: d.x, by: d.y }] : [])),
      }));
      w.boat = makeBoat({ speed: L.boatSpeed, amp: 140, phase: Math.random() * Math.PI * 2 });

      // Colours: oranges and two greens at random, the rest blue.
      const order = w.pegs.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const kinds: PegKind[] = new Array(w.pegs.length).fill("blue");
      order.slice(0, L.orangeCount).forEach(i => { kinds[i] = "orange"; });
      order.slice(L.orangeCount, L.orangeCount + 2).forEach(i => { kinds[i] = "green"; });
      this.orangeTotal = L.orangeCount;

      w.pegs.forEach((phys, i) => {
        const kind = kinds[i];
        const brick = phys.shape === "brick";
        const base = brick ? 1 : phys.r / PHYS.pegR;
        const img = this.toBoard(this.add.image(phys.x, phys.y, brick ? `pg-brick-${kind}` : `pg-peg-${kind}`)
          .setRotation(brick ? phys.angle : 0).setDepth(10).setScale(base));
        let glow: PhaserNS.GameObjects.Image | null = null;
        if (brick) {
          glow = this.toBoard(this.add.image(phys.x, phys.y, `pg-brick-${kind}`)
            .setRotation(phys.angle).setDepth(10.5).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setVisible(false));
        }
        const d = L.pegs[i];
        const bk = PEG_BACKING[L.board];
        const back = bk ? this.toBoard(this.add.image(phys.x, phys.y, "pg-soft").setTint(bk.tint).setAlpha(bk.alpha)
          .setScale(brick ? 1.25 : 0.78 * base).setDepth(9.4)) : null;
        const o: PegObj = {
          phys, kind, lit: false, popped: false, points: 0, litOrder: 0, img, glow, halo: null,
          base, back, moving: d.ring !== undefined || d.slide !== undefined,
        };
        this.pegs.push(o);
        this.pegById.set(phys.id, o);
      });
      // Settle the rings into place.
      updateRings(w);
      this.syncPegs();
    }

    private setKind(o: PegObj, kind: PegKind) {
      o.kind = kind;
      const brick = o.phys.shape === "brick";
      o.img.setTexture(brick ? `pg-brick-${kind}` : o.lit ? `pg-peg-${kind}-lit` : `pg-peg-${kind}`);
      o.glow?.setTexture(`pg-brick-${kind}`);
    }

    /** Each turn one blue peg turns purple; the last one turns back if still unlit. */
    private choosePurple() {
      const prev = this.purple;
      if (prev && !prev.popped && !prev.lit) this.setKind(prev, "blue");
      this.purple = null;
      const blues = this.pegs.filter(p => p.kind === "blue" && !p.lit && !p.popped && p !== prev);
      if (!blues.length) return;
      const pick = blues[Math.floor(Math.random() * blues.length)];
      this.setKind(pick, "purple");
      this.purple = pick;
    }

    private syncPegs() {
      for (const o of this.pegs) {
        if (o.popped || !o.moving) continue;
        o.img.setPosition(o.phys.x, o.phys.y);
        o.glow?.setPosition(o.phys.x, o.phys.y);
        o.halo?.setPosition(o.phys.x, o.phys.y);
        o.back?.setPosition(o.phys.x, o.phys.y);
        if (o.phys.shape === "brick") { o.img.setRotation(o.phys.angle); o.glow?.setRotation(o.phys.angle); }
      }
    }

    // ── Layout ──────────────────────────────────────────────────────────────
    private onResize() {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = window.setTimeout(() => { if (this.scene.isActive()) this.layout(); }, 120);
    }

    private computeLayout(): Layout {
      const W = this.scale.width, H = this.scale.height;
      const fit = (kf: number) => {
        const ki = Math.floor(kf);
        return ki >= 1 && ki >= 0.85 * kf ? ki : kf;
      };
      // Wide: HUD columns either side of the board.
      const M = 12, COL = 150;
      const kW = Math.min((H - 2 * M) / BOARD_H, (W - 2 * COL) / BOARD_W);
      // Narrow: the back/pause row, the strip right under it, the board, then
      // the board name and a hint in what is left below.
      const TOP = 66, STRIP = 48, BOTTOM = 52;
      const kN = Math.min(W / BOARD_W, (H - TOP - STRIP - BOTTOM) / BOARD_H);
      const mode: Layout["mode"] = kW > 0 && kW >= kN * 0.9 ? "wide" : "narrow";
      const k = Math.max(0.3, fit(mode === "wide" ? kW : kN));
      const bw = Math.round(BOARD_W * k), bh = Math.round(BOARD_H * k);
      const bx = Math.round((W - bw) / 2);
      const by = mode === "wide" ? Math.round((H - bh) / 2) : TOP + STRIP;
      // HUD text grows with the board: 1 = one font pixel per two screen px.
      // A small board beside its columns (short landscape) gets smaller text.
      const small = mode === "wide" && k < 1;
      const ts = k >= 1.95 ? 1.5 : small ? 0.75 : 1;
      const big = mode === "wide" ? (small ? 1 : H < 560 ? 1.5 : ts * 2) : 1;
      return { W, H, k, bx, by, bw, bh, mode, ts, big };
    }

    private layout() {
      const L = this.computeLayout();
      this.L = L;
      const main = this.cameras.main;
      main.setViewport(0, 0, L.W, L.H);
      this.uiCam.setViewport(0, 0, L.W, L.H);
      this.boardCam.setViewport(L.bx, L.by, L.bw, L.bh);
      this.applyBoardCam();
      // Backdrop: the board art covering the screen, darkened.
      if (this.backdrop) {
        const s = Math.max(L.W / BOARD_W, L.H / BOARD_H);
        this.backdrop.setScale(s).setPosition(L.W / 2, L.H / 2);
      }
      this.drawFrame();
      this.buildHud();
      this.layoutPots();
    }

    /** A bamboo frame around the board, a few art pixels thick, toned to the board. */
    private drawFrame() {
      const L = this.L, f = this.frame;
      f.clear();
      const { bx, by, bw, bh } = L;
      const [body, hi, node] = FRAME_COLORS[this.level.board];
      const t = Math.max(4, Math.round(3.5 * L.k));
      // A ring `th` px thick whose outer edge is `d` px outside the board.
      const ring = (d: number, th: number, col: number) => {
        f.fillStyle(col, 1);
        f.fillRect(bx - d, by - d, bw + 2 * d, th);
        f.fillRect(bx - d, by + bh + d - th, bw + 2 * d, th);
        f.fillRect(bx - d, by - d + th, th, bh + 2 * d - 2 * th);
        f.fillRect(bx + bw + d - th, by - d + th, th, bh + 2 * d - 2 * th);
      };
      ring(t + 1, 1, 0x141a0c);
      ring(t, t, body);
      ring(t - 1, Math.max(1, Math.round(L.k * 0.7)), hi);
      ring(1, 1, 0x141a0c);
      // Bamboo nodes across the frame.
      const step = Math.round(72 * L.k), nh = Math.max(2, Math.round(1.5 * L.k));
      f.fillStyle(node, 1);
      for (let y = by + Math.round(step / 2); y < by + bh - nh; y += step) {
        f.fillRect(bx - t, y, t - 1, nh); f.fillRect(bx + bw + 1, y, t - 1, nh);
      }
      for (let x = bx + Math.round(step / 2); x < bx + bw - nh; x += step) {
        f.fillRect(x, by - t, nh, t - 1); f.fillRect(x, by + bh + 1, nh, t - 1);
      }
    }

    private applyBoardCam() {
      const L = this.L;
      if (!L) return;
      const cam = this.boardCam;
      const z = L.k * this.zoomF;
      cam.setZoom(z);
      const hw = BOARD_W / 2 / this.zoomF, hh = BOARD_H / 2 / this.zoomF;
      const cx = Math.max(hw, Math.min(BOARD_W - hw, this.focus.x));
      const cy = Math.max(hh, Math.min(BOARD_H - hh, this.focus.y));
      cam.centerOn(this.zoomF > 1.001 ? cx : BOARD_W / 2, this.zoomF > 1.001 ? cy : BOARD_H / 2);
      // The launcher's camera: the top rows of the board, centred on the
      // panda, zoomed with the board so the panda never looks small among
      // enlarged pegs; its disc darkens as the zoom comes in.
      const lh = Math.min(L.bh, Math.round(LAUNCH_H * z));
      this.launchCam.setViewport(L.bx, L.by, L.bw, lh).setZoom(z);
      this.launchCam.centerOn(BOARD_W / 2, lh / z / 2);
      const zt = Math.min(1, Math.max(0, (this.zoomF - 1) / 0.6));
      this.disc?.setAlpha(this.discAlpha + (0.9 - this.discAlpha) * zt).setScale(1.75 + 0.35 * zt);
    }

    // ── HUD ─────────────────────────────────────────────────────────────────
    private clearHud() {
      for (const o of this.hud) o.destroy();
      this.hud = [];
      this.hudDyn = { side: [] };
      this.hudText.clear();
    }

    private keepHud<T extends PhaserNS.GameObjects.GameObject>(o: T): T { this.hud.push(o); return o; }

    /** Lines of a "a · b · c" hint that fit `maxW` screen px, broken only at the dots. */
    private breakAtDots(text: string, maxW: number, scale: number) {
      const parts = text.split(" · ");
      const lines: string[] = [];
      for (const p of parts) {
        const cur = lines[lines.length - 1];
        if (cur !== undefined && this.textW(`${cur} · ${p}`, scale) + 12 * scale <= maxW) lines[lines.length - 1] = `${cur} · ${p}`;
        else lines.push(p);
      }
      return lines.join("\n");
    }

    /** Width on screen of a line of HUD text at `scale`. */
    private textW(s: string, scale: number) { return this.textTex(s).w * 2 * scale; }

    /**
     * The homepage's wood panel (panel-wood.png, a 9-slice with 24 px corners
     * and a 17 px rail) as one canvas texture `aw` x `ah` art px.
     */
    private woodPanelTex(aw: number, ah: number): string {
      const key = `pg-wood-${aw}x${ah}`;
      if (this.textures.exists(key)) return key;
      const src = this.textures.get("pg-panel-wood").getSourceImage() as HTMLImageElement;
      const ct = this.textures.createCanvas(key, aw, ah)!;
      const c = ct.context;
      c.imageSmoothingEnabled = false;
      const C = 24, S = 96, M = S - 2 * C;
      // Centre (flat green), then edges tiled, then corners.
      c.fillStyle = "#334a33";
      c.fillRect(8, 8, aw - 16, ah - 16);
      for (let x = C; x < aw - C; x += M) {
        const w = Math.min(M, aw - C - x);
        c.drawImage(src, C, 0, w, C, x, 0, w, C);
        c.drawImage(src, C, S - C, w, C, x, ah - C, w, C);
      }
      for (let y = C; y < ah - C; y += M) {
        const h = Math.min(M, ah - C - y);
        c.drawImage(src, 0, C, C, h, 0, y, C, h);
        c.drawImage(src, S - C, C, C, h, aw - C, y, C, h);
      }
      c.drawImage(src, 0, 0, C, C, 0, 0, C, C);
      c.drawImage(src, S - C, 0, C, C, aw - C, 0, C, C);
      c.drawImage(src, 0, S - C, C, C, 0, ah - C, C, C);
      c.drawImage(src, S - C, S - C, C, C, aw - C, ah - C, C, C);
      ct.refresh();
      return key;
    }

    private buildHud() {
      this.clearHud();
      const L = this.L, k = L.k, ts = L.ts, big = L.big;
      const capH = (sc: number) => 14 * sc;     // cap height on screen of a line at scale sc
      const side = <T extends PhaserNS.GameObjects.GameObject>(o: T): T => { this.hudDyn.side.push(o); return this.keepHud(o); };
      const boardName = `${this.level.name} ${this.levelIndex + 1}/${LEVELS.length}`;
      const nameOf = (i: number) => `${LEVELS[i].name} ${i + 1}/${LEVELS.length}`;
      if (L.mode === "wide") {
        // Left: the shots tube at the board's scale, centred in its column,
        // with "N left" under it and "< Next" beside the top item.
        const gx = L.bx / 2;
        const tubeW = 64 * k, tubeH = 256 * k;
        const leftH = capH(ts) + 12;
        const topSafe = L.H >= 1000 ? 82 : 70;
        const tx = Math.round(gx - tubeW / 2);
        const ty = Math.round(Math.max(topSafe, (L.H - tubeH - leftH) / 2));
        side(this.toUi(this.add.image(tx, ty, "pg-tube").setOrigin(0, 0).setScale(k).setDepth(3)));
        this.hudDyn.tube = { x: tx, y: ty, s: k, imgs: [] };
        this.hudDyn.next = side(this.uiText(tx + tubeW + 4 * ts, ty + (36 + 8) * k, "< Next", ts, {}, [0, 0.5]).setDepth(4));
        this.hudDyn.shots = side(this.uiText(tx + tubeW / 2, ty + tubeH + 6 + capH(ts) / 2, "", ts, { key: "pg-hud-shots" }).setDepth(4));
        // Touch (short landscape): how to toss, under the count, until the first toss.
        if (this.touchUi) {
          const hy = ty + tubeH + 6 + capH(ts) + 12 * ts;
          const ho = { fill: CREAM, maxWidth: Math.floor((L.bx - 20) / (2 * ts)), align: "center" as const };
          const t = this.textTex(TOUCH_HINT, ho);
          if (hy + t.h * 2 * ts <= L.H - 6) {
            this.hudDyn.hint = side(this.uiText(gx, hy, TOUCH_HINT, ts, ho, [0.5, 0]).setDepth(4));
          }
          const ta = this.textTex(TAP_AGAIN_HINT, ho);
          if (hy + ta.h * 2 * ts <= L.H - 6) {
            this.hudDyn.tapHint = side(this.uiText(gx, hy, TAP_AGAIN_HINT, ts, ho, [0.5, 0]).setDepth(4));
          }
        }

        // Right: score, multiplier, lantern meter, board name on the wood panel.
        const rx0 = L.bx + L.bw, gw = L.W - rx0;
        const cx = Math.round(rx0 + gw / 2);
        // One width for every board (sized to the longest name), at most
        // 0.6 of the board's width; where a name does not fit on one line,
        // it drops one font step, and only if that still does not fit does
        // its "2/3" go on a line of its own.
        const pad = Math.round((k < 1 ? 5 : 10) * ts);
        const maxContent = Math.floor(0.6 * L.bw - 2 * pad - 34 * k);
        const longestName = (sc: number) => Math.max(...LEVELS.map((_, i) => this.textW(nameOf(i), sc)));
        const smallTs = ts > 1 ? ts - 0.5 : ts - 0.25;
        const nameTs = longestName(ts) <= maxContent ? ts : smallTs;
        const nameW = longestName(nameTs);
        const splitName = nameW > maxContent;
        const nameLineW = splitName ? Math.max(...LEVELS.map(l => this.textW(l.name, nameTs))) : nameW;
        const iconS = ts * 1.25;
        const powerW = 16 * iconS + 6 * ts + Math.max(...Object.values(POWERS).map(pw => this.textW(pw.name, ts)), this.textW("Owl Eye x3", ts), this.textW("Bounce Back: ready", ts));
        const contentW = Math.ceil(Math.min(maxContent, Math.max(
          nameLineW, powerW, this.textW("25 orange pegs left", ts), this.textW("000,000", big), (k < 1 ? 110 : 150) * ts)));
        const g1 = 8 * ts, g2 = 10 * ts;
        const mh = Math.max(6, Math.round(8 * ts));
        const contentH = capH(ts) + g1 + capH(big) + g1 + capH(big) + g2 + mh + g2 + capH(ts) + g1 + capH(nameTs)
          + (splitName ? g1 + capH(nameTs) : 0) + g2 + Math.max(capH(ts), 16 * iconS);
        // What the green pegs do, small, under the power's name.
        const blurbTs = Math.max(0.75, ts - 0.25);
        const blurbO = { fill: "#cfe0b8", maxWidth: Math.floor(contentW / (2 * blurbTs)), align: "center" as const };
        const blurbS = `Green peg: ${POWERS[this.level.power].blurb.toLowerCase()}`;
        const blurbH = this.textTex(blurbS, blurbO).h * 2 * blurbTs;
        const rail = 17 * k;
        const aw = Math.ceil((contentW + 2 * pad) / k + 34), ah = Math.ceil((contentH + g1 + blurbH + 2 * pad) / k + 34);
        const pw = aw * k, ph = ah * k;
        const px = Math.round(cx - pw / 2), py = Math.round((L.H - ph) / 2);
        side(this.toUi(this.add.image(px, py, this.woodPanelTex(aw, ah)).setOrigin(0, 0).setScale(k).setDepth(2)));
        let y = py + rail + pad;
        const line = (sc: number) => { const c = y + capH(sc) / 2; y += capH(sc); return c; };
        side(this.uiText(cx, line(ts), "Score", ts, { fill: "#d8cca4" }).setDepth(4));
        y += g1;
        this.hudDyn.score = side(this.uiText(cx, line(big), "0", big, { key: "pg-hud-score" }).setDepth(4));
        y += g1;
        this.hudDyn.mult = side(this.uiText(cx, line(big), "x1", big, { key: "pg-hud-mult" }).setDepth(4));
        y += g2;
        const mw = Math.round(contentW);
        this.hudDyn.meterRect = [Math.round(cx - mw / 2), Math.round(y), mw, mh];
        this.hudDyn.meter = side(this.toUi(this.add.graphics().setDepth(4)));
        y += mh + g2;
        this.hudDyn.left = side(this.uiText(cx, line(ts), "", ts, { key: "pg-hud-left" }).setDepth(4));
        y += g1;
        if (splitName) {
          side(this.uiText(cx, line(nameTs), this.level.name, nameTs, { fill: "#d8cca4" }).setDepth(4));
          y += g1;
          side(this.uiText(cx, line(nameTs), `${this.levelIndex + 1}/${LEVELS.length}`, nameTs, { fill: "#d8cca4" }).setDepth(4));
        } else side(this.uiText(cx, line(nameTs), boardName, nameTs, { fill: "#d8cca4" }).setDepth(4));
        y += g2;
        const pc = y + Math.max(capH(ts), 16 * iconS) / 2;
        this.hudDyn.power = {
          icon: side(this.toUi(this.add.image(cx, Math.round(pc), `pg-power-${this.level.power}`).setScale(iconS).setDepth(4))),
          text: side(this.uiText(cx, pc, "", ts, { key: "pg-hud-power", fill: "#b8f0a0" }, [0, 0.5]).setDepth(4)),
          cx, gap: 6 * ts,
        };
        y = pc + Math.max(capH(ts), 16 * iconS) / 2 + g1;
        side(this.uiText(cx, y, blurbS, blurbTs, blurbO, [0.5, 0]).setDepth(4));

        // Desktop: the controls as a short list under the panel (or above it,
        // or on one line, where there is no room below).
        if (!this.touchUi) {
          const list = DESKTOP_HINT_LINES.join("\n");
          const plate = { padX: 6, padY: 3 };
          const t = this.textTex(list, { plate, align: "center" });
          const below = py + ph + 14 * ts;
          if (below + t.h * 2 * ts <= L.H - 10) {
            this.hudDyn.hint = side(this.uiText(cx, below, list, ts, { plate, align: "center" }, [0.5, 0]).setDepth(4));
          } else if (14 + t.h * 2 * ts + 8 <= py) {
            this.hudDyn.hint = side(this.uiText(cx, 14, list, ts, { plate, align: "center" }, [0.5, 0]).setDepth(4));
          } else {
            const one = this.breakAtDots(DESKTOP_HINT_LINES.join(" · "), gw - 24, ts);
            this.hudDyn.hint = side(this.uiText(cx, 14, one, ts, { plate: { padX: 5 } }, [0.5, 0]).setDepth(4));
          }
        }
      } else {
        // Narrow: one strip right under the back/pause row, each value with
        // its icon; the board name and a hint under the board.
        const w = L.bw, x0 = L.bx, top = L.by - 46;
        const g = this.keepHud(this.toUi(this.add.graphics().setDepth(2)));
        g.fillStyle(0x140e0a, 0.86).fillRect(x0 + 2, top, w - 4, 40).fillRect(x0, top + 2, w, 36);
        const cy = top + 15;
        const cells = [0.2, 0.36, 0.18, 0.26];
        const left = (i: number) => x0 + w * cells.slice(0, i).reduce((a, b) => a + b, 0);
        this.hudDyn.shotIcon = this.keepHud(this.toUi(this.add.image(Math.round(left(0) + 16), cy, this.itemTex(this.queue[0] ?? FALLBACK_ITEM)).setDepth(4)));
        this.hudDyn.shots = this.keepHud(this.uiText(left(0) + 28, cy, "", ts, { key: "pg-hud-shots" }, [0, 0.5]).setDepth(4));
        this.keepHud(this.toUi(this.add.image(Math.round(left(1) + 14), cy, "pg-trophy").setScale(0.5).setDepth(4)));
        this.hudDyn.score = this.keepHud(this.uiText(left(1) + 26, cy, "0", ts, { key: "pg-hud-score" }, [0, 0.5]).setDepth(4));
        this.hudDyn.mult = this.keepHud(this.uiText(left(2) + w * cells[2] / 2, cy, "x1", ts, { key: "pg-hud-mult" }).setDepth(4));
        this.keepHud(this.toUi(this.add.image(Math.round(left(3) + 16), cy, "pg-peg-orange").setDepth(4)));
        this.hudDyn.left = this.keepHud(this.uiText(left(3) + 28, cy, "", ts, { key: "pg-hud-left" }, [0, 0.5]).setDepth(4));
        this.hudDyn.meterRect = [x0 + 8, top + 29, w - 16, 6];
        this.hudDyn.meter = this.keepHud(this.toUi(this.add.graphics().setDepth(4)));
        // Under the board.
        const below = L.H - (L.by + L.bh);
        const cx = L.bx + L.bw / 2;
        let y = L.by + L.bh + 18;
        if (below >= 30) {
          // The board name and its power on one line where they fit, else the power on a line of its own.
          const pw = POWERS[this.level.power];
          const gap = 6 * ts, iconW = 16 * ts;
          const nameW = this.textW(boardName, ts), pwW = iconW + gap + this.textW("Owl Eye x3", ts);
          const one = nameW + 24 * ts + pwW <= L.W - 20;
          const nameX = one ? cx - (nameW + 24 * ts + pwW) / 2 + nameW / 2 : cx;
          this.keepHud(this.uiText(nameX, y, boardName, ts, { fill: "#d8cca4" }).setDepth(4));
          const two = !one && below >= 82;
          if (one || two) {
            const py = two ? y + 26 : y;
            const pcx = one ? nameX + nameW / 2 + 24 * ts + pwW / 2 : cx;
            this.hudDyn.power = {
              icon: this.keepHud(this.toUi(this.add.image(pcx, py, `pg-power-${pw.key}`).setScale(ts).setDepth(4))),
              text: this.keepHud(this.uiText(pcx, py, "", ts, { key: "pg-hud-power", fill: "#b8f0a0" }, [0, 0.5]).setDepth(4)),
              cx: pcx, gap,
            };
            if (two) y += 26;
          }
          y += 26;
        }
        if (below >= y - (L.by + L.bh) + 12) {
          const ho = { fill: CREAM, maxWidth: Math.floor((L.W - 24) / 2), align: "center" as const };
          this.hudDyn.hint = this.keepHud(this.uiText(cx, y, this.touchUi ? TOUCH_HINT : DESKTOP_HINT_LINES.join(" · "), ts,
            ho, [0.5, 0.5]).setDepth(4));
          if (this.touchUi) {
            this.hudDyn.tapHint = this.keepHud(this.uiText(cx, y, TAP_AGAIN_HINT, ts, ho, [0.5, 0.5]).setDepth(4));
            const pw = POWERS[this.level.power];
            this.hudDyn.powerHint = this.keepHud(this.uiText(cx, y, `Green peg: ${pw.blurb.toLowerCase()}`, ts,
              { ...ho, fill: "#b8f0a0" }, [0.5, 0.5]).setDepth(4));
          }
        }
      }
      this.hudDirty = true;
      this.updateHud(true);
      this.applyHudVisibility();
    }

    /** Short landscape screens: a panel covers the side columns, so hide them meanwhile. */
    private applyHudVisibility() {
      const L = this.L;
      if (!L) return;
      const hideSide = !!this.panelOpen && L.mode === "wide" && (L.H < 560 || this.panelOpen.kind === "map");
      for (const o of this.hudDyn.side) (o as unknown as PhaserNS.GameObjects.Components.Visible).setVisible(!hideSide);
      for (const im of this.hudDyn.tube?.imgs ?? []) im.setVisible(!hideSide);
      this.hudDyn.next?.setVisible(!hideSide && this.queue.length > 0);
      // The controls hint waits until the intro card is gone and hides under
      // every card; on touch screens it goes for good after the first toss,
      // on desktop it stays as a quieter legend. After a tap that only aimed,
      // "Tap again to toss" takes its place until the toss.
      const tapWaits = this.touchUi && !!this.lastTap && this.state === "aim" && !this.panelOpen;
      const th = this.hudDyn.tapHint;
      if (th) th.setVisible(tapWaits && !hideSide).setAlpha(1);
      const ph = this.hudDyn.powerHint;
      if (ph) ph.setVisible(!this.panelOpen && this.tossedOnce() && !(tapWaits && th));
      const h = this.hudDyn.hint;
      if (h) {
        h.setVisible(!this.panelOpen && !(this.touchUi && this.tossedOnce()) && !(tapWaits && th));
        if (h.visible && !this.tweens.isTweening(h)) h.setAlpha(!this.touchUi && this.tossedOnce() ? 0.5 : 1);
      }
    }

    /** Set or clear the pending aim-only tap (and show or hide "Tap again to toss"). */
    private setLastTap(v: { x: number; y: number; t: number; aim: number } | null) {
      if (!v) this.tapTarget = null;
      if (!v && !this.lastTap) return;
      this.lastTap = v;
      this.applyHudVisibility();
    }

    private tossedOnce(): boolean {
      try { return sessionStorage.getItem(TOSSED_KEY) === "1"; } catch { return this.tossedMem; }
    }
    private tossedMem = false;

    /** The first toss of the visit: fade the touch hint away. */
    private markTossed() {
      if (this.tossedOnce()) return;
      this.tossedMem = true;
      try { sessionStorage.setItem(TOSSED_KEY, "1"); } catch { /* private mode */ }
      const h = this.hudDyn.hint;
      if (h && this.touchUi) {
        this.tweens.add({
          targets: h, alpha: 0, duration: 450,
          onComplete: () => {
            h.setVisible(false);
            const ph = this.hudDyn.powerHint;
            if (ph) { ph.setAlpha(0); this.applyHudVisibility(); this.tweens.add({ targets: ph, alpha: 1, duration: 300 }); }
          },
        });
      } else if (h) {
        this.tweens.add({ targets: h, alpha: 0.5, duration: 450 });
      }
    }

    private updateHud(force = false) {
      if (!this.hudDirty && !force) return;
      const now = this.time.now;
      if (!force && now - this.hudAt < 70) return;
      this.hudAt = now;
      this.hudDirty = false;
      const d = this.hudDyn;
      const L = this.L;
      const mult = this.multiplier();
      // Each change gets a fresh texture key (the old one is dropped after the
      // image has moved on), so a value can never be left showing stale.
      const set = (img: PhaserNS.GameObjects.Image | undefined, s: string, key: string, fill?: string) => {
        if (!img) return;
        const id = `${key}|${fill ?? ""}|${s}`;
        if (this.hudText.get(key) === id && img.texture.key !== "__MISSING") return;
        this.hudText.set(key, id);
        const prev = img.texture.key;
        const nk = `${key}#${++this.textSeq}`;
        const t = this.textTex(s, { key: nk, fill });
        img.setTexture(nk);
        img.setOrigin(img.originX, img.originY === 0 ? 0 : t.capMid / t.h);
        if (prev !== nk && (prev === key || prev.startsWith(`${key}#`))) {
          this.textures.remove(prev);
          this.textMeta.delete(prev);
        }
      };
      const scoreText = fmt(this.score);
      set(d.score, scoreText, "pg-hud-score");
      if (d.score) this.hudScore = scoreText;
      set(d.mult, `x${mult}`, "pg-hud-mult", ZONE_CSS[mult]);
      const left = this.orangeTotal - this.orangesHit;
      const longLeft = `${left} orange peg${left === 1 ? "" : "s"} left`;
      const fits = !d.meterRect || this.textW("25 orange pegs left", L.ts) <= d.meterRect[2];
      set(d.left, L.mode === "wide" ? (fits ? longLeft : `${left} left`) : `${left}`, "pg-hud-left", fits || L.mode !== "wide" ? undefined : "#f0b27a");
      const n = this.queue.length;
      set(d.shots, L.mode === "wide" ? `${n} left` : `${n}`, "pg-hud-shots");
      if (d.power) {
        const pw = POWERS[this.level.power];
        const owl = pw.key === "owl" && this.owlShots > 0;
        const ready = pw.key === "bounce" && this.bounceArmed;
        set(d.power.text, owl ? `${pw.name} x${this.owlShots}` : ready ? `${pw.name}: ready` : pw.name, "pg-hud-power",
          owl || ready ? "#cfe8ff" : "#b8f0a0");
        const iw = d.power.icon.displayWidth, tw = d.power.text.displayWidth;
        const x0 = Math.round(d.power.cx - (iw + d.power.gap + tw) / 2);
        d.power.icon.setX(Math.round(x0 + iw / 2));
        d.power.text.setX(Math.round(x0 + iw + d.power.gap));
      }
      // The strip always shows an item icon (the next one, or a coconut at 0).
      if (d.shotIcon) d.shotIcon.setTexture(this.itemTex(this.queue[0] ?? FALLBACK_ITEM)).setAlpha(n > 0 ? 1 : 0.5);
      // Meter: one cell per orange peg, coloured by multiplier zone; cells
      // still to light are a muted version of their zone colour.
      if (d.meter && d.meterRect) {
        const g = d.meter.clear();
        const [mx, my, mw, mh] = d.meterRect;
        const N = this.orangeTotal;
        const zones = multiplierZones(N);
        g.fillStyle(0x140d08, 1).fillRect(mx - 2, my - 2, mw + 4, mh + 4);
        for (let i = 0; i < N; i++) {
          let m = 1;
          for (const z of zones) if (i >= z.from) m = z.mult;
          const on = i < this.orangesHit;
          const x0 = Math.round(mx + (i * mw) / N), x1 = Math.round(mx + ((i + 1) * mw) / N);
          g.fillStyle(on ? ZONE_COLORS[m] : mixColor(0x56606e, ZONE_COLORS[m], 0.42), 1)
            .fillRect(x0, my, Math.max(1, x1 - x0 - 1), mh);
          if (on) g.fillStyle(0xffffff, 0.35).fillRect(x0, my, Math.max(1, x1 - x0 - 1), 1);
        }
      }
      // Tube: the shots left, the next one at the top, at the board's scale.
      if (d.tube) {
        for (const im of d.tube.imgs) im.destroy();
        this.hud = this.hud.filter(o => !d.tube!.imgs.includes(o as PhaserNS.GameObjects.Image));
        d.tube.imgs = [];
        const cap = 11;
        const { x, y, s } = d.tube;
        this.queue.slice(0, cap).forEach((it, i) => {
          const im = this.toUi(this.add.image(Math.round(x + 32 * s), Math.round(y + (36 + 8 + i * 17) * s), this.itemTex(it))
            .setScale(s).setDepth(4));
          d.tube!.imgs.push(im);
          this.hud.push(im);
        });
        this.applyHudVisibility();
      }
    }

    private multiplier() { return multiplierFor(this.orangesHit, this.orangeTotal); }

    // ── Input ───────────────────────────────────────────────────────────────
    private setupInput() {
      const kb = this.input.keyboard!;
      const K = Phaser.Input.Keyboard.KeyCodes;
      this.keys = {
        left: kb.addKey(K.LEFT), right: kb.addKey(K.RIGHT), a: kb.addKey(K.A), d: kb.addKey(K.D),
        space: kb.addKey(K.SPACE), enter: kb.addKey(K.ENTER), shift: kb.addKey(K.SHIFT),
      };
      // Touch: a tap aims (at the peg under the finger, so the guide's first
      // contact is that peg) and shows the guide; a second tap at the same
      // spot tosses. A drag aims with the finger and tosses on release. A
      // release off the board or above the muzzle cancels and puts the aim
      // back where it was; so does a touch that starts off the board.
      const inBoard = (p: PhaserNS.Input.Pointer) => {
        const b = this.screenToBoard(p.x, p.y);
        return b.x >= 0 && b.x <= BOARD_W && b.y >= 0 && b.y <= BOARD_H;
      };
      /** Below the muzzle and on the board: where a drag may be let go to toss. */
      const inPlay = (p: PhaserNS.Input.Pointer) => {
        const b = this.screenToBoard(p.x, p.y);
        return b.x >= 0 && b.x <= BOARD_W && b.y > PIVOT.y + MUZZLE && b.y <= BOARD_H;
      };
      const secondTap = (p: PhaserNS.Input.Pointer) => {
        const l = this.lastTap;
        if (!l || this.time.now - l.t > SECOND_TAP_MS || l.aim !== this.aimDeg) return false;
        if (Math.hypot(p.x - l.x, p.y - l.y) <= 20) return true;
        // Moving boards: a tap on the tapped peg where it is now counts too.
        const t = this.tapTarget;
        if (!t || t.popped) return false;
        const [tx, ty] = this.toScreen(t.phys.x, t.phys.y);
        return Math.hypot(p.x - tx, p.y - ty) <= 24;
      };
      this.input.on("pointermove", (p: PhaserNS.Input.Pointer) => {
        if (deps.isUiOpen() || this.state !== "aim") return;
        if (p.wasTouch) {
          const t = this.touchAim;
          if (!p.isDown || !t || t.offBoard) return;
          if (!t.moved && Math.hypot(p.x - t.x0, p.y - t.y0) > 8) { t.moved = true; this.setLastTap(null); }
          if (!t.moved) return;
          // Over the panda or off the board, letting go cancels: show the old aim.
          if (inPlay(p)) this.aimAtScreen(p.x, p.y);
          else this.setAim(t.aim0);
          return;
        }
        this.aimAtScreen(p.x, p.y);
      });
      this.input.on("pointerdown", (p: PhaserNS.Input.Pointer) => {
        if (deps.isUiOpen() || this.state !== "aim") return;
        if (p.wasTouch) {
          this.touchAim = { t0: this.time.now, moved: false, x0: p.x, y0: p.y, aim0: this.aimDeg, offBoard: !inBoard(p) };
        } else if (p.leftButtonDown()) {
          this.aimAtScreen(p.x, p.y);
          this.fire();
        }
      });
      this.input.on("pointerup", (p: PhaserNS.Input.Pointer) => {
        const t = this.touchAim;
        this.touchAim = null;
        if (!t || deps.isUiOpen() || this.state !== "aim") return;
        if (t.offBoard) return;
        if (!inPlay(p)) {
          // Let go off the board or above the muzzle: no toss, the aim goes back.
          this.setAim(t.aim0);
          this.setLastTap(null);
          return;
        }
        if (t.moved) {
          this.aimAtScreen(p.x, p.y);
          this.setLastTap(null);
          this.fire();
          return;
        }
        // A tap: the second one at the same spot tosses, the first only aims.
        if (secondTap(p)) {
          if (this.world.rings.length || this.world.sliders.length) this.trackTapTarget();
          this.setLastTap(null);
          this.fire();
          return;
        }
        const b = this.screenToBoard(p.x, p.y);
        this.tapTarget = null;
        if (!this.aimAtPegNear(b.x, b.y)) this.aimAtBoard(b.x, b.y);
        this.tapSolveAt = this.time.now;
        this.setLastTap({ x: p.x, y: p.y, t: this.time.now, aim: this.aimDeg });
      });
    }

    /**
     * Aim so the guide's first contact is the peg nearest (x, y), if one is
     * within reach of a fingertip. Returns the angle, or null (aim unchanged).
     */
    private aimAtPegNear(x: number, y: number, reach = 20): number | null {
      let target: PegObj | null = null, bestD = reach;
      for (const o of this.pegs) {
        if (o.popped) continue;
        const d = Math.hypot(o.phys.x - x, o.phys.y - y) - (o.phys.shape === "brick" ? o.phys.hw * 0.6 : 0);
        if (d <= bestD) { bestD = d; target = o; }
      }
      const a = target ? this.aimAtPeg(target) : null;
      if (a !== null) this.tapTarget = target;
      return a;
    }

    /**
     * Moving boards: keep the tapped peg under the guide as it moves, with a
     * small search around the current aim (a full sweep is too slow per frame).
     */
    private trackTapTarget() {
      const t = this.tapTarget;
      if (!t || t.popped || t.lit) return;
      let best: number | null = null, bestD = Infinity;
      for (let d = this.aimDeg - 5; d <= this.aimDeg + 5.001; d += 0.25) {
        if (d < -AIM_MAX || d > AIM_MAX) continue;
        const a = d * Math.PI / 180, v = aimVelocity(d);
        const h = predictPath(this.world, PIVOT.x + Math.sin(a) * MUZZLE, PIVOT.y + Math.cos(a) * MUZZLE, v.vx, v.vy, 1.8, 1).hit;
        if (h?.pegId !== t.phys.id) continue;
        const dd = Math.hypot(h.x - t.phys.x, (h.y - t.phys.y) + PHYS.ballR);
        if (dd < bestD) { bestD = dd; best = d; }
      }
      if (best === null) return;
      this.setAim(best);
      if (this.lastTap) this.lastTap.aim = this.aimDeg;
    }

    /** Aim so the guide's first contact is `target`, as near its top as possible. */
    private aimAtPeg(target: PegObj): number | null {
      const tryAim = (d: number) => {
        const a = d * Math.PI / 180, v = aimVelocity(d);
        const p = predictPath(this.world, PIVOT.x + Math.sin(a) * MUZZLE, PIVOT.y + Math.cos(a) * MUZZLE, v.vx, v.vy, 3, 1);
        if (p.hit?.pegId !== target.phys.id) return Infinity;
        return Math.hypot(p.hit.x - target.phys.x, (p.hit.y - target.phys.y) + PHYS.ballR);
      };
      // Coarse sweep, then refine around the best angle.
      let best: number | null = null, bestD = Infinity;
      for (let d = -AIM_MAX; d <= AIM_MAX; d += 0.5) {
        const dd = tryAim(d);
        if (dd < bestD) { bestD = dd; best = d; }
      }
      if (best === null) return null;
      const c = best;
      for (let d = c - 0.45; d <= c + 0.451; d += 0.05) {
        if (d < -AIM_MAX || d > AIM_MAX) continue;
        const dd = tryAim(d);
        if (dd < bestD) { bestD = dd; best = d; }
      }
      this.setAim(best);
      return best;
    }

    private screenToBoard(sx: number, sy: number) {
      const cam = this.boardCam, v = cam.worldView;
      return { x: v.x + (sx - cam.x) / cam.zoom, y: v.y + (sy - cam.y) / cam.zoom };
    }

    private aimAtScreen(sx: number, sy: number) {
      const b = this.screenToBoard(sx, sy);
      this.aimAtBoard(b.x, b.y);
    }

    private aimAtBoard(wx: number, wy: number) {
      const dx = wx - PIVOT.x, dy = Math.max(4, wy - PIVOT.y);
      this.setAim(Math.atan2(dx, dy) * 180 / Math.PI);
    }

    private setAim(deg: number) {
      this.aimDeg = Math.max(-AIM_MAX, Math.min(AIM_MAX, deg));
    }

    // ── Shots ───────────────────────────────────────────────────────────────
    private fire(): boolean {
      if (this.state !== "aim" || !this.queue.length || this.transitioning) return false;
      const item = this.queue.shift()!;
      this.shotItem = item;
      this.state = "flight";
      this.shotScore = 0;
      this.shotFreeScore = 0;
      this.shotHits = 0;
      this.shotNew = 0;
      this.shotStyles.clear();
      this.lastLitAt.clear();
      this.wallAt.clear();
      this.bounceArmed = false;
      if (this.owlShots > 0) { this.owlShots--; this.hudDirty = true; }
      this.setLastTap(null);
      sfx("launch");
      this.markTossed();
      const m = this.muzzle();
      const v = aimVelocity(this.aimDeg);
      this.spawnBall(m.x, m.y, v.vx, v.vy);
      // Recoil: the barrel kicks back along the aim.
      const a = this.aimDeg * Math.PI / 180;
      this.tweens.killTweensOf(this.barrel);
      this.barrel.setPosition(PIVOT.x, PIVOT.y);
      this.tweens.add({
        targets: this.barrel, x: PIVOT.x - Math.sin(a) * 4, y: PIVOT.y - Math.cos(a) * 4,
        duration: 60, yoyo: true, ease: "Quad.easeOut",
      });
      this.hudDirty = true;
      this.updateLauncher();
      return true;
    }

    /** Each ball's resting texture (the toss's item, outlined). */
    private ballTexById = new Map<number, string>();
    private ballTex(b: Ball) { return this.ballTexById.get(b.id) ?? `pg-item-${FALLBACK_ITEM.key}`; }

    private spawnBall(x: number, y: number, vx: number, vy: number): Ball {
      const b = addBall(this.world, x, y, vx, vy);
      const base = this.itemTex(this.shotItem);
      const tex = this.textures.exists(`${base}-ol`) ? `${base}-ol` : base;
      this.ballTexById.set(b.id, tex);
      const im = this.toBoard(this.add.image(x, y, tex).setDepth(20));
      this.ballImgs.set(b.id, im);
      // A soft light under the flying item, so it reads on dark trunks too.
      this.ballHalos.set(b.id, this.toBoard(this.add.image(x, y, "pg-soft")
        .setTint(0xfff3c4).setAlpha(0.55).setScale(0.85).setDepth(19)));
      return b;
    }

    /** Fire Shot: hard pixel flames peeling off the burning toss. */
    private flame(b: Ball) {
      // Yellow at the ball, orange behind it, dark red at the tail.
      const cols = [0xffd84a, 0xffd84a, 0xf07a1a, 0xf07a1a, 0x8a2a12];
      const sp = Math.hypot(b.vx, b.vy) || 1;
      for (let k = 0; k < 3; k++) {
        const c = cols[Math.floor(Math.random() * cols.length)];
        const sz = c === 0x8a2a12 ? 2 : 3 + Math.floor(Math.random() * 2);
        const back = 4 + Math.random() * 6;
        const f = this.toBoard(this.add.rectangle(
          Math.round(b.x - (b.vx / sp) * back + (Math.random() - 0.5) * 7),
          Math.round(b.y - (b.vy / sp) * back + (Math.random() - 0.5) * 7), sz, sz, c).setDepth(c === 0x8a2a12 ? 19.2 : 20.5));
        this.tweens.add({
          targets: f, x: f.x - (b.vx / sp) * 10, y: f.y - (b.vy / sp) * 10 - 5, scale: 0.4, alpha: 0,
          duration: 200 + Math.random() * 100, onComplete: () => f.destroy(),
        });
      }
    }

    private trailDot(x: number, y: number, burning: boolean) {
      const d = this.toBoard(this.add.image(x, y, "pg-soft").setDepth(18)
        .setTint(burning ? 0xff7a2a : 0xfff3c4).setAlpha(burning ? 0.75 : 0.32).setScale(burning ? 0.42 : 0.26));
      if (burning) d.setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: d, alpha: 0, scale: 0.08, duration: burning ? 340 : 240, onComplete: () => d.destroy() });
    }

    private removeBallImg(b: Ball) {
      const im = this.ballImgs.get(b.id);
      if (im) im.destroy();
      this.ballImgs.delete(b.id);
      this.ballHalos.get(b.id)?.destroy();
      this.ballHalos.delete(b.id);
    }

    private owlPath: { aim: number; at: number; pts: Array<[number, number]> } | null = null;

    private updateLauncher() {
      const a = this.aimDeg * Math.PI / 180;
      this.barrel.setRotation(-a);
      this.paws.setPosition(this.barrel.x, this.barrel.y).setRotation(-a);
      const m = this.muzzle();
      const next = this.queue[0];
      const show = this.state === "aim" || this.state === "intro";
      this.loaded.setVisible(show && !!next).setPosition(m.x, m.y);
      if (next) this.loaded.setTexture(this.itemTex(next));
      // Aim guide: a dotted path to the first thing the ball would touch.
      this.guide.clear();
      this.ghost.setVisible(false);
      if (this.state !== "aim" || !next || deps.isUiOpen()) return;
      const v = aimVelocity(this.aimDeg);
      if (this.owlShots > 0) {
        // Owl Eye: the whole flight, bounces and all, in a cool blue.
        // Dots spaced by distance (not time), shrinking and fading along the way.
        // Recomputed when the aim moves, and a few times a second where pegs move.
        const now = this.time.now, moves = this.world.rings.length > 0 || this.world.sliders.length > 0;
        if (!this.owlPath || this.owlPath.aim !== this.aimDeg || (moves && now - this.owlPath.at > 90)) {
          this.owlPath = { aim: this.aimDeg, at: now, pts: predictLongPath(this.world, m.x, m.y, v.vx, v.vy, OWL_GUIDE_T, 1 / 120) };
        }
        const lp = this.owlPath.pts;
        let total = 0;
        for (let i = 1; i < lp.length; i++) total += Math.hypot(lp[i][0] - lp[i - 1][0], lp[i][1] - lp[i - 1][1]);
        let run = 0, next = 22;
        for (let i = 1; i < lp.length; i++) {
          run += Math.hypot(lp[i][0] - lp[i - 1][0], lp[i][1] - lp[i - 1][1]);
          if (run < next) continue;
          next += 11;
          const f = 1 - run / Math.max(1, total);
          const [x, y] = lp[i];
          const s2 = f > 0.5 ? 2 : 1;
          this.guide.fillStyle(0x0c1424, 0.85 * (0.3 + 0.7 * f)).fillRect(Math.round(x) - s2 - 1, Math.round(y) - s2 - 1, 2 * s2 + 2, 2 * s2 + 2);
          this.guide.fillStyle(0xd6f0ff, 0.3 + 0.7 * f).fillRect(Math.round(x) - s2, Math.round(y) - s2, 2 * s2, 2 * s2);
        }
        return;
      }
      const path = predictPath(this.world, m.x, m.y, v.vx, v.vy, 1.1, 1 / 40);
      const pts = path.points;
      for (let i = 2; i < pts.length; i++) {
        const [x, y] = pts[i];
        const fade = 1 - (i / pts.length) * 0.55;
        this.guide.fillStyle(0x1a120c, 0.85 * fade).fillRect(Math.round(x) - 2, Math.round(y) - 2, 5, 5);
        this.guide.fillStyle(0xfff3c4, 0.95 * fade).fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
      }
      if (path.hit) this.ghost.setTexture(this.itemTex(next)).setPosition(path.hit.x, path.hit.y).setVisible(true);
    }

    // ── Simulation ──────────────────────────────────────────────────────────
    /** Debug (capture script): hold the simulation once the last-lantern zoom is in. */
    private dbgHoldZoom = false;
    private dbgHeld = false;

    // Paused (ESC menu or a modal): freeze the scene clock and its tweens, so
    // the end-of-shot pop chain, its sounds and the panel after it all wait.
    // Never mid-transition, which must finish to leave the scene. Checked on
    // the game's pre-step, before the clock fires this frame's delayed calls.
    private frozen = false;
    private syncFrozen() {
      const paused = !this.transitioning && (deps.isPaused?.() ?? false);
      if (paused === this.frozen) return;
      this.frozen = paused;
      this.time.paused = paused;
      if (paused) this.tweens.pauseAll(); else this.tweens.resumeAll();
    }

    update(_time: number, delta: number) {
      this.syncFrozen();
      if (this.transitioning) return;
      if (this.dbgHeld) return;
      if (deps.isUiOpen()) { this.guide.clear(); this.ghost.setVisible(false); return; }
      const dt = Math.min(delta, 50) / 1000;

      // Keyboard aim: arrows (or A/D) turn the barrel, Shift for fine control.
      if (this.state === "aim") {
        const k = this.keys;
        const dir = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0);
        if (dir) this.setAim(this.aimDeg + dir * (k.shift.isDown ? 10 : 55) * dt);
        const moving = this.world.rings.length > 0 || this.world.sliders.length > 0;
        if (moving && this.lastTap && this.tapTarget && this.time.now - this.tapSolveAt > 100) {
          this.tapSolveAt = this.time.now;
          this.trackTapTarget();
        }
        if (this.lastTap && this.lastTap.aim !== this.aimDeg) this.setLastTap(null);
        if (Phaser.Input.Keyboard.JustDown(k.space) || Phaser.Input.Keyboard.JustDown(k.enter)) this.fire();
      } else {
        Phaser.Input.Keyboard.JustDown(this.keys.space);
        Phaser.Input.Keyboard.JustDown(this.keys.enter);
      }

      // Slow motion eases in and out.
      const target = this.lastLantern ? 0.3 : 1;
      this.timeScale += (target - this.timeScale) * Math.min(1, dt * 8);
      const res = advance(this.world, dt, this.acc, this.timeScale);
      this.acc = res.acc;
      for (const e of res.events) this.onPhys(e);

      // Sprites follow the simulation, leaving a short trail.
      this.trailT += dt;
      const dropTrail = this.trailT >= 0.035;
      if (dropTrail) this.trailT = 0;
      for (const b of this.world.balls) {
        const im = this.ballImgs.get(b.id);
        if (!im || !b.alive) continue;
        im.setPosition(b.x, b.y);
        const burning = b.pierce > 0;
        const want = burning ? `${this.ballTex(b)}-fire` : this.ballTex(b);
        if (im.texture.key !== want && this.textures.exists(want)) im.setTexture(want);
        const halo = this.ballHalos.get(b.id);
        if (halo) {
          const want = burning ? 0xff6a1a : this.bounceArmed ? 0x7cc8ff : 0xfff3c4;
          if (halo.tintTopLeft !== want) halo.setTint(want);
          halo.setAlpha(burning ? 0.95 : this.bounceArmed ? 0.8 : 0.55).setScale(burning ? 1.25 : this.bounceArmed ? 1.05 : 0.85)
            .setBlendMode(burning ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
        }
        if (burning && this.state === "flight") this.flame(b);
        if (dropTrail && this.state === "flight") this.trailDot(b.x, b.y, burning);
        im.rotation += (b.vx / b.r) * dt * this.timeScale * 0.6;
        this.ballHalos.get(b.id)?.setPosition(b.x, b.y);
      }
      if (this.world.rings.length || this.world.sliders.length) this.syncPegs();
      const boat = this.world.boat;
      if (boat && this.boatImg) this.boatImg.setPosition(boat.x, boat.y + 6);

      if (this.state === "flight") {
        this.checkLastLantern();
        if (!this.world.balls.some(b => b.alive)) this.endShot();
      }
      this.updateZoom(dt);
      if (this.dbgHoldZoom && this.lastLantern && this.zoomF > 1.45) { this.dbgHeld = true; this.dbgHoldZoom = false; }
      this.updateLauncher();
      this.updateHud();
      if (this.potGfx) { this.drawPots(dt); this.placePotLabels(); }
    }

    private onPhys(e: PhysEvent) {
      switch (e.type) {
        case "wall":
          this.wallAt.set(e.ball.id, this.world.t);
          break;
        case "hit": {
          const o = this.pegById.get(e.peg.id);
          if (o && !o.lit && !o.popped) {
            if (e.ball.pierce > 0) sfx("burn", { n: this.shotNew });
            this.light(o, e.ball);
          }
          if (e.ball.pierce <= 0) this.wallAt.delete(e.ball.id);
          else if (o && o.lit && e.speed > 60) {
            // A duller tick for a peg that is already lit, at the shot's current pitch.
            sfx("rehit", { n: Math.max(0, this.shotHits - 1) });
            this.tweens.add({ targets: o.img, scale: o.base * 1.12, duration: 50, yoyo: true });
          }
          break;
        }
        case "caught": {
          this.removeBallImg(e.ball);
          const boat = this.world.boat;
          if (boat) {
            // A big splash and a ring of light where the boat caught it.
            this.fx("pg-splash", boat.x, boat.y - 12, 2.2);
            const ring = this.toBoard(this.add.image(boat.x, boat.y - 8, "pg-catch").setDepth(24).setScale(0.5));
            this.tweens.add({ targets: ring, scale: 1.2, alpha: 0, duration: 520, ease: "Quad.easeOut", onComplete: () => ring.destroy() });
          }
          this.freeBall();
          break;
        }
        case "lost": {
          this.removeBallImg(e.ball);
          if (this.festival) this.potLanding(e.ball.x);
          else if (this.bounceArmed) this.bounceBack(e.ball);
          break;
        }
        case "stuck": {
          let any = false;
          for (const o of this.pegs) {
            if (!o.lit || o.popped) continue;
            const reach = 28 + (o.phys.shape === "brick" ? o.phys.hw : 0);
            if (Math.hypot(o.phys.x - e.ball.x, o.phys.y - e.ball.y) <= reach) { this.popPeg(o); any = true; }
          }
          if (!any) {
            e.ball.vx += (Math.random() < 0.5 ? -1 : 1) * (40 + Math.random() * 40);
            e.ball.vy -= 60;
          }
          break;
        }
        default: break;
      }
    }

    private light(o: PegObj, ball: Ball) {
      o.lit = true;
      // The climb only moves on when the note was heard (the voice gate may drop one).
      if (sfx("peg", { n: this.shotHits })) this.shotHits++;
      o.litOrder = ++this.litSeq;
      const mult = this.multiplier();
      o.points = PEG_POINTS[o.kind] * mult;
      this.score += o.points;
      this.shotScore += o.points;
      if (o.kind !== "purple") this.shotFreeScore += o.points;
      if (o.phys.shape === "brick") {
        o.glow?.setVisible(true);
        if (o.glow) this.tweens.add({ targets: o.glow, alpha: 0.55, duration: 90 });
      } else o.img.setTexture(`pg-peg-${o.kind}-lit`);
      // A soft glow under a lit peg, so it reads as a lit lantern.
      const HALO: Record<PegKind, number> = { blue: 0x6ab8ff, orange: 0xffa040, purple: 0xd58cff, green: 0x8cff9a };
      o.halo = this.toBoard(this.add.image(o.phys.x, o.phys.y, "pg-soft").setTint(HALO[o.kind])
        .setBlendMode(Phaser.BlendModes.ADD).setDepth(9.6).setAlpha(0).setScale(o.phys.shape === "brick" ? 1.3 : 0.9 * o.base));
      this.tweens.add({ targets: o.halo, alpha: 0.75, duration: 120 });
      this.tweens.add({ targets: o.img, scale: o.base * 1.25, duration: 70, yoyo: true, ease: "Quad.easeOut" });
      // Style shots (not while the festival pots are out).
      this.shotNew++;
      const { x, y } = o.phys;
      if (!this.festival) {
        if (o.kind === "orange") {
          const last = this.lastLitAt.get(ball.id);
          if (last && Math.hypot(x - last.x, y - last.y) >= LONG_SHOT_DIST) this.style("long", x, y);
          const wt = this.wallAt.get(ball.id);
          if (wt !== undefined && this.world.t - wt <= OFF_WALL_T) this.style("wall", x, y);
        }
        if (this.shotNew === Math.min(PEG_PARTY, Math.round(this.pegs.length * 0.33))) this.style("party", x, y);
      }
      this.lastLitAt.set(ball.id, { x, y });
      this.wallAt.delete(ball.id);
      if (o.kind === "orange") {
        const before = mult;
        this.orangesHit++;
        const after = this.multiplier();
        if (after > before) {
          this.pulseMult();
          sfx("mult", { level: [2, 3, 5, 10].indexOf(after) });
          this.popup(x, y - 18, `x${after}`, ZONE_CSS[after], this.L.ts * 1.5, 28, 900);
        }
        if (this.orangesHit >= this.orangeTotal) this.startFestival();
      } else if (o.kind === "green") this.power(o, ball);
      this.hudDirty = true;
    }

    // ── Powers (green pegs) ─────────────────────────────────────────────────
    private power(o: PegObj, ball: Ball) {
      const key: PowerKey = this.level.power;
      this.fx("pg-sparkle", o.phys.x, o.phys.y, 1.8);
      switch (key) {
        case "split": this.split(ball); break;
        case "pop": this.pepperPop(o, ball); break;
        case "owl":
          sfx("power");
          this.owlShots = OWL_SHOTS;
          this.banner("Owl Eye!", "#cfe8ff");
          break;
        case "fire":
          sfx("power");
          if (ball.alive) ball.pierce = FIRE_TIME;
          this.banner("Fire Shot!", "#ffb35c");
          break;
        case "bounce":
          sfx("power");
          this.bounceArmed = true;
          this.hudDirty = true;
          this.banner("Bounce Back!", "#a8dcff");
          break;
      }
      this.hudDirty = true;
    }

    /** Pepper Pop: a burst that lights every peg within reach. */
    private pepperPop(o: PegObj, ball: Ball) {
      sfx("pop");
      this.shake(180, 0.007);
      const { x, y } = o.phys;
      this.fx("pg-burst", x, y, 2.4);
      const ring = this.toBoard(this.add.graphics().setDepth(24));
      const st = { r: 8, a: 1 };
      this.tweens.add({
        targets: st, r: POP_RADIUS, a: 0, duration: 380, ease: "Quad.easeOut",
        onUpdate: () => {
          ring.clear();
          ring.lineStyle(4, 0xff7a3c, 0.9 * st.a).strokeCircle(x, y, st.r);
          ring.lineStyle(2, 0xffe08a, st.a).strokeCircle(x, y, st.r - 3);
        },
        onComplete: () => ring.destroy(),
      });
      this.banner("Pepper Pop!", "#ff9a6a");
      const near = this.pegs.filter(p => !p.lit && !p.popped && p !== o
        && Math.hypot(p.phys.x - x, p.phys.y - y) <= POP_RADIUS);
      near.sort((a, b) => Math.hypot(a.phys.x - x, a.phys.y - y) - Math.hypot(b.phys.x - x, b.phys.y - y));
      for (const p of near) if (!p.lit && !p.popped) this.light(p, ball);
    }

    /** Bounce Back: a toss that fell off the bottom comes back from the top, once. */
    private bounceBack(b: Ball) {
      this.bounceArmed = false;
      this.hudDirty = true;
      sfx("bounce");
      const x = Math.max(30, Math.min(BOARD_W - 30, b.x));
      this.fx("pg-splash", x, 500, 1.6);
      const nb = this.spawnBall(x, 10, b.vx * 0.5, 90);
      this.ballImgs.get(nb.id)?.setAlpha(0);
      this.tweens.add({ targets: this.ballImgs.get(nb.id), alpha: 1, duration: 150 });
      const [sx, sy] = this.toScreen(x, 118);
      this.floatPlank(sx, sy, "Back again!", "#fff1c2", this.L.mode === "wide" ? this.L.ts : 1, 20, 900);
    }

    /** Award a style shot (once per toss each). */
    private style(kind: keyof typeof STYLE_POINTS, x: number, y: number) {
      if (this.shotStyles.has(kind)) return;
      this.shotStyles.add(kind);
      const pts = STYLE_POINTS[kind];
      this.score += pts;
      this.shotScore += pts;
      this.styles.push({ name: STYLE_NAMES[kind], points: pts });
      sfx("style");
      const L = this.L;
      const [sx, sy] = this.toScreen(x, y - 16);
      this.floatPlank(sx, sy, `${STYLE_NAMES[kind]} +${fmt(pts)}`, "#c4f4ff", L.mode === "wide" ? L.ts : 1, 30, 1200);
      this.hudDirty = true;
    }

    private shake(ms: number, intensity: number) {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      this.boardCam.shake(ms, intensity);
    }

    /** The board's power, named once as the board opens. */
    private powerIntro() {
      const pw = POWERS[this.level.power];
      this.banner(pw.name, "#b8f0a0", { sub: `Green peg: ${pw.blurb.toLowerCase()}`, hold: 1500 });
    }

    private pulseMult() {
      const m = this.hudDyn.mult;
      if (!m) return;
      const s = m.scale;
      this.tweens.add({ targets: m, scale: s * 1.5, duration: 140, yoyo: true, ease: "Quad.easeOut", onComplete: () => m.setScale(s) });
    }

    // Green power: the ball splits in two, the second flying the mirror way.
    private split(ball: Ball) {
      if (!ball.alive) return;
      const vx = Math.abs(ball.vx) < 40 ? (ball.vx >= 0 ? 60 : -60) : ball.vx;
      ball.vx = vx;
      const nb = this.spawnBall(ball.x - Math.sign(vx) * 2, ball.y, -vx, ball.vy);
      nb.pierce = ball.pierce;
      this.lastLitAt.delete(nb.id);
      ball.x += Math.sign(vx) * 2;
      sfx("split");
      this.banner("Coconut Split!", "#9be38f");
    }

    private freeBall() {
      sfx("catch");
      this.queue.unshift(FREE_ITEM);
      this.banner("Free toss!", "#ffe27a");
      this.hop();
      this.hudDirty = true;
    }

    private hop() {
      const p = this.panda;
      this.tweens.killTweensOf(p);
      // A small happy bounce in place (the jump frames face sideways).
      p.setY(PANDA_Y);
      this.tweens.add({
        targets: p, y: PANDA_Y - 7, duration: 140, yoyo: true, repeat: 1, ease: "Quad.easeOut",
        onComplete: () => p.setY(PANDA_Y),
      });
    }

    private popPeg(o: PegObj, popup = true) {
      if (o.popped) return;
      o.popped = true;
      o.phys.active = false;
      const { x, y } = o.phys;
      const fxKey = o.kind === "orange" ? "pg-burst" : "pg-sparkle";
      this.fx(fxKey, x, y, (o.kind === "orange" ? 1.1 : 0.9) * o.base);
      const targets = [o.img, ...(o.glow ? [o.glow] : []), ...(o.halo ? [o.halo] : []), ...(o.back ? [o.back] : [])];
      this.tweens.add({
        targets, scale: `*=1.4`, alpha: 0, duration: 160,
        onComplete: () => { o.img.destroy(); o.glow?.destroy(); o.halo?.destroy(); o.back?.destroy(); },
      });
      if (popup && o.points > 0) {
        const col = o.kind === "orange" ? "#ffb35c" : o.kind === "purple" ? "#e8b4ff" : o.kind === "green" ? "#a8f0a0" : "#a8d8ff";
        this.popup(x, y - 8, `${fmt(o.points)}`, col, this.L.ts);
      }
    }

    private fx(anim: string, x: number, y: number, scale = 1) {
      const s = this.toBoard(this.add.sprite(x, y, `${anim}-0`).setDepth(25).setScale(scale));
      s.play(anim);
      s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
    }

    /** Floating text over a board point (drawn by the UI camera). */
    private popup(bx: number, by: number, s: string, fill: string, scale = 1, rise = 22, ms = 750) {
      const [sx0, sy] = this.toScreen(bx, by);
      const sx = this.clampToBoard(sx0, this.textW(s, scale));
      const im = this.uiText(sx, sy, s, scale, { fill }).setDepth(20);
      this.tweens.add({ targets: im, y: im.y - rise, duration: ms, ease: "Quad.easeOut" });
      this.tweens.add({ targets: im, alpha: 0, delay: ms * 0.6, duration: ms * 0.4, onComplete: () => im.destroy() });
      return im;
    }

    /** A screen x that keeps something `w` px wide inside the board's rectangle (8 px margin). */
    private clampToBoard(x: number, w: number) {
      const L = this.L;
      const lo = L.bx + 8 + w / 2, hi = L.bx + L.bw - 8 - w / 2;
      return lo > hi ? L.bx + L.bw / 2 : Math.max(lo, Math.min(hi, x));
    }

    /** Pixel text on a dark wood plank (opaque, outlined, two boards and four nails). */
    private plankTex(s: string, fill: string) {
      const key = `pg-plank|${fill}|${s}`;
      const m = this.textMeta.get(key);
      if (m && this.textures.exists(key)) return { key, ...m };
      const t = rasterPixelText(deps.font, s, { fill });
      const px = 6, py = 3;
      const w = t.w + 2 * px, h = t.h + 2 * py;
      const c = document.createElement("canvas");
      c.width = w * TR; c.height = h * TR;
      const ctx = c.getContext("2d")!;
      const rect = (x: number, y: number, rw: number, rh: number, col: string) => {
        ctx.fillStyle = col; ctx.fillRect(x * TR, y * TR, rw * TR, rh * TR);
      };
      rect(1, 0, w - 2, 1, "#22180f"); rect(1, h - 1, w - 2, 1, "#22180f");
      rect(0, 1, 1, h - 2, "#22180f"); rect(w - 1, 1, 1, h - 2, "#22180f");
      rect(1, 1, w - 2, h - 2, "#7a4a26");
      rect(1, 1, w - 2, 1, "#b8743e");
      rect(1, h - 2, w - 2, 1, "#4e2c14");
      const seam = Math.floor(h / 2);
      rect(1, seam, w - 2, 1, "#5a3319");
      rect(1, seam + 1, w - 2, 1, "#94592c");
      for (let i = 0; i < Math.floor(w / 14); i++) {
        const gx = 4 + ((i * 37) % Math.max(1, w - 12)), gy = 3 + ((i * 5) % Math.max(1, h - 6));
        if (gy !== seam && gy !== seam + 1) rect(gx, gy, 3 + (i % 3), 1, "#6a3f20");
      }
      for (const [nx, ny] of [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]]) rect(nx, ny, 1, 1, "#e2c48a");
      ctx.drawImage(t.canvas, px * TR, py * TR);
      if (this.textures.exists(key)) this.textures.remove(key);
      this.textures.addCanvas(key, c);
      const meta = { w, h, capMid: t.capMid + py };
      this.textMeta.set(key, meta);
      return { key, ...meta };
    }

    /**
     * A wood banner over the board. In-flight banners ("Free toss!",
     * "Coconut Split!") are at most 2x, stay under a second and sit in the
     * half of the board away from the ball; the festival banner is at least
     * as big, stays longer and can carry a sub-line.
     */
    private banner(s: string, fill: string, o: { big?: boolean; sub?: string; hold?: number } = {}) {
      const L = this.L;
      const fitS = (wArt: number) => {
        for (const S of [3, 2.5, 2, 1.5, 1]) if (wArt * 2 * S <= L.bw * 0.94) return S;
        return 1;
      };
      // The widest banner sets the in-flight size, so the festival is never smaller.
      const flightS = Math.min(2, fitS(this.plankTex("Lantern Festival", "#ffd27a").w));
      const t = this.plankTex(s, fill);
      const S = o.big ? Math.max(flightS, Math.min(3, fitS(t.w))) : flightS;
      const balls = this.world.balls.filter(b => b.alive);
      const dist = (y: number) => Math.min(...balls.map(b => Math.abs(b.y - y)));
      const yB = !balls.length || dist(150) >= dist(320) ? 150 : 320;
      const cx = L.bx + L.bw / 2, cy = Math.round(L.by + yB * L.k);
      const parts: PhaserNS.GameObjects.Image[] = [];
      const add = (key: string, sc: number, y: number, capMid: number, h: number) => {
        const im = this.toUi(this.add.image(Math.round(cx), Math.round(y), key)
          .setOrigin(0.5, capMid / h).setScale(sc * 2 / TR).setDepth(30).setAlpha(0));
        parts.push(im);
        return im;
      };
      add(t.key, S, cy, t.capMid, t.h);
      if (o.sub) {
        // The sub-line is sized from the title, so the title plank is always the bigger one.
        const subS = S * 0.6;
        const st = this.plankTex(o.sub, CREAM);
        const y = cy + (t.h - t.capMid) * 2 * S + 6 + st.capMid * 2 * subS;
        add(st.key, subS, y, st.capMid, st.h);
      }
      const hold = o.hold ?? (o.big ? 1700 : 650);
      for (const im of parts) {
        const s0 = im.scale;
        im.setScale(s0 * 0.6);
        this.tweens.add({ targets: im, alpha: 1, scale: s0, duration: 150, ease: "Back.easeOut" });
        this.tweens.add({ targets: im, alpha: 0, y: im.y - 12, delay: 150 + hold, duration: 220, onComplete: () => im.destroy() });
      }
    }

    // ── Last lantern ────────────────────────────────────────────────────────
    private checkLastLantern() {
      if (this.festival || this.orangeTotal - this.orangesHit !== 1) { this.lastLantern = false; return; }
      const t = this.pegs.find(p => p.kind === "orange" && !p.lit && !p.popped);
      if (!t) { this.lastLantern = false; return; }
      let near: Ball | null = null, best = Infinity;
      for (const b of this.world.balls) {
        if (!b.alive) continue;
        const dx = t.phys.x - b.x, dy = t.phys.y - b.y, d = Math.hypot(dx, dy);
        const toward = dx * b.vx + dy * b.vy > 0;
        // A fast ball covers 70 units in a frame or two, so look further ahead
        // the faster it moves (about a quarter second out) and the zoom still lands.
        const ahead = Math.min(140, Math.max(70, Math.hypot(b.vx, b.vy) * 0.25));
        const range = this.lastLantern ? ahead + 20 : ahead;
        if (d < range && (toward || (this.lastLantern && d < 30)) && d < best) { best = d; near = b; }
      }
      if (near && !this.lastLantern) sfx("zoom");
      this.lastLantern = !!near;
      if (near) this.focus = { x: (near.x + t.phys.x) / 2, y: (near.y + t.phys.y) / 2 };
    }

    private updateZoom(dt: number) {
      const target = this.lastLantern ? 1.8 : 1;
      const prev = this.zoomF;
      this.zoomF += (target - this.zoomF) * Math.min(1, dt * (this.lastLantern ? 5 : 4));
      if (Math.abs(this.zoomF - target) < 0.002) this.zoomF = target;
      if (this.zoomF !== prev || this.lastLantern) this.applyBoardCam();
    }

    // ── End of a shot ───────────────────────────────────────────────────────
    private endShot() {
      this.state = "popping";
      this.lastLantern = false;
      this.world.balls = this.world.balls.filter(b => b.alive);
      const lit = this.pegs.filter(p => p.lit && !p.popped).sort((a, b) => a.litOrder - b.litOrder);
      const gap = this.festival ? 35 : 50;
      // A soft pop with each of the first dozen (a long chain would only blur).
      lit.forEach((o, i) => this.time.delayedCall(i * gap, () => {
        if (i < 12 && !o.popped) sfx("clear", { i });
        this.popPeg(o);
      }));
      this.time.delayedCall(lit.length * gap + 250, () => this.afterPops());
    }

    /** Text on a small wood plank floating up from a screen point. */
    private floatPlank(x: number, y: number, s: string, fill: string, scale: number, rise: number, ms: number) {
      const t = this.plankTex(s, fill);
      x = this.clampToBoard(x, t.w * 2 * scale);
      const im = this.toUi(this.add.image(Math.round(x), Math.round(y), t.key)
        .setOrigin(0.5, t.capMid / t.h).setScale(scale * 2 / TR).setDepth(28));
      this.tweens.add({ targets: im, y: im.y - rise, duration: ms, ease: "Quad.easeOut" });
      this.tweens.add({ targets: im, alpha: 0, delay: ms * 0.7, duration: ms * 0.3, onComplete: () => im.destroy() });
      return im;
    }

    private afterPops() {
      const L = this.L;
      if (this.shotScore > 0) {
        this.floatPlank(L.bx + L.bw / 2, L.by + L.bh * 0.55, `+${fmt(this.shotScore)}`, "#ffe9a8",
          L.mode === "wide" ? L.big : 1.5, 30, 1100);
      }
      if (this.festival) { this.time.delayedCall(600, () => this.shotBonus()); return; }
      let wait = this.shotScore > 0 ? 450 : 150;
      if (this.shotFreeScore >= FREE_BALL_SCORE) { this.time.delayedCall(350, () => this.freeBall()); wait += 600; }
      this.time.delayedCall(wait, () => this.nextTurn());
    }

    private nextTurn() {
      if (this.transitioning) return;
      // Back to a full view at once, so a zoom-out never runs into the next aim.
      this.zoomF = 1;
      this.applyBoardCam();
      if (!this.queue.length) {
        this.state = "done";
        sfx("lose");
        this.showPanel({ kind: "lost", board: this.level.name, score: this.score, left: this.orangeTotal - this.orangesHit });
        this.time.delayedCall(60, () => this.updateHud(true));
        return;
      }
      this.choosePurple();
      this.state = "aim";
      this.hudDirty = true;
    }

    // ── Lantern Festival (win) ──────────────────────────────────────────────
    private startFestival() {
      if (this.festival) return;
      this.festival = true;
      sfx("win");
      this.shake(260, 0.008);
      this.time.delayedCall(450, () => { this.lastLantern = false; });
      this.banner("Lantern Festival", "#ffd27a", { big: true, sub: "Land in a bonus pot" });
      this.hop();
      // A white flash, then the board dims a little so the fireworks glow.
      const flash = this.toBoard(this.add.rectangle(0, 0, BOARD_W, BOARD_H, 0xffffff, 0.4).setOrigin(0, 0).setDepth(27));
      this.tweens.add({ targets: flash, alpha: 0, duration: 280, onComplete: () => flash.destroy() });
      this.dim = this.toBoard(this.add.rectangle(0, 0, BOARD_W, BOARD_H, 0x05060c, 0).setOrigin(0, 0).setDepth(9));
      this.tweens.add({ targets: this.dim, fillAlpha: 0.24, duration: 400 });
      // Fireworks over the board, at the board's pixel size.
      const keys = ["a", "b", "c", "d"];
      for (let i = 0; i < 16; i++) {
        this.time.delayedCall(i * 170 + Math.random() * 80, () => {
          const x = 50 + Math.random() * (BOARD_W - 100), y = 70 + Math.random() * 240;
          const fw = this.toBoard(this.add.image(x, y, `pg-firework-${keys[i % 4]}`)
            .setDepth(26).setBlendMode(Phaser.BlendModes.ADD).setScale(0.3).setRotation(Math.random() * 6.28));
          this.tweens.add({ targets: fw, scale: 0.85 + Math.random() * 0.15, angle: fw.angle + 40, duration: 700, ease: "Cubic.easeOut" });
          this.tweens.add({ targets: fw, alpha: 0, delay: 400, duration: 450, onComplete: () => fw.destroy() });
        });
      }
      // The bottom turns into bonus pots: the boat sinks away, the pots rise.
      const boat = this.world.boat;
      this.world.boat = null;
      if (boat && this.boatImg) {
        const bi = this.boatImg;
        this.fx("pg-splash", boat.x, boat.y - 6, 1.4);
        this.tweens.add({ targets: bi, y: bi.y + 30, alpha: 0, duration: 300, onComplete: () => bi.destroy() });
        this.boatImg = null;
      }
      const potW = (WALL_R - WALL_L) / 5;
      for (let i = 1; i < 5; i++) {
        const x = WALL_L + potW * i;
        for (const y of [482, 494, 506]) this.world.pegs.push(makePeg({ x, y, r: 3, hittable: false }));
      }
      this.potGfx = this.toBoard(this.add.graphics().setDepth(13));
      this.potAppear = 0;
      this.layoutPots();
    }

    private layoutPots() {
      for (const l of this.potLabels) l.destroy();
      this.potLabels = [];
      if (!this.potGfx || !this.L) return;
      // Labels ride on the pots (board layer, over the pots, the boat and the
      // pegs), drawn at the HUD's text size. One format everywhere: "10k".
      POT_VALUES.forEach((v, i) => {
        const t = this.textTex(`${v / 1000}k`, { fill: i === 2 ? "#ffe27a" : "#fff1c2" });
        this.potLabels.push(this.toBoard(this.add.image(0, 0, t.key)
          .setOrigin(0.5, t.capMid / t.h).setScale(this.L.ts / this.L.k).setDepth(14).setAlpha(this.potGfx!.alpha)));
      });
      this.placePotLabels();
    }

    private placePotLabels() {
      if (!this.potLabels.length || !this.L) return;
      const potW = (WALL_R - WALL_L) / 5;
      const lift = Math.round(this.potLift());
      this.potLabels.forEach((l, i) => l.setPosition(WALL_L + potW * (i + 0.5), 497 + lift));
    }

    /** How far below their place the pots still are (they slide up from under the board's edge). */
    private potLift() {
      const r = 1 - this.potAppear;
      return r * r * 40;
    }

    /** Five wooden pots along the bottom, the 100k one in the middle trimmed in gold. */
    private drawPots(dt: number) {
      const g = this.potGfx!;
      g.clear();
      this.potAppear = Math.min(1, this.potAppear + dt * 3);
      // Opaque from the start: the pots, posts and labels slide up as one.
      const a = 1, lift = Math.round(this.potLift());
      const potW = (WALL_R - WALL_L) / 5;
      for (let i = 0; i < 5; i++) {
        this.potFlash[i] = Math.max(0, this.potFlash[i] - dt * 1.5);
        const x = Math.round(WALL_L + potW * i) + 3, w = Math.round(potW) - 6;
        const top = 478 + lift, h = BOARD_H - top;
        const gold = i === 2;
        // Outline, body, a darker band, the rim with its highlight.
        g.fillStyle(0x1e120b, a).fillRect(x, top, w, h);
        g.fillStyle(gold ? 0x8a5a18 : 0x6a3e1e, a).fillRect(x + 1, top + 1, w - 2, h - 1);
        g.fillStyle(gold ? 0x6e4612 : 0x552f16, a).fillRect(x + 1, top + 14, w - 2, 4);
        g.fillStyle(gold ? 0xffd25a : 0xc98a4a, a).fillRect(x + 1, top + 1, w - 2, 4);
        g.fillStyle(gold ? 0xfff0a8 : 0xe8b070, a).fillRect(x + 2, top + 1, w - 4, 1);
        g.fillStyle(0x1e120b, a).fillRect(x + 1, top + 5, w - 2, 1);
        if (this.potFlash[i] > 0) g.fillStyle(0xfff3c4, 0.55 * this.potFlash[i]).fillRect(x + 1, top + 1, w - 2, h - 1);
      }
      // Bamboo posts between the pots.
      for (let i = 1; i < 5; i++) {
        const px = Math.round(WALL_L + potW * i) - 2;
        g.fillStyle(0x1e120b, a).fillRect(px - 1, 474 + lift, 6, BOARD_H - 474);
        g.fillStyle(0x8e9a45, a).fillRect(px, 475 + lift, 4, BOARD_H - 475);
        g.fillStyle(0xc4c76d, a).fillRect(px, 475 + lift, 1, BOARD_H - 475);
      }
    }

    private potLanding(x: number) {
      const potW = (WALL_R - WALL_L) / 5;
      const i = Math.max(0, Math.min(4, Math.floor((x - WALL_L) / potW)));
      const v = POT_VALUES[i];
      sfx("pot", { level: v >= 100000 ? 2 : v >= 25000 ? 1 : 0 });
      if (v >= 100000) this.shake(220, 0.006);
      this.score += v;
      this.potScore += v;
      this.potFlash[i] = 1;
      const [sx, sy] = this.toScreen(WALL_L + potW * (i + 0.5), 462);
      this.floatPlank(sx, sy, `+${fmt(v)}`, "#ffe27a", this.L.mode === "wide" ? this.L.big : 1.5, 40, 1300);
      this.fx("pg-burst", WALL_L + potW * (i + 0.5), 488, 1.6);
      this.hudDirty = true;
    }

    /** Every shot left in the tube adds 10,000, one at a time. */
    private shotBonus() {
      this.state = "bonus";
      const n = this.queue.length;
      this.tossesLeft = n;
      const L = this.L;
      for (let i = 0; i < n; i++) {
        this.time.delayedCall(i * 260, () => {
          this.queue.shift();
          this.score += SHOT_BONUS;
          this.hudDirty = true;
          const im = this.uiText(L.bx + L.bw / 2, L.by + L.bh * 0.7, `+${fmt(SHOT_BONUS)}`, L.mode === "wide" ? L.big : 1.5,
            { fill: "#ffe9a8" }).setDepth(28);
          this.tweens.add({ targets: im, y: im.y - 40, alpha: 0, duration: 650, onComplete: () => im.destroy() });
        });
      }
      this.time.delayedCall(n * 260 + 700, () => this.win());
    }

    private win() {
      this.state = "done";
      this.hop();
      this.updateHud(true);
      const last = this.levelIndex >= LEVELS.length - 1;
      // Stars count the board's play, not which pot the last toss fell in.
      const play = this.score - this.potScore;
      const stars = starsFor(play, this.level.stars);
      const prevBest = this.trail.best[this.levelIndex];
      const r = recordWin(this.trail, this.levelIndex, play, stars);
      // A cleared board moves the trail on: coming back opens the next board
      // (after the last one, the first again).
      r.state.current = last ? 0 : this.levelIndex + 1;
      this.trail = r.state;
      writeTrail(this.trail);
      this.showPanel({
        kind: "won", board: this.level.name, boardScore: play, last,
        potBonus: this.potScore || undefined, total: this.potScore ? this.score : undefined,
        nextBoard: last ? undefined : LEVELS[this.levelIndex + 1].name,
        stars, prevStars: r.prevStars, best: this.trail.best[this.levelIndex], newBest: r.newBest && prevBest > 0,
        nextStar: stars < 3 ? this.level.stars[stars - 1] : undefined,
        styles: this.tossesLeft
          ? [...this.styles, { name: `Tosses left x${this.tossesLeft}`, points: this.tossesLeft * SHOT_BONUS }] : this.styles,
      });
      // Draw the HUD once more after the panel is up, so both show the same score.
      this.time.delayedCall(60, () => this.updateHud(true));
    }

    // ── React panels and the back button ────────────────────────────────────
    private onAction(a: PeggleAction | undefined) {
      if (!a || this.transitioning) return;
      switch (a) {
        case "play":
          try { sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ }
          this.showPanel(null);
          if (this.state === "intro") { this.state = "aim"; this.powerIntro(); }
          break;
        case "next":
          this.showPanel(null);
          this.restartAt(this.levelIndex + 1);
          break;
        case "retry":
          this.showPanel(null);
          this.restartAt(this.levelIndex);
          break;
        case "again":
          this.showPanel(null);
          this.restartAt(0);
          break;
        case "back":
          this.showPanel(null);
          this.goBack();
          break;
        case "map":
          sfx("whoosh");
          this.openMap();
          break;
        case "close-map":
          if (this.panelOpen?.kind !== "map" || !this.panelOpen.canClose) break;
          this.showPanel(null);
          if (this.state === "intro") this.state = "aim";
          break;
        default: {
          const m = /^board:(\d+)$/.exec(a);
          if (!m) break;
          const i = Number(m[1]);
          if (i < 0 || i >= LEVELS.length || !isUnlocked(this.trail, i)) break;
          try { sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ }
          this.showPanel(null);
          this.restartAt(i);
        }
      }
    }

    /** The trail map: every board, its power, stars and best score. */
    private openMap() {
      this.trail = readTrail(LEVELS.length);
      const boards = LEVELS.map((L, i) => ({
        name: L.name,
        art: `${G}/boards/${L.board}.png`,
        powerName: POWERS[L.power].name,
        powerIcon: POWERS[L.power].icon,
        unlocked: isUnlocked(this.trail, i),
        cleared: this.trail.cleared[i],
        stars: this.trail.stars[i],
        best: this.trail.best[i],
      }));
      // A board still in play stays under the map; a finished one does not.
      const canClose = this.state !== "done" && this.state !== "bonus";
      this.showPanel({
        kind: "map", boards, current: this.levelIndex,
        trailScore: trailScore(this.trail), totalStars: totalStars(this.trail), canClose,
      });
    }

    private fadeThen(fn: () => void) {
      this.transitioning = true;
      for (const c of this.cameras.cameras) c.fadeOut(180, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, fn);
    }

    private restartAt(level: number) {
      this.fadeThen(() => this.scene.restart({ level: Math.min(level, LEVELS.length - 1), skipIntro: true }));
    }

    private goBack() {
      sfx("whoosh");
      this.fadeThen(() => this.scene.start(deps.backKey, { fromLeft: deps.backFromLeft }));
    }

    // ── Debug hooks (dev only) ──────────────────────────────────────────────
    private installDebugHooks() {
      if (process.env.NODE_ENV === "production") return;
      const w = window as unknown as { __peggle?: unknown; __room?: string };
      w.__room = COCONUT_TOSS_KEY;
      const remaining = () => this.pegs.filter(p => p.kind === "orange" && !p.lit && !p.popped);
      w.__peggle = {
        aim: (deg: number) => { this.setAim(deg); return this.aimDeg; },
        fire: () => this.fire(),
        state: () => ({
          state: this.state, level: this.levelIndex, board: this.level.name,
          score: this.score, total: this.score, play: this.score - this.potScore, shotScore: this.shotScore,
          power: this.level.power, owlShots: this.owlShots, bounceArmed: this.bounceArmed,
          styles: this.styles.map(x => x.name), trail: { ...this.trail },
          hudScore: this.hudScore,
          shotsLeft: this.queue.length, queue: this.queue.map(q => q.key),
          orangesLeft: this.orangeTotal - this.orangesHit, orangeTotal: this.orangeTotal,
          multiplier: this.multiplier(), aim: this.aimDeg,
          balls: this.world.balls.filter(b => b.alive).map(b => ({ x: Math.round(b.x), y: Math.round(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy) })),
          lit: this.pegs.filter(p => p.lit && !p.popped).length,
          popped: this.pegs.filter(p => p.popped).length,
          pegs: this.pegs.length,
          festival: this.festival, lastLantern: this.lastLantern, held: this.dbgHeld,
          disc: Math.round(this.disc.alpha * 100) / 100,
          zoom: Math.round(this.zoomF * 100) / 100, timeScale: Math.round(this.timeScale * 100) / 100,
          boat: this.world.boat ? { x: Math.round(this.world.boat.x), y: this.world.boat.y } : null,
          panel: this.panelOpen?.kind ?? null,
          hint: !!this.hudDyn.hint && this.hudDyn.hint.visible && this.hudDyn.hint.alpha > 0.05,
          hintAlpha: this.hudDyn.hint?.visible ? Math.round(this.hudDyn.hint.alpha * 100) / 100 : 0,
          tapHint: !!this.hudDyn.tapHint && this.hudDyn.tapHint.visible,
          potsAlpha: this.potGfx ? Math.round(this.potGfx.alpha * 100) / 100 : null,
          layout: this.L ? { ...this.L } : null,
          items: ALL_ITEMS.map(it => ({ key: it.key, loaded: this.textures.exists(`pg-item-${it.key}`) })),
        }),
        skipIntro: () => { if (this.state === "intro") this.onAction("play"); },
        setLevel: (i: number) => this.restartAt(i),
        /** Mark every board before `n` cleared (so all up to n are open). */
        unlockTo: (n: number) => {
          for (let i = 0; i < Math.min(n, LEVELS.length); i++) this.trail.cleared[i] = true;
          writeTrail(this.trail);
          return this.trail;
        },
        resetTrail: () => { try { localStorage.removeItem("rflor-coconut-toss-trail"); } catch { /* */ } },
        /** Green pegs still on the board (board units). */
        greens: () => this.pegs.filter(p => p.kind === "green" && !p.popped && !p.lit)
          .map(o => ({ x: Math.round(o.phys.x), y: Math.round(o.phys.y) })),
        /** Wake the board's power on the first ball in flight (as if it had hit a green peg). */
        power: () => {
          const b = this.world.balls.find(x => x.alive);
          const g = this.pegs.find(p => p.kind === "green" && !p.popped);
          if (!b || !g) return false;
          this.light(g, b);
          return true;
        },
        openMap: () => this.onAction("map"),
        /** Show a style shot over the board (for a screenshot). */
        styleDemo: () => this.style("long", 192, 260),
        clearAllButOne: (keep = 1, near?: { x: number; y: number }) => {
          const os = remaining();
          if (near) os.sort((a, b) => Math.hypot(a.phys.x - near.x, a.phys.y - near.y) - Math.hypot(b.phys.x - near.x, b.phys.y - near.y));
          os.slice(keep).forEach(o => {
            o.lit = true; o.points = PEG_POINTS.orange * this.multiplier();
            this.score += o.points;
            this.orangesHit++;
            this.popPeg(o, false);
          });
          this.hudDirty = true;
          return remaining().map(o => ({ x: Math.round(o.phys.x), y: Math.round(o.phys.y) }));
        },
        // Extras for automation.
        oranges: () => remaining().map(o => ({ x: Math.round(o.phys.x), y: Math.round(o.phys.y) })),
        /** Aim so the guide's first contact is the peg nearest (x, y); returns the angle or null. */
        aimAt: (x: number, y: number) => {
          const target = this.pegs.filter(p => !p.popped)
            .sort((a, b) => Math.hypot(a.phys.x - x, a.phys.y - y) - Math.hypot(b.phys.x - x, b.phys.y - y))[0];
          return target ? this.aimAtPeg(target) : null;
        },
        /** Where the aim guide's first contact is now (board units), or null. */
        guideHit: () => {
          const m = this.muzzle(), v = aimVelocity(this.aimDeg);
          const h = predictPath(this.world, m.x, m.y, v.vx, v.vy, 1.1, 1).hit;
          const peg = h?.pegId != null ? this.pegById.get(h.pegId) : null;
          return h ? { x: Math.round(h.x), y: Math.round(h.y), peg: peg ? { x: Math.round(peg.phys.x), y: Math.round(peg.phys.y) } : null } : null;
        },
        /** Width on screen of a line of HUD text at `scale` (layout checks). */
        textW: (str: string, scale = 1) => this.textW(str, scale),
        /** The pending tap (a second tap there tosses), for the capture script. */
        lastTap: () => this.lastTap,
        /** Fire the next shot as a ball dropped straight into the boat. */
        dropInBoat: () => {
          const boat = this.world.boat;
          if (this.state !== "aim" || !boat || !this.queue.length) return false;
          const y0 = 452, t = Math.sqrt(2 * (boat.y - PHYS.ballR - y0) / PHYS.gravity);
          const a = boat.phase + boat.omega * (this.world.t + t);
          const x = boat.cx + boat.amp * Math.sin(a);
          this.shotItem = this.queue.shift()!;
          this.state = "flight";
          this.shotScore = 0;
          this.shotFreeScore = 0;
          this.shotHits = 0;
          this.spawnBall(x, y0, 0, 0);
          this.hudDirty = true;
          return true;
        },
        setShots: (n: number) => {
          n = Math.max(0, Math.floor(n));
          this.queue = this.queue.slice(0, n);
          while (this.queue.length < n) this.queue.push(itemForShot(this.queue.length));
          this.hudDirty = true;
          return this.queue.length;
        },
        steps: () => Math.round(this.world.t / STEP),
        /** Hold the game still the next time the last-lantern zoom is in (for a screenshot); release() lets it go. */
        holdAtZoom: (on = true) => { this.dbgHoldZoom = on; return on; },
        release: () => { const was = this.dbgHeld; this.dbgHeld = false; return was; },
      };
    }
  };
}
