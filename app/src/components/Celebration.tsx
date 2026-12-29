import { useEffect, useRef, useState } from 'react'

// The seven-number moment: about 1.2 seconds, the one place the app moves
// things for fun. The keys and banner run on CSS (index.css, seven-run and
// seven-banner); here are the score counting up through the bonus and a burst
// of card-shaped confetti from the score that falls away over the keypad.
// Nothing here takes a touch or changes the layout.

export const CELEBRATION_MS = 1200

export function prefersStill(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

// The score from before the bonus up to the score with it, then a pop (or
// another finish: the lock counts the score up from 0 over its own time).
export function CountUp({
  from,
  to,
  ms = 500,
  className = 'seven-pop',
}: {
  from: number
  to: number
  ms?: number
  className?: string
}) {
  const [shown, setShown] = useState(from)
  useEffect(() => {
    const start = performance.now()
    let raf = 0
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / ms)
      setShown(Math.round(from + (to - from) * t))
      if (t < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [from, to, ms])
  return <span className={className}>{shown}</span>
}

interface Piece {
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  spin: number
  colour: string
}

// Card-shaped confetti in the token colours, rising from the score.
export function Confetti() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    el.width = window.innerWidth * dpr
    el.height = window.innerHeight * dpr
    ctx.scale(dpr, dpr)
    const style = getComputedStyle(document.documentElement)
    const colours = ['ok', 'warn', 'text'].map((c) => style.getPropertyValue(`--color-${c}`).trim())
    const score = document.querySelector('[data-score]')?.getBoundingClientRect()
    const ox = score ? score.left + Math.min(score.width, 80) / 2 : window.innerWidth / 3
    const oy = score ? score.top : window.innerHeight * 0.8
    const pieces: Piece[] = Array.from({ length: 36 }, (_, i) => ({
      x: ox,
      y: oy,
      vx: (Math.random() - 0.35) * 7,
      vy: -(9 + Math.random() * 7),
      angle: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.4,
      colour: colours[i % colours.length]!,
    }))
    const start = performance.now()
    let last = start
    let raf = 0
    const frame = (now: number) => {
      const dt = Math.min(2, (now - last) / 16.7)
      last = now
      const age = now - start
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
      ctx.globalAlpha = Math.max(0, Math.min(1, (CELEBRATION_MS - age) / 300))
      for (const p of pieces) {
        p.vy += 0.42 * dt
        p.vx *= 0.99
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.angle += p.spin * dt
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(p.angle)
        ctx.fillStyle = p.colour
        ctx.beginPath()
        ctx.roundRect(-4, -6, 8, 12, 2)
        ctx.fill()
        ctx.restore()
      }
      if (age < CELEBRATION_MS) raf = requestAnimationFrame(frame)
      else ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div aria-hidden="true" data-testid="confetti" className="pointer-events-none fixed inset-0 z-40">
      <canvas ref={canvas} className="size-full" />
    </div>
  )
}

// Plays the moment once per hand: when `seven` first turns true after the
// hand opened (not when a hand opens with seven already, nor again if a key
// goes off and on), `delay` ms later (a scan's lock plays its own gesture
// first). Returns whether it is playing and whether to move.
export function useSevenCelebration(seven: boolean, delay = 0): { playing: boolean; still: boolean } {
  const done = useRef<boolean | null>(null)
  const [playing, setPlaying] = useState(false)
  const [still] = useState(prefersStill)
  useEffect(() => {
    if (done.current === null) {
      // The hand as it opened: seven already there is not a moment.
      done.current = seven
      return
    }
    if (!seven || done.current) return
    done.current = true
    const play = () => {
      setPlaying(true)
      navigator.vibrate?.(12)
    }
    if (delay <= 0) return play()
    const timer = window.setTimeout(play, delay)
    return () => window.clearTimeout(timer)
  }, [seven])
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => setPlaying(false), CELEBRATION_MS)
    return () => window.clearTimeout(timer)
  }, [playing])
  return { playing, still }
}
