<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { appearance } from '../data/appearance'

const canvas = ref<HTMLCanvasElement>()
const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
const width = 1000
const height = 560
let context: CanvasRenderingContext2D | null = null
let frame = 0
let lastDraw = 0
let lastTick = 0
let elapsed = 0
const strands: Array<HTMLCanvasElement | undefined> = []

function strandSprite(secondary: boolean) {
  const index = secondary ? 1 : 0
  if (strands[index]) return strands[index]!
  const sprite = document.createElement('canvas')
  sprite.width = 4
  sprite.height = 128
  const painter = sprite.getContext('2d')!
  const color = secondary ? '245,60,211' : '54,255,222'
  const core = secondary ? '255,180,239' : '160,255,239'
  const gradient = painter.createLinearGradient(0, 0, 0, 128)
  gradient.addColorStop(0, `rgba(${color},0)`)
  gradient.addColorStop(0.42, `rgba(${color},0.11)`)
  gradient.addColorStop(0.85, `rgba(${color},0.36)`)
  gradient.addColorStop(0.92, `rgba(${core},0.24)`)
  gradient.addColorStop(1, `rgba(${color},0)`)
  painter.fillStyle = gradient
  painter.fillRect(0, 0, 4, 128)
  strands[index] = sprite
  return sprite
}

function curtain(context: CanvasRenderingContext2D, elapsed: number, secondary: boolean) {
  const time = elapsed * (secondary ? -0.36 : 0.44)
  const sprite = strandSprite(secondary)
  const columns = 175

  for (let index = 0; index < columns; index++) {
    const position = index / (columns - 1)
    const fold = 6.6 * position + time
    const x = secondary
      ? 810 - 260 * position + 105 * Math.sin(fold)
      : 217 + 432 * Math.sin(position * 2.89) + 47 * Math.sin(fold)
    const foot = (secondary ? 25 : -20) + 295 * position
      + 14 * Math.sin(14 * position + time * 1.7)
    const strand = Math.sin(index * 1.49 + time) * Math.cos(index * 0.88)
    const length = 35 + 116 * (0.55 + 0.36 * Math.sin(fold * 1.8) + strand * 0.18)
    const strength = Math.pow(Math.sin(Math.PI * position), 0.72)
      * (0.72 + 0.23 * Math.sin(fold * 2.4) + strand * 0.17)
    context.globalAlpha = Math.max(0, Math.min(1, strength))
    context.drawImage(sprite, x, foot - length, 5 + strength * 5, length + 12)
  }
  context.globalAlpha = 1
}

function draw(time: number) {
  const surface = canvas.value
  if (!context || !surface) return
  context.clearRect(0, 0, width, height)
  context.save()
  context.beginPath()
  context.moveTo(0, 0)
  context.lineTo(width, 0)
  context.lineTo(width, 220)
  context.lineTo(800, 233)
  context.lineTo(720, 243)
  context.lineTo(666, 260)
  context.lineTo(600, 252)
  context.lineTo(559, 216)
  context.lineTo(455, 263)
  context.lineTo(350, 285)
  context.lineTo(0, 288)
  context.closePath()
  context.clip()
  curtain(context, time, true)
  curtain(context, time, false)
  context.restore()
  reflect(context, surface, time)
}

function reflect(context: CanvasRenderingContext2D, surface: HTMLCanvasElement, time: number) {
  const skyHeight = 288
  const reflectionTop = 387
  const reflectionHeight = 142
  context.save()
  context.globalAlpha = 0.37
  context.beginPath()
  context.moveTo(0, reflectionTop)
  context.lineTo(674, reflectionTop)
  context.lineTo(width, 412)
  context.lineTo(width, 468)
  context.lineTo(675, 515)
  context.lineTo(250, 512)
  context.lineTo(205, 475)
  context.lineTo(0, 444)
  context.closePath()
  context.clip()
  context.translate(0, reflectionTop + reflectionHeight)
  context.scale(1, -1)
  const offset = 3 * Math.sin(time * 0.55)
  context.drawImage(surface, 0, 0, width, skyHeight, offset, 0, width, reflectionHeight)
  context.restore()
}

function tick(time: number) {
  if (!lastTick) lastTick = lastDraw = time
  elapsed += Math.min(100, time - lastTick) / 1000
  lastTick = time
  const interval = 1000 / 30
  const steps = Math.floor((time - lastDraw + 0.5) / interval)
  if (steps > 0) {
    draw(elapsed)
    lastDraw += steps * interval
  }
  frame = requestAnimationFrame(tick)
}

function updateMotion() {
  cancelAnimationFrame(frame)
  frame = 0
  lastDraw = lastTick = 0
  if (document.hidden) return
  if (motion.matches || !appearance.motion || !appearance.living) draw(0)
  else frame = requestAnimationFrame(tick)
}

watch([() => appearance.motion, () => appearance.living], updateMotion)

onMounted(() => {
  context = canvas.value?.getContext('2d') ?? null
  if (!context) return
  context.globalCompositeOperation = 'screen'
  draw(0)
  updateMotion()
  motion.addEventListener('change', updateMotion)
  document.addEventListener('visibilitychange', updateMotion)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  motion.removeEventListener('change', updateMotion)
  document.removeEventListener('visibilitychange', updateMotion)
})
</script>

<template>
  <canvas ref="canvas" class="ambient-aurora" :width="width" :height="height" aria-hidden="true" />
</template>
