<script setup lang="ts">
import { nextTick, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import CapabilityPanels from '../components/CapabilityPanels.vue'
import FeaturedMedia from '../components/FeaturedMedia.vue'
import RecentActivity from '../components/RecentActivity.vue'
import ServiceStatus from '../components/ServiceStatus.vue'
import { useDashboardStore } from '../stores/dashboard'

const dashboard = useDashboardStore()
const route = useRoute()

function focusSection(hash: string) {
  if (!hash) return
  document.getElementById(hash.slice(1))?.focus()
}

watch(() => route.hash, focusSection, { flush: 'post' })
onMounted(async () => {
  await dashboard.load()
  await nextTick()
  focusSection(route.hash)
})
</script>

<template>
  <main class="dashboard">
    <header class="dashboard-header">
      <h1>Dashboard</h1>
      <span class="simulator-label">SIMULATOR · SAMPLE DATA</span>
    </header>
    <template v-if="dashboard.snapshot">
      <FeaturedMedia :media="dashboard.snapshot.featuredMedia" />
      <div class="support-grid">
        <ServiceStatus :services="dashboard.snapshot.services" />
        <RecentActivity :jobs="dashboard.snapshot.activeJobs" />
      </div>
      <CapabilityPanels />
      <p class="snapshot-time">
        Sample snapshot · <time :datetime="dashboard.snapshot.updatedAt">
          {{ new Date(dashboard.snapshot.updatedAt).toLocaleString([], { timeZone: 'UTC', timeZoneName: 'short' }) }}
        </time>
      </p>
    </template>
    <p v-else-if="dashboard.loadStatus === 'loading'" role="status">Loading sample dashboard…</p>
    <p v-else role="alert">Sample dashboard is unavailable.</p>
  </main>
</template>
