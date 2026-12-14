<script setup lang="ts">
import HomeIcon from './HomeIcon.vue'
import { orderedShortcuts } from '../data/appearance'

const waveOffsets = [0, 4, 8, 12, 16, 20, 24, 28, 32]
</script>

<template>
  <section class="home-quick" aria-labelledby="quick-access">
    <h2 id="quick-access">Quick access</h2>
    <div class="home-quick-grid">
      <RouterLink
        v-for="link in orderedShortcuts"
        :key="link.icon"
        :to="link.to"
        :style="{ '--tile-accent': link.color }"
        class="home-shortcut"
        data-spatial-focus
      >
        <svg class="home-shortcut-wave" aria-hidden="true" viewBox="0 0 300 70" preserveAspectRatio="none">
          <path v-for="offset in waveOffsets" :key="offset" :d="`M10 76 Q105 ${37 + offset} 186 57 T310 ${5 + offset}`" />
        </svg>
        <HomeIcon :name="link.icon" class="home-shortcut-icon" />
        <span>{{ link.name }}</span>
      </RouterLink>
    </div>
  </section>
</template>
