"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";

export function WelcomeSplash({ onEnter }: { onEnter: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const enteringRef = useRef(false);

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
          <button onClick={handleEnter} className="px-key splash-btn-primary">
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
