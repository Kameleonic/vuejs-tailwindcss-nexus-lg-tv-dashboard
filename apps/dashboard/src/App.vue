<script setup lang="ts">
import { nextTick } from 'vue'
import { RouterView } from 'vue-router'
import NavigationRail from './components/NavigationRail.vue'
import { useSpatialNavigation } from './composables/useSpatialNavigation'

// Single keyboard handler for the whole app; views must not register their own.
useSpatialNavigation()

async function focusSection(hash: string) {
  await nextTick()
  if (!hash) return
  document.getElementById(hash.slice(1))?.focus()
}
</script>

<template>
  <NavigationRail @select="focusSection" />
  <RouterView />
</template>
