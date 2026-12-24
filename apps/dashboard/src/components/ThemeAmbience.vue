<script setup lang="ts">
// Keep the native-resolution planes and reduced-resolution effects in the
// same cover crop. The parent still holds the unanimated fallback artwork.
import { computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { loadDrive, skyUrl } from '../ambience/drive'
import { loadSynthwave, synthSkyUrl } from '../ambience/synthscape'
import { loadIce } from '../ambience/polar'
import { loadTransit } from '../ambience/transit'
import { drawRipples } from '../ambience/ripples'
import { planeMotion } from '../ambience/motion'
import { appearance, appearanceThemes } from '../data/appearance'
import { planes } from '../ambience/planes'
import { coverTransform, isSceneId, scenes, seededRandom, type Scene } from '../ambience/scenes'

const props = withDefaults(defineProps<{
  scene: string
  positionX?: number
  positionY?: number
  /** Canvas pixels per CSS pixel. Lower is cheaper; glows hide the softness. */
  resolution?: number
  /** Keep a still preview visible in Studio even with backgrounds disabled. */
  preview?: boolean
}>(), { positionX: 0.5, positionY: 0.5, resolution: 0.6, preview: false })

const canvas = ref<HTMLCanvasElement>()
const camera = ref<HTMLElement>()
const artwork = ref<HTMLElement>()
const landscape = ref<HTMLElement>()
const foreground = ref<HTMLElement>()
const comet = ref<HTMLElement>()
const texture = computed(() => appearanceThemes.find(theme => theme.id === props.scene)?.url)
const drive = shallowRef<Awaited<ReturnType<typeof loadDrive>>>()
const synthReady = ref(false)
const backdrop = computed(() => drive.value ? skyUrl : (props.scene === 'synthwave' && synthReady.value ? synthSkyUrl : texture.value))
let generation = 0
let waterSource: HTMLImageElement | undefined
let motionScale = 1
const masks = computed(() => {
  if (!isSceneId(props.scene)) return
  const { width, height } = scenes[props.scene].image
  const cut = (points: [number, number][]) => {
    const edge = points.map(([x, y]) => `${100 * x / width}% ${100 * y / height}%`).join(',')
    return `polygon(${edge},100% 100%,0 100%)`
  }
  const map = planes[props.scene]
  return { skyline: cut(map.skyline), foreground: cut(map.foreground) }
})
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const frameInterval = 1000 / 30
let context: CanvasRenderingContext2D | null = null
let active: Scene | undefined
let state: unknown
let frame = 0
const covered = inject('ambienceCovered', ref(false))
let elapsed = 0
let nextDraw = 0
let lastDraw = 0
let observer: ResizeObserver | undefined

// Preserve the subject in shallow headers. Apply the same crop to art and effects.
const headerFocus: Record<string, number> = {
  synthwave: 0.9, 'tokyo-midnight': 0.76, obsidian: 0.36,
}
function focusY(width: number, height: number) {
  return width > 2.25 * height ? headerFocus[props.scene] ?? props.positionY : props.positionY
}

function resize() {
  const surface = canvas.value
  if (!surface || !active || !artwork.value) return
  const fit = coverTransform(surface.clientWidth, surface.clientHeight, active.image, props.positionX, focusY(surface.clientWidth, surface.clientHeight))
  // Budget for the sum of camera and cutout travel, including on small cards.
  motionScale = Math.min(1, surface.clientWidth / 1280, surface.clientHeight / 540)
  Object.assign(artwork.value.style, {
    width: `${active.image.width * fit.scale}px`, height: `${active.image.height * fit.scale}px`,
    left: `${fit.x}px`, top: `${fit.y}px`,
  })
  const width = Math.max(1, Math.round(surface.clientWidth * props.resolution))
  const height = Math.max(1, Math.round(surface.clientHeight * props.resolution))
  if (surface.width !== width || surface.height !== height) {
    surface.width = width
    surface.height = height
  }
}

// Move the native-resolution cutouts with the same clock as the canvas.
// Overscan leaves room for the nearest plane even at the edge of the crop.
function compose(time: number) {
  if (!camera.value || !landscape.value || !foreground.value) return
  const { pan, lift, midX, midY, nearX, nearY } = planeMotion(time, props.scene)
  const move = (x: number, y: number) => `translate3d(${x * motionScale}px,${y * motionScale}px,0)`
  camera.value.style.transform = `scale(1.045) ${move(pan, lift)}`
  landscape.value.style.transform = move(midX, midY)
  foreground.value.style.transform = move(nearX, nearY)
  if (comet.value) {
    const neon = props.scene === 'neon-horizon'
    const travel = (time / (neon ? 73 : 89) + 0.29) % 1
    const x = neon ? 64 - 32 * travel : 55 - 50 * travel
    const y = 3 + 30 * travel
    comet.value.style.transform = `translate3d(${x / 0.08}%,${y / 0.016}%,0) rotate(${neon ? -17 : -19}deg)`
    comet.value.style.opacity = String(0.93 * Math.sin(Math.PI * travel))
  }
}

async function prepareLayers(token: number, scene: string, url: string) {
  if (scene === 'solar-flare') {
    const paint = await loadDrive(url)
    if (token === generation) drive.value = paint
  } else if (scene === 'synthwave') {
    await loadSynthwave()
    if (token === generation) synthReady.value = true
  } else {
    // Reuse the wallpaper resource already fetched for the CSS planes.
    const source = new Image()
    source.src = url
    const transit = scene === 'neon-horizon' || scene === 'tokyo-midnight'
    await Promise.allSettled([source.decode(), transit && loadTransit(), scene === 'arctic-pulse' && loadIce()])
    if (token === generation) waterSource = source
  }
  if (token === generation && !frame) update()
}

function load() {
  const token = ++generation
  drive.value = undefined
  synthReady.value = false
  waterSource = undefined
  if (texture.value) void prepareLayers(token, props.scene, texture.value)
    .catch(() => { /* Keep the original wallpaper if a plate cannot decode. */ })
  active = isSceneId(props.scene) ? scenes[props.scene] : undefined
  state = active?.create(seededRandom(props.scene.length * 7919 + 17), active.image.width, active.image.height)
  elapsed = 0
  lastDraw = 0
}

function render(now: number, delta: number) {
  const surface = canvas.value
  if (!context || !surface || !active) return
  compose(now / 1000)
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
  context.globalCompositeOperation = 'source-over'
  context.clearRect(0, 0, surface.width, surface.height)
  const fit = coverTransform(surface.width, surface.height, active.image, props.positionX, focusY(surface.clientWidth, surface.clientHeight))
  context.setTransform(fit.scale, 0, 0, fit.scale, fit.x, fit.y)
  drive.value?.(context, now / 1000)
  if (waterSource) drawRipples(context, now / 1000, props.scene, waterSource)
  active.draw(context, { width: active.image.width, height: active.image.height, time: now / 1000, delta }, state as never)
  context.globalAlpha = 1
}

function tick(now: number) {
  frame = requestAnimationFrame(tick)
  // Carry fractional refresh intervals forward. Re-basing every frame loses
  // a refresh on 60 Hz panels when timestamps round down to 33.3 ms.
  if (now + 0.5 < nextDraw) return
  nextDraw = (nextDraw && now - nextDraw < frameInterval ? nextDraw : now) + frameInterval
  const delta = lastDraw ? Math.min(0.1, (now - lastDraw) / 1000) : 0
  lastDraw = now
  elapsed += delta * 1000
  render(elapsed, delta)
}

function update() {
  cancelAnimationFrame(frame)
  frame = 0
  if (document.hidden || covered.value) return
  resize()
  if (!reducedMotion.matches && appearance.motion && appearance.living) {
    nextDraw = 0
    lastDraw = 0
    frame = requestAnimationFrame(tick)
  } else {
    // Still frame: a moment into the scene so stars and glints are already showing.
    render(elapsed || 6000, 0)
  }
}

watch(() => props.scene, () => { load(); update() }, { flush: 'post' })
watch([() => props.positionX, () => props.positionY, () => props.resolution], update, { flush: 'post' })
watch([covered, () => appearance.motion, () => appearance.living, () => props.preview], update, { flush: 'post' })

onMounted(() => {
  context = canvas.value?.getContext('2d') ?? null
  if (!context) return
  load()
  update()
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => { resize(); if (!frame) update() })
    observer.observe(canvas.value!)
  }
  reducedMotion.addEventListener('change', update)
  document.addEventListener('visibilitychange', update)
})

onBeforeUnmount(() => {
  generation++
  cancelAnimationFrame(frame)
  observer?.disconnect()
  reducedMotion.removeEventListener('change', update)
  document.removeEventListener('visibilitychange', update)
})
</script>

<template>
  <div v-show="appearance.living || preview" class="theme-ambience" aria-hidden="true">
    <div ref="camera" class="ambience-camera">
      <div ref="artwork" class="ambience-art" :style="{ backgroundImage: backdrop ? `url('${backdrop}')` : undefined }">
        <i v-if="scene === 'obsidian' || scene === 'neon-horizon'" ref="comet" class="sky-comet" />
        <div ref="landscape" class="art-plane" :style="{ clipPath: masks?.skyline }" />
        <div ref="foreground" class="art-plane" :style="{ clipPath: masks?.foreground }" />
      </div>
      <canvas ref="canvas" :data-scene="scene" />
    </div>
  </div>
</template>

<style scoped>
.theme-ambience, .ambience-camera, .art-plane, canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.theme-ambience { overflow: hidden; }
.ambience-art { position: absolute; background-size: 100% 100%; }
.art-plane { background: inherit; }
.sky-comet {
  position: absolute;
  left: 0;
  top: 0;
  width: 8%;
  height: 1.6%;
  transform-origin: left center;
  background: radial-gradient(ellipse 91% 17% at 6% 50%, #c6ebffcc, transparent);
}
.sky-comet::before {
  content: '';
  position: absolute;
  width: 12%;
  height: 100%;
  background: radial-gradient(ellipse, white 3%, #9ddfff96 23%, transparent 70%);
}
</style>
