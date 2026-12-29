// Playwright init script. The camera is a canvas stream, as in fakeCamera.ts,
// with one moving picture instead of a list of stills. Only the detector is
// stubbed: the app tracks the boxes, decides when to lock and draws the ticks.
export function table(ad) {
  const cards = [
    ['n12', '12', 105, 208, -0.08],
    ['n9', '9', 276, 212, 0.06],
    ['n6', '6', 109, 446, 0.04],
    ['plus4', '+4', 280, 444, -0.06],
  ]
  let detections = []
  navigator.mediaDevices.getUserMedia = async () => {
    const canvas = document.createElement('canvas')
    const scale = ad ? 4 : 2
    canvas.width = 384 * scale
    canvas.height = 640 * scale
    const ctx = canvas.getContext('2d')
    ctx.scale(scale, scale)
    // A fixed grain so the felt stays still as the cards move.
    const felt = document.createElement('canvas')
    felt.width = 384
    felt.height = 640
    const cloth = felt.getContext('2d')
    cloth.fillStyle = '#262a27'
    cloth.fillRect(0, 0, 384, 640)
    if (ad) {
      const light = cloth.createRadialGradient(165, 235, 0, 192, 320, 400)
      light.addColorStop(0, '#275542')
      light.addColorStop(1, '#112e25')
      cloth.fillStyle = light
      cloth.fillRect(0, 0, 384, 640)
      const pixels = cloth.getImageData(0, 0, 384, 640)
      let seed = 7
      for (let i = 0; i < pixels.data.length; i += 4) {
        seed = (seed * 16807) % 2147483647
        const grain = (seed / 2147483647 - 0.5) * 13
        for (let c = 0; c < 3; c++) pixels.data[i + c] += grain
      }
      cloth.putImageData(pixels, 0, 0)
    }
    const stream = canvas.captureStream(0)
    const track = stream.getVideoTracks()[0]
    const start = performance.now()
    function deal() {
      if (track.readyState === 'ended') return
      ctx.drawImage(felt, 0, 0)
      detections = []
      if (ad) window.deal = { started: false, landed: 0 }
      cards.forEach(([cls, label, x, y, angle], i) => {
        const t = (performance.now() - start - 240 - i * 400) / 520
        if (t < 0) return
        const lift = Math.max(0, 1 - t) ** 3
        if (ad) {
          if (t >= 0.12) window.deal.started = true
          if (560 * lift < 1) window.deal.landed++
        }
        ctx.save()
        ctx.translate(x + (i % 2 ? 160 : -160) * lift, y + 560 * lift)
        ctx.rotate(angle + lift * (ad && i % 2 ? -0.55 : 0.45))
        if (ad) ctx.scale(1 + lift * 0.25, 1 + lift * 0.25)
        ctx.shadowColor = '#0007'
        ctx.shadowBlur = 12 + 30 * lift
        ctx.shadowOffsetY = 7 + 20 * lift
        ctx.fillStyle = '#f3f1ea'
        ctx.beginPath()
        ctx.roundRect(-74, -105, 148, 210, 11)
        ctx.fill()
        ctx.shadowColor = 'transparent'
        ctx.fillStyle = '#0f1110'
        ctx.font = '700 54px "Space Grotesk"'
        for (let side = 0; side < 2; side++) {
          ctx.fillText(label, -60, -49)
          if (label === '6' || label === '9') ctx.fillRect(-59, -44, 31, 3)
          ctx.rotate(Math.PI)
        }
        ctx.restore()
        if (t >= 0.8) detections.push({ cls, score: 0.98, box: { x1: x - 74, y1: y - 105, x2: x + 74, y2: y + 105 } })
      })
      track.requestFrame()
      requestAnimationFrame(deal)
    }
    deal()
    return stream
  }

  class Detector {
    postMessage({ type, id, bitmap }) {
      bitmap?.close()
      const data =
        type === 'load'
          ? { type: 'ready', config: { threshold: 0.5 }, inputW: 640, inputH: 384, portrait: null }
          : {
              type: 'result',
              id,
              detections,
              width: 384,
              height: 640,
              r: 1,
              timing: { runMs: 60, prepMs: 1, decodeMs: 1 },
              picture: { brightness: 140, sharpness: 1 },
            }
      setTimeout(() => this.onmessage({ data }), 60)
    }
  }
  window.Worker = new Proxy(window.Worker, {
    construct(Worker, args) {
      return String(args[0]).includes('detector.worker') ? new Detector() : new Worker(...args)
    },
  })
}
