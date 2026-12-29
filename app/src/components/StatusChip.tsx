// The chip at the top left of the camera strip: "Checking the 3, hold steady",
// "Locked · 7 cards". Placed by the strip (Entry.tsx), above the seven-number
// banner.
export type ChipTone = 'ok' | 'warn' | 'muted'

const DOTS: Record<ChipTone, string> = { ok: 'bg-ok', warn: 'bg-warn', muted: 'bg-muted' }

export function StatusChip({ tone, children }: { tone: ChipTone; children: React.ReactNode }) {
  return (
    <div className="flex h-7 items-center gap-1.5 rounded-card bg-bg px-2.5 text-caption font-semibold">
      <span className={`size-2 rounded-full ${DOTS[tone]}`} aria-hidden="true" />
      {children}
    </div>
  )
}
