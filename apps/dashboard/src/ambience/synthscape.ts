// Artwork-space replacement layers for the Synthwave sun and reflective grid.
const cx = 1155, cy = 470, radius = 289
const vx = 1143, horizon = 651
let sun: HTMLCanvasElement | undefined
let floor: HTMLCanvasElement | undefined

function canvas(width: number, height: number) {
  const image = document.createElement('canvas')
  image.width = width
  image.height = height
  return image
}

function sunTexture() {
  if (sun) return sun
  sun = canvas(580, 580)
  const c = sun.getContext('2d')!
  const g = c.createLinearGradient(0, 0, 0, 580)
  g.addColorStop(0, '#ffb900')
  g.addColorStop(0.24, '#ff7620')
  g.addColorStop(0.48, '#ff235f')
  g.addColorStop(0.62, '#ff009e')
  g.addColorStop(0.73, '#ff39d1')
  g.addColorStop(0.76, '#ff7adf')
  g.addColorStop(1, '#b900aa')
  c.fillStyle = g
  c.fillRect(0, 0, 580, 580)
  return sun
}

function floorTexture() {
  if (floor) return floor
  floor = canvas(1672, 291)
  const c = floor.getContext('2d')!
  const base = c.createLinearGradient(0, 0, 0, 291)
  base.addColorStop(0, '#481050')
  base.addColorStop(0.1, '#21103d')
  base.addColorStop(0.38, '#0b1432')
  base.addColorStop(1, '#030b22')
  c.fillStyle = base
  c.fillRect(0, 0, 1672, 291)
  const reflection = c.createLinearGradient(0, 0, 1672, 0)
  for (const [stop, color] of [[0, '#090c24'], [0.45, '#10112e'], [0.60, '#41104c'],
    [0.67, '#cb0768'], [0.684, '#ff4696'], [0.70, '#ad075f'], [0.77, '#24103e'], [1, '#081124']] as const) {
    reflection.addColorStop(stop, color)
  }
  c.fillStyle = reflection
  for (let y = 0; y < 291; y++) {
    c.globalAlpha = 0.85 - y / 450
    c.fillRect(0, y, 1672, 1)
  }
  let seed = 14923
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < 1800; i++) {
    const y = random() * 291
    const x = vx + (random() + random() - 1) * (32 + y * 1.1)
    c.globalAlpha = random() * 0.34
    c.fillStyle = Math.abs(x - vx) < 8 + y * 0.10 ? '#ffbf78' : '#ff319a'
    c.fillRect(x, y, 1 + random() * (2 + y * 0.13), 0.6 + random() * 1.2)
  }
  c.globalAlpha = 1
  c.translate(0, -horizon)
  drawRails(c)
  return floor
}

function clipSun(c: CanvasRenderingContext2D) {
  // Follow the foreground palms and the mountain ridge in the source artwork.
  c.beginPath()
  c.moveTo(830, 160)
  c.lineTo(1460, 160)
  for (const [x, y] of [[1350, 255], [1337, 296], [1343, 338], [1354, 312],
    [1363, 317], [1384, 292], [1450, 307], [1450, 392], [1430, 405],
    [1418, 424], [1413, 445], [1424, 427], [1450, 424], [1450, 550],
    [1410, 555], [1390, 569], [1366, 579], [1354, 577], [1342, 580],
    [1310, 573], [1280, 588], [1266, 594], [1237, 593], [1219, 602],
    [1205, 601], [1174, 610], [1147, 616], [1122, 605], [1109, 604],
    [1076, 593], [1042, 596], [1022, 590], [1004, 591], [977, 578],
    [952, 574], [934, 562], [910, 565], [864, 546], [830, 520]]) c.lineTo(x, y)
  c.closePath()
  c.clip()
  c.beginPath()
  c.arc(cx, cy, radius, 0, Math.PI * 2)
  c.clip()
}

function drawSun(c: CanvasRenderingContext2D, time: number) {
  c.save()
  clipSun(c)
  c.drawImage(sunTexture(), cx - 290, cy - 290)
  // Gaps travel continuously downward; the upper cap stays intact.
  const offset = (time * 24) % 42
  c.fillStyle = '#920048'
  for (let i = -1; i < 13; i++) {
    const y = 315 + i * 42 + offset
    c.globalAlpha = Math.max(0, Math.min(1, (y - 273) / 60, (609 - y) / 108))
    c.fillRect(cx - radius, y, radius * 2, 7 + Math.max(0, y - 315) * 0.025)
  }
  c.restore()
}

function clipFloor(c: CanvasRenderingContext2D) {
  c.beginPath()
  c.moveTo(0, 651)
  for (const [x, y] of [[1143, 651], [1240, 657], [1390, 668], [1520, 675], [1672, 679]]) c.lineTo(x, y)
  c.lineTo(1672, 941)
  c.lineTo(0, 941)
  c.closePath()
  c.clip()
}

function drawRails(c: CanvasRenderingContext2D) {
  const ends = [-2540, -1480, -428, 612, 1143, 1660, 2700, 3750]
  for (const [width, color] of [[15, '#176ae832'], [7, '#009dff66'], [2.7, '#41eaff'], [1.3, '#c6ffff']] as const) {
    c.lineWidth = width
    c.strokeStyle = color
    c.beginPath()
    for (const x of ends) {
      c.moveTo(vx, horizon)
      c.lineTo(x, 941)
    }
    c.stroke()
  }
}

function drawFloor(c: CanvasRenderingContext2D, time: number) {
  c.save()
  clipFloor(c)
  c.drawImage(floorTexture(), 0, horizon)
  // Project equally spaced rows in road space. Each accelerates and grows
  // towards the viewer, passing off the bottom before it can wrap.
  const distance = time * 0.057 + Math.sin(time * 0.24) * 0.018
  for (let i = 0; i < 16; i++) {
    const p = (i / 16 + distance) % 1
    const depth = p / (3.2 - 2.2 * p)
    const y = horizon + 306 * depth
    c.globalAlpha = Math.min(1, p * 9) * (0.26 + p * 0.62)
    c.strokeStyle = '#40ceff'
    c.lineWidth = 1.2 + depth * 1.5
    c.beginPath()
    c.moveTo(0, y)
    c.lineTo(1672, y)
    c.stroke()
    c.strokeStyle = '#ff5cbb'
    c.beginPath()
    c.moveTo(vx - 55 * p, y)
    c.lineTo(vx + 55 * p, y)
    c.stroke()
  }
  c.restore()
}

/** Draw in the original 1672 × 941 wallpaper coordinates. */
export function drawSynthscape(context: CanvasRenderingContext2D, time: number): void {
  context.save()
  context.globalAlpha = 1
  context.globalCompositeOperation = 'source-over'
  drawSun(context, time)
  drawFloor(context, time)
  context.restore()
}
