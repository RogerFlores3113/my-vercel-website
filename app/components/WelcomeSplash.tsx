"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";

export function WelcomeSplash({ onEnter }: { onEnter: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const enteringRef = useRef(false);
  // The peeking panda glances over while Enter is hovered or keyboard-focused.
  // showModal() focuses Enter on open, so a focus only counts once a key has
  // been pressed in the dialog (otherwise the panda would start out looking).
  const keyedRef = useRef(false);
  const [look, setLook] = useState(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  function handleEnter() {
    try { localStorage.setItem("rflor-site-mode", "game"); } catch {}
    enteringRef.current = true;
    dialogRef.current?.close();
    onEnter();
  }

  function handleBoring() {
    try { localStorage.setItem("rflor-site-mode", "boring"); } catch {}
  }

  return (
    <dialog
      ref={dialogRef}
      className="welcome-splash"
      aria-labelledby="splash-heading"
      data-look={look ? "true" : undefined}
      onKeyDown={() => { keyedRef.current = true; }}
      // Escape would close the native dialog and leave a blank page behind it
      // (the game only mounts after Enter) — keep the splash up instead.
      // Chrome may skip a cancelable "cancel" without user activation, so also
      // reopen it if it closed any way other than Enter.
      onCancel={(e) => e.preventDefault()}
      onClose={() => { if (!enteringRef.current) dialogRef.current?.showModal(); }}
    >
      {/* Red panda peeking over the frame's top rail (drawn behind the panel, so
          only its head shows above the edge). Decorative. */}
      <span className="splash-panda" aria-hidden="true" />
      <div className="px-panel splash-modal">
        <Image
          src="/headshot_pic.jpg"
          alt="Roger Flores"
          width={112}
          height={112}
          className="splash-portrait"
          priority
        />
        <h1 id="splash-heading" className="splash-heading">Hi, I&apos;m Roger.</h1>
        <p className="splash-sub">welcome to my portfolio website.</p>
        <div className="splash-actions">
          <button
            onClick={handleEnter}
            onMouseEnter={() => setLook(true)}
            onMouseLeave={() => setLook(false)}
            onFocus={() => { if (keyedRef.current) setLook(true); }}
            onBlur={() => setLook(false)}
            className="px-key splash-btn-primary"
          >
            Enter
          </button>
          <Link
            href="/boring"
            onClick={handleBoring}
            className="splash-btn-secondary"
          >
            Traditional website →
          </Link>
        </div>
      </div>
    </dialog>
  );
}
