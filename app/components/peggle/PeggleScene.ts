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
  addBall, advance, aimVelocity, createWorld, makeBoat, makePeg, predictPath, updateRings,
  type Ball, type Peg, type PhysEvent, type World,
} from "./physics";
import { LEVELS, multiplierFor, multiplierZones, type LevelDef } from "./levels";
import { ALL_ITEMS, FALLBACK_ITEM, FREE_ITEM, itemForShot, type ShotItem } from "./items";
import {
  rasterPixelText, platePixelText, TR, CREAM,
  type PixelTextOpts, type Plate,
} from "../pixelText";

export const COCONUT_TOSS_KEY = "coconut-toss";

/** Panels the scene asks React to show (window event "peggle-panel"). */
export type PegglePanel =
  | { kind: "intro" }
  | { kind: "won"; board: string; boardScore: number; total: number; last: boolean }
  | { kind: "lost"; score: number; left: number };
/** What the panels and the back button send back (window event "peggle-action"). */
export type PeggleAction = "play" | "next" | "retry" | "again" | "back";

export type PeggleDeps = {
  /** Resolved pixel font family (see loadPixelFont). */
  font: string;
  /** Scene key of the room the back button returns to (entered from its right edge). */
  backKey: string;
  /** True while a React overlay (pause menu, panel) is open: the board freezes. */
  isUiOpen: () => boolean;
};

const G = "/game/peggle";
const SEEN_KEY = "rflor-coconut-toss-seen";
const PIVOT = { x: 192, y: 22 };          // barrel pivot (board space)
const MUZZLE = 24;                         // ball spawn distance from the pivot
const AIM_MAX = 85;
const POT_VALUES = [10000, 25000, 100000, 25000, 10000];
const FREE_BALL_SCORE = 25000;
const SHOT_BONUS = 10000;
const PEG_POINTS = { blue: 10, orange: 100, purple: 500, green: 10 } as const;
// Panda frames: 68 x 68 source, columns >= 57 only hold wrapped tail pixels.
const PANDA_W = 60, PANDA_H = 68, PANDA_SRC_W = 57;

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
};
type State = "intro" | "aim" | "flight" | "popping" | "bonus" | "done";
type Layout = {
  W: number; H: number; k: number;
  bx: number; by: number; bw: number; bh: number;
  mode: "wide" | "narrow";
};

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

export function makePeggleScene(Phaser: typeof PhaserNS, deps: PeggleDeps) {
  const ZONE_COLORS: Record<number, number> = { 1: 0xd9772b, 2: 0xf0a531, 3: 0xf3d54a, 5: 0x8fd14f, 10: 0xd27cf2 };
  const ZONE_CSS: Record<number, string> = { 1: "#f0b27a", 2: "#f7c25a", 3: "#f7e07a", 5: "#b4e57e", 10: "#e3a8f7" };

  return class CoconutTossScene extends Phaser.Scene {
    // ── Run state ───────────────────────────────────────────────────────────
    private levelIndex = 0;
    private runTotal = 0;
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
    private orangesHit = 0;
    private orangeTotal = 0;
    private litSeq = 0;
    private purple: PegObj | null = null;
    private festival = false;
    private timeScale = 1;
    private zoomF = 1;
    private focus = { x: BOARD_W / 2, y: BOARD_H / 2 };
    private lastLantern = false;
    private touchAim: { t0: number; moved: boolean; x0: number; y0: number } | null = null;
    private transitioning = false;
    private panelOpen: PegglePanel | null = null;

    // ── Display ─────────────────────────────────────────────────────────────
    private L!: Layout;
    private bgLayer!: PhaserNS.GameObjects.Layer;
    private boardLayer!: PhaserNS.GameObjects.Layer;
    private uiLayer!: PhaserNS.GameObjects.Layer;
    private boardCam!: PhaserNS.Cameras.Scene2D.Camera;
    private uiCam!: PhaserNS.Cameras.Scene2D.Camera;
    private backdrop: PhaserNS.GameObjects.Image | null = null;
    private frame!: PhaserNS.GameObjects.Graphics;
    private guide!: PhaserNS.GameObjects.Graphics;
    private ghost!: PhaserNS.GameObjects.Image;
    private panda!: PhaserNS.GameObjects.Sprite;
    private barrel!: PhaserNS.GameObjects.Image;
    private loaded!: PhaserNS.GameObjects.Image;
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
      scoreScale: number;
    } = { scoreScale: 1 };
    private hudDirty = true;
    private hudAt = 0;
    private textMeta = new Map<string, { w: number; h: number; capMid: number }>();
    private textSeq = 0;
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

    init(data: { level?: number; total?: number; skipIntro?: boolean }) {
      this.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, data?.level ?? 0));
      this.runTotal = data?.total ?? 0;
      this.skipIntro = Boolean(data?.skipIntro) || data?.level !== undefined;
      this.level = LEVELS[this.levelIndex];
      this.acc = 0;
      this.state = "aim";
      this.pegs = [];
      this.pegById = new Map();
      this.queue = [];
      this.regularShots = 0;
      this.ballImgs = new Map();
      this.aimDeg = 0;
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
      this.transitioning = false;
      this.panelOpen = null;
      this.backdrop = null;
      this.boatImg = null;
      this.potGfx = null;
      this.potLabels = [];
      this.potFlash = [0, 0, 0, 0, 0];
      this.hud = [];
      this.hudDyn = { scoreScale: 1 };
      this.hudDirty = true;
    }

    preload() {
      const img = (key: string, path: string) => { if (!this.textures.exists(key)) this.load.image(key, path); };
      for (const b of ["grove", "temple", "lanterns"]) img(`pg-board-${b}`, `${G}/boards/${b}.png`);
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
      const key = o.key ?? `pgt|${o.fill ?? ""}|${o.outline ?? ""}|${o.plate ? JSON.stringify(o.plate) : ""}|${o.maxWidth ?? ""}|${s}`;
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
    }

    // ── Build ───────────────────────────────────────────────────────────────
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
      this.buildPandaTextures();
      this.bgLayer = this.add.layer();
      this.boardLayer = this.add.layer();
      this.uiLayer = this.add.layer();
      const main = this.cameras.main;
      this.boardCam = this.cameras.add(0, 0, 10, 10, false, "board");
      this.uiCam = this.cameras.add(0, 0, this.scale.width, this.scale.height, false, "ui");
      main.ignore([this.boardLayer, this.uiLayer]);
      this.boardCam.ignore([this.bgLayer, this.uiLayer]);
      this.uiCam.ignore([this.bgLayer, this.boardLayer]);
      main.setBackgroundColor("#10140f");
      for (const c of [main, this.boardCam, this.uiCam]) c.setRoundPixels(true);

      const boardKey = `pg-board-${this.level.board}`;
      this.toBoard(this.add.image(0, 0, boardKey).setOrigin(0, 0).setDepth(0));
      this.backdrop = this.add.image(0, 0, boardKey).setTint(0x6c6c6c);
      this.bgLayer.add(this.backdrop);
      this.frame = this.toUi(this.add.graphics().setDepth(1));

      this.buildWorld();

      // Boat.
      this.boatImg = this.toBoard(this.add.image(0, 0, "pg-boat").setDepth(12));
      // Launcher: the seated panda and the barrel in front of it.
      this.panda = this.toBoard(this.add.sprite(PIVOT.x, 36, "pg-pd-sit-0")
        .setOrigin(28.5 / PANDA_W, 45 / PANDA_H).setDepth(30));
      this.panda.play("pg-sit");
      this.barrel = this.toBoard(this.add.image(PIVOT.x, PIVOT.y, "pg-launcher")
        .setOrigin(14 / 32, 12 / 48).setDepth(32));
      this.loaded = this.toBoard(this.add.image(0, 0, this.itemTex(FALLBACK_ITEM)).setDepth(33));
      this.guide = this.toBoard(this.add.graphics().setDepth(16));
      this.ghost = this.toBoard(this.add.image(0, 0, this.itemTex(FALLBACK_ITEM)).setAlpha(0.45).setDepth(16).setVisible(false));

      // Shots.
      for (let i = 0; i < this.level.shots; i++) this.queue.push(itemForShot(i));
      this.regularShots = this.level.shots;
      this.choosePurple();

      this.setupInput();
      this.layout();
      this.scale.on("resize", this.onResize, this);

      const onAction = (e: Event) => this.onAction((e as CustomEvent<{ action: PeggleAction }>).detail?.action);
      window.addEventListener("peggle-action", onAction);
      const cleanup = () => {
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
      } else this.state = "aim";
      this.updateLauncher();
      for (const c of this.cameras.cameras) c.fadeIn(250, 0, 0, 0);
    }

    private buildWorld() {
      const w = createWorld();
      this.world = w;
      const L = this.level;
      L.pegs.forEach(d => {
        const phys = makePeg({ x: d.x, y: d.y, shape: d.shape, angle: d.angle });
        w.pegs.push(phys);
      });
      L.rings.forEach((r, i) => w.rings.push({
        cx: r.cx, cy: r.cy, r: r.r, omega: r.omega, phase: 0,
        pegIds: L.pegs.map((d, j) => (d.ring === i ? w.pegs[j].id : -1)).filter(id => id >= 0),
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
        const img = this.toBoard(this.add.image(phys.x, phys.y, brick ? `pg-brick-${kind}` : `pg-peg-${kind}`)
          .setRotation(brick ? phys.angle : 0).setDepth(10));
        let glow: PhaserNS.GameObjects.Image | null = null;
        if (brick) {
          glow = this.toBoard(this.add.image(phys.x, phys.y, `pg-brick-${kind}`)
            .setRotation(phys.angle).setDepth(10.5).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setVisible(false));
        }
        const o: PegObj = { phys, kind, lit: false, popped: false, points: 0, litOrder: 0, img, glow };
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
        if (o.popped) continue;
        o.img.setPosition(o.phys.x, o.phys.y);
        o.glow?.setPosition(o.phys.x, o.phys.y);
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
      // Narrow: the back/pause row, then a strip, then the board.
      const TOP = 64, STRIP = 46;
      const kN = Math.min(W / BOARD_W, (H - TOP - STRIP - 8) / BOARD_H);
      const mode: Layout["mode"] = kW > 0 && kW >= kN * 0.9 ? "wide" : "narrow";
      const k = Math.max(0.3, fit(mode === "wide" ? kW : kN));
      const bw = Math.round(BOARD_W * k), bh = Math.round(BOARD_H * k);
      const bx = Math.round((W - bw) / 2);
      let by: number;
      if (mode === "wide") by = Math.round((H - bh) / 2);
      else {
        const free = H - TOP;
        by = Math.round(TOP + STRIP + Math.max(0, (free - STRIP - bh) / 2));
      }
      return { W, H, k, bx, by, bw, bh, mode };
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
      // A thin bamboo frame around the board.
      const f = this.frame;
      f.clear();
      const { bx, by, bw, bh } = L;
      // A ring `t` px thick, `d` px outside the board.
      const ring = (d: number, t: number, col: number) => {
        f.fillStyle(col, 1);
        f.fillRect(bx - d, by - d, bw + 2 * d, t);
        f.fillRect(bx - d, by + bh + d - t, bw + 2 * d, t);
        f.fillRect(bx - d, by - d + t, t, bh + 2 * d - 2 * t);
        f.fillRect(bx + bw + d - t, by - d + t, t, bh + 2 * d - 2 * t);
      };
      ring(5, 1, 0x1a1e10);
      ring(4, 3, 0x8e9a45);
      ring(4, 1, 0xc4c76d);
      ring(1, 1, 0x1a1e10);
      // Bamboo nodes along the long sides.
      f.fillStyle(0x4c5624, 1);
      for (let y = by + 40; y < by + bh - 20; y += 90) { f.fillRect(bx - 4, y, 3, 2); f.fillRect(bx + bw + 1, y, 3, 2); }
      this.buildHud();
      this.layoutPots();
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
    }

    // ── HUD ─────────────────────────────────────────────────────────────────
    private clearHud() {
      for (const o of this.hud) o.destroy();
      this.hud = [];
      this.hudDyn = { scoreScale: 1 };
    }

    private keepHud<T extends PhaserNS.GameObjects.GameObject>(o: T): T { this.hud.push(o); return o; }

    private buildHud() {
      this.clearHud();
      const L = this.L;
      const plate = (x: number, y: number, w: number, h: number) => {
        const g = this.keepHud(this.toUi(this.add.graphics().setDepth(2)));
        g.fillStyle(0x140e0a, 0.72).fillRect(x + 2, y, w - 4, h).fillRect(x, y + 2, w, h - 4);
        g.fillStyle(0x140e0a, 0.9).fillRect(x + 2, y, w - 4, 2).fillRect(x + 2, y + h - 2, w - 4, 2)
          .fillRect(x, y + 2, 2, h - 4).fillRect(x + w - 2, y + 2, 2, h - 4);
        return g;
      };
      if (L.mode === "wide") {
        const colW = L.bx;
        const short = L.H < 560;
        // Left: the shots tube.
        const ts = L.k;
        const tubeH = 256 * ts, tubeW = 64 * ts;
        const tx = Math.round(colW / 2 - tubeW / 2);
        const ty = Math.round(Math.max(70, (L.H - tubeH) / 2));
        this.keepHud(this.toUi(this.add.image(tx, ty, "pg-tube").setOrigin(0, 0).setScale(ts).setDepth(3)));
        this.hudDyn.tube = { x: tx, y: ty, s: ts, imgs: [] };
        this.keepHud(this.uiText(tx + tubeW + 6, ty + (36 + 8) * ts, "< Next", 1, {}, [0, 0.5]).setDepth(4));
        this.hudDyn.shots = this.keepHud(this.uiText(tx + tubeW / 2, ty + tubeH + 14, "", 1, { key: "pg-hud-shots" }, [0.5, 0.5]).setDepth(4));
        // Right: score, multiplier, lantern meter, board name.
        const rx = L.bx + L.bw, cw = Math.min(L.W - rx - 24, 240);
        const cx = Math.round(rx + (L.W - rx) / 2);
        const s2 = short ? 1 : 2;
        this.hudDyn.scoreScale = s2;
        const lineH = 22;
        const blockH = (short ? 4 : 6) * lineH + (s2 === 2 ? 2 * lineH : 0);
        let y = Math.round(Math.max(16, L.H / 2 - blockH / 2));
        const px = Math.round(cx - cw / 2);
        plate(px, y - 10, cw, blockH + 20);
        this.keepHud(this.uiText(cx, y + 6, "Score", 1, { fill: "#cbbf9a" }).setDepth(4));
        y += lineH + (s2 === 2 ? 12 : 0);
        this.hudDyn.score = this.keepHud(this.uiText(cx, y + 4, "0", s2, { key: "pg-hud-score" }).setDepth(4));
        y += lineH + (s2 === 2 ? 14 : 0);
        this.hudDyn.mult = this.keepHud(this.uiText(cx, y + 6, "x1", s2, { key: "pg-hud-mult" }).setDepth(4));
        y += lineH + (s2 === 2 ? 10 : 0);
        const mw = Math.min(cw - 24, 25 * 8);
        this.hudDyn.meterRect = [Math.round(cx - mw / 2), y, mw, short ? 8 : 10];
        this.hudDyn.meter = this.keepHud(this.toUi(this.add.graphics().setDepth(4)));
        y += lineH;
        this.hudDyn.left = this.keepHud(this.uiText(cx, y + 6, "", 1, { key: "pg-hud-left" }).setDepth(4));
        y += lineH;
        this.keepHud(this.uiText(cx, y + 6, `${this.level.name} ${this.levelIndex + 1}/${LEVELS.length}`, 1, { fill: "#cbbf9a" }).setDepth(4));
      } else {
        // Narrow: one strip above the board.
        const top = L.by - 44, w = L.bw, x0 = L.bx;
        plate(x0, top, w, 38);
        const cy = top + 13;
        const q = w / 4;
        this.hudDyn.shotIcon = this.keepHud(this.toUi(this.add.image(Math.round(x0 + q * 0.5 - 14), cy, this.itemTex(this.queue[0] ?? FALLBACK_ITEM)).setDepth(4)));
        this.hudDyn.shots = this.keepHud(this.uiText(x0 + q * 0.5 - 2, cy, "", 1, { key: "pg-hud-shots" }, [0, 0.5]).setDepth(4));
        this.hudDyn.score = this.keepHud(this.uiText(x0 + q * 1.5 + 6, cy, "0", 1, { key: "pg-hud-score" }).setDepth(4));
        this.hudDyn.mult = this.keepHud(this.uiText(x0 + q * 2.5 + 4, cy, "x1", 1, { key: "pg-hud-mult" }).setDepth(4));
        this.keepHud(this.toUi(this.add.image(Math.round(x0 + q * 3.5 - 12), cy, "pg-peg-orange").setDepth(4)));
        this.hudDyn.left = this.keepHud(this.uiText(x0 + q * 3.5, cy, "", 1, { key: "pg-hud-left" }, [0, 0.5]).setDepth(4));
        this.hudDyn.meterRect = [x0 + 8, top + 27, w - 16, 5];
        this.hudDyn.meter = this.keepHud(this.toUi(this.add.graphics().setDepth(4)));
      }
      this.hudDirty = true;
      this.updateHud(true);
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
      const set = (img: PhaserNS.GameObjects.Image | undefined, s: string, key: string, fill?: string) => {
        if (!img) return;
        const t = this.textTex(s, { key, fill });
        img.setTexture(key);
        img.setOrigin(img.originX, img.originY === 0 ? 0 : t.capMid / t.h);
      };
      set(d.score, fmt(this.score), "pg-hud-score");
      set(d.mult, `x${mult}`, "pg-hud-mult", ZONE_CSS[mult]);
      const left = this.orangeTotal - this.orangesHit;
      set(d.left, L.mode === "wide" ? `${left} lantern${left === 1 ? "" : "s"} left` : `${left}`, "pg-hud-left");
      const n = this.queue.length;
      set(d.shots, L.mode === "wide" ? `${n} left` : `${n}`, "pg-hud-shots");
      if (d.shotIcon) d.shotIcon.setTexture(this.itemTex(this.queue[0] ?? FALLBACK_ITEM)).setVisible(n > 0);
      // Meter: one cell per orange peg, coloured by multiplier zone.
      if (d.meter && d.meterRect) {
        const g = d.meter.clear();
        const [mx, my, mw, mh] = d.meterRect;
        const N = this.orangeTotal;
        const zones = multiplierZones(N);
        const cell = mw / N;
        g.fillStyle(0x0c0806, 0.9).fillRect(mx - 2, my - 2, mw + 3, mh + 4);
        for (let i = 0; i < N; i++) {
          let m = 1;
          for (const z of zones) if (i >= z.from) m = z.mult;
          const on = i < this.orangesHit;
          g.fillStyle(ZONE_COLORS[m], on ? 1 : 0.28).fillRect(Math.round(mx + i * cell), my, Math.max(1, Math.round(cell) - 1), mh);
        }
      }
      // Tube: the shots left, the next one at the top.
      if (d.tube) {
        for (const im of d.tube.imgs) im.destroy();
        d.tube.imgs = [];
        const cap = 11;
        const { x, y, s } = d.tube;
        this.queue.slice(0, cap).forEach((it, i) => {
          const im = this.toUi(this.add.image(Math.round(x + 32 * s), Math.round(y + (36 + 8 + i * 17) * s), this.itemTex(it))
            .setScale(s).setDepth(4));
          d.tube!.imgs.push(im);
          this.hud.push(im);
        });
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
      this.input.on("pointermove", (p: PhaserNS.Input.Pointer) => {
        if (deps.isUiOpen() || this.state !== "aim") return;
        if (p.wasTouch && !p.isDown) return;
        if (this.touchAim && Math.hypot(p.x - this.touchAim.x0, p.y - this.touchAim.y0) > 6) this.touchAim.moved = true;
        this.aimAtScreen(p.x, p.y);
      });
      this.input.on("pointerdown", (p: PhaserNS.Input.Pointer) => {
        if (deps.isUiOpen() || this.state !== "aim") return;
        this.aimAtScreen(p.x, p.y);
        if (p.wasTouch) this.touchAim = { t0: this.time.now, moved: false, x0: p.x, y0: p.y };
        else if (p.leftButtonDown()) this.fire();
      });
      this.input.on("pointerup", (p: PhaserNS.Input.Pointer) => {
        const t = this.touchAim;
        this.touchAim = null;
        if (!t || deps.isUiOpen() || this.state !== "aim") return;
        // A drag (or a press held a moment) fires on release; so does a
        // quick tap, which aims at the tap point first.
        this.aimAtScreen(p.x, p.y);
        this.fire();
      });
    }

    private aimAtScreen(sx: number, sy: number) {
      const cam = this.boardCam, v = cam.worldView;
      const wx = v.x + (sx - cam.x) / cam.zoom, wy = v.y + (sy - cam.y) / cam.zoom;
      this.aimAtBoard(wx, wy);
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

    private spawnBall(x: number, y: number, vx: number, vy: number): Ball {
      const b = addBall(this.world, x, y, vx, vy);
      const im = this.toBoard(this.add.image(x, y, this.itemTex(this.shotItem)).setDepth(20));
      this.ballImgs.set(b.id, im);
      return b;
    }

    private removeBallImg(b: Ball) {
      const im = this.ballImgs.get(b.id);
      if (im) im.destroy();
      this.ballImgs.delete(b.id);
    }

    private updateLauncher() {
      const a = this.aimDeg * Math.PI / 180;
      this.barrel.setRotation(-a);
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
      const path = predictPath(this.world, m.x, m.y, v.vx, v.vy, 1.1, 1 / 40);
      const pts = path.points;
      for (let i = 2; i < pts.length; i++) {
        const [x, y] = pts[i];
        const fade = 1 - (i / pts.length) * 0.55;
        this.guide.fillStyle(0x1a120c, 0.55 * fade).fillRect(Math.round(x) - 1, Math.round(y) - 1, 4, 4);
        this.guide.fillStyle(0xfff3c4, 0.95 * fade).fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
      }
      if (path.hit) this.ghost.setTexture(this.itemTex(next)).setPosition(path.hit.x, path.hit.y).setVisible(true);
    }

    // ── Simulation ──────────────────────────────────────────────────────────
    update(_time: number, delta: number) {
      if (this.transitioning) return;
      if (deps.isUiOpen()) { this.guide.clear(); this.ghost.setVisible(false); return; }
      const dt = Math.min(delta, 50) / 1000;

      // Keyboard aim: arrows (or A/D) turn the barrel, Shift for fine control.
      if (this.state === "aim") {
        const k = this.keys;
        const dir = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0);
        if (dir) this.setAim(this.aimDeg + dir * (k.shift.isDown ? 10 : 55) * dt);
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

      // Sprites follow the simulation.
      for (const b of this.world.balls) {
        const im = this.ballImgs.get(b.id);
        if (!im || !b.alive) continue;
        im.setPosition(b.x, b.y);
        im.rotation += (b.vx / b.r) * dt * this.timeScale * 0.6;
      }
      if (this.world.rings.length) this.syncPegs();
      const boat = this.world.boat;
      if (boat && this.boatImg) this.boatImg.setPosition(boat.x, boat.y + 6);

      if (this.state === "flight") {
        this.checkLastLantern();
        if (!this.world.balls.some(b => b.alive)) this.endShot();
      }
      this.updateZoom(dt);
      this.updateLauncher();
      this.updateHud();
      if (this.potGfx) { this.drawPots(dt); this.placePotLabels(); }
    }

    private onPhys(e: PhysEvent) {
      switch (e.type) {
        case "hit": {
          const o = this.pegById.get(e.peg.id);
          if (o && !o.lit && !o.popped) this.light(o, e.ball);
          else if (o && o.lit && e.speed > 60) this.tweens.add({ targets: o.img, scale: 1.12, duration: 50, yoyo: true });
          break;
        }
        case "caught": {
          this.removeBallImg(e.ball);
          const boat = this.world.boat;
          if (boat) this.fx("pg-splash", boat.x, boat.y - 8, 1.4);
          this.freeBall();
          break;
        }
        case "lost": {
          this.removeBallImg(e.ball);
          if (this.festival) this.potLanding(e.ball.x);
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
      o.litOrder = ++this.litSeq;
      const mult = this.multiplier();
      o.points = PEG_POINTS[o.kind] * mult;
      this.score += o.points;
      this.shotScore += o.points;
      if (o.phys.shape === "brick") {
        o.glow?.setVisible(true);
        if (o.glow) this.tweens.add({ targets: o.glow, alpha: 0.55, duration: 90 });
      } else o.img.setTexture(`pg-peg-${o.kind}-lit`);
      this.tweens.add({ targets: o.img, scale: 1.25, duration: 70, yoyo: true, ease: "Quad.easeOut" });
      if (o.kind === "orange") {
        const before = mult;
        this.orangesHit++;
        const after = this.multiplier();
        if (after > before) this.pulseMult();
        if (this.orangesHit >= this.orangeTotal) this.startFestival();
      } else if (o.kind === "green") this.split(ball);
      this.hudDirty = true;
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
      this.spawnBall(ball.x - Math.sign(vx) * 2, ball.y, -vx, ball.vy);
      ball.x += Math.sign(vx) * 2;
      this.banner("Coconut Split!", "#9be38f");
    }

    private freeBall() {
      this.queue.unshift(FREE_ITEM);
      this.banner("Free coconut!", "#ffe27a");
      this.hop();
      this.hudDirty = true;
    }

    private hop() {
      const p = this.panda;
      this.tweens.killTweensOf(p);
      // A small happy bounce in place (the jump frames face sideways).
      p.setY(36);
      this.tweens.add({
        targets: p, y: 29, duration: 140, yoyo: true, repeat: 1, ease: "Quad.easeOut",
        onComplete: () => p.setY(36),
      });
    }

    private popPeg(o: PegObj, popup = true) {
      if (o.popped) return;
      o.popped = true;
      o.phys.active = false;
      const { x, y } = o.phys;
      const fxKey = o.kind === "orange" ? "pg-burst" : "pg-sparkle";
      this.fx(fxKey, x, y, o.kind === "orange" ? 1.1 : 0.9);
      const targets = o.glow ? [o.img, o.glow] : [o.img];
      this.tweens.add({ targets, scale: 1.4, alpha: 0, duration: 160, onComplete: () => { o.img.destroy(); o.glow?.destroy(); } });
      if (popup && o.points > 0) {
        const col = o.kind === "orange" ? "#ffb35c" : o.kind === "purple" ? "#e0a8ff" : o.kind === "green" ? "#a8f0a0" : CREAM;
        this.popup(x, y - 8, `${fmt(o.points)}`, col, 1);
      }
    }

    private fx(anim: string, x: number, y: number, scale = 1) {
      const s = this.toBoard(this.add.sprite(x, y, `${anim}-0`).setDepth(25).setScale(scale));
      s.play(anim);
      s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
    }

    /** Floating text over a board point (drawn by the UI camera). */
    private popup(bx: number, by: number, s: string, fill: string, scale = 1, rise = 22, ms = 750) {
      const [sx, sy] = this.toScreen(bx, by);
      const im = this.uiText(sx, sy, s, scale, { fill }).setDepth(20);
      this.tweens.add({ targets: im, y: im.y - rise, duration: ms, ease: "Quad.easeOut" });
      this.tweens.add({ targets: im, alpha: 0, delay: ms * 0.6, duration: ms * 0.4, onComplete: () => im.destroy() });
      return im;
    }

    private banner(s: string, fill: string) {
      const L = this.L;
      // Biggest whole scale that leaves a margin on the board.
      const t = this.textTex(s, { fill, plate: { padX: 5, padY: 2, alpha: 0.7 } });
      const w1 = t.w * 2; // art px, drawn 2 screen px each
      const scale = Math.max(1, Math.min(3, Math.floor((L.bw * 0.86) / w1)));
      const im = this.uiText(L.bx + L.bw / 2, L.by + L.bh * 0.36, s, scale,
        { fill, plate: { padX: 5, padY: 2, alpha: 0.7 } }).setDepth(30).setAlpha(0);
      const s0 = im.scale;
      im.setScale(s0 * 0.6);
      this.tweens.add({ targets: im, alpha: 1, scale: s0, duration: 160, ease: "Back.easeOut" });
      this.tweens.add({ targets: im, alpha: 0, y: im.y - 16, delay: 1100, duration: 350, onComplete: () => im.destroy() });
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
        const range = this.lastLantern ? 90 : 70;
        if (d < range && (toward || (this.lastLantern && d < 30)) && d < best) { best = d; near = b; }
      }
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
      lit.forEach((o, i) => this.time.delayedCall(i * gap, () => this.popPeg(o)));
      this.time.delayedCall(lit.length * gap + 250, () => this.afterPops());
    }

    private afterPops() {
      const L = this.L;
      if (this.shotScore > 0) {
        const im = this.uiText(L.bx + L.bw / 2, L.by + L.bh * 0.55, `+${fmt(this.shotScore)}`, L.bw >= 720 ? 3 : 2,
          { fill: "#ffe9a8", plate: { padX: 4, padY: 1, alpha: 0.55 } }).setDepth(28);
        this.tweens.add({ targets: im, y: im.y - 30, duration: 1000, ease: "Quad.easeOut" });
        this.tweens.add({ targets: im, alpha: 0, delay: 700, duration: 400, onComplete: () => im.destroy() });
      }
      if (this.festival) { this.time.delayedCall(600, () => this.shotBonus()); return; }
      let wait = this.shotScore > 0 ? 450 : 150;
      if (this.shotScore >= FREE_BALL_SCORE) { this.time.delayedCall(350, () => this.freeBall()); wait += 600; }
      this.time.delayedCall(wait, () => this.nextTurn());
    }

    private nextTurn() {
      if (this.transitioning) return;
      if (!this.queue.length) {
        this.state = "done";
        this.showPanel({ kind: "lost", score: this.score, left: this.orangeTotal - this.orangesHit });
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
      this.time.delayedCall(450, () => { this.lastLantern = false; });
      this.banner("Lantern Festival", "#ffd27a");
      this.hop();
      // Fireworks over the board.
      const keys = ["a", "b", "c", "d"];
      for (let i = 0; i < 16; i++) {
        this.time.delayedCall(i * 170 + Math.random() * 80, () => {
          const x = 50 + Math.random() * (BOARD_W - 100), y = 70 + Math.random() * 240;
          const fw = this.toBoard(this.add.image(x, y, `pg-firework-${keys[i % 4]}`)
            .setDepth(26).setBlendMode(Phaser.BlendModes.ADD).setScale(0.25).setRotation(Math.random() * 6.28));
          this.tweens.add({ targets: fw, scale: 1 + Math.random() * 0.4, angle: fw.angle + 40, duration: 700, ease: "Cubic.easeOut" });
          this.tweens.add({ targets: fw, alpha: 0, delay: 350, duration: 450, onComplete: () => fw.destroy() });
        });
      }
      // The bottom turns into bonus pots: the boat sinks away, posts rise.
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
      this.potGfx = this.toBoard(this.add.graphics().setDepth(11));
      this.layoutPots();
    }

    private layoutPots() {
      for (const l of this.potLabels) l.destroy();
      this.potLabels = [];
      if (!this.potGfx || !this.L) return;
      const potW = (WALL_R - WALL_L) / 5;
      // Labels live on the UI camera; placePotLabels keeps them on their pots
      // and hides them while the board is zoomed.
      const room = potW * this.L.k;
      // Full numbers if the widest one fits its pot, else "10k" style for all.
      const widest = Math.max(...POT_VALUES.map(v => this.textTex(fmt(v), { fill: "#fff1c2" }).w * 2));
      const useFull = widest <= room - 10;
      POT_VALUES.forEach((v, i) => {
        const s = useFull ? fmt(v) : `${v / 1000}k`;
        this.potLabels.push(this.uiText(0, 0, s, 1, { fill: i === 2 ? "#ffe27a" : "#fff1c2" }).setDepth(6).setAlpha(0));
      });
      this.placePotLabels();
    }

    private placePotLabels() {
      if (!this.potLabels.length || !this.L) return;
      const potW = (WALL_R - WALL_L) / 5;
      const z = this.zoomF;
      const cam = this.boardCam;
      const cx = cam.x + cam.width / 2, cy = cam.y + cam.height / 2;
      const k = cam.zoom;
      const mid = cam.midPoint;
      this.potLabels.forEach((l, i) => {
        const x = WALL_L + potW * (i + 0.5), y = 496;
        l.setPosition(Math.round(cx + (x - mid.x) * k), Math.round(cy + (y - mid.y) * k));
        l.setAlpha(z < 1.03 ? Math.min(1, l.alpha + 0.08) : 0);
      });
    }

    private drawPots(dt: number) {
      const g = this.potGfx!;
      g.clear();
      const potW = (WALL_R - WALL_L) / 5;
      for (let i = 0; i < 5; i++) {
        this.potFlash[i] = Math.max(0, this.potFlash[i] - dt * 1.5);
        const x = WALL_L + potW * i;
        const base = i === 2 ? 0xffc94d : i % 2 ? 0xf08a3c : 0xd2602f;
        g.fillStyle(base, 0.32 + 0.5 * this.potFlash[i]).fillRect(x + 2, 476, potW - 4, 36);
        g.fillStyle(0xfff0b0, 0.5 + 0.5 * this.potFlash[i]).fillRect(x + 2, 476, potW - 4, 2);
      }
      g.fillStyle(0x6d7a34, 1);
      for (let i = 1; i < 5; i++) g.fillRect(Math.round(WALL_L + potW * i) - 2, 478, 4, 34);
      g.fillStyle(0xc4c76d, 1);
      for (let i = 1; i < 5; i++) g.fillRect(Math.round(WALL_L + potW * i) - 2, 478, 1, 34);
    }

    private potLanding(x: number) {
      const potW = (WALL_R - WALL_L) / 5;
      const i = Math.max(0, Math.min(4, Math.floor((x - WALL_L) / potW)));
      const v = POT_VALUES[i];
      this.score += v;
      this.potFlash[i] = 1;
      this.popup(WALL_L + potW * (i + 0.5), 470, `+${fmt(v)}`, "#ffe27a", 2, 40, 1300);
      this.fx("pg-burst", WALL_L + potW * (i + 0.5), 488, 1.6);
      this.hudDirty = true;
    }

    /** Every shot left in the tube adds 10,000, one at a time. */
    private shotBonus() {
      this.state = "bonus";
      const n = this.queue.length;
      const L = this.L;
      for (let i = 0; i < n; i++) {
        this.time.delayedCall(i * 260, () => {
          this.queue.shift();
          this.score += SHOT_BONUS;
          this.hudDirty = true;
          const im = this.uiText(L.bx + L.bw / 2, L.by + L.bh * 0.7, `+${fmt(SHOT_BONUS)}`, 2, { fill: "#ffe9a8" }).setDepth(28);
          this.tweens.add({ targets: im, y: im.y - 40, alpha: 0, duration: 650, onComplete: () => im.destroy() });
        });
      }
      this.time.delayedCall(n * 260 + 700, () => this.win());
    }

    private win() {
      this.state = "done";
      this.hop();
      this.updateHud(true);
      const total = this.runTotal + this.score;
      this.showPanel({
        kind: "won", board: this.level.name, boardScore: this.score, total,
        last: this.levelIndex >= LEVELS.length - 1,
      });
    }

    // ── React panels and the back button ────────────────────────────────────
    private onAction(a: PeggleAction | undefined) {
      if (!a || this.transitioning) return;
      switch (a) {
        case "play":
          try { sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ }
          this.showPanel(null);
          if (this.state === "intro") this.state = "aim";
          break;
        case "next":
          this.showPanel(null);
          this.restartAt(this.levelIndex + 1, this.runTotal + this.score);
          break;
        case "retry":
          this.showPanel(null);
          this.restartAt(this.levelIndex, this.runTotal);
          break;
        case "again":
          this.showPanel(null);
          this.restartAt(0, 0);
          break;
        case "back":
          this.showPanel(null);
          this.goBack();
          break;
      }
    }

    private fadeThen(fn: () => void) {
      this.transitioning = true;
      for (const c of this.cameras.cameras) c.fadeOut(180, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, fn);
    }

    private restartAt(level: number, total: number) {
      this.fadeThen(() => this.scene.restart({ level: Math.min(level, LEVELS.length - 1), total, skipIntro: true }));
    }

    private goBack() {
      this.fadeThen(() => this.scene.start(deps.backKey, { fromLeft: false }));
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
          score: this.score, total: this.runTotal + this.score, shotScore: this.shotScore,
          shotsLeft: this.queue.length, queue: this.queue.map(q => q.key),
          orangesLeft: this.orangeTotal - this.orangesHit, orangeTotal: this.orangeTotal,
          multiplier: this.multiplier(), aim: this.aimDeg,
          balls: this.world.balls.filter(b => b.alive).map(b => ({ x: Math.round(b.x), y: Math.round(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy) })),
          lit: this.pegs.filter(p => p.lit && !p.popped).length,
          popped: this.pegs.filter(p => p.popped).length,
          pegs: this.pegs.length,
          festival: this.festival, lastLantern: this.lastLantern,
          zoom: Math.round(this.zoomF * 100) / 100, timeScale: Math.round(this.timeScale * 100) / 100,
          boat: this.world.boat ? { x: Math.round(this.world.boat.x), y: this.world.boat.y } : null,
          panel: this.panelOpen?.kind ?? null,
          layout: this.L ? { ...this.L } : null,
          items: ALL_ITEMS.map(it => ({ key: it.key, loaded: this.textures.exists(`pg-item-${it.key}`) })),
        }),
        skipIntro: () => { if (this.state === "intro") this.onAction("play"); },
        setLevel: (i: number) => this.restartAt(i, 0),
        clearAllButOne: (keep = 1) => {
          const os = remaining();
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
          if (!target) return null;
          let best: number | null = null, bestD = Infinity;
          for (let d = -AIM_MAX; d <= AIM_MAX; d += 0.25) {
            const a = d * Math.PI / 180, v = aimVelocity(d);
            const p = predictPath(this.world, PIVOT.x + Math.sin(a) * MUZZLE, PIVOT.y + Math.cos(a) * MUZZLE, v.vx, v.vy, 3);
            if (p.hit?.pegId === target.phys.id) {
              const dd = Math.hypot(p.hit.x - target.phys.x, (p.hit.y - target.phys.y) + PHYS.ballR);
              if (dd < bestD) { bestD = dd; best = d; }
            }
          }
          if (best !== null) this.setAim(best);
          return best;
        },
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
      };
    }
  };
}
