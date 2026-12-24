import { SYNTHWAVE_CYCLE, roadDepth, roadDistance } from './palms'

const GRID_ROWS = 24
let car: HTMLImageElement | undefined
let loading: Promise<void> | undefined
const lights = new Map<string, HTMLCanvasElement>()
let reflection: HTMLCanvasElement | undefined

export function loadCruiser(): Promise<void> {
  if (loading) return loading
  const image = new Image()
  image.src = new URL('../assets/cruiser.png', import.meta.url).href
  loading = image.decode().then(() => { car = image }).catch(error => {
    loading = undefined
    throw error
  })
  return loading
}

function canvas(width: number, height: number) {
  const image = document.createElement('canvas')
  image.width = width
  image.height = height
  return image
}

function glow(color: string) {
  let image = lights.get(color)
  if (image) return image
  image = canvas(128, 64)
  const c = image.getContext('2d')!
  c.scale(2, 1)
  const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, color)
  gradient.addColorStop(0.35, color + '99')
  gradient.addColorStop(1, color + '00')
  c.fillStyle = gradient
  c.fillRect(0, 0, 64, 64)
  lights.set(color, image)
  return image
}

function splash(c: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number, alpha: number) {
  c.globalAlpha = alpha
  c.drawImage(glow(color), x - w / 2, y - h / 2, w, h)
}

function wetReflection() {
  if (reflection) return reflection
  reflection = canvas(360, 150)
  const c = reflection.getContext('2d')!
  let seed = 83217
  const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < 1150; i++) {
    const y = r() * 150, depth = y / 150
    const side = r() < 0.5 ? -1 : 1
    const x = 180 + side * (72 + depth * 14) + (r() + r() - 1) * (16 + depth * 35)
    c.globalAlpha = (1 - depth) * r() * 0.75
    c.fillStyle = r() < 0.19 ? '#ffc1ca' : r() < 0.4 ? '#ff346e' : '#d90063'
    c.fillRect(x, y, 2 + r() * (7 + depth * 18), 0.7 + r() * 1.2)
  }
  return reflection
}

function carPose(time: number) {
  const w = (2 * Math.PI) / SYNTHWAVE_CYCLE
  const x = 1143 + Math.sin(w * time) * 16 + Math.sin(2 * w * time + 0.5) * 6
  const depth = 0.53 + Math.sin(2 * w * time + 0.4) * 0.025
  const y = 651 + 306 * depth + Math.sin(8 * w * time) * 1.1
  const width = 310 * (1 + (depth - 0.53) * 0.55)
  return { x, y, width, height: width * 897 / 1752 }
}

function roadLight(c: CanvasRenderingContext2D, time: number, x: number, y: number, width: number) {
  const distance = roadDistance(time)
  let rowLight = 0
  for (let i = 0; i < GRID_ROWS; i++) {
    const p = (i / GRID_ROWS + distance) % 1
    const rowY = 651 + 306 * roadDepth(p)
    rowLight = Math.max(rowLight, Math.exp(-Math.abs(rowY - y) / 8))
  }
  c.globalCompositeOperation = 'lighter'
  splash(c, '#13bfff', x, y + 5, width * 1.35, 36, 0.30 + rowLight * 0.24)
  splash(c, '#fe165b', x, y + 22, width * 1.2, 65, 0.18 + rowLight * 0.10)
  c.globalCompositeOperation = 'source-over'
}

function tailLights(c: CanvasRenderingContext2D, time: number, x: number, top: number, width: number, height: number) {
  const w = (2 * Math.PI) / SYNTHWAVE_CYCLE
  c.globalCompositeOperation = 'lighter'
  for (const side of [-1, 1]) {
    const tx = x + side * width * 0.29, ty = top + height * 0.55
    splash(c, '#ff155e', tx, ty, width * 0.40, height * 0.19, 0.42 + 0.07 * Math.sin(5 * w * time))
    for (let j = 0; j < 4; j++) {
      const sx = x + side * width * (0.11 + j * 0.095)
      splash(c, '#ff457f', sx, ty + Math.sin(8 * w * time - j) * 0.35, width * 0.11, 9, 0.36)
    }
  }
  c.globalCompositeOperation = 'source-over'
}

/** Rear-view cruiser and wet-road lighting in the 1672 × 941 artwork space. */
export function drawCruiser(c: CanvasRenderingContext2D, time: number): void {
  if (!car) return
  const w = (2 * Math.PI) / SYNTHWAVE_CYCLE
  const { x, y, width, height } = carPose(time)
  c.save()
  c.globalAlpha = 1
  c.globalCompositeOperation = 'source-over'
  c.save()
  c.beginPath()
  c.rect(0, y, 1672, 941 - y)
  c.clip()
  c.globalAlpha = 0.8 + Math.sin(7 * w * time) * 0.08
  c.drawImage(wetReflection(), x - width * 0.64, y - 3, width * 1.28, 143)
  c.restore()
  roadLight(c, time, x, y, width)
  splash(c, '#02000b', x, y - 2, width * 1.23, 33, 0.9)
  splash(c, '#02000b', x, y - 1, width * 0.96, 13, 0.85)
  c.globalAlpha = 1
  const top = y - height
  c.drawImage(car, x - width / 2, top, width, height)
  tailLights(c, time, x, top, width, height)
  c.restore()
}
