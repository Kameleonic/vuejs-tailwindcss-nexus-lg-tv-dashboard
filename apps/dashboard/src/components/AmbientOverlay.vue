<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue'
import ThemeAmbience from './ThemeAmbience.vue'
import HeaderWeather from './HeaderWeather.vue'
import { appearance, wallpaperUrl } from '../data/appearance'

// The overlay itself stays live while the underlying route is covered.
provide('ambienceCovered', ref(false))
const overlay = ref<HTMLElement>()
// The panoramic Neon artwork needs a rightward crop to keep the ring in view.
const artX = computed(() => appearance.wallpaper === 'neon-horizon' ? 0.94 : 0.5)
const positions = [
  { x: 0, y: 0 },
  { x: 2.8, y: -2.1 },
  { x: -1.1, y: 3.3 },
  { x: 1.5, y: 1.2 },
]
const position = ref(0)
let drift: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  overlay.value?.focus({ preventScroll: true })
  drift = setInterval(() => {
    if (!document.hidden) position.value = (position.value + 1) % positions.length
  }, 60_000)
})

onBeforeUnmount(() => clearInterval(drift))
</script>

<template>
  <section
    ref="overlay"
    class="ambient idle-ambient"
    role="dialog"
    aria-modal="true"
    aria-label="Ambient display"
    tabindex="-1"
    :data-motion="appearance.motion ? 'on' : 'off'"
    :style="{ backgroundImage: `url('${wallpaperUrl}')`, backgroundPosition: `${artX * 100}% center` }"
  >
    <ThemeAmbience class="idle-ambience" :scene="appearance.wallpaper" :position-x="artX" :resolution="0.5" />
    <div
      class="idle-clock"
      :style="{ transform: `translate(${positions[position].x}vw, ${positions[position].y}vh)` }"
    >
      <HeaderWeather passive long-date />
    </div>
    <p class="idle-wake">Press any button to return</p>
  </section>
</template>

<style scoped>
.idle-ambient {
  position: fixed;
  z-index: 100;
  inset: 0;
  overscroll-behavior: contain;
  touch-action: none;
  user-select: none;
}

.idle-ambience { z-index: -2; }

:root:is([data-wallpaper='arctic-pulse'], [data-wallpaper='solar-flare']) .idle-ambient::after {
  background:
    radial-gradient(ellipse 46% 53% at 13% 47%, #040c1add, transparent),
    linear-gradient(0deg, #040c1ac4, transparent 24%);
}

.idle-clock {
  align-self: flex-start;
  margin: clamp(50px, 16vh, 180px) 0 0;
  transition: transform 14s ease-in-out;
}

.idle-wake {
  align-self: flex-start;
  margin-top: auto;
  color: #ebf6fc;
  font-size: clamp(14px, 1.15vw, 22px);
}

.idle-ambient[data-motion='off'] .idle-clock { transition: none; }

@media (prefers-reduced-motion: reduce) {
  .idle-clock { transition: none; }
}
</style>
