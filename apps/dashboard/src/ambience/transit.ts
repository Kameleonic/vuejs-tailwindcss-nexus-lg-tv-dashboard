let sheet: HTMLImageElement | undefined
let pending: Promise<void> | undefined
let light: HTMLCanvasElement | undefined

export function loadTransit(): Promise<void> {
  if (sheet) return Promise.resolve()
  if (pending) return pending
  pending = (async () => {
    const image = new Image()
    image.src = new URL('../assets/transit.png', import.meta.url).href
    try {
      if (image.decode) await image.decode()
      else await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('Transit image unavailable'))
      })
      sheet = image
    } finally {
      pending = undefined
    }
  })()
  return pending
}

function beacon(c: CanvasRenderingContext2D, x: number, y: number, size: number, alpha: number) {
  if (!light) {
    light = document.createElement('canvas')
    light.width = light.height = 32
    const p = light.getContext('2d')!
    const gradient = p.createRadialGradient(16, 16, 0, 16, 16, 16)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.2, '#b9edff')
    gradient.addColorStop(0.5, '#65b9ff66')
    gradient.addColorStop(1, '#65b9ff00')
    p.fillStyle = gradient
    p.fillRect(0, 0, 32, 32)
  }
  c.globalAlpha = Math.max(0, Math.min(1, alpha))
  c.drawImage(light, x - size / 2, y - size / 2, size, size)
}

function wake(c: CanvasRenderingContext2D, x: number, y: number, time: number, fade: number) {
  c.lineCap = 'round'
  for (let i = 0; i < 12; i++) {
    const drift = Math.sin(time * 0.7 + i * 2) * 2
    c.globalAlpha = fade * 0.24 * (1 - i / 12)
    c.strokeStyle = '#c4e4f4'
    c.lineWidth = 1.7 - i * 0.09
    c.beginPath()
    c.moveTo(x - i * 8, y + i * 0.8 + drift)
    c.quadraticCurveTo(x - i * 8 - 10, y + i * 0.8 + drift + 1,
      x - i * 8 - 18, y + i * 0.8 + drift + 1)
    c.stroke()
  }
}

function reflection(c: CanvasRenderingContext2D, x: number, y: number, time: number, fade: number) {
  if (!sheet) return
  for (let i = 0; i < 16; i++) {
    const depth = i / 16
    const width = 244 * (1 - depth * 0.24)
    const sway = Math.sin(time * 0.85 + i * 1.8) * (2 + depth * 5)
    c.globalAlpha = fade * 0.43 * (1 - depth)
    c.drawImage(sheet, 45, 800 - i * 23, 1830, 17,
      x - width / 2 + sway, y + i * 2.4, width, 1.8)
  }
}

export function drawFerry(c: CanvasRenderingContext2D, time: number): void {
  if (!sheet) return
  const x = ((830 + 260 + time * 5) % 1710) - 260
  const y = 710 + Math.sin(time * 0.13) * 3
  const fade = Math.max(0, Math.min(1, (x + 240) / 120, (1450 - x) / 180))
  c.save()
  c.globalCompositeOperation = 'source-over'
  c.globalAlpha = fade
  wake(c, x - 117, y + 2, time, fade)
  reflection(c, x, y + 3, time, fade)
  c.globalAlpha = fade
  c.translate(x, y)
  c.rotate(Math.sin(time * 0.38) * 0.006)
  c.drawImage(sheet, 45, 365, 1830, 454, -122, -61, 245, 61)
  beacon(c, 114 * 0.9, -27, 6, fade * (0.45 + 0.3 * Math.sin(time * 1.8)))
  c.restore()
}

function exhaust(c: CanvasRenderingContext2D, time: number) {
  c.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 7; i++) {
    beacon(c, -124 - i * 7, 5 + Math.sin(time + i) * 0.6, 12 - i,
      0.35 * (1 - i / 7))
  }
  c.globalCompositeOperation = 'source-over'
}

function flyingCraft(c: CanvasRenderingContext2D, time: number, x: number, y: number, scale: number, west: boolean) {
  c.save()
  c.globalCompositeOperation = 'source-over'
  c.translate(x, y)
  c.scale(west ? -scale : scale, scale)
  c.rotate(Math.sin(time * 0.16) * 0.025)
  exhaust(c, time)
  c.globalAlpha = west ? 0.7 : 1
  if (sheet) c.drawImage(sheet, 40, 0, 1840, 325, -122, -23, 245, 46)
  beacon(c, 105, 2, 7, 0.45 + 0.3 * Math.sin(time * 2.1))
  c.restore()
}

export function drawAirship(c: CanvasRenderingContext2D, time: number): void {
  if (!sheet) return
  const span = 2172 + 500
  const east = ((1340 + 250 + time * 14) % span) - 250
  const west = ((1840 + 250 - time * 8) % span + span) % span - 250
  flyingCraft(c, time, east, 217 + Math.sin(time * 0.19) * 7, 1, false)
  flyingCraft(c, time + 7, west, 123 + Math.sin(time * 0.11 + 2) * 5, 0.42, true)
}
