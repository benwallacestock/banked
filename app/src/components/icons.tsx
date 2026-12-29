// 1.8px-stroke line icons, drawn as in the artboards (docs/design/screens).

interface IconProps {
  size?: number
}

function Icon({
  size = 18,
  viewBox = 18,
  className,
  children,
}: IconProps & { viewBox?: number; className?: string; children: React.ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox={`0 0 ${viewBox} ${viewBox}`}
      fill="none"
      stroke="currentColor"
      // A 1.8px line at any size.
      strokeWidth={(1.8 * viewBox) / size}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

export function ChevronLeft({ size }: IconProps) {
  return (
    <Icon size={size}>
      <path d="M11 3L5 9l6 6" />
    </Icon>
  )
}

export function ChevronRight({ size }: IconProps) {
  return (
    <Icon size={size}>
      <path d="M7 3l6 6-6 6" />
    </Icon>
  )
}

export function ListIcon({ size }: IconProps) {
  return (
    <Icon size={size}>
      <path d="M3 5h12M3 9h12M3 13h12" />
    </Icon>
  )
}

export function CloseIcon({ size = 16 }: IconProps) {
  return (
    <Icon size={size}>
      <path d="M4 4l10 10M14 4L4 14" />
    </Icon>
  )
}

export function CameraIcon({ size = 20 }: IconProps) {
  return (
    <Icon size={size} viewBox={20}>
      <path d="M3 7V4h3M14 4h3v3M17 13v3h-3M6 16H3v-3" />
      <rect x="7" y="6" width="6" height="8" rx="1" />
    </Icon>
  )
}

export function CheckIcon({ size = 14 }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 6.5l2.5 2.5 4.5-5.5" />
    </svg>
  )
}

// A drag handle: two lines, apart from the three of the list icon.
export function GripIcon({ size }: IconProps) {
  return (
    <Icon size={size}>
      <path d="M4 7h10M4 11h10" />
    </Icon>
  )
}

export function ChevronDown({ size }: IconProps) {
  return (
    <Icon size={size}>
      <path d="M3 7l6 6 6-6" />
    </Icon>
  )
}

// The app bar's back arrow: a shaft and a head, on a 24 grid.
export function ArrowLeft({ size = 24 }: IconProps) {
  return (
    <Icon size={size} viewBox={24}>
      <path d="M19.5 12h-15M11 5.5L4.5 12l6.5 6.5" />
    </Icon>
  )
}

// Keep screen on, for the app bar on a 24 grid: a sun (a solid disc and
// eight rays, in ok) while the screen is kept awake, a crescent moon (an
// outline) while it may sleep, each the full size of the icon, so the two
// differ in shape and fill as well as colour. The ok is on the drawing
// itself: on the button it would lose to IconButton's text-text.
export function ScreenOnIcon({ size = 24, on = false }: IconProps & { on?: boolean }) {
  return (
    <Icon size={size} viewBox={24} className={on ? 'text-ok' : undefined}>
      {on ? (
        <>
          <circle cx="12" cy="12" r="4.25" fill="currentColor" />
          <path d="M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.28 5.28l1.77 1.77M16.95 16.95l1.77 1.77M5.28 18.72l1.77-1.77M16.95 7.05l1.77-1.77" />
        </>
      ) : (
        <path d="M19.69 13.8A8.5 8.5 0 1 1 10.2 4.31a6.75 6.75 0 0 0 9.49 9.49z" />
      )}
    </Icon>
  )
}

// The phone's torch: a flashlight, its beam drawn when lit.
export function TorchIcon({ size = 20, lit = false }: IconProps & { lit?: boolean }) {
  return (
    <Icon size={size} viewBox={20}>
      <path d="M7 8h6l-1 3v6H8v-6z" />
      <path d="M8 8V5h4v3" />
      {lit && <path d="M10 1v1.5M5.5 2.5l1 1M14.5 2.5l-1 1" />}
    </Icon>
  )
}
