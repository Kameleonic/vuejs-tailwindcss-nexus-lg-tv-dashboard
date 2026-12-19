/** Shared perspective coordinates for the road, cruiser and roadside palms. */
export function roadDistance(time: number): number {
  return time * 0.057 + Math.sin(time * 0.24) * 0.018
}

export function roadDepth(p: number): number {
  return p / (3.2 - 2.2 * p)
}

// Five staggered trees per lane give a near pass approximately every 3.5 s.
// Lane 0 (or a negative lane) is left; lane 1 is right.
export function palmPose(time: number, lane: number, index: number) {
  const side = lane > 0 ? 1 : -1
  const phase = roadDistance(time) + index / 5 + (side > 0 ? 0.103 : 0.017)
  const cycle = Math.floor(phase)
  const p = phase - cycle
  const depth = roadDepth(p)
  const variation = Math.sin(index * 5.17 + cycle * 2.31 + side * 1.9)
  const x = 1143 + side * (1650 + variation * 48) * depth
  const y = 651 + 306 * depth
  const height = 2000 * depth * (0.98 + variation * 0.09)
  // Fade into the distant haze and out beyond the near edge of the artwork.
  const alpha = Math.max(0, Math.min(1, p / 0.17, (1 - p) / 0.12)) * (0.72 + depth * 0.28)
  return { x, y, height, alpha }
}

type Pose = ReturnType<typeof palmPose>

function palmShadow(c: CanvasRenderingContext2D, pose: Pose) {
  const { x, y, height: h, alpha } = pose
  c.fillStyle = '#030517'
  for (let i = 0; i < 3; i++) {
    c.globalAlpha = alpha * (0.10 + i * 0.05)
    c.beginPath()
    c.ellipse(x, y + h * 0.008, h * (0.23 - i * 0.065), h * (0.032 - i * 0.008), 0, 0, Math.PI * 2)
    c.fill()
  }
}

function palmReflection(c: CanvasRenderingContext2D, tree: HTMLCanvasElement, pose: Pose, time: number) {
  const { x, y, height: h, alpha } = pose
  const width = h * 0.74
  // Short mirrored strips suggest ripples without copying a solid tree silhouette.
  for (let i = 0; i < 7; i++) {
    const top = i / 7, slice = 0.105
    const sy = Math.max(0, tree.height * (1 - top - slice))
    const sh = Math.min(tree.height - sy, tree.height * slice)
    const dx = Math.sin(time * 1.2 + i * 2 + x * 0.01) * h * 0.005
    c.save()
    c.translate(x + dx, y + h * 0.31 * top)
    c.scale(1, -1)
    c.globalAlpha = alpha * (1 - top) * 0.20
    c.drawImage(tree, 0, sy, tree.width, sh, -width / 2, -h * 0.31 * slice, width, h * 0.31 * slice)
    c.restore()
  }
}

function drawPalm(c: CanvasRenderingContext2D, tree: HTMLCanvasElement, pose: Pose, time: number) {
  const { x, y, height: h, alpha } = pose
  if (alpha < 0.005 || h < 1 || x + h * 0.37 < 0 || x - h * 0.37 > 1672) return
  palmReflection(c, tree, pose, time)
  palmShadow(c, pose)
  c.globalAlpha = alpha
  c.drawImage(tree, x - h * 0.37, y - h, h * 0.74, h)
}

/** Draw three pretrimmed palm variants from far to near in artwork coordinates. */
export function drawPalms(c: CanvasRenderingContext2D, time: number, trees: HTMLCanvasElement[]): void {
  if (!trees.length) return
  const poses: { pose: Pose; tree: HTMLCanvasElement }[] = []
  for (let lane = 0; lane < 2; lane++) for (let index = 0; index < 5; index++) {
    const pose = palmPose(time, lane, index)
    poses.push({ pose, tree: trees[(index + lane * 2) % trees.length] })
  }
  poses.sort((a, b) => a.pose.y - b.pose.y)
  c.save()
  c.globalCompositeOperation = 'source-over'
  for (const { pose, tree } of poses) drawPalm(c, tree, pose, time)
  c.restore()
}
