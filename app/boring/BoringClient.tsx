'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'

/* ── Game version link — clears boring preference before navigating ── */
export function GameVersionLink() {
  function handleClick(e: React.MouseEvent) {
    e.preventDefault()
    try { localStorage.setItem('rflor-site-mode', 'game') } catch {}
    window.location.href = '/'
  }
  return (
    <a className="gameback" href="/" onClick={handleClick} title="Go to the game version">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <path d="M7.5 2L3.5 6L7.5 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
      </svg>
      <span>game version</span>
    </a>
  )
}

/* ── "Still collecting" modal for coming-soon hobby pages ── */
export function ComingSoonLink({ children, label }: { children: React.ReactNode; label: string }) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => { setMounted(true) }, [])

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return
    if (open) dlg.showModal()
    else dlg.close()
  }, [open])

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return
    const onClose = () => setOpen(false)
    dlg.addEventListener('close', onClose)
    return () => dlg.removeEventListener('close', onClose)
  }, [mounted])

  const dialog = (
    <dialog ref={dialogRef} className="coming-dialog" onClick={e => { if (e.target === e.currentTarget) setOpen(false) }}>
      <div className="coming-dialog-inner">
        <h3 className="coming-dialog-title">Still working on it!</h3>
        <p className="coming-dialog-body">Check back soon!</p>
        <button type="button" className="coming-dialog-close" onClick={() => setOpen(false)}>
          Got it
        </button>
      </div>
    </dialog>
  )

  return (
    <>
      <button
        type="button"
        className="prose-coming-link"
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {mounted ? createPortal(dialog, document.body) : null}
    </>
  )
}

const JOKES: [string, string][] = [
  ['I tried to make a joke about Terraform.', "I just can't figure out when it'd apply."],
  ['Why are climbers terrible at presentations?', 'They keep changing their pitch.'],
  ['How do you debug a customer call?', 'Add print statements. Politely.'],
  ['Why do AI engineers love mountains?', 'Steep gradients.'],
  ['I asked a pilot for life advice.', 'They told me to wing it D:'],
  ["What's great about orcas?", 'They have a killer whale impression.'],
  ['A man was sentenced for bag theft in just 3 minutes.', 'The judge called it a brief case.'],
  ['What do you call a bird with a bad cough?', 'A phlegmingo.'],
  ["What do you call a boomerang that doesn't come back?", 'A stick.'],
  ['I got kidnapped by a group of mimes.', 'They did unspeakable things.'],
  ['What do you call a magician who loses his magic?', 'ian.'],
]

/* ── Sticky rail + parallax + Cmd+K + smooth-scroll ── */
export function BoringClient() {
  useEffect(() => {
    const rail = document.querySelector('.rail') as HTMLElement | null
    const hero = document.querySelector('.hero') as HTMLElement | null
    if (rail && hero) {
      /* The rail stays light over the hero and the pale About band, and turns
         dark once the forest-green Projects band reaches it. */
      const about = document.getElementById('about')
      const onScroll = () =>
        rail.classList.toggle('scrolled', (about ?? hero).getBoundingClientRect().bottom < 80)
      window.addEventListener('scroll', onScroll, { passive: true })
      onScroll()
      return () => window.removeEventListener('scroll', onScroll)
    }
  }, [])

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    /* No parallax on touch screens: it costs frames and adds nothing there */
    if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) return
    const hero = document.querySelector('.hero') as HTMLElement | null
    const layers = document.querySelectorAll<HTMLElement>('.atmos [data-parallax]')
    if (!layers.length || !hero) return

    let scheduled = false
    function update() {
      scheduled = false
      const sy = window.scrollY
      const heroH = hero!.offsetHeight || window.innerHeight
      const y = Math.min(sy, heroH * 1.2)
      for (let i = 0; i < layers.length; i++) {
        const rate = parseFloat(layers[i].dataset.parallax || '0') || 0
        layers[i].style.transform = `translate3d(0, ${(y * rate).toFixed(2)}px, 0)`
      }
    }
    function onScroll() {
      if (scheduled) return
      scheduled = true
      requestAnimationFrame(update)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    update()
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  /* Phone menu: close after picking a link, on an outside tap, or on Escape */
  useEffect(() => {
    const menu = document.querySelector<HTMLDetailsElement>('.rail-menu')
    if (!menu) return
    const onClick = (e: MouseEvent) => {
      if (!menu.open) return
      const t = e.target as HTMLElement
      if (!menu.contains(t) || t.closest('.rail-menu-panel a')) menu.open = false
    }
    /* Close when keyboard focus moves out of the menu, so the panel never covers it.
       A null relatedTarget (a click on something unfocusable) is left to onClick. */
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null
      if (menu.open && next && !menu.contains(next)) menu.open = false
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menu.open) {
        menu.open = false
        menu.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('click', onClick)
    document.addEventListener('keydown', onKey)
    menu.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('click', onClick)
      document.removeEventListener('keydown', onKey)
      menu.removeEventListener('focusout', onFocusOut)
    }
  }, [])

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]')
      if (!anchor) return
      const id = anchor.getAttribute('href')?.slice(1)
      if (!id) return
      const target = document.getElementById(id)
      if (!target) return
      e.preventDefault()
      const railEl = document.querySelector('.rail') as HTMLElement | null
      const railH = railEl?.offsetHeight || 0
      const y = target.getBoundingClientRect().top + window.scrollY - railH - 12
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.scrollTo({ top: y, behavior: reduce ? 'auto' : 'smooth' })
      history.replaceState(null, '', '#' + id)
      /* Move keyboard focus with the jump, so the next Tab continues from there */
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
      target.focus({ preventScroll: true })
    }
    document.addEventListener('click', handleClick)
    return () => document.removeEventListener('click', handleClick)
  }, [])

  return null
}

/* ── Dad-joke card ── */
export function JokeCard() {
  const [idx, setIdx] = useState(0)
  const [fading, setFading] = useState(false)

  useEffect(() => {
    setIdx(Math.floor(Math.random() * JOKES.length))
  }, [])

  const rotate = useCallback(() => {
    setFading(true)
    setTimeout(() => {
      setIdx(i => (i + 1) % JOKES.length)
      setFading(false)
    }, 220)
  }, [])

  const [setup, punchline] = JOKES[idx]

  return (
    <div
      className={`joke${fading ? ' is-fading' : ''}`}
      role="button"
      tabIndex={0}
      title="Click for another"
      onClick={rotate}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); rotate() } }}
    >
      <span className="quote-mark" aria-hidden="true">&ldquo;</span>
      <span className="setup">{setup}</span>
      <span className="punchline">{punchline}</span>
      <span className="joke-meta">tap for another</span>
    </div>
  )
}
