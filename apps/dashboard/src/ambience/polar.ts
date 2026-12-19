// Foreground wildlife and scientific spacecraft, in each wallpaper's pixel space.
const iceSprites: HTMLCanvasElement[] = []

let ice: Promise<void> | undefined

export function loadIce() {
  if (ice) return ice
  const source = new Image()
  source.src = new URL('../assets/floe.png', import.meta.url).href
  ice = source.decode().then(() => {
    // Preserve both tapered ends and the same waterline at each depth.
    for (const height of [39, 48, 25, 32]) {
      const sprite = document.createElement('canvas')
      sprite.width = 360
      sprite.height = 132
      const ctx = sprite.getContext('2d')!
      if (iceSprites.length % 2) ctx.setTransform(-1, 0, 0, 1, 360, 0)
      ctx.drawImage(source, 0, 151, source.naturalWidth, 425, 0, 98 - height * 2, 360, height * 2)
      iceSprites.push(sprite)
    }
  }).catch(error => { ice = undefined; throw error })
  return ice
}
function drawFloe(c: CanvasRenderingContext2D, x: number, y: number, scale: number, variant: number, time: number, opacity: number) {
  const sprite = iceSprites[variant]
  if (!sprite) return
  const bob = Math.sin(time * 0.45 + variant) * 1.4 * scale
  c.save()
  c.translate(x, y + bob)
  c.scale(scale, scale)
  c.globalAlpha = 0.20 * opacity
  c.save()
  c.translate(0, 1)
  c.scale(1, -0.45)
  c.drawImage(sprite, -90, -49, 180, 66)
  c.restore()
  c.globalAlpha = opacity
  c.drawImage(sprite, -90, -49, 180, 66)
  c.strokeStyle = 'rgba(143,224,255,0.30)'
  c.lineWidth = 1
  c.beginPath()
  c.ellipse(0, 5, 90 + Math.sin(time * 0.5) * 4, 4, 0, 0, Math.PI * 2)
  c.stroke()
  c.restore()
}

function drawBird(c: CanvasRenderingContext2D, x: number, y: number, size: number, time: number, phase: number) {
  const flap = Math.sin(time * 3.1 + phase) * (0.6 + 0.4 * Math.cos(time * 0.73 + phase))
  c.save()
  c.translate(x, y)
  c.scale(size, size)
  c.rotate(Math.sin(time * 0.7 + phase) * 0.08)
  for (const side of [-1, 1]) {
    c.save()
    c.scale(side, 1)
    const tip = -0.18 + flap * 0.52
    c.fillStyle = '#10263e'
    c.beginPath()
    c.moveTo(0, 0)
    c.quadraticCurveTo(0.28, -0.16 + flap * 0.18, 0.52, tip * 0.55)
    c.quadraticCurveTo(0.76, tip, 1, tip)
    c.quadraticCurveTo(0.77, tip + 0.13, 0.53, 0.08 + flap * 0.17)
    c.quadraticCurveTo(0.27, 0.14, 0, 0.08)
    c.fill()
    c.strokeStyle = 'rgba(207,235,246,0.75)'
    c.lineWidth = 0.05
    c.beginPath()
    c.moveTo(0.08, 0)
    c.quadraticCurveTo(0.34, -0.12 + flap * 0.18, 0.85, tip)
    c.stroke()
    c.restore()
  }
  c.fillStyle = '#9db6c6'
  c.beginPath()
  c.ellipse(0, 0.04, 0.10, 0.22, 0, 0, Math.PI * 2)
  c.fill()
  c.restore()
}

/** Drifting ice and a loose, depth-layered formation over the fjord. */
export function drawFjord(c: CanvasRenderingContext2D, time: number) {
  c.save()
  c.globalCompositeOperation = 'source-over'
  c.globalAlpha = 1
  const channels = [
    [620, 20, 1160, 0.28], [644, 20, 1190, 0.32], [665, 20, 650, 0.38],
    [755, 20, 650, 0.46], [805, 20, 920, 0.56], [838, 90, 840, 1.24],
  ]
  for (let i = 0; i < channels.length; i++) {
    const [y, left, right, scale] = channels[i]
    const margin = 95 * scale
    const span = right - left - margin * 2
    const p = ((i * 0.311 + time * (1.5 + i * 0.3) / span) % 1 + 1) % 1
    const x = left + margin + p * span
    const opacity = Math.min(1, p * 12, (1 - p) * 12)
    drawFloe(c, x, y, scale, i % 4, time, opacity)
  }
  for (let i = 0; i < 13; i++) {
    const depth = i % 3
    const x = ((870 + i * 48 + time * 20 + Math.sin(time * 0.28 + i) * 10) % 2020) - 100
    const y = 190 + Math.abs(i - 6) * 15 + Math.sin(time * 0.55 + i * 0.6) * 9
    drawBird(c, x, y, 11 + depth * 5, time, i * 1.7)
  }
  c.restore()
}

type Vec = [number, number, number]
interface Face { points: Vec[]; color: [number, number, number]; edge?: string; wing?: number }
interface Projected { x: number; y: number; z: number }
let spacecraft: Face[] | undefined

function ring(radius: number, z: number, n: number): Vec[] {
  return Array.from({ length: n }, (_, i) => {
    const a = i * Math.PI * 2 / n
    return [Math.cos(a) * radius, Math.sin(a) * radius, z]
  })
}

function joinRings(faces: Face[], a: Vec[], b: Vec[], color: Face['color']) {
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length
    faces.push({ points: [a[i], a[j], b[j], b[i]], color })
  }
}

function panel(faces: Face[], side: number) {
  const rect = (x: number, y: number, w: number, h: number, z: number): Vec[] =>
    [[side * x, y, z], [side * (x + w), y, z], [side * (x + w), y + h, z], [side * x, y + h, z]]
  faces.push({ points: rect(16, -2, 24, 4, 0), color: [144, 157, 166] })
  for (let section = 0; section < 2; section++) {
    const start = 37 + section * 43
    // Split the frame into thin rails. A solid backing would obscure cells
    // when its centre sorts ahead of the far edge during a turn.
    for (const y of [-20, 19]) faces.push({ points: rect(start, y, 41, 1, 0), color: [153, 168, 182], wing: side })
    for (const x of [start, start + 40]) faces.push({ points: rect(x, -19, 1, 38, 0), color: [153, 168, 182], wing: side })
    for (let col = 0; col < 5; col++) for (let row = 0; row < 5; row++) {
      const shade = (col * 7 + row * 3 + section) % 5
      faces.push({ points: rect(start + 2 + col * 7.5, -18 + row * 7.2, 6.8, 6.5, 0.3),
        color: [37 + shade * 5, 61 + shade * 5, 88 + shade * 6], wing: side })
    }
  }
}

function probeMesh(): Face[] {
  if (spacecraft) return spacecraft
  const f: Face[] = []
  const rings = [ring(12, -28, 10), ring(17, -20, 10), ring(17, 17, 10), ring(11, 25, 10)]
  for (let i = 0; i < rings.length - 1; i++) joinRings(f, rings[i], rings[i + 1], [155, 165, 175])
  f.push({ points: rings[3], color: [196, 205, 211] })
  joinRings(f, ring(17.5, -14, 10), ring(17.5, -10, 10), [207, 174, 104])
  joinRings(f, ring(17.5, 10, 10), ring(17.5, 13, 10), [70, 78, 86])
  joinRings(f, ring(9, -37, 10), ring(12, -28, 10), [82, 91, 101])
  joinRings(f, ring(2, 26, 14), ring(18, 35, 14), [179, 190, 199])
  joinRings(f, ring(18, 35, 14), ring(18, 37, 14), [215, 223, 229])
  joinRings(f, ring(1, 39, 8), ring(1, 46, 8), [166, 177, 186])
  f.push({ points: ring(2.5, 46, 8), color: [224, 189, 105] })
  panel(f, -1)
  panel(f, 1)
  spacecraft = f
  return f
}

function project(v: Vec, yaw: number, pitch: number, roll: number, wing: number, x: number, y: number, scale: number): Projected {
  let [a, b, d] = v
  if (wing) {
    const hinge = wing * Math.max(0, Math.abs(a) - 32) * 0.0017
    b = v[1] * Math.cos(hinge) - v[2] * Math.sin(hinge)
    d = v[1] * Math.sin(hinge) + v[2] * Math.cos(hinge)
  }
  const x1 = a * Math.cos(yaw) + d * Math.sin(yaw)
  const z1 = -a * Math.sin(yaw) + d * Math.cos(yaw)
  const y2 = b * Math.cos(pitch) - z1 * Math.sin(pitch)
  const z2 = b * Math.sin(pitch) + z1 * Math.cos(pitch)
  const x3 = x1 * Math.cos(roll) - y2 * Math.sin(roll)
  const y3 = x1 * Math.sin(roll) + y2 * Math.cos(roll)
  const perspective = 560 / (560 - z2)
  return { x: x + x3 * perspective * scale, y: y + y3 * perspective * scale, z: z2 }
}

function paintFace(c: CanvasRenderingContext2D, points: Projected[], color: Face['color']) {
  const a = points[0], b = points[1], d = points[2]
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z
  const vx = d.x - a.x, vy = d.y - a.y, vz = d.z - a.z
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
  const length = Math.hypot(nx, ny, nz) || 1
  const light = Math.abs((-nx * 0.45 - ny * 0.65 + nz * 0.6) / length)
  const brightness = 0.43 + light * 0.74
  c.fillStyle = `rgb(${color.map(v => Math.min(255, Math.round(v * brightness))).join(',')})`
  c.beginPath()
  c.moveTo(a.x, a.y)
  for (const p of points.slice(1)) c.lineTo(p.x, p.y)
  c.closePath()
  c.fill()
}

/** Slowly tumbling, perspective-projected scientific satellite. */
export function drawSatellite(c: CanvasRenderingContext2D, time: number) {
  c.save()
  c.globalAlpha = 1
  c.globalCompositeOperation = 'source-over'
  const travel = (700 + time * 12 + 200) % 2072 - 200
  const y = 234 + Math.sin(time * 0.085) * 47
  const yaw = 0.5 + time * 0.055, pitch = 0.55 + Math.sin(time * 0.08) * 0.25
  const roll = -0.28 + Math.sin(time * 0.065) * 0.22
  const faces = probeMesh().map(face => {
    const wing = (face.wing || 0) * (0.7 + 0.3 * Math.sin(time * 0.2))
    const points = face.points.map(p => project(p, yaw, pitch, roll, wing, travel, y, 1.15))
    return { points, color: face.color, depth: points.reduce((sum, p) => sum + p.z, 0) / points.length }
  }).sort((a, b) => a.depth - b.depth)
  for (const face of faces) paintFace(c, face.points, face.color)
  const beacon = project([0, 0, 46], yaw, pitch, roll, 0, travel, y, 1.15)
  c.globalAlpha = 0.45 + 0.35 * Math.sin(time * 1.6)
  c.fillStyle = '#e1f3ff'
  c.beginPath()
  c.arc(beacon.x, beacon.y, 1.8, 0, Math.PI * 2)
  c.fill()
  c.restore()
}

