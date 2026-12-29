import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'

// Reordering a list by a handle on each row, with pointer events only (touch
// on a phone, a mouse on a desktop): the row follows the pointer and the rows
// it passes move aside to make room; the move lands when the pointer lifts.
// Near the top or bottom of the scrolling list the list scrolls. With reduced
// motion nothing slides: the list reorders as the pointer crosses each row.
// Keys are the caller's (the handle is a button).

// How close to the scroller's edge, in px, the pointer starts it scrolling.
const EDGE = 56
// The fastest scroll, in px a frame.
const SPEED = 12

interface Drag {
  id: string
  from: number
  to: number
  // The dragged row's offset from where it started, in px.
  dy: number
}

interface Live {
  id: string
  from: number
  startY: number
  startScroll: number
  y: number
  pitch: number
  scroller: HTMLElement | null
  raf: number
}

export function useReorder(ids: readonly string[], move: (from: number, to: number) => void) {
  const rows = useRef(new Map<string, HTMLElement>())
  const [drag, setDragState] = useState<Drag | null>(null)
  // The same, for the handlers between renders.
  const current = useRef<Drag | null>(null)
  const setDrag = (next: Drag | null) => {
    current.current = next
    setDragState(next)
  }
  const live = useRef<Live | null>(null)
  const still = useRef(false)
  const latest = useRef({ ids, move })
  latest.current = { ids, move }

  useEffect(() => {
    still.current = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    return () => cancelAnimationFrame(live.current?.raf ?? 0)
  }, [])

  function update() {
    const d = live.current
    if (!d) return
    const n = latest.current.ids.length
    const scrolled = (d.scroller?.scrollTop ?? 0) - d.startScroll
    // Kept within the list, so a drag past its end does not stretch the
    // scrolling area (and the edge scroll stops at the last row).
    const dy = Math.max(-d.from * d.pitch, Math.min((n - 1 - d.from) * d.pitch, d.y - d.startY + scrolled))
    const to = Math.max(0, Math.min(n - 1, d.from + Math.round(dy / d.pitch)))
    if (still.current) {
      // Reduced motion: the rows swap places as the pointer crosses them.
      if (to !== d.from) {
        latest.current.move(d.from, to)
        d.startY += (to - d.from) * d.pitch
        d.from = to
      }
      setDrag({ id: d.id, from: to, to, dy: 0 })
    } else setDrag({ id: d.id, from: d.from, to, dy })
  }

  // Scrolls while the pointer is near an edge, every frame of the drag.
  function tick() {
    const d = live.current
    if (!d) return
    if (d.scroller) {
      // The page itself (a bigger screen) has the window as its box.
      const box =
        d.scroller === document.scrollingElement ? { top: 0, bottom: innerHeight } : d.scroller.getBoundingClientRect()
      const up = box.top + EDGE - d.y
      const down = d.y - (box.bottom - EDGE)
      if (up > 0) d.scroller.scrollTop -= Math.ceil((SPEED * Math.min(up, EDGE)) / EDGE)
      else if (down > 0) d.scroller.scrollTop += Math.ceil((SPEED * Math.min(down, EDGE)) / EDGE)
      if (up > 0 || down > 0) update()
    }
    d.raf = requestAnimationFrame(tick)
  }

  function end(commit: boolean) {
    const d = live.current
    if (!d) return
    cancelAnimationFrame(d.raf)
    live.current = null
    const last = current.current
    setDrag(null)
    if (commit && last && last.to !== last.from) latest.current.move(last.from, last.to)
  }

  // Props for a row's handle.
  function handle(id: string) {
    return {
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        if (e.button !== 0) return
        const index = latest.current.ids.indexOf(id)
        const row = rows.current.get(id)
        if (index < 0 || !row) return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        // One row to the next: the row's height and the gap below it.
        const others = latest.current.ids.map((i) => rows.current.get(i)?.getBoundingClientRect().top ?? 0)
        const pitch = (others.length > 1 ? Math.abs(others[1]! - others[0]!) : 0) || row.offsetHeight || 50
        const scroller = scrollParent(row)
        live.current = {
          id,
          from: index,
          startY: e.clientY,
          startScroll: scroller?.scrollTop ?? 0,
          y: e.clientY,
          pitch,
          scroller,
          raf: requestAnimationFrame(tick),
        }
        setDrag({ id, from: index, to: index, dy: 0 })
      },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
        if (!live.current) return
        live.current.y = e.clientY
        update()
      },
      onPointerUp: () => end(true),
      onPointerCancel: () => end(false),
      // The handle takes the touch, so the page does not scroll under it.
      style: { touchAction: 'none' } as const,
    }
  }

  // Where a row is drawn while another is dragged.
  function offset(id: string, index: number): number {
    if (!drag || still.current) return 0
    if (id === drag.id) return drag.dy
    const pitch = live.current?.pitch ?? 0
    if (drag.from < drag.to && index > drag.from && index <= drag.to) return -pitch
    if (drag.to < drag.from && index >= drag.to && index < drag.from) return pitch
    return 0
  }

  function rowRef(id: string) {
    return (el: HTMLElement | null) => {
      if (el) rows.current.set(id, el)
      else rows.current.delete(id)
    }
  }

  return { drag, handle, offset, rowRef }
}

// The nearest ancestor that scrolls up and down.
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p)
    if ((overflowY === 'auto' || overflowY === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  const page = document.scrollingElement as HTMLElement | null
  return page && page.scrollHeight > page.clientHeight ? page : null
}
