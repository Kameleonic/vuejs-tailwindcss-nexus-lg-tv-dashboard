import { drawSynthscape, getSynthwaveLayers, loadSynthwave, synthSkyUrl } from './synthscape'
export { loadSynthwave, synthSkyUrl }
import { SYNTHWAVE_CYCLE } from './palms'
import { drawCruiser } from './cruiser'
import { drawAirship, drawFerry } from './transit'
import { drawFjord, drawSatellite } from './polar'
import { drivePose } from './motion'

// Animated ambient layers, one scene per wallpaper. Each scene draws on a transparent canvas
// laid over its wallpaper image, in the image's own pixel space, so effects stay lined up with
// the artwork whatever crop a screen shows. Scenes are cheap on purpose (TV hardware): glows are
// pre-rendered sprites, there is no per-frame gradient work, and particle counts stay small.

export const sceneIds = ['neon-horizon', 'tokyo-midnight', 'arctic-pulse', 'solar-flare', 'synthwave', 'obsidian'] as const
export type SceneId = typeof sceneIds[number]

export interface Frame {
  /** Image width in image pixels. */
  width: number
  /** Image height in image pixels. */
  height: number
  /** Seconds since the scene started. */
  time: number
  /** Seconds since the previous frame, capped so a paused tab does not jump. */
  delta: number
}

type Context = CanvasRenderingContext2D
type Random = () => number

export interface Scene {
  /** Size of the wallpaper the scene is drawn for. */
  image: { width: number; height: number }
  /** Short description for the Studio. */
  label: string
  create(random: Random, width: number, height: number): unknown
  draw(context: Context, frame: Frame, state: never): void
}

/** Small deterministic generator, so a scene looks the same each time it opens. */
export function seededRandom(seed: number): Random {
  let value = seed >>> 0
  return () => {
    value = (value + 0x6d2b79f5) >>> 0
    let mixed = value
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

const between = (random: Random, low: number, high: number) => low + random() * (high - low)
const pick = <T>(random: Random, items: readonly T[]) => items[Math.floor(random() * items.length)]
const wrap = (value: number, low: number, high: number) => {
  const span = high - low
  return ((((value - low) % span) + span) % span) + low
}

// ---------- sprites ----------

const spriteCache = new Map<string, HTMLCanvasElement>()

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/** Round glow: bright core fading to transparent. Drawn with drawImage at any size. */
function glow(color: string): HTMLCanvasElement {
  const key = `glow:${color}`
  let sprite = spriteCache.get(key)
  if (sprite) return sprite
  sprite = makeCanvas(64, 64)
  const context = sprite.getContext('2d')!
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, '#ffffff')
  gradient.addColorStop(0.18, color)
  gradient.addColorStop(0.45, `${color}55`)
  gradient.addColorStop(1, `${color}00`)
  context.fillStyle = gradient
  context.fillRect(0, 0, 64, 64)
  spriteCache.set(key, sprite)
  return sprite
}

/** Vertical aurora strand: faint top, bright foot, quick fade below. */
function strand(color: string, core: string): HTMLCanvasElement {
  const key = `strand:${color}:${core}`
  let sprite = spriteCache.get(key)
  if (sprite) return sprite
  sprite = makeCanvas(32, 128)
  const context = sprite.getContext('2d')!
  const gradient = context.createLinearGradient(0, 0, 0, 128)
  gradient.addColorStop(0, `${color}00`)
  gradient.addColorStop(0.45, `${color}22`)
  gradient.addColorStop(0.84, `${color}aa`)
  gradient.addColorStop(0.92, `${core}cc`)
  gradient.addColorStop(1, `${color}00`)
  context.fillStyle = gradient
  context.fillRect(0, 0, 32, 128)
  context.globalCompositeOperation = 'destination-in'
  const feather = context.createLinearGradient(0, 0, 32, 0)
  feather.addColorStop(0, '#0000')
  feather.addColorStop(0.5, '#000f')
  feather.addColorStop(1, '#0000')
  context.fillStyle = feather
  context.fillRect(0, 0, 32, 128)
  spriteCache.set(key, sprite)
  return sprite
}

/** Horizontal soft band, used for haze, fog and water glints. */
function band(color: string): HTMLCanvasElement {
  const key = `band:${color}`
  let sprite = spriteCache.get(key)
  if (sprite) return sprite
  sprite = makeCanvas(128, 16)
  const context = sprite.getContext('2d')!
  const across = context.createLinearGradient(0, 0, 128, 0)
  across.addColorStop(0, `${color}00`)
  across.addColorStop(0.5, color)
  across.addColorStop(1, `${color}00`)
  context.fillStyle = across
  context.fillRect(0, 0, 128, 16)
  context.globalCompositeOperation = 'destination-in'
  const down = context.createLinearGradient(0, 0, 0, 16)
  down.addColorStop(0, '#0000')
  down.addColorStop(0.5, '#000f')
  down.addColorStop(1, '#0000')
  context.fillStyle = down
  context.fillRect(0, 0, 128, 16)
  spriteCache.set(key, sprite)
  return sprite
}

function drawSprite(context: Context, sprite: HTMLCanvasElement, x: number, y: number, width: number, height = width, alpha = 1) {
  if (alpha <= 0.005) return
  context.globalAlpha = Math.min(1, alpha)
  context.drawImage(sprite, x - width / 2, y - height / 2, width, height)
}

// ---------- shared layers ----------

interface Star { x: number; y: number; size: number; phase: number; speed: number; color: string; base: number }

function makeStars(random: Random, count: number, width: number, top: number, bottom: number, colors: readonly string[]): Star[] {
  return Array.from({ length: count }, () => ({
    x: random() * width,
    y: between(random, top, bottom),
    size: between(random, 5, 15),
    phase: random() * Math.PI * 2,
    speed: between(random, 0.6, 2.2),
    color: pick(random, colors),
    base: between(random, 0.35, 0.9),
  }))
}

function drawStars(context: Context, stars: Star[], time: number) {
  for (const star of stars) {
    const twinkle = 0.5 + 0.5 * Math.sin(time * star.speed + star.phase)
    const depth = star.size / 15
    const x = star.x + Math.sin(time * 0.085 + star.phase * 0.15) * depth * 12
    const y = star.y + Math.cos(time * 0.06 + star.phase * 0.15) * depth * 4
    drawSprite(context, glow(star.color), x, y, star.size * (0.7 + twinkle * 0.6), undefined, star.base * (0.25 + twinkle * 0.75))
  }
}

interface Meteor { start: number; x: number; y: number; angle: number; length: number }

function makeMeteor(random: Random, time: number, width: number, height: number, every: number): Meteor {
  return {
    start: time + between(random, every * 0.5, every * 1.5),
    x: between(random, width * 0.25, width * 0.95),
    y: between(random, height * 0.03, height * 0.3),
    angle: between(random, 2.55, 2.85),
    length: between(random, width * 0.1, width * 0.18),
  }
}

/** Occasional shooting star. Returns a replacement when the current one has finished. */
function drawMeteor(context: Context, meteor: Meteor, time: number, color: string, random: Random, frame: Frame, every: number): Meteor {
  const age = time - meteor.start
  const life = 1.1
  if (age < 0) return meteor
  if (age > life) return makeMeteor(random, time, frame.width, frame.height, every)
  const progress = age / life
  const headX = meteor.x + Math.cos(meteor.angle) * meteor.length * progress * 1.4
  const headY = meteor.y + Math.sin(meteor.angle) * meteor.length * progress * 1.4
  const fade = Math.sin(Math.PI * progress)
  context.save()
  context.translate(headX, headY)
  context.rotate(meteor.angle)
  drawSprite(context, band(color), -meteor.length * 0.28, 0, meteor.length * 0.6, 8, fade)
  context.restore()
  drawSprite(context, glow(color), headX, headY, 22, undefined, fade)
  return meteor
}

interface Glint { x: number; y: number; length: number; phase: number; speed: number; drift: number; color: string; column: number; origin: number; top: number; bottom: number }

function makeGlints(random: Random, count: number, top: number, bottom: number, colors: readonly string[], anchors: readonly number[]): Glint[] {
  return Array.from({ length: count }, (_, index) => {
    const column = index % anchors.length
    const depth = (Math.floor(index / anchors.length) + random()) / Math.ceil(count / anchors.length)
    return {
      x: anchors[column] + between(random, -12, 12) * (0.4 + depth),
      y: top + (bottom - top) * depth * depth,
      length: between(random, 30, 120) * (0.5 + depth),
      phase: random() * Math.PI * 2,
      speed: between(random, 0.5, 1.6),
      drift: between(random, 3, 8),
      color: colors[column % colors.length],
      column,
      origin: anchors[column],
      top,
      bottom,
    }
  })
}

/** Light glinting on water: short horizontal streaks that pulse and sway. */
function drawGlints(context: Context, glints: Glint[], time: number, strength = 0.55) {
  for (let index = 0; index < glints.length; index++) {
    const glint = glints[index]
    if (index === glint.column) {
      drawSprite(context, glow(glint.color), glint.origin, (glint.top + glint.bottom) / 2,
        24, glint.bottom - glint.top, strength * (0.08 + 0.025 * Math.sin(time * 0.6 + glint.column)))
    }
    const pulse = 0.5 + 0.5 * Math.sin(time * glint.speed + glint.phase)
    const x = glint.x + Math.sin(time * 0.4 + glint.phase) * glint.drift
    drawSprite(context, band(glint.color), x, glint.y, glint.length * (0.8 + pulse * 0.4), 6, strength * pulse * pulse)
  }
}

// ---------- scenes ----------

// The visible arcs start above the clouds, relative to (1200, 0) in home.png.
// The far side disappears at the limb before the path restarts in cloud.
const neonBelts: readonly (readonly Curve[])[] = [
  [
    [[140, 376], [270, 329], [438, 271], [550, 232]],
    [[550, 232], [662, 193], [840, 137], [840, 123]],
    [[840, 123], [840, 109], [680, 157], [540, 198]],
  ],
  [
    [[140, 388], [270, 344], [438, 283], [550, 250]],
    [[550, 250], [662, 215], [891, 130], [891, 112]],
    [[891, 112], [891, 94], [700, 147], [540, 201]],
  ],
]

function drawNeonBelts(context: Context, time: number, lanes: BeltGlint[][]) {
  context.save()
  for (let lane = 0; lane < neonBelts.length; lane++) {
    const color = lane ? '#ff69db' : '#5ceaff'
    for (const glint of lanes[lane]) {
      const phase = (glint.phase + time / (lane ? 102 : 81)) % 1
      const segment = Math.min(2, Math.floor(phase * 3))
      const { x, y, angle, speed } = beltPoint(neonBelts[lane][segment], phase * 3 - segment)
      const length = glint.size * Math.min(1, speed / 340)
      const edge = Math.min(1, phase * 15, (1 - phase) * 12)
      const rear = segment === 2 ? Math.min(1, (x - 540) / 35) : 1
      const sweep = 0.2 + 0.8 * Math.pow(0.5 + 0.5 * Math.sin(phase * 32 - time * 0.09), 3)
      const alpha = Math.max(0, edge * rear * sweep * glint.brightness)
      context.save()
      context.translate(1200 + x - Math.sin(angle) * glint.offset, y + Math.cos(angle) * glint.offset)
      context.rotate(angle)
      // A trailing shadow keeps motion visible over the white-hot front edge.
      context.globalCompositeOperation = 'source-over'
      drawSprite(context, band('#200b42'), -length * 0.48, 0, length, 6, alpha * 0.58)
      context.globalCompositeOperation = 'lighter'
      drawSprite(context, band(color), 0, 0, length * 1.7, 10, alpha * 0.76)
      drawSprite(context, band('#e7f6ff'), 0, 0, length, 4, alpha)
      drawSprite(context, glow(color), 0, 0, 16 + length * 0.45, 13, alpha * 0.84)
      context.restore()
    }
  }
  context.restore()
}

const neonHorizon: Scene = {
  image: { width: 2172, height: 724 },
  label: 'Twin shuttles crossing the orbital rings above a rippling neon lake',
  create(random, width, height) {
    return {
      random,
      stars: makeStars(random, 48, width, 0, height * 0.5, ['#bff4ff', '#ffd6ee', '#7fe9ff', '#ffffff'])
        .filter(({ x, y }) => Math.hypot(x - 1492, y - 370) > 300),
      glints: makeGlints(random, 40, height * 0.79, height, ['#f645ca', '#48edff', '#ff8be0', '#48edff', '#f645ca', '#48edff', '#f645ca', '#48edff'], [900, 1020, 1140, 1356, 1490, 1620, 1820, 1920]),
      lanes: Array.from({ length: 2 }, () => Array.from({ length: 28 }, (_, index) => ({
        phase: (index + random() * 0.7) / 28, offset: between(random, -2, 2),
        size: between(random, 20, 50), brightness: between(random, 0.4, 0.8),
      }))),
      meteor: makeMeteor(random, 2, width, height, 28),
    }
  },
  draw(context, frame, state: { random: Random; stars: Star[]; glints: Glint[]; lanes: BeltGlint[][]; meteor: Meteor }) {
    context.globalCompositeOperation = 'lighter'
    drawStars(context, state.stars, frame.time)
    drawGlints(context, state.glints, frame.time, 0.6)
    const pulse = 0.5 + 0.5 * Math.sin(frame.time * 0.37)
    drawNeonBelts(context, frame.time, state.lanes)
    drawSprite(context, glow('#56ecff'), 1881, 258, 26, 34, 0.18 + pulse * 0.33)
    drawSprite(context, glow('#ff71da'), 1710, 162, 104, 84, 0.09 + pulse * 0.13)
    state.meteor = drawMeteor(context, state.meteor, frame.time, '#d9fbff', state.random, frame, 28)
    drawAirship(context, frame.time)
  },
}

interface Petal { x: number; y: number; size: number; rotation: number; spin: number; vx: number; vy: number; sway: number; phase: number; tint: string; depth: number }

function petalSprite(color: string, depth: number): HTMLCanvasElement {
  const blur = depth < 1 / 3 ? 1 : depth < 2 / 3 ? 0 : 2
  const key = `petal:${color}:${blur}`
  let sprite = spriteCache.get(key)
  if (sprite) return sprite
  sprite = makeCanvas(48, 48)
  const context = sprite.getContext('2d')!
  if (blur) context.filter = `blur(${blur}px)`
  const gradient = context.createLinearGradient(8, 38, 38, 8)
  gradient.addColorStop(0, '#b94179')
  gradient.addColorStop(0.55, color)
  gradient.addColorStop(1, '#ffe3f0')
  context.fillStyle = gradient
  context.beginPath()
  context.moveTo(8, 39)
  context.bezierCurveTo(4, 20, 21, 7, 40, 6)
  context.bezierCurveTo(42, 25, 29, 43, 8, 39)
  context.fill()
  spriteCache.set(key, sprite)
  return sprite
}

function drawPetals(context: Context, petals: Petal[], frame: Frame) {
  for (const petal of petals) {
    const t = frame.time
    const gust = Math.sin(t * 0.27) * 0.7 + Math.sin(t * 0.11) * 0.3
    const x = wrap(petal.x + petal.vx * t + Math.sin(t * 0.7 + petal.phase) * petal.sway + gust * 60, -40, frame.width + 40)
    const y = wrap(petal.y + petal.vy * t + Math.cos(t * 0.55 + petal.phase) * 9, -40, frame.height + 40)
    const flip = 0.16 + 0.84 * Math.abs(Math.cos(t * 1.1 + petal.phase))
    context.save()
    context.translate(x, y)
    context.rotate(petal.rotation + t * petal.spin + gust * 0.3)
    drawSprite(context, petalSprite(petal.tint, petal.depth), 0, 0, petal.size * 2, petal.size * 2 * flip, 0.3 + petal.depth * 0.5)
    context.restore()
  }
}

function drawBridgeTraffic(context: Context, time: number) {
  for (let i = 0; i < 9; i++) {
    const p = (i / 9 + time * (i % 2 ? 0.016 : 0.021)) % 1
    const x = i % 2 ? 650 - p * 440 : 210 + p * 440
    const y = 632 - (x - 210) * 0.022 + (i % 2 ? 2 : -2)
    const fade = Math.sin(Math.PI * p)
    drawSprite(context, band(i % 2 ? '#ff6d83' : '#ffe4a9'), x, y, 19, 4, fade * 0.75)
    drawSprite(context, glow(i % 2 ? '#ff6d83' : '#ffe4a9'), x, y, 9, 6, fade * 0.5)
  }
}

const tokyoMidnight: Scene = {
  image: { width: 1672, height: 941 },
  label: 'A lantern-lit ferry crossing the bay beneath drifting cherry blossom',
  create(random, width, height) {
    const petals: Petal[] = Array.from({ length: 42 }, (_, index) => {
      const layer = Math.floor(index / 14)
      const depth = (layer + random()) / 3
      return {
        x: between(random, width * 0.2, width * 1.05),
        y: random() * height,
        size: 4 + depth * 15,
        rotation: random() * Math.PI * 2,
        spin: between(random, -1.6, 1.6),
        vx: -12 - depth * 28,
        vy: 18 + depth * 38,
        sway: 10 + depth * 26,
        phase: random() * Math.PI * 2,
        tint: pick(random, ['#ffc2e2', '#ff9fd0', '#ffd9ec', '#f48bc4']),
        depth,
      }
    })
    return {
      petals,
      lights: makeStars(random, 34, width, height * 0.42, height * 0.62, ['#ff69b7', '#b983f7', '#ffd36b', '#7fd8ff'])
        .map((light) => ({ ...light, size: light.size + 8 })),
      glints: makeGlints(random, 48, height * 0.69, height * 0.9, ['#ff69b7', '#b983f7', '#ff69b7', '#b983f7', '#ff69b7', '#ffb347', '#b983f7', '#ff69b7'], [486, 621, 756, 810, 990, 1167, 1280, 1434]),
    }
  },
  draw(context, frame, state: { petals: Petal[]; lights: Star[]; glints: Glint[] }) {
    context.globalCompositeOperation = 'lighter'
    drawBridgeTraffic(context, frame.time)
    drawStars(context, state.lights, frame.time * 0.6)
    const pulse = 0.5 + 0.5 * Math.sin(frame.time * 0.8)
    drawSprite(context, glow('#ff744e'), 1167, 210, 32, 48, 0.2 + pulse * 0.16)
    drawGlints(context, state.glints, frame.time, 0.55)
    drawFerry(context, frame.time)
    context.globalCompositeOperation = 'source-over'
    drawPetals(context, state.petals, frame)
  },
}

interface Flake { x: number; y: number; size: number; speed: number; phase: number; depth: number }

type Point = readonly [number, number]
const greenCurtain: readonly Point[] = [[150, 35], [555, 110], [880, 250], [860, 283], [1140, 369], [1210, 370]]
const pinkCurtain: readonly Point[] = [[850, 0], [1020, 158], [1040, 228], [1210, 300]]

function drawCurtain(context: Context, frame: Frame, points: readonly Point[], color: string, core: string, reach: number, strength: number) {
  const sprite = strand(color, core)
  const { width, height, time } = frame
  for (let i = 0; i < 76; i++) {
    const u = (i + 0.5) / 76
    const segment = u * (points.length - 1)
    const index = Math.floor(segment)
    const f = segment - index
    const a = points[index], b = points[index + 1]
    const x = (a[0] + (b[0] - a[0]) * f) * width / 1774
    const foot = (a[1] + (b[1] - a[1]) * f) * height / 887
      + Math.sin(u * 13 - time * 0.29) * height * 0.015
    const length = height * reach * (0.76 + 0.24 * Math.sin(u * 19 - time * 0.32))
    // Steep folds stack many rays in a narrow space. Thin and dim them there.
    const spacing = Math.abs(b[0] - a[0]) * (points.length - 1) / 76
    const span = 6 + 1.8 * spacing
    const wave = Math.sin(u * 16 - time * 0.72 + reach * 32)
    const burst = Math.pow(0.5 + 0.5 * Math.sin(u * 38 - time * 1.15), 8)
    context.globalAlpha = strength * Math.sin(Math.PI * u) * Math.min(1, spacing / 6)
      * (0.68 + 0.32 * wave) * (0.48 + 0.32 * Math.sin(i * 2.4 + time * 0.8) + 0.65 * burst)
    context.drawImage(sprite, x - span / 2 + wave * 12, foot - length, span, length + height * 0.012)
  }
}

const arcticPulse: Scene = {
  image: { width: 1774, height: 887 },
  label: 'Migrating birds and drifting ice beneath shimmering aurora curtains',
  create(random, width, height) {
    const flakes: Flake[] = Array.from({ length: 65 }, () => {
      const depth = random()
      return { x: random() * width, y: random() * height, depth, size: 3 + depth * 9,
        speed: 8 + depth * 27, phase: random() * 6.28 }
    })
    return { flakes, stars: makeStars(random, 28, width, 0, height * 0.28, ['#e8f5ff', '#b6f3ff']) }
  },
  draw(context, frame, state: { flakes: Flake[]; stars: Star[] }) {
    const { width, height, time } = frame
    context.globalCompositeOperation = 'lighter'
    drawStars(context, state.stars, time * 0.6)
    drawCurtain(context, frame, greenCurtain, '#36ffb0', '#c8fff0', 0.27, 0.4)
    drawCurtain(context, frame, greenCurtain, '#55e5ff', '#baffef', 0.18, 0.16)
    drawCurtain(context, frame, pinkCurtain, '#ff4fd8', '#ffc4f2', 0.18, 0.3)
    for (const [x, u] of [[465, 0.15], [600, 0.23], [930, 0.65], [1080, 0.76]]) {
      const limit = x >= 930 ? 3 : 5
      const wave = Math.sin(u * 16 - time * 0.72 + 0.27 * 32)
      const burst = Math.pow(0.5 + 0.5 * Math.sin(u * 38 - time * 1.15), 8)
      for (let i = 0; i < limit; i++) {
        drawSprite(context, band(x === 465 ? '#ff4fd8' : '#36ffb0'), x * width / 1774 + Math.sin(time * 0.2 + i) * 12,
          (585 + i * 15) * height / 887, width * 0.12, height * 0.018,
          (0.08 + 0.035 * wave + 0.09 * burst) * (0.75 + 0.25 * Math.sin(time * 0.4 + i)))
      }
    }
    context.globalCompositeOperation = 'source-over'
    drawFjord(context, time)
    for (const flake of state.flakes) {
      const y = wrap(flake.y + time * flake.speed, -15, height + 15)
      const x = wrap(flake.x + Math.sin(time * 0.35 + flake.phase) * (15 + flake.depth * 25), -15, width + 15)
      drawSprite(context, glow('#eef8ff'), x, y, flake.size, undefined, 0.22 + flake.depth * 0.42)
    }
  },
}

interface Sand { x: number; y: number; phase: number; speed: number; size: number }

function dustCloud(variant: number): HTMLCanvasElement {
  const key = `dust-cloud:${variant}`
  let sprite = spriteCache.get(key)
  if (sprite) return sprite
  sprite = makeCanvas(128, 128)
  const context = sprite.getContext('2d')!
  const random = seededRandom(variant + 340)
  for (let i = 0; i < 22; i++) {
    const angle = random() * Math.PI * 2
    const distance = random() * 34
    const x = 64 + Math.cos(angle) * distance
    const y = 64 + Math.sin(angle) * distance * 0.72
    const radius = 12 + random() * 18
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius)
    gradient.addColorStop(0, 'rgba(255, 187, 92, 0.28)')
    gradient.addColorStop(0.5, 'rgba(217, 124, 49, 0.16)')
    gradient.addColorStop(1, 'rgba(181, 93, 32, 0)')
    context.fillStyle = gradient
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
  spriteCache.set(key, sprite)
  return sprite
}

function drawRoverDust(context: Context, frame: Frame, puffs: { phase: number; spread: number; curl: number }[]) {
  const { width, height, time } = frame
  for (const puff of puffs) {
    const p = (puff.phase + time / puff.spread) % 1
    const x = (755 - 525 * p) * width / 1774
    const y = (575 - 203 * p - Math.sin(p * Math.PI * 3) * puff.curl * p) * height / 887
    const alpha = Math.sin(Math.PI * p) ** 0.55
    context.save()
    context.translate(x, y)
    context.rotate(Math.sin(p * 5 + puff.phase * 12) * p * 0.35)
    drawSprite(context, dustCloud(Math.floor(puff.phase * 3)), 0, 0, 105 + p * 245, 67 + p * 178, alpha * 0.91)
    context.restore()
  }
}

const solarFlare: Scene = {
  image: { width: 1774, height: 887 },
  label: 'A rover crossing the canyon with spinning wheels and a trail of gold dust',
  create(random, width, height) {
    const sand: Sand[] = Array.from({ length: 72 }, () => ({
      x: random() * width, y: between(random, height * 0.48, height), phase: random() * 6.28,
      speed: between(random, 32, 90), size: between(random, 5, 18),
    }))
    return { sand, puffs: Array.from({ length: 18 }, (_, i) => ({ phase: i / 18, spread: between(random, 4.5, 8), curl: between(random, 14, 42) })),
      embers: makeStars(random, 16, width, height * 0.42, height * 0.8, ['#ffb36b', '#ffd38c']) }
  },
  draw(context, frame, state: { sand: Sand[]; puffs: { phase: number; spread: number; curl: number }[]; embers: Star[] }) {
    const { width, height, time } = frame
    const gust = 0.6 + 0.4 * Math.sin(time * 0.48 + Math.sin(time * 0.17))
    const pose = drivePose(time)
    context.globalCompositeOperation = 'lighter'
    context.save()
    context.translate(pose.x, pose.y)
    const glint = Math.pow(Math.max(0, Math.sin(time * 0.43 + Math.sin(time * 0.17))), 18)
    drawSprite(context, glow('#ffe4b0'), width * 1004 / 1774, height * 466 / 887,
      22 + glint * 34, 12 + glint * 12, 0.25 + glint * 0.5)
    drawSprite(context, band('#ffe4b0'), width * 1004 / 1774, height * 466 / 887,
      45 + glint * 100, 5, glint * 0.4)
    context.restore()
    drawSprite(context, glow('#ffb36b'), width * 990 / 1774, height * 203 / 887, height * 0.24,
      undefined, 0.13 + 0.07 * Math.sin(time * 0.4))
    for (let i = 0; i < 4; i++) {
      const x = wrap(i * width / 4 - time * (12 + i * 3), -width * 0.3, width * 1.3)
      drawSprite(context, band('#ffcf9a'), x, height * (0.45 + i * 0.013), width * 0.45, height * 0.018, 0.07 * gust)
    }
    for (const ember of state.embers) {
      const y = wrap(ember.y - time * ember.speed * 6, height * 0.4, height * 0.85)
      const fade = Math.min(1, (y - height * 0.4) / 34, (height * 0.85 - y) / 34)
      drawSprite(context, glow(ember.color), ember.x + Math.sin(time + ember.phase) * 12, y, 9,
        undefined, fade * 0.24 * (0.5 + 0.5 * Math.sin(time * 2 + ember.phase)))
    }
    context.globalCompositeOperation = 'source-over'
    context.save()
    context.translate(pose.x, pose.y)
    drawRoverDust(context, frame, state.puffs)
    for (const [x, y] of [[732, 574], [806, 594], [918, 625], [1110, 627]]) {
      const phase = (pose.distance + x) / 28
      drawSprite(context, dustCloud(1), x - 28, y - 7, 178, 79 + Math.sin(phase) * 17, 0.82)
    }
    context.restore()
    for (const grain of state.sand) {
      const x = wrap(grain.x - time * grain.speed + Math.sin(time * 0.5 + grain.phase) * 15, -30, width + 30)
      drawSprite(context, band('#ffd7a3'), x, grain.y + Math.sin(time * 0.7 + grain.phase) * 5,
        grain.size * (1 + gust * 2), 3, 0.18 * gust)
    }
  },
}

const synthwave: Scene = {
  image: { width: 1672, height: 941 },
  label: 'A retro coupe chasing the striped sunset along a rolling neon grid',
  create(random, width, height) {
    const w = (2 * Math.PI) / SYNTHWAVE_CYCLE
    const stars = makeStars(random, 48, width, 0, height * 0.46, ['#ffffff', '#ffb6f0', '#c9b6ff'])
      .filter(star => star.x < 880 || star.y < 160)
      .map(star => ({ ...star, speed: Math.max(2, Math.round(star.speed * 3)) * w }))
    return {
      random,
      stars,
      meteor: {
        start: 8.5,
        x: between(random, width * 0.42, width * 0.88),
        y: between(random, height * 0.05, height * 0.24),
        angle: between(random, 2.55, 2.85),
        length: between(random, width * 0.1, width * 0.16),
      },
    }
  },
  draw(context, frame, state: { stars: Star[]; random: Random; meteor: Meteor }) {
    const { time } = frame
    const cycleTime = ((time % SYNTHWAVE_CYCLE) + SYNTHWAVE_CYCLE) % SYNTHWAVE_CYCLE
    const w = (2 * Math.PI) / SYNTHWAVE_CYCLE
    context.globalCompositeOperation = 'lighter'
    for (const star of state.stars) {
      const twinkle = 0.5 + 0.5 * Math.sin(cycleTime * star.speed + star.phase)
      const depth = star.size / 15
      const x = star.x + Math.sin(w * cycleTime + star.phase * 0.15) * depth * 10
      const y = star.y + Math.cos(w * cycleTime + star.phase * 0.15) * depth * 4
      drawSprite(context, glow(star.color), x, y, star.size * (0.7 + twinkle * 0.6), undefined, star.base * (0.25 + twinkle * 0.75))
    }
    const meteorAge = cycleTime - state.meteor.start
    if (meteorAge >= 0 && meteorAge <= 1.1) {
      const progress = meteorAge / 1.1
      const headX = state.meteor.x + Math.cos(state.meteor.angle) * state.meteor.length * progress * 1.4
      const headY = state.meteor.y + Math.sin(state.meteor.angle) * state.meteor.length * progress * 1.4
      const fade = Math.sin(Math.PI * progress)
      context.save()
      context.translate(headX, headY)
      context.rotate(state.meteor.angle)
      drawSprite(context, band('#ffb6f0'), -state.meteor.length * 0.28, 0, state.meteor.length * 0.6, 8, fade)
      context.restore()
      drawSprite(context, glow('#ffb6f0'), headX, headY, 22, undefined, fade)
    }
    const layers = getSynthwaveLayers()
    drawSynthscape(context, time, layers)
    const pulse = 0.5 + 0.5 * Math.sin(2 * w * cycleTime)
    context.globalCompositeOperation = 'lighter'
    drawSprite(context, band('#ff4fd8'), 1143, 651, 1040, 54, 0.31 + pulse * 0.17)
    drawSprite(context, glow('#ffb673'), 1143, 651, 220, 90, 0.3 + pulse * 0.21)
    layers?.drawPalms(context, time)
    drawCruiser(context, time)
  },
}

type Curve = readonly [Point, Point, Point, Point]
// Ring coordinates relative to (750, 0) in obsidian.png. Two near-side
// quarters and a far-side return, with vertical tangents at both turns.
const belts: readonly (readonly Curve[])[] = [
  [
    [[146, 377], [146, 395], [320, 350], [450, 309]],
    [[450, 309], [580, 268], [805, 180], [805, 151]],
    [[805, 151], [805, 113], [146, 326], [146, 377]],
  ],
  [
    [[43, 413], [43, 435], [260, 368], [450, 311]],
    [[450, 311], [640, 254], [902, 147], [902, 125]],
    [[902, 125], [902, 67], [43, 355], [43, 413]],
  ],
]

function beltPoint(curve: Curve, t: number) {
  const u = 1 - t
  const coordinate = (axis: number) => u * u * u * curve[0][axis] + 3 * u * u * t * curve[1][axis]
    + 3 * u * t * t * curve[2][axis] + t * t * t * curve[3][axis]
  const tangent = (axis: number) => 3 * u * u * (curve[1][axis] - curve[0][axis])
    + 6 * u * t * (curve[2][axis] - curve[1][axis]) + 3 * t * t * (curve[3][axis] - curve[2][axis])
  const dx = tangent(0), dy = tangent(1)
  return { x: coordinate(0), y: coordinate(1), angle: Math.atan2(dy, dx), speed: Math.hypot(dx, dy) }
}

interface BeltGlint { phase: number; offset: number; size: number; brightness: number }

function drawBelts(context: Context, time: number, lanes: BeltGlint[][]) {
  context.save()
  // Clip the whole streak at the mountain, including its soft trailing edge.
  context.beginPath()
  context.moveTo(750, 0)
  context.lineTo(1672, 0)
  context.lineTo(1672, 460)
  context.lineTo(1340, 460)
  context.lineTo(1299, 256)
  context.lineTo(1283, 220)
  context.lineTo(1272, 250)
  context.lineTo(1266, 247)
  context.lineTo(1250, 295)
  context.lineTo(1190, 460)
  context.lineTo(750, 460)
  context.clip()
  for (let lane = 0; lane < belts.length; lane++) {
    const period = lane ? 115 : 78
    for (const glint of lanes[lane]) {
      const phase = (glint.phase + time / period) % 1
      const rear = phase >= 0.5
      const segment = rear ? 2 : Math.floor(phase * 4)
      const point = beltPoint(belts[lane][segment], rear ? phase * 2 - 1 : phase * 4 - segment)
      const { x, y, angle } = point
      const visibility = rear ? Math.min(1, Math.max(0, (255 - x) / 30, (x - 710) / 30)) : 1
      if (!visibility) continue
      // Foreshorten the moving texture where the orbit turns away from us.
      const length = glint.size * Math.min(1, point.speed / (rear ? 700 : 350))
      const sweep = 0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.sin(phase * Math.PI * 12 - time * 0.08), 3)
      context.save()
      context.translate(750 + x - Math.sin(angle) * glint.offset, y + Math.cos(angle) * glint.offset)
      context.rotate(angle)
      context.globalCompositeOperation = 'source-over'
      drawSprite(context, band('#0c182a'), -length * 0.32, 1, length * 1.65, 8, visibility * 0.52)
      context.globalCompositeOperation = 'lighter'
      drawSprite(context, band('#d6e4f4'), 0, 0, length, 5, visibility * sweep * glint.brightness)
      drawSprite(context, glow('#c6e4ff'), 0, 0, 7 + 10 * sweep, 9, visibility * sweep * glint.brightness)
      if (glint.brightness > 0.8) {
        drawSprite(context, glow('#abcfff'), 0, 0, length * 1.3, 24, visibility * (0.28 + 0.42 * sweep))
      }
      context.restore()
    }
  }
  context.restore()
}

const obsidian: Scene = {
  image: { width: 1672, height: 941 },
  label: 'A tumbling satellite above silver rings, lake mist and distant comets',
  create(random, width, height) {
    return {
      random,
      stars: makeStars(random, 40, width, 0, height * 0.6, ['#ffffff', '#d6e4f4', '#b9c8da'])
        .filter(({ x, y }) => Math.hypot(x - 1250, y - 310) > 265 && Math.hypot(x - 931, y - 164) > 48),
      lanes: Array.from({ length: 2 }, () => Array.from({ length: 36 }, (_, index) => ({
        phase: (index + random() * 0.7) / 36,
        offset: between(random, -4, 4),
        size: between(random, 16, 46),
        brightness: index % 6 === 2 ? 0.95 : between(random, 0.3, 0.7),
      }))),
      mist: Array.from({ length: 5 }, (_, index) => ({ y: height * (0.6 + index * 0.07), phase: random() * 6, speed: between(random, 8, 20) })),
      glints: makeGlints(random, 30, height * 0.70, height * 0.93, ['#e9f2ff', '#b9c8da'], [630, 690, 990, 1120, 1220]),
      meteor: makeMeteor(random, 5, width, height, 38),
    }
  },
  draw(context, frame, state: { random: Random; stars: Star[]; lanes: BeltGlint[][]; mist: { y: number; phase: number; speed: number }[]; glints: Glint[]; meteor: Meteor }) {
    const { width, time } = frame
    context.globalCompositeOperation = 'lighter'
    drawStars(context, state.stars, time * 0.7)
    for (const layer of state.mist) {
      const x = width * 0.5 + Math.sin(time * layer.speed * 0.002 + layer.phase) * width * 0.35
      drawSprite(context, band('#c4d2e4'), x, layer.y, width * 0.7, frame.height * 0.06, 0.07 + 0.04 * Math.sin(time * 0.4 + layer.phase))
    }
    drawGlints(context, state.glints, time, 0.35)
    drawBelts(context, time, state.lanes)
    state.meteor = drawMeteor(context, state.meteor, time, '#ffffff', state.random, frame, 38)
    drawSatellite(context, time)
  },
}

export const scenes: Record<SceneId, Scene> = {
  'neon-horizon': neonHorizon,
  'tokyo-midnight': tokyoMidnight,
  'arctic-pulse': arcticPulse,
  'solar-flare': solarFlare,
  synthwave,
  obsidian,
}

export function isSceneId(value: string): value is SceneId {
  return (sceneIds as readonly string[]).includes(value)
}

/**
 * Maps image pixels onto a box showing the image with `background-size: cover`
 * at the given background position (0–1 on each axis).
 */
export function coverTransform(boxWidth: number, boxHeight: number, image: { width: number; height: number }, positionX = 0.5, positionY = 0.5) {
  const scale = Math.max(boxWidth / image.width, boxHeight / image.height)
  return {
    scale,
    x: (boxWidth - image.width * scale) * positionX,
    y: (boxHeight - image.height * scale) * positionY,
  }
}
