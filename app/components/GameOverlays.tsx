"use client";

// React overlays drawn on top of the Phaser game: sign modals, ESC menu, touch controls.
import { GITHUB_URL, LINKEDIN_URL, githubRepo } from "@/app/lib/socialLinks";

// ─── Modal content ─────────────────────────────────────────────────────────────
// Real HTML rendered in a React overlay — links, formatting all work fine.
export function ModalContent({ id }: { id: string }) {
  const s = { p: { marginBottom: 12, fontSize: "clamp(14px, 1.3vw, 17px)", lineHeight: 1.75 } as React.CSSProperties };

  if (id === "landing") return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/full_profile.jpg"
        alt="Roger Flores"
        style={{
          display: "block", width: "100%", maxWidth: 240, margin: "0 auto 18px",
          aspectRatio: "4 / 5", objectFit: "cover", objectPosition: "center top",
          borderRadius: 12, border: "2px solid #2d4a1e",
        }}
      />
      <p style={s.p}>
        AI engineer in the SF Bay Area. Northeastern CS, then production
        work for Fortune 500s and county governments. These days I&apos;m
        working as a software engineer — AI agents @ LiveFlow, and building
        projects that solve problems for friends and family.
      </p>
      <p style={s.p}>
        <a href="mailto:rflores3113@gmail.com" style={{ color: "#5dcaa5" }}>
          rflores3113@gmail.com
        </a>
        {" · "}
        <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5" }}>
          GitHub
        </a>
        {" · "}
        <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5" }}>
          LinkedIn
        </a>
      </p>
    </>
  );

  if (id === "projects") return (
    <>
      <p style={{ ...s.p, color: "#9fe1cb", fontSize: 11, textTransform: "uppercase", letterSpacing: 1 }}>Now</p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>Podium</strong>{" "}
        <a href="https://podium.rogerflores.dev/" target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5", fontSize: 12 }}>↗ live</a>
        <br />
        Personal LLM assistant. Agentic tools, RAG database, AWS backend
        via Terraform, Next.js frontend on Vercel. Guests get limited free usage.
        <br />
        <span style={{ color: "#5dcaa5", fontSize: 11 }}>Next.js · TypeScript · AWS · Terraform · RAG</span>
      </p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>Search</strong>{" "}
        <a href={githubRepo("search")} target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5", fontSize: 12 }}>↗ GitHub</a>
        {" "}
        <span style={{ color: "#73716b", fontSize: 11 }}>WIP</span>
        <br />
        A generalized agentic web search app. Drives your local browser instance,
        clicks for you, collects data, and reports back. Highly customizable. Not
        deployed, but{" "}
        <a href="mailto:rflores3113@gmail.com" style={{ color: "#5dcaa5" }}>contact me</a>{" "}
        if you&apos;d like to try.
        <br />
        <span style={{ color: "#5dcaa5", fontSize: 11 }}>Agents · Local LLMs · Modular</span>
      </p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>Experiments</strong>{" "}
        <a href="https://experiments.rogerflores.dev/" target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5", fontSize: 12 }}>↗ live</a>
        <br />
        Writeups on my own experiments tuning and running local LLMs.
        LoRA, weight probes, math.
        <br />
        <span style={{ color: "#5dcaa5", fontSize: 11 }}>Local LLMs · LoRA · Writeups</span>
      </p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>Longdle</strong>{" "}
        <a href="https://longdle.rogerflores.dev/" target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5", fontSize: 12 }}>↗ live</a>
        {" · "}
        <a href={githubRepo("longdle")} target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5", fontSize: 12 }}>↗ GitHub</a>
        <br />
        Daily wordle, but with 6 letters instead of 5. Infinite replayability
        via a randomizer mode. Try if you dare!
        <br />
        <span style={{ color: "#5dcaa5", fontSize: 11 }}>Next.js · Edge · Daily</span>
      </p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>Short</strong>{" "}
        <a href={githubRepo("short")} target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5", fontSize: 12 }}>↗ GitHub</a>
        <br />
        A URL shortener. Simple, minimal, functional. A test of my own system
        design and fundamentals.
        <br />
        <span style={{ color: "#5dcaa5", fontSize: 11 }}>Next.js · System design</span>
      </p>
    </>
  );

  if (id === "about") return (
    <>
      <p style={s.p}>
        AI engineer in the SF Bay Area. Northeastern CS, then production work
        for Fortune 500s and county governments. These days I&apos;m working as
        a software engineer — AI agents @ LiveFlow, and building projects that
        solve problems for friends and family.
      </p>
      <p style={s.p}>
        I do the whole stack. I love helping other people and I&apos;m proud
        of what I do, but I try not to take myself too seriously while doing so.
        I enjoy rock climbing, learning to fly, and slightly-too-long board
        games. And puns, of course.
      </p>
      <p style={{ ...s.p, color: "#9fe1cb", fontSize: 11, textTransform: "uppercase", letterSpacing: 1 }}>Now</p>
      <p style={s.p}>
        <a href="https://podium.rogerflores.dev/" target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5" }}>Podium</a>
        {", "}
        <a href="https://experiments.rogerflores.dev/" target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5" }}>Experiments</a>
        {", and "}
        <a href={githubRepo("search")} target="_blank" rel="noopener noreferrer" style={{ color: "#5dcaa5" }}>Search</a>
        {"."}
      </p>
      <p style={{ ...s.p, color: "#9fe1cb", fontSize: 11, textTransform: "uppercase", letterSpacing: 1 }}>Off the clock</p>
      <p style={s.p}>
        Learning to fly small planes (training toward my PPL, private pilot
        license), climbing rocks indoors, walking Bay Area trails, crushing
        people at board games (Terraforming Mars, Blood on the Clocktower), and
        reading a stack of books that keeps growing. Also red pandas, obviously.
      </p>
    </>
  );

  if (id === "reading") return (
    <>
      <p style={{ ...s.p, color: "#9fe1cb" }}>2026 reads</p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>Atomic Habits</strong> | Clear
        <br />
        Very good, easy read. Highly recommend. 1% better, every day. Isn&apos;t
        that just a wonderful idea?
      </p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>Foundation</strong> | Asimov
        <br />
        1950s vibes but fascinating to see where sci-fi started. I still smile
        every time I read an old sci-fi novel and every character smokes a cigar.
      </p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>A Random Walk Down Wall Street</strong> | Malkiel
        <br />
        Advises holding broad-based index funds, for some involved reasons. But
        the history lessons on bubbles and the frameworks for calculating a
        theoretical stock price are all fascinating. A must-read for anyone
        interested in trading.
      </p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>Runnin&apos; Down a Dream</strong> | Gurley
        <br />
        The reading list at the end is worth the price alone. I&apos;ve heard
        success doesn&apos;t come unless you&apos;re at least a little bit crazy.
        Or a lot. This book pushes that the people who make it went all-in at
        some point. If you want to chase your dream, think about when the right
        time to go all-in would be...
      </p>
      <p style={s.p}>
        <strong style={{ color: "#e8e6e1" }}>Notes on Being a Man</strong> | Galloway
        <br />
        Fairly decent life advice, though it&apos;s the kind people rarely take
        unless they already agree with it.
      </p>
      <p style={{ ...s.p, color: "#73716b" }}>
        Recommendations welcome:{" "}
        <a href="mailto:rflores3113@gmail.com" style={{ color: "#5dcaa5" }}>send me one</a>
      </p>
    </>
  );

  return null;
}

// ─── ESC menu overlay ──────────────────────────────────────────────────────────
export function EscMenu({ onClose }: { onClose: () => void }) {
  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 200,
        display: "flex", alignItems: "center", justifyContent: "center",
        background: "rgba(0,0,0,0.75)",
      }}
    >
      <div
        style={{
          background: "#1a2e1a",
          border: "2px solid #4a7c3f",
          borderRadius: 10,
          padding: "28px 36px",
          fontFamily: "Nunito, Arial Rounded MT Bold, Trebuchet MS, sans-serif",
          color: "#a8a69e",
          minWidth: 260,
          textAlign: "center",
          position: "relative",
        }}
      >
        <button
          onClick={onClose}
          aria-label="Close menu"
          style={{
            position: "absolute", top: 10, right: 14,
            background: "none", border: "none", color: "#4a7c3f",
            fontSize: 18, cursor: "pointer", lineHeight: 1,
          }}
        >
          ✕
        </button>
        <p style={{ color: "#9fe1cb", fontWeight: 600, marginBottom: 20, fontSize: 16 }}>Paused</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <button
            onClick={onClose}
            style={{
              background: "#2d4a1e", border: "2px solid #4a7c3f", borderRadius: 6,
              color: "#9fe1cb", fontFamily: "inherit", fontSize: 15, padding: "10px 20px",
              cursor: "pointer",
            }}
          >
            Resume
          </button>
          <a
            href="/rflores_resume.pdf"
            target="_blank" rel="noopener noreferrer"
            style={{
              background: "none", border: "1px solid #4a7c3f", borderRadius: 6,
              color: "#9fe1cb", fontFamily: "inherit", fontSize: 15, padding: "10px 20px",
              cursor: "pointer", textDecoration: "none", textAlign: "center",
            }}
          >
            Resume ↗
          </a>
          <button
            onClick={() => {
              try { localStorage.setItem("rflor-site-mode", "boring"); } catch {}
              window.location.href = "/boring";
            }}
            style={{
              background: "none", border: "1px solid #4a7c3f", borderRadius: 6,
              color: "#4a7c3f", fontFamily: "inherit", fontSize: 15, padding: "10px 20px",
              cursor: "pointer",
            }}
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
    about:    "About",
    reading:  "Reading",
  };
  return (
    <div
      // Desktop: click the backdrop to close. Touch: close only on a fresh press
      // that both starts and ends on the backdrop — so the trailing pointer-up
      // from the READ tap that opened this modal can't immediately close it.
      onClick={isTouch ? undefined : onClose}
      onPointerDown={isTouch ? (e) => { if (e.target === e.currentTarget) onClose(); } : undefined}
      style={{
        position: "fixed", inset: 0, zIndex: 100,
        display: "flex", alignItems: "center", justifyContent: "center",
        background: "rgba(0,0,0,0.75)",
      }}
    >
      <div style={{ position: "relative" }}>
        {isTouch && (
          <button
            onClick={onClose}
            aria-label="Close"
            style={{
              position: "absolute", top: 8, right: 10, zIndex: 1,
              background: "none", border: "none", color: "#4a7c3f",
              fontFamily: "inherit", fontSize: 26, lineHeight: 1,
              cursor: "pointer", padding: 6,
            }}
          >
            ✕
          </button>
        )}
        <div
          onClick={e => e.stopPropagation()}
          style={{
            background: "#1a2e1a",
            border: "2px solid #4a7c3f",
            borderRadius: 10,
            padding: "clamp(22px, 3vw, 40px) clamp(24px, 3.5vw, 44px)",
            width: "clamp(320px, 55vw, 680px)",
            maxHeight: "85vh",
            overflowY: "auto",
            fontFamily: "Nunito, Arial Rounded MT Bold, Trebuchet MS, sans-serif",
            color: "#a8a69e",
          }}
        >
          <h2 style={{ color: "#9fe1cb", marginBottom: 18, fontSize: "clamp(18px, 1.8vw, 24px)", fontWeight: 600 }}>
            {titles[modalId]}
          </h2>
          <ModalContent id={modalId} />
          <div style={{ marginTop: 22, borderTop: "1px solid #2d4a1e", paddingTop: 14, fontSize: "clamp(12px, 1vw, 14px)", color: "#4a7c3f", display: "flex", gap: 16 }}>
            <span>{isTouch ? "tap outside or ✕ to close" : "[ESC] close"}</span>
            <a href="/boring" style={{ color: "#4a7c3f" }}>Traditional website →</a>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── On-screen touch controls (mobile) ──────────────────────────────────────────
export type TouchState = { left: boolean; right: boolean; jumpQueued: boolean; actionQueued: boolean };
export function TouchControls({
  touchRef, onPause,
}: { touchRef: React.RefObject<TouchState>; onPause: () => void }) {
  const btn: React.CSSProperties = {
    width: 68, height: 68, borderRadius: 14,
    background: "rgba(26,46,26,0.82)", border: "2px solid #4a7c3f",
    color: "#9fe1cb", fontSize: 26, fontWeight: 700,
    display: "flex", alignItems: "center", justifyContent: "center",
    fontFamily: "Nunito, Arial Rounded MT Bold, sans-serif",
    touchAction: "none", userSelect: "none", WebkitUserSelect: "none",
    WebkitTapHighlightColor: "transparent", cursor: "pointer",
  };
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
  const wrap: React.CSSProperties = {
    position: "fixed", bottom: 24, zIndex: 60,
    display: "flex", gap: 14, alignItems: "center",
  };
  return (
    <>
      {/* Pause — top-right, opens the menu (Resume / Resume PDF / Traditional site) */}
      <button
        onClick={onPause}
        aria-label="Pause"
        style={{
          position: "fixed", top: 14, right: 14, zIndex: 60,
          width: 44, height: 44, borderRadius: 10,
          background: "rgba(26,46,26,0.82)", border: "2px solid #4a7c3f",
          color: "#9fe1cb", fontSize: 16, cursor: "pointer",
          touchAction: "none", WebkitTapHighlightColor: "transparent",
        }}
      >
        ⏸
      </button>
      {/* Left cluster: move left / right */}
      <div style={{ ...wrap, left: 20 }}>
        <button aria-label="Move left"  style={btn} {...hold("left")}>◀</button>
        <button aria-label="Move right" style={btn} {...hold("right")}>▶</button>
      </div>
      {/* Right cluster: action (read sign / open link) + jump */}
      <div style={{ ...wrap, right: 20 }}>
        <button aria-label="Read sign or open link" style={{ ...btn, fontSize: 13 }} {...oneShot("actionQueued")}>READ</button>
        <button aria-label="Jump" style={{ ...btn, width: 80, height: 80, background: "rgba(45,74,30,0.9)" }} {...oneShot("jumpQueued")}>JUMP</button>
      </div>
    </>
  );
}

