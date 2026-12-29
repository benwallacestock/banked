import { useEffect, useRef, useState } from 'react'
import { useMedia } from '../app/media'
import { IconButton } from '../components/IconButton'
import { CameraIcon } from '../components/icons'

const clips = [
  { name: 'scan', label: 'Scan', description: 'Four cards lock at 31. Tom saves the hand and takes the lead.' },
  { name: 'tap', label: 'Tap', description: 'Tom taps in 12, 9, +4 and ×2 for 46. A second 9 busts the hand.' },
]

export default function Preview({ visible }: { visible: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [clip, setClip] = useState(clips[0]!)
  const [playing, setPlaying] = useState(false)
  const paused = useRef(false)
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  const path = `/landing/clips/${clip.name}`

  useEffect(() => {
    const player = video.current!
    if (!visible || reduced || paused.current) {
      if (!player.paused) player.pause()
    } else void player.play().catch(() => setPlaying(false))
  }, [visible, reduced, clip])

  function toggle() {
    const player = video.current!
    paused.current = !player.paused
    if (player.paused) void player.play().catch(() => setPlaying(false))
    else player.pause()
  }

  // Beside the headline the controls sit over the phone, as before. On a
  // phone or a tablet they sit under it, the phone's own width, in a quieter
  // dress: the chosen clip on the surface, the pause unboxed, every target
  // still 44px. The still in Landing.tsx keeps their room either way.
  return (
    <>
      <div className="flex items-center gap-3 max-[800px]:order-last max-[800px]:mx-auto max-[800px]:w-[min(100%,32svh,16rem)] max-[800px]:gap-1">
        <div className="grid grow grid-cols-2 rounded-lg bg-surface p-1 max-[800px]:gap-1 max-[800px]:bg-transparent max-[800px]:p-0">
          {clips.map((item) => (
            <button
              key={item.name}
              type="button"
              aria-pressed={item === clip}
              onClick={() => {
                if (item !== clip) {
                  setPlaying(false)
                  setClip(item)
                }
              }}
              className="flex h-11 items-center justify-center gap-2 rounded-card text-button font-semibold text-muted hover:text-text aria-pressed:bg-text aria-pressed:text-bg max-[800px]:rounded-lg max-[800px]:font-medium max-[800px]:aria-pressed:bg-surface max-[800px]:aria-pressed:text-text"
            >
              {item.name === 'scan' ? (
                <CameraIcon />
              ) : (
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
                  <path d="M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z" />
                </svg>
              )}
              {item.label}
            </button>
          ))}
        </div>
        <IconButton
          size={48}
          aria-label={playing ? 'Pause video' : 'Play video'}
          onClick={toggle}
          className="max-[800px]:size-11 max-[800px]:border-transparent"
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
            <path d={playing ? 'M5 3h3v14H5zM12 3h3v14h-3z' : 'M5 2l12 8-12 8z'} />
          </svg>
        </IconButton>
      </div>
      <div className="preview-frame">
        <video
          key={clip.name}
          ref={video}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className="block h-auto w-full rounded-[18px] bg-bg"
          aria-label={clip.description}
          width={624}
          height={1350}
          muted
          playsInline
          loop
          preload="none"
          poster={`${path}.webp`}
        >
          <source src={`${path}.webm`} type="video/webm" />
          <source src={`${path}.mp4`} type="video/mp4" />
        </video>
      </div>
    </>
  )
}
