/** Integrated forward speed in artwork pixels. Wheel phase and ground travel
 * share this clock, including during slow acceleration and coasting. */
export function drivePose(time: number) {
  const distance = 115 * time + 43 * Math.sin(time * 0.28) + 7 * Math.sin(time * 0.71)
  const x = 13 * Math.sin(time * 0.36) + 5 * Math.sin(time * 0.87)
  const bump = (d: number) => 1.6 * Math.sin(d / 27) + 0.8 * Math.sin(d / 12) + 0.4 * Math.sin(d / 7)
  const front = bump(distance)
  const rear = bump(distance - 189)
  return { distance, x, y: x * 0.24 + (front + rear) / 2, pitch: (front - rear) / 340 }
}

/** CSS pixels at the TV design size, scaled down by the compositor for cards. */
export function planeMotion(time: number, scene: string) {
  if (scene === 'synthwave') {
    const w = (2 * Math.PI) / 24
    const pan = 1.2 * Math.sin(w * time)
    const lift = 0.7 * Math.sin(2 * w * time)
    return {
      pan: -pan,
      lift,
      midX: pan * 0.4 + 0.6 * Math.sin(2 * w * time),
      midY: 0.4 * Math.sin(w * time) - lift * 0.36,
      nearX: pan * 0.8 + 1.1 * Math.sin(3 * w * time),
      nearY: -lift + 0.8 * Math.sin(w * time),
    }
  }
  const pan = 8 * Math.sin(time * 0.11) + 4 * Math.sin(time * 0.177)
  const lift = 3 * Math.sin(time * 0.137) + 1.5 * Math.sin(time * 0.21)
  return {
    pan: -pan, lift,
    midX: pan * 0.25 + Math.sin(time * 0.23),
    midY: Math.sin(time * 0.18) - lift * 0.36,
    nearX: pan * 0.78 + 2 * Math.sin(time * 0.29),
    nearY: -lift + 1.6 * Math.sin(time * 0.26),
  }
}
