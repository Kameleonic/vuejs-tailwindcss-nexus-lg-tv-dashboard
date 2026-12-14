<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { appearance } from '../data/appearance'
import { skyReading } from '../data/skyReading'
import './living-sky.css'

const hour = ref(new Date().getHours())
let clock: ReturnType<typeof setInterval> | undefined

const lighting = computed(() => {
  const localNight = hour.value < 6 || hour.value >= 21
  if (skyReading.value?.isDay === false || (skyReading.value === null && localNight)) return 'night'
  if ((hour.value >= 6 && hour.value < 9) || (hour.value >= 17 && hour.value < 21)) return 'twilight'
  return 'day'
})

const weather = computed(() => {
  const code = skyReading.value?.weatherCode
  if (code === undefined) return 'neutral'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain'
  if (code === 45 || code === 48) return 'fog'
  if (code >= 1 && code <= 3) return 'cloudy'
  return 'clear'
})

onMounted(() => {
  clock = setInterval(() => {
    if (!document.hidden) hour.value = new Date().getHours()
  }, 60_000)
})

onBeforeUnmount(() => clearInterval(clock))
</script>

<template>
  <div v-if="appearance.living" class="living-sky" :data-lighting="lighting" :data-weather="weather" aria-hidden="true">
    <span class="living-clouds"></span>
    <span class="living-fall" v-if="weather === 'rain' || weather === 'snow'"></span>
  </div>
</template>
