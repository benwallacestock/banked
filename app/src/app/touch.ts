// Whether the last pointer was a finger, as html[data-touch], for the hover
// variant in src/index.css. Tailwind's hover already waits for (hover:
// hover), but some phones' browsers say they can hover (Firefox on Android
// among them) and keep the element last tapped :hover until something else
// is tapped, so a key just selected showed the hover fill, not the selected
// one. A mouse or pen moving again brings hover back. src/main.tsx and
// src/landing/main.tsx import this before anything is drawn.

export function watchTouch(target: Window) {
  const root = target.document.documentElement
  const note = (event: PointerEvent) => root.toggleAttribute('data-touch', event.pointerType === 'touch')
  // Before the element under the finger takes :hover, and before any handler.
  target.addEventListener('pointerover', note, { capture: true, passive: true })
  target.addEventListener('pointerdown', note, { capture: true, passive: true })
}

if (typeof window !== 'undefined') watchTouch(window)
