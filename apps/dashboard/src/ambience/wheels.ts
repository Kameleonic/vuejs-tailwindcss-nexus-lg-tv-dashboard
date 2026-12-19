// Projected wheel sprites. The hub stays in the artwork's lighting while the
// tread and spokes advance with road distance.
const frames: HTMLCanvasElement[] = []
const count = 96
const cx = 34, cy = 54, rx = 24, ry = 40, axleX = 21, axleY = -5
const tau = Math.PI * 2
let shellLight: CanvasGradient | undefined
let faceLight: CanvasGradient | undefined

function rubberLight(ctx: CanvasRenderingContext2D, face: boolean) {
  if (face && faceLight) return faceLight
  if (!face && shellLight) return shellLight
  const gradient = face ? ctx.createLinearGradient(12, 15, 54, 94) : ctx.createLinearGradient(20, 8, 65, 96)
  gradient.addColorStop(0, face ? '#e3a258' : '#945632')
  gradient.addColorStop(0.23, face ? '#60341c' : '#37231b')
  gradient.addColorStop(0.52, '#201620')
  gradient.addColorStop(1, face ? '#522914' : '#170f12')
  if (face) faceLight = gradient
  else shellLight = gradient
  return gradient
}

function surface(angle: number, axial: number, radius = 1): [number, number] {
  return [cx + Math.cos(angle) * rx * radius + axleX * axial,
    cy + Math.sin(angle) * ry * radius + axleY * axial]
}

function polygon(ctx: CanvasRenderingContext2D, points: [number, number][], color: string) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(...points[0])
  for (let index = 1; index < points.length; index++) ctx.lineTo(...points[index])
  ctx.closePath()
  ctx.fill()
}

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, b: number, color: string | CanvasGradient) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(x, y, a, b, 0, 0, tau)
  ctx.fill()
}

function tread(ctx: CanvasRenderingContext2D, angle: number) {
  // The exposed cylindrical side occupies the right half of the projection.
  for (let index = 0; index < 18; index++) {
    const a = index * tau / 18 + angle
    if (Math.cos(a) < -0.22) continue
    const light = Math.sin(a) < -0.25
    const shade = light ? '#624133' : '#372225'
    for (let row = 0; row < 3; row++) {
      const start = row / 3
      const end = (row + 0.88) / 3
      const tilt = row === 1 ? -0.12 : 0.12
      polygon(ctx, [surface(a, start), surface(a + 0.17, start),
        surface(a + 0.17 + tilt, end), surface(a + tilt, end)], shade)
      polygon(ctx, [surface(a, start), surface(a + tilt, end),
        surface(a + tilt + 0.035, end), surface(a + 0.035, start)], light ? '#a0744c' : '#654331')
    }
  }
}

function sidewall(ctx: CanvasRenderingContext2D, angle: number) {
  oval(ctx, cx, cy, rx, ry, rubberLight(ctx, true))
  for (let index = 0; index < 18; index++) {
    const a = index * tau / 18 + angle
    polygon(ctx, [surface(a, 0, 0.78), surface(a + 0.19, 0, 0.78),
      surface(a + 0.23, 0, 0.98), surface(a + 0.03, 0, 0.98)],
    Math.sin(a) < -0.3 ? '#8f562d' : '#442425')
  }
}

function hub(ctx: CanvasRenderingContext2D, angle: number) {
  oval(ctx, cx, cy, rx * 0.65, ry * 0.65, '#241a14')
  oval(ctx, cx, cy, rx * 0.56, ry * 0.56, '#a55d2b')
  oval(ctx, cx, cy, rx * 0.46, ry * 0.46, '#382519')
  for (let index = 0; index < 6; index++) {
    const a = index * tau / 6 + angle
    polygon(ctx, [surface(a, 0, 0.18), surface(a + 0.36, 0, 0.18),
      surface(a + 0.23, 0, 0.44), surface(a - 0.04, 0, 0.44)], '#98603a')
    const [x, y] = surface(a, 0, 0.34)
    oval(ctx, x, y, 1.2, 1.8, '#d59756')
  }
  oval(ctx, cx, cy, rx * 0.2, ry * 0.2, '#b5743e')
  ctx.beginPath()
  ctx.ellipse(cx, cy, rx * 0.61, ry * 0.61, 0, Math.PI, 1.68 * Math.PI)
  ctx.lineWidth = 1.6
  ctx.strokeStyle = '#ffb35b'
  ctx.stroke()
  oval(ctx, cx - 0.6, cy - 1, rx * 0.12, ry * 0.12, '#543520')
}

function wheelFrame(index: number) {
  if (frames[index]) return frames[index]
  const sprite = document.createElement('canvas')
  sprite.width = 86
  sprite.height = 108
  const ctx = sprite.getContext('2d')!
  const angle = index * tau / count
  oval(ctx, cx + axleX, cy + axleY, rx, ry, rubberLight(ctx, false))
  polygon(ctx, [surface(-Math.PI / 2, 0), surface(-Math.PI / 2, 1),
    surface(Math.PI / 2, 1), surface(Math.PI / 2, 0)], '#21151a')
  tread(ctx, angle)
  sidewall(ctx, angle)
  hub(ctx, angle)
  frames[index] = sprite
  return sprite
}

// Projected radii differ with perspective. All four axles share the same
// physical radius and angular speed, with different starting angles.
const wheels = [
  [730, 535, 1.04, 1.1, 0],
  [806, 550, 1.18, 1.22, 7],
  [919, 574, 1.39, 1.41, 13],
  [1107, 580, 1.32, 1.3, 4],
] as const

export function drawWheels(context: CanvasRenderingContext2D, distance: number): void {
  context.save()
  const rotation = Math.round(distance / (55 * tau) * count)
  for (const [x, y, sx, sy, offset] of wheels) {
    const phase = ((rotation + offset) % count + count) % count
    context.drawImage(wheelFrame(phase), x - cx * sx, y - cy * sy, 86 * sx, 108 * sy)
  }
  context.restore()
}
