<script setup lang="ts">
import { useRoute } from 'vue-router'
import HomeIcon from './HomeIcon.vue'

interface RailItem {
  key: string
  label: string
  to: { path: string; hash?: string }
}

const route = useRoute()
const items: readonly RailItem[] = [
  { key: 'home', label: 'Home', to: { path: '/', hash: '#now' } },
  { key: 'library', label: 'Library', to: { path: '/library' } },
  { key: 'tv', label: 'Live TV', to: { path: '/tv' } },
  { key: 'gaming', label: 'Gaming', to: { path: '/gaming' } },
  { key: 'doorbell', label: 'Front Door', to: { path: '/doorbell' } },
  { key: 'iot', label: 'IoT Home', to: { path: '/iot' } },
  { key: 'desktop', label: 'Desktop', to: { path: '/desktop' } },
  { key: 'activity', label: 'Activity', to: { path: '/', hash: '#activity' } },
  { key: 'music', label: 'Music', to: { path: '/music' } },
  { key: 'mission', label: 'Mission Control', to: { path: '/mission' } },
  { key: 'pair', label: 'Settings', to: { path: '/settings' } },
]

const emit = defineEmits<{ select: [hash: string] }>()

function isCurrent(item: RailItem) {
  if (item.key === 'tv' && route.path === '/tv/guide') return true
  if (item.key === 'pair' && route.path.startsWith('/settings/')) return true
  if (route.path !== item.to.path) return false
  return item.to.hash === undefined || (route.hash || '#now') === item.to.hash
}

async function select(event: MouseEvent, item: RailItem, navigate: (event: MouseEvent) => Promise<unknown>) {
  await navigate(event)
  const hash = item.to.hash
  if (hash && event.defaultPrevented && route.hash === hash) emit('select', hash)
}
</script>

<template>
  <aside class="rail nexus-rail">
    <div class="brand nexus-brand" aria-label="Nexus TV">
      <HomeIcon name="brand" />
      <span>NEXUS</span>
    </div>
    <nav aria-label="Main navigation" class="rail-nav nexus-nav">
      <RouterLink v-for="item in items" :key="item.key" :to="item.to" custom v-slot="{ href, navigate }">
        <a
          :class="{ 'nexus-settings': item.key === 'pair' }"
          :href="href"
          :aria-current="isCurrent(item) || (item.key === 'pair' && route.path === '/pair') ? 'location' : undefined"
          data-nav-focus
          data-spatial-focus
          @click="select($event, item, navigate)"
        >
          <HomeIcon :name="item.key" class="nexus-nav-icon" />
          {{ item.label }}
        </a>
      </RouterLink>
    </nav>
  </aside>
</template>
