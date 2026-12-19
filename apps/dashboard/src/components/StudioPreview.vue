<script setup lang="ts">
import HomeIcon from './HomeIcon.vue'
import ThemeAmbience from './ThemeAmbience.vue'
import { appearance, orderedShortcuts } from '../data/appearance'

const previews = [
  { title: 'Aurora', url: new URL('../assets/aurora.png', import.meta.url).href },
  { title: 'Afterlight', url: new URL('../assets/afterlight.png', import.meta.url).href },
  { title: 'The Deep', url: new URL('../assets/deep.png', import.meta.url).href },
]
const menu = [
  { label: 'Home', icon: 'home' }, { label: 'Library', icon: 'library' },
  { label: 'Live TV', icon: 'tv' }, { label: 'Gaming', icon: 'gaming' },
  { label: 'Front Door', icon: 'doorbell' }, { label: 'Desktop', icon: 'desktop' },
  { label: 'Activity', icon: 'activity' },
]
</script>

<template>
  <div class="studio-preview" role="img" aria-label="Home layout preview">
    <div class="studio-preview-rail" aria-hidden="true">
      <div class="studio-preview-brand"><HomeIcon name="brand" /> NEXUS</div>
      <span v-for="item in menu" :key="item.icon"><HomeIcon :name="item.icon" /> {{ item.label }}</span>
      <span class="studio-preview-settings"><HomeIcon name="pair" /> Settings</span>
    </div>
    <div class="studio-preview-body" aria-hidden="true">
      <div class="studio-preview-wallpaper">
        <ThemeAmbience :scene="appearance.wallpaper" :resolution="0.5"
          :position-x="appearance.wallpaper === 'neon-horizon' ? 1 : 0.5" :position-y="0.53" preview />
      </div>
      <div class="studio-preview-feature">
        <span>Good evening, Alex</span>
        <small>Now featured</small>
        <strong>Neon Horizon</strong>
        <span>Sci-Fi · 2026 · 1h 48m</span>
        <span class="studio-preview-button"><HomeIcon name="play" /> Open Library</span>
      </div>
      <b>Quick access</b>
      <div class="studio-preview-shortcuts">
        <span v-for="item in orderedShortcuts" :key="item.icon"><HomeIcon :name="item.icon" /> {{ item.name }}</span>
      </div>
      <b>Continue watching</b>
      <div class="studio-preview-titles">
        <span v-for="item in previews" :key="item.title"><img :src="item.url" alt="" />{{ item.title }}</span>
      </div>
    </div>
  </div>
</template>
