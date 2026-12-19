type Edge = readonly [number, number][]
interface Lake { far: Edge; near: Edge; ice?: readonly Edge[] }

// Conservative boundaries in wallpaper pixels keep refraction off buildings,
// mountain faces, shore rocks and the larger ice floes.
const lakes: Record<string, Lake> = {
  'neon-horizon': {
    far: [[0, 580], [700, 575], [1100, 570], [1500, 558], [1800, 544], [2172, 540]],
    near: [[0, 724], [2172, 724]],
  },
  'tokyo-midnight': {
    far: [[0, 636], [430, 636], [780, 641], [1150, 649], [1450, 650], [1600, 645]],
    near: [[0, 941], [850, 941], [1050, 920], [1200, 905], [1310, 878],
      [1410, 853], [1480, 807], [1530, 780], [1570, 727], [1600, 675]],
  },
  'arctic-pulse': {
    far: [[0, 627], [180, 627], [370, 650], [620, 670], [870, 653],
      [1100, 637], [1350, 642], [1550, 645], [1774, 600]],
    near: [[0, 887], [920, 887], [1100, 866], [1240, 821], [1360, 774],
      [1510, 735], [1650, 691], [1774, 660]],
    ice: [
      [[680, 756], [754, 724], [842, 722], [1010, 756], [1040, 787], [710, 798]],
      [[1200, 656], [1350, 552], [1410, 626], [1500, 665], [1260, 689]],
      [[158, 770], [228, 751], [362, 766], [417, 781], [190, 801]],
    ],
  },
  obsidian: {
    far: [[0, 645], [290, 641], [520, 647], [820, 644], [1100, 639],
      [1360, 638], [1550, 632], [1672, 636]],
    near: [[0, 941], [580, 941], [760, 925], [940, 906], [1080, 876],
      [1190, 849], [1300, 804], [1410, 766], [1500, 702], [1560, 689],
      [1610, 654], [1672, 647]],
  },
}

function trace(c: CanvasRenderingContext2D, edge: Edge, reverse = false) {
  for (let i = 0; i < edge.length; i++) {
    const [x, y] = edge[reverse ? edge.length - 1 - i : i]
    c.lineTo(x, y)
  }
}

function lakeClip(c: CanvasRenderingContext2D, lake: Lake) {
  c.beginPath()
  c.moveTo(...lake.far[0])
  trace(c, lake.far)
  trace(c, lake.near, true)
  c.closePath()
  c.clip()
  if (!lake.ice) return
  c.beginPath()
  c.rect(0, 0, 10000, 10000)
  for (const ice of lake.ice || []) {
    c.moveTo(...ice[0])
    trace(c, ice)
    c.closePath()
  }
  c.clip('evenodd')
}

export function drawRipples(c: CanvasRenderingContext2D, time: number, scene: string, source: HTMLImageElement): void {
  const lake = lakes[scene]
  if (!lake || !source.complete || !source.naturalWidth) return
  const width = source.naturalWidth
  const height = source.naturalHeight
  const top = Math.min(...lake.far.map(point => point[1])) - 2
  c.save()
  c.globalCompositeOperation = 'source-over'
  lakeClip(c, lake)
  c.globalAlpha = 0.5
  const strips = 32
  for (let i = 0; i < strips; i++) {
    const depth = i / strips
    const y = top + (height - top) * depth
    const next = top + (height - top) * (i + 1) / strips
    const amplitude = 0.35 + depth * 2.5
    const dx = amplitude * (Math.sin(y * 0.15 + time * 0.8) + 0.35 * Math.sin(y * 0.31 - time * 0.46))
    const dy = depth * 0.6 * Math.sin(y * 0.12 - time * 0.52)
    const sx = Math.max(0, dx)
    const ex = Math.min(width, width + dx)
    const sy = Math.max(0, Math.min(height - (next - y), y + dy))
    c.drawImage(source, sx, sy, ex - sx, next - y, sx - dx, y, ex - sx, next - y + 0.35)
  }
  c.restore()
}
