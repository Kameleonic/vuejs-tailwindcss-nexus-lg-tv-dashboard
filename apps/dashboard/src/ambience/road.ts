// Flatten native canyon terrain along the road slope, then composite depth strips.
const slope = 0.24
const origin = 615 - slope * 930

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function sampleTerrain(image: HTMLImageElement, left: number, width: number, offset: number, height: number) {
  const strip = surface(width, height)
  const c = strip.getContext('2d')!
  // Inverse shear maps the sloping source into a horizontal texture strip.
  c.setTransform(1, -slope, 0, 1, -left, -origin - offset)
  c.drawImage(image, 0, 0)
  return strip
}

function seamlessStrip(source: HTMLCanvasElement, overlapWidth: number) {
  const width = source.width - overlapWidth, height = source.height
  const tile = surface(width, height)
  const c = tile.getContext('2d')!
  c.drawImage(source, overlapWidth, 0, width, height, 0, 0, width, height)
  const overlap = surface(overlapWidth, height)
  const o = overlap.getContext('2d')!
  o.drawImage(source, 0, 0, overlapWidth, height, 0, 0, overlapWidth, height)
  o.globalCompositeOperation = 'destination-in'
  const fade = o.createLinearGradient(0, 0, overlapWidth, 0)
  fade.addColorStop(0, 'rgba(0,0,0,0)')
  fade.addColorStop(1, '#000')
  o.fillStyle = fade
  o.fillRect(0, 0, overlapWidth, height)
  c.drawImage(overlap, width - overlapWidth, 0)
  return tile
}

function depthStrip(tile: HTMLCanvasElement, scale: number, topFade: number) {
  const width = Math.round(tile.width * scale), height = Math.round(tile.height * scale)
  const strip = surface(width, height)
  const c = strip.getContext('2d')!
  c.drawImage(tile, 0, 0, width, height)
  c.globalCompositeOperation = 'destination-in'
  const mask = c.createLinearGradient(0, 0, 0, height)
  mask.addColorStop(0, 'rgba(0,0,0,0)')
  mask.addColorStop(topFade / height, '#000')
  mask.addColorStop(1, '#000')
  c.fillStyle = mask
  c.fillRect(0, 0, width, height)
  return strip
}

function drawDepth(c: CanvasRenderingContext2D, strip: HTMLCanvasElement, y: number, travel: number) {
  const width = strip.width
  const offset = ((travel % width) + width) % width
  for (let x = -offset; x < 1775; x += width) c.drawImage(strip, x, y)
}

/** Build the cached native-art strips once after the clean wallpaper has loaded. */
export function createRoad(image: HTMLImageElement): (context: CanvasRenderingContext2D, distance: number) => void {
  const layer = (left: number, width: number, offset: number, height: number, overlap: number, scale: number, fade: number) =>
    depthStrip(seamlessStrip(sampleTerrain(image, left, width, offset, height), overlap), scale, fade)
  const layers = [
    { strip: layer(270, 1500, -50, 110, 180, 1, 22), y: -70, speed: 0.58 },
    { strip: layer(250, 1250, 0, 120, 160, 1, 22), y: 0, speed: 1 },
    { strip: layer(0, 900, 105, 145, 140, 1.3, 28), y: 95, speed: 1.8 },
    { strip: layer(0, 650, 210, 120, 140, 2.4, 36), y: 245, speed: 2.4 },
  ]
  return (context, distance) => {
    context.save()
    context.globalAlpha = 1
    context.globalCompositeOperation = 'source-over'
    context.transform(1, slope, 0, 1, 0, origin)
    for (const strip of layers) drawDepth(context, strip.strip, strip.y, distance * strip.speed)
    context.restore()
  }
}
