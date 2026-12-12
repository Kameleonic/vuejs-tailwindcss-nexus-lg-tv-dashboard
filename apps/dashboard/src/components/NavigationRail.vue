<script setup lang="ts">
import { useRoute } from 'vue-router'

interface RailItem {
  key: string
  label: string
  icon: string
  to: { path: string; hash?: string }
}

const route = useRoute()
const items: readonly RailItem[] = [
  { key: 'now', label: 'Now', icon: '◈', to: { path: '/', hash: '#now' } },
  { key: 'services', label: 'Services', icon: '▥', to: { path: '/', hash: '#services' } },
  { key: 'activity', label: 'Activity', icon: '≋', to: { path: '/', hash: '#activity' } },
  { key: 'library', label: 'Library', icon: '▤', to: { path: '/library' } },
  { key: 'tv', label: 'Live TV', icon: '▶', to: { path: '/tv' } },
  { key: 'doorbell', label: 'Doorbell', icon: '◉', to: { path: '/doorbell' } },
  { key: 'gaming', label: 'Gaming', icon: '◆', to: { path: '/gaming' } },
  { key: 'desktop', label: 'Desktop', icon: '▢', to: { path: '/desktop' } },
  { key: 'pair', label: 'Pair TV', icon: '⚿', to: { path: '/pair' } },
]

const emit = defineEmits<{ select: [hash: string] }>()

function isCurrent(item: RailItem) {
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
  <aside class="rail">
    <div class="brand">
      <span aria-hidden="true" class="brand-mark">N</span>
      <span>Nexus TV</span>
    </div>

    <nav aria-label="Main navigation" class="rail-nav">
      <RouterLink
        v-for="item in items"
        :key="item.key"
        :to="item.to"
        custom
        v-slot="{ href, navigate }"
      >
        <a
          :href="href"
          :aria-current="isCurrent(item) ? 'location' : undefined"
          data-nav-focus
          data-spatial-focus
          @click="select($event, item, navigate)"
        >
          <span class="nav-icon" aria-hidden="true">{{ item.icon }}</span>
          {{ item.label }}
        </a>
      </RouterLink>
    </nav>

    <div class="rail-help">
      <p><kbd>↑ ↓ ← →</kbd> Navigate</p>
      <p><kbd>Enter</kbd> Select</p>
      <p><kbd>Esc</kbd> Back to menu</p>
    </div>
  </aside>
</template>
