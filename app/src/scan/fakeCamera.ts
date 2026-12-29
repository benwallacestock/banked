// A stand-in camera for testing on a desktop, in dev and phone builds only:
// ?fakeCamera=<image url>[,<image url>...] plays the images as the camera's
// video, each for ?fakeEvery=<ms> (default 2000), through the same
// MediaStream path as a real camera.

export function fakeCameraUrls(): string[] {
  if (!import.meta.env.DEV && import.meta.env.MODE !== 'phone') return []
  const value = new URLSearchParams(location.search).get('fakeCamera')
  return value ? value.split(',').filter(Boolean) : []
}

// The stream, and how to stop it (its drawing timer with it).
export async function fakeCameraStream(urls: string[]): Promise<{ stream: MediaStream; stop: () => void }> {
  const images = await Promise.all(
    urls.map(async (url) => {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`Could not load ${url}`)
      return createImageBitmap(await res.blob())
    }),
  )
  const first = images[0]!
  const canvas = document.createElement('canvas')
  canvas.width = first.width
  canvas.height = first.height
  const ctx = canvas.getContext('2d')!
  const every = Number(new URLSearchParams(location.search).get('fakeEvery') ?? 2000)
  const started = performance.now()
  const draw = () => {
    const index = Math.floor((performance.now() - started) / every) % images.length
    ctx.drawImage(images[index]!, 0, 0, canvas.width, canvas.height)
  }
  draw()
  const timer = setInterval(draw, 1000 / 15)
  const stream = canvas.captureStream(15)
  return {
    stream,
    stop: () => {
      clearInterval(timer)
      for (const track of stream.getTracks()) track.stop()
    },
  }
}
