"use client";

// React overlays drawn on top of the Phaser game: sign modals, ESC menu, touch controls.
// Visual styling lives in globals.css under "GAME OVERLAYS" (pixel wood frame,
// keycap buttons, stone touch buttons) so it matches the pixel art in the scene.
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GITHUB_URL, LINKEDIN_URL, githubRepo } from "@/app/lib/socialLinks";
import type { PegglePanel, PeggleAction } from "./peggle/PeggleScene";
import { rasterPixelText, PIXEL_FONT_FALLBACK, TR } from "./pixelText";
import { play as sfx, toggleMuted } from "./sfx";

// ─── Keyboard handling shared by Modal and EscMenu ─────────────────────────────
// While an overlay is open it owns the keyboard:
//  - Escape closes it (reliably, wherever focus is).
//  - Every keydown is stopped in the window *capture* phase, so it never reaches
//    Phaser's window keydown listener (bubble phase). The scene's own ESC check
//    therefore can't fire a second "game-esc" (which would open the menu right
//    after the modal closed, or keep the menu open), and Enter/arrows don't move
//    the panda or reopen a sign behind the overlay. Default actions (Enter/Space
//    on a focused button or link, Tab, scrolling) are unaffected.
//  - M still toggles sound (the page's own M handler never sees the key).
//  - Focus moves into the dialog on open (off the canvas), Tab is trapped inside
//    it, and focus goes back to whatever had it before on close.
function useOverlayKeys(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const el = ref.current;
    const prev = document.activeElement as HTMLElement | null;
    el?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if ((e.key === "m" || e.key === "M") && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        toggleMuted();
        return;
      }
      if (e.key === "Tab" && el) {
        const items = Array.from(
          el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
        );
        if (items.length === 0) { e.preventDefault(); return; }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === el)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (active === last || !el.contains(active))) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (prev && prev !== document.body && document.contains(prev)) prev.focus({ preventScroll: true });
    };
  }, [ref]);
}

// Small pixel "X" for close buttons (7x7 grid, crisp at integer scale).
function PixelX() {
  return (
    <svg width="14" height="14" viewBox="0 0 7 7" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M0 0h2v1h1v1h1V1h1V0h2v2H6v1H5v1h1v1h1v2H5V6H4V5H3v1H2v1H0V5h1V4h1V3H1V2H0z" fill="currentColor" />
    </svg>
  );
}

// Pixel speaker for the sound toggle (10x8 grid): sound waves when on, an x when off.
function PixelSpeaker({ muted }: { muted: boolean }) {
  return (
    <svg width="20" height="16" viewBox="0 0 10 8" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M0 2h2v4H0zM2 1h1v6H2zM3 0h1v8H3z" fill="currentColor" />
      {muted
        ? <path d="M6 2h1v1H6zM9 2h1v1H9zM7 3h2v2H7zM6 5h1v1H6zM9 5h1v1H9z" fill="currentColor" />
        : <path d="M5 3h1v2H5zM6 1h1v1H6zM7 2h1v4H7zM6 6h1v1H6z" fill="currentColor" />}
    </svg>
  );
}

// Small pixel page icon for the résumé link (6x8 grid).
function PixelDoc() {
  return (
    <svg width="12" height="16" viewBox="0 0 6 8" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M0 0h4v1h1v1h1v6H0zM1 1v6h4V2H4V1zM2 3h2v1H2zM2 5h2v1H2z" fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

// Pixel down triangle for the "scroll" hint (5x3 grid at 2x).
function PixelDown() {
  return (
    <svg width="10" height="6" viewBox="0 0 5 3" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M0 0h5v1H4v1H3v1H2V2H1V1H0z" fill="currentColor" />
    </svg>
  );
}

// Marks the scroll wrapper with data-more="true" while content is cut off below,
// which shows a bottom fade and a "scroll" hint, and data-scrolled="true" once
// scrolled, which softens the top edge under the title plank (CSS: .gm-body-wrap).
// Writes the attribute directly so scrolling never re-renders the modal.
function useMoreBelow(bodyRef: React.RefObject<HTMLElement | null>, key: string) {
  useEffect(() => {
    const el = bodyRef.current;
    const wrap = el?.parentElement;
    if (!el || !wrap) return;
    const update = () => {
      wrap.setAttribute("data-more", String(el.scrollHeight - el.scrollTop - el.clientHeight > 4));
      wrap.setAttribute("data-scrolled", String(el.scrollTop > 4));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    // Size changes (viewport resize, the photo loading in) can change overflow.
    const ro = new ResizeObserver(update);
    ro.observe(el);
    Array.from(el.children).forEach(c => ro.observe(c));
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [bodyRef, key]);
}

// ─── Modal content ─────────────────────────────────────────────────────────────
// Real HTML rendered in a React overlay — links, formatting all work fine.
// Styling: .gm-* classes in globals.css. Words and links are unchanged.
export function ModalContent({ id }: { id: string }) {
  if (id === "landing") return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/full_profile.jpg" alt="Roger Flores" className="gm-photo" />
      <p className="gm-p">
        AI engineer in the SF Bay Area. Northeastern CS, then production
        work for Fortune 500s and county governments. These days I&apos;m
        working as a software engineer (AI agents @ LiveFlow), and building
        projects that solve problems for friends and family.
      </p>
      <p className="gm-p">
        <a href="mailto:rflores3113@gmail.com">
          rflores3113@gmail.com
        </a>
        {" · "}
        <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
        {" · "}
        <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer">
          LinkedIn
        </a>
      </p>
    </>
  );

  if (id === "projects") return (
    <>
      <p className="gm-p gm-eyebrow">Now</p>
      <p className="gm-p">
        <strong className="gm-strong">Podium</strong>{" "}
        <a href="https://podium.rogerflores.dev/" target="_blank" rel="noopener noreferrer" className="gm-link-sm">↗ live</a>
        <br />
        Personal LLM assistant. Agentic tools, RAG database, AWS backend
        via Terraform, Next.js frontend on Vercel. Guests get limited free usage.
        <br />
        <span className="gm-tags">Next.js · TypeScript · AWS · Terraform · RAG</span>
      </p>
      <p className="gm-p">
        <strong className="gm-strong">Search</strong>{" "}
        <a href={githubRepo("search")} target="_blank" rel="noopener noreferrer" className="gm-link-sm">↗ GitHub</a>
        {" "}
        <span className="gm-badge">WIP</span>
        <br />
        A generalized agentic web search app. Drives your local browser instance,
        clicks for you, collects data, and reports back. Highly customizable. Not
        deployed, but{" "}
        <a href="mailto:rflores3113@gmail.com">contact me</a>{" "}
        if you&apos;d like to try.
        <br />
        <span className="gm-tags">Agents · Local LLMs · Modular</span>
      </p>
      <p className="gm-p">
        <strong className="gm-strong">Experiments</strong>{" "}
        <a href="https://experiments.rogerflores.dev/" target="_blank" rel="noopener noreferrer" className="gm-link-sm">↗ live</a>
        <br />
        Writeups on my own experiments tuning and running local LLMs.
        LoRA, weight probes, math.
        <br />
        <span className="gm-tags">Local LLMs · LoRA · Writeups</span>
      </p>
      <p className="gm-p">
        <strong className="gm-strong">Longdle</strong>{" "}
        <a href="https://longdle.rogerflores.dev/" target="_blank" rel="noopener noreferrer" className="gm-link-sm">↗ live</a>
        {" · "}
        <a href={githubRepo("longdle")} target="_blank" rel="noopener noreferrer" className="gm-link-sm">↗ GitHub</a>
        <br />
        Daily wordle, but with 6 letters instead of 5. Infinite replayability
        via a randomizer mode. Try if you dare!
        <br />
        <span className="gm-tags">Next.js · Edge · Daily</span>
      </p>
      <p className="gm-p">
        <strong className="gm-strong">Short</strong>{" "}
        <a href={githubRepo("short")} target="_blank" rel="noopener noreferrer" className="gm-link-sm">↗ GitHub</a>
        <br />
        A URL shortener. Simple, minimal, functional. A test of my own system
        design and fundamentals.
        <br />
        <span className="gm-tags">Next.js · System design</span>
      </p>
    </>
  );

  if (id === "about") return (
    <>
      <p className="gm-p">
        Building{" "}
        <a href="https://podium.rogerflores.dev/" target="_blank" rel="noopener noreferrer">Podium</a>
        {", "}
        <a href="https://experiments.rogerflores.dev/" target="_blank" rel="noopener noreferrer">Experiments</a>
        {", and "}
        <a href={githubRepo("search")} target="_blank" rel="noopener noreferrer">Search</a>
        {"."}
      </p>
      <p className="gm-p">
        I do the whole stack. I love helping other people and I&apos;m proud
        of what I do, but I try not to take myself too seriously while doing so.
        I enjoy rock climbing, learning to fly, and slightly-too-long board
        games. And puns, of course.
      </p>
      <p className="gm-p gm-eyebrow">Off the clock</p>
      <p className="gm-p">
        Learning to fly small planes (training toward my PPL, private pilot
        license), climbing rocks indoors, walking Bay Area trails, crushing
        people at board games (Terraforming Mars, Blood on the Clocktower), and
        reading a stack of books that keeps growing. Also red pandas, obviously.
      </p>
    </>
  );

  if (id === "reading") return (
    <>
      <p className="gm-p gm-eyebrow">2026 reads</p>
      <p className="gm-p">
        <strong className="gm-strong">Atomic Habits</strong> | Clear
        <br />
        Very good, easy read. Highly recommend. 1% better, every day. Isn&apos;t
        that just a wonderful idea?
      </p>
      <p className="gm-p">
        <strong className="gm-strong">Foundation</strong> | Asimov
        <br />
        1950s vibes but fascinating to see where sci-fi started. I still smile
        every time I read an old sci-fi novel and every character smokes a cigar.
      </p>
      <p className="gm-p">
        <strong className="gm-strong">A Random Walk Down Wall Street</strong> | Malkiel
        <br />
        Advises holding broad-based index funds, for some involved reasons. But
        the history lessons on bubbles and the frameworks for calculating a
        theoretical stock price are all fascinating. A must-read for anyone
        interested in trading.
      </p>
      <p className="gm-p">
        <strong className="gm-strong">Runnin&apos; Down a Dream</strong> | Gurley
        <br />
        The reading list at the end is worth the price alone. I&apos;ve heard
        success doesn&apos;t come unless you&apos;re at least a little bit crazy.
        Or a lot. This book pushes that the people who make it went all-in at
        some point. If you want to chase your dream, think about when the right
        time to go all-in would be...
      </p>
      <p className="gm-p">
        <strong className="gm-strong">Notes on Being a Man</strong> | Galloway
        <br />
        Fairly decent life advice, though it&apos;s the kind people rarely take
        unless they already agree with it.
      </p>
      <p className="gm-p gm-muted">
        Recommendations welcome:{" "}
        <a href="mailto:rflores3113@gmail.com">send me one</a>
      </p>
    </>
  );

  return null;
}

// ─── ESC menu overlay ──────────────────────────────────────────────────────────
export function EscMenu({ onClose, muted, onToggleMute }: {
  onClose: () => void; muted: boolean; onToggleMute: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useOverlayKeys(dialogRef, onClose);
  return (
    <div className="gm-backdrop gm-backdrop--menu">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gm-menu-title"
        tabIndex={-1}
        className="px-panel gm-menu"
      >
        <button onClick={onClose} aria-label="Close menu" className="px-key px-key--icon gm-close">
          <PixelX />
        </button>
        {/* Same hanging title plank as the sign modals (2x). */}
        <div className="gm-banner gm-banner--menu">
          <h2 id="gm-menu-title" className="gm-title">Paused</h2>
        </div>
        <div className="gm-menu-items">
          {/* "Continue" closes the menu; the CV link is labelled "Résumé (PDF)" so
              the two never read as the same word. */}
          <button onClick={onClose} className="px-key px-key--wide">
            Continue
          </button>
          <button
            onClick={onToggleMute}
            role="switch" aria-checked={!muted} title="Sound on/off (M)"
            className="px-key px-key--wide"
          >
            <PixelSpeaker muted={muted} />
            Sound: {muted ? "Off" : "On"}
          </button>
          <a
            href="/rflores_resume.pdf"
            target="_blank" rel="noopener noreferrer"
            className="px-key px-key--wide"
          >
            <PixelDoc />
            Résumé (PDF) <span aria-hidden="true">↗</span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          <button
            onClick={() => {
              try { localStorage.setItem("rflor-site-mode", "boring"); } catch {}
              window.location.href = "/boring";
            }}
            className="px-key px-key--wide"
          >
            Traditional website →
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Modal overlay ─────────────────────────────────────────────────────────────
export function Modal({ modalId, onClose, isTouch }: { modalId: string; onClose: () => void; isTouch?: boolean }) {
  const titles: Record<string, string> = {
    landing:  "Roger Flores",
    projects: "Projects",
    about:    "Now",
    reading:  "Reading",
  };
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useOverlayKeys(dialogRef, onClose);
  useMoreBelow(bodyRef, modalId);
  return (
    <div
      // Desktop: click the backdrop to close. Touch: close only on a fresh press
      // that both starts and ends on the backdrop — so the trailing pointer-up
      // from the READ tap that opened this modal can't immediately close it.
      onClick={isTouch ? undefined : onClose}
      onPointerDown={isTouch ? (e) => { if (e.target === e.currentTarget) onClose(); } : undefined}
      className="gm-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gm-modal-title"
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
        className="px-panel gm-modal"
      >
        <button onClick={onClose} aria-label="Close" className="px-key px-key--icon gm-close">
          <PixelX />
        </button>
        <div className="gm-banner">
          <h2 id="gm-modal-title" className="gm-title">{titles[modalId]}</h2>
        </div>
        <div className="gm-body-wrap" data-more="false" data-scrolled="false">
          <div ref={bodyRef} className="gm-body">
            <ModalContent id={modalId} />
          </div>
          <div className="gm-more" aria-hidden="true">
            <span className="gm-more-hint">scroll <PixelDown /></span>
          </div>
        </div>
        <div className="gm-footer">
          {isTouch
            ? <span>tap ✕ to close</span>
            : (
              <span className="gm-hint">
                <span className="px-keycap" aria-hidden="true">ESC</span>
                <span className="sr-only">[ESC]</span> close
              </span>
            )}
          <a href="/boring">Traditional website →</a>
        </div>
      </div>
    </div>
  );
}

// ─── On-screen touch controls (mobile) ──────────────────────────────────────────
export type TouchState = { left: boolean; right: boolean; jumpQueued: boolean; actionQueued: boolean };

// Pixel arrow on a 4x7 grid (crisp, no font-glyph dependency).
function PixelArrow({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="16" height="28" viewBox="0 0 4 7" aria-hidden="true" shapeRendering="crispEdges"
      style={dir === "left" ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M0 0h1v1h1v1h1v1h1v1h-1v1h-1v1h-1v1h-1z" fill="currentColor" />
    </svg>
  );
}

// Touch-button labels drawn as pixel bitmaps (4-5 x 6 grid, 1 col gap) at 2x,
// so each glyph pixel is exactly one 2px art pixel of the stone button art. A
// web font at any size gets anti-aliased on a finer grid than the art.
const PIXEL_GLYPHS: Record<string, string[]> = {
  R: ["###.", "#..#", "#..#", "###.", "#.#.", "#..#"],
  E: ["####", "#...", "###.", "#...", "#...", "####"],
  A: [".##.", "#..#", "#..#", "####", "#..#", "#..#"],
  D: ["###.", "#..#", "#..#", "#..#", "#..#", "###."],
  J: ["...#", "...#", "...#", "...#", "#..#", ".##."],
  U: ["#..#", "#..#", "#..#", "#..#", "#..#", ".##."],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#", "#...#"],
  P: ["###.", "#..#", "#..#", "###.", "#...", "#..."],
};

function PixelLabel({ text }: { text: string }) {
  let d = "";
  let x = 0;
  for (const ch of text) {
    const rows = PIXEL_GLYPHS[ch];
    if (!rows) continue;
    rows.forEach((row, y) => {
      for (let i = 0; i < row.length; i++) if (row[i] === "#") d += `M${x + i} ${y}h1v1h-1z`;
    });
    x += rows[0].length + 1;
  }
  const w = Math.max(x - 1, 1);
  return (
    <svg width={w * 2} height={12} viewBox={`0 0 ${w} 6`} aria-hidden="true" shapeRendering="crispEdges">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

export function TouchControls({
  touchRef, onPause, roomControls = true,
}: { touchRef: React.RefObject<TouchState>; onPause: () => void; roomControls?: boolean }) {
  // Held button (left/right): set on press, clear on release/cancel.
  const hold = (key: "left" | "right") => ({
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); touchRef.current[key] = true; },
    onPointerUp:   (e: React.PointerEvent) => { e.preventDefault(); touchRef.current[key] = false; },
    onPointerLeave:() => { touchRef.current[key] = false; },
    onPointerCancel:() => { touchRef.current[key] = false; },
  });
  // One-shot button (jump/action): queue once per press.
  const oneShot = (key: "jumpQueued" | "actionQueued") => ({
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); touchRef.current[key] = true; },
  });
  return (
    <>
      {/* Pause — top-right, opens the menu (Continue / Résumé PDF / Traditional site) */}
      <button onClick={onPause} aria-label="Pause" className="px-key px-key--icon gm-pause">
        <svg width="12" height="14" viewBox="0 0 6 7" aria-hidden="true" shapeRendering="crispEdges">
          <path d="M0 0h2v7H0zM4 0h2v7H4z" fill="currentColor" />
        </svg>
      </button>
      {roomControls && <>
      {/* Left cluster: move left / right */}
      <div className="gm-touch gm-touch--left">
        <button aria-label="Move left"  className="px-touch" {...hold("left")}><PixelArrow dir="left" /></button>
        <button aria-label="Move right" className="px-touch" {...hold("right")}><PixelArrow dir="right" /></button>
      </div>
      {/* Landscape phones only (CSS): the contacts, between the two clusters.
          The stone row with the framed badges is below the view there. */}
      <div className="gm-touch gm-touch--dock">
        <a className="px-dock px-dock--linkedin" href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" aria-label="LinkedIn" onClick={() => sfx("tick")} />
        <a className="px-dock px-dock--github" href={GITHUB_URL} target="_blank" rel="noopener noreferrer" aria-label="GitHub" onClick={() => sfx("tick")} />
        <a className="px-dock px-dock--email" href="mailto:rflores3113@gmail.com" aria-label="Email" onClick={() => sfx("tick")} />
      </div>
      {/* Right cluster: action (read sign / open link) + jump */}
      <div className="gm-touch gm-touch--right">
        <button aria-label="Read sign or open link" className="px-touch" {...oneShot("actionQueued")}><PixelLabel text="READ" /></button>
        <button aria-label="Jump" className="px-touch px-touch--jump" {...oneShot("jumpQueued")}><PixelLabel text="JUMP" /></button>
      </div>
      </>}
    </>
  );
}

// ─── Sound toggle ─────────────────────────────────────────────────────────────
// A speaker keycap: top-right on desktop; on touch, left of the pause button,
// or under it in the rooms on narrow phones (the move hint fills the top row
// there). M does the same. Placed inline, as it depends on the scene.
export function MuteButton({ muted, onToggle, touch, room }: {
  muted: boolean; onToggle: () => void; touch: boolean; room: boolean;
}) {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.("(max-width: 560px)");
    if (!mq) return;
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const under = touch && room && narrow;
  const style: React.CSSProperties = {
    // Above the Coconut Toss panel backdrop (200): sound is what a player wants off on the win or lose screen.
    position: "fixed", zIndex: 210, touchAction: "manipulation",
    top: `calc(${under ? 68 : 12}px + env(safe-area-inset-top, 0px))`,
    right: touch && !under ? 66 : 12,
  };
  return (
    <button
      onClick={(e) => { onToggle(); e.currentTarget.blur(); }}
      aria-label="Mute sound" aria-pressed={muted} title={muted ? "Sound off (M)" : "Sound on (M)"}
      className="px-key px-key--icon gm-mute" style={style}
    >
      <PixelSpeaker muted={muted} />
    </button>
  );
}

// ─── Coconut Toss: back button and panels ───────────────────────────────────────
// The scene draws the board; these are the DOM bits around it, in the same
// keycap and wood-panel style as the pause menu.
export function TossBackButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="px-key gm-toss-back" aria-label="Back to the grove">
      <span aria-hidden="true">&lt;</span> Grove
    </button>
  );
}

// A number drawn the way the board's HUD draws it (hard pixels, dark
// outline), so 5 never reads as S or 2 as 8 at small sizes. `scale` 1 is one
// font pixel per two screen pixels, as on the HUD.
function PixelValue({ text, fill = "#ffe27a", outline, scale, className = "gm-toss-value", role = "img" }: {
  text: string; fill?: string; outline?: string | null; scale: number; className?: string; role?: string;
}) {
  // Drawn straight into a canvas (not a data-URL background), so the number is
  // painted in the same frame as the panel instead of after an image decode.
  const ref = useRef<HTMLCanvasElement>(null);
  const img = useMemo(() => {
    if (typeof document === "undefined") return null;
    const v = getComputedStyle(document.body).getPropertyValue("--font-pixel").trim();
    return rasterPixelText(v ? `${v}, monospace` : PIXEL_FONT_FALLBACK, text, { fill, outline });
  }, [text, fill, outline]);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !img) return;
    c.width = img.canvas.width; c.height = img.canvas.height;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(img.canvas, 0, 0);
  }, [img]);
  if (!img) return <span>{text}</span>;
  const px = (n: number) => Math.round(n * TR * scale);
  return (
    <canvas
      ref={ref} role={role} aria-label={text} data-value={text} className={className}
      style={{ width: px(img.w), height: px(img.h) }}
    />
  );
}

/**
 * How much the toss panels grow on big screens, in step with the board's HUD
 * (which draws its text 1.5x once the board is drawn at 2x or more).
 */
function tossPanelZoom(): number {
  if (typeof window === "undefined") return 1;
  const W = window.innerWidth, H = window.innerHeight;
  if (W <= 900 || H <= 480) return 1;
  const k = Math.min((H - 24) / 512, (W - 300) / 384);
  return k >= 1.95 ? 1.5 : 1;
}

export function TossPanel({ panel, onAction, isTouch }: {
  panel: PegglePanel; onAction: (a: PeggleAction) => void; isTouch: boolean;
}) {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { firstRef.current?.focus({ preventScroll: true }); }, [panel]);
  const [zoom, setZoom] = useState(tossPanelZoom);
  useEffect(() => {
    const onResize = () => setZoom(tossPanelZoom());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const fmt = (n: number) => n.toLocaleString("en-US");
  // Values a little under the title's size where there is room, else the HUD's small size.
  const roomy = typeof window !== "undefined" && window.innerWidth > 520 && window.innerHeight > 480;
  const vs = roomy ? 1.5 : 1;
  // The title is drawn like the HUD's text (hard pixels): Pixelify as DOM text
  // at this size closes up its "c" (it read "Cooonut Toss").
  const ts = roomy ? 1.5 : 1;
  let title: string;
  let body: React.ReactNode = null;
  let rows: Array<[string, string]> = [];
  let buttons: Array<[PeggleAction, string]>;
  if (panel.kind === "intro") {
    title = "Coconut Toss";
    body = isTouch
      ? "Tap to aim, tap again to toss (or drag). Light up every orange lantern peg before you run out of tosses. Catch one in the leaf boat to get it back."
      : "Aim with your mouse and click to toss. Light up every orange lantern peg before you run out of tosses. Catch one in the leaf boat to get it back.";
    buttons = [["play", "Play"]];
  } else if (panel.kind === "won") {
    title = panel.last ? "All clear!" : "Board cleared!";
    if (panel.last) body = "You cleared all three boards.";
    rows = panel.total !== panel.boardScore
      ? [["Board score", fmt(panel.boardScore)], ["Total score", fmt(panel.total)]]
      : [["Score", fmt(panel.boardScore)]];
    buttons = panel.last
      ? [["again", "Play again"], ["back", "Back to Grove"]]
      : [["next", panel.nextBoard ? `Next: ${panel.nextBoard}` : "Next board"], ["back", "Back to Grove"]];
  } else {
    title = "Out of tosses";
    body = panel.left <= 3
      ? `So close! Just ${panel.left} lantern${panel.left === 1 ? "" : "s"} to go.`
      : `${panel.left} lanterns left`;
    rows = [["Score", fmt(panel.score)]];
    buttons = [["retry", `Retry ${panel.board}`], ["back", "Back to Grove"]];
  }
  return (
    <div className={`gm-backdrop gm-toss-backdrop${panel.kind === "intro" ? " gm-toss-backdrop--light" : ""}`}>
      <div role="dialog" aria-modal="true" aria-labelledby="gm-toss-title" className="px-panel gm-menu gm-toss"
        style={zoom !== 1 ? { zoom } : undefined}>
        <div className="gm-banner gm-toss-banner">
          <h2 id="gm-toss-title" className="gm-title" aria-label={title}>
            <PixelValue text={title} fill="#2a1408" outline={null} scale={ts} className="gm-toss-title-px" role="presentation" />
          </h2>
        </div>
        {body && <p className={`gm-toss-body${panel.kind === "lost" ? " gm-toss-body--lost" : ""}`}>{body}</p>}
        {rows.length > 0 && (
          <dl className="gm-toss-rows">
            {rows.map(([k, v]) => (
              <div key={k} className="gm-toss-row"><dt>{k}</dt><dd><PixelValue text={v} scale={vs} /></dd></div>
            ))}
          </dl>
        )}
        <div className="gm-menu-items">
          {buttons.map(([a, label], i) => (
            <button key={a} ref={i === 0 ? firstRef : undefined} onClick={() => onAction(a)} className="px-key px-key--wide">
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
