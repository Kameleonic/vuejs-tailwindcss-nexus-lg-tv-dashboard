<script setup lang="ts">
import { nextTick, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import CapabilityPanels from '../components/CapabilityPanels.vue'
import FeaturedMedia from '../components/FeaturedMedia.vue'
import RecentActivity from '../components/RecentActivity.vue'
import ServiceStatus from '../components/ServiceStatus.vue'
import { useDashboardStore } from '../stores/dashboard'
import { useDoorbellStore } from '../stores/doorbell'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

const auth = useGatewayAuthStore()
const dashboard = useDashboardStore()
const doorbell = useDoorbellStore()
const route = useRoute()
const router = useRouter()

function focusSection(hash: string) {
  if (!hash) return
  document.getElementById(hash.slice(1))?.focus()
}

function openDoorbellLive() {
  void router.push({ path: '/doorbell', query: { autoplay: '1' } })
}

watch(() => route.hash, focusSection, { flush: 'post' })
onMounted(async () => {
  await Promise.all([dashboard.load(), doorbell.fetchStatus()])
  await nextTick()
  focusSection(route.hash)
})
</script>

<template>
  <main class="dashboard">
    <header class="dashboard-header">
      <h1>Dashboard</h1>
      <div class="header-actions">
        <span class="simulator-label" :data-mode="dashboard.dataSource">
          {{ dashboard.dataSource === 'live' ? 'LIVE · LOCAL GATEWAY' : 'SAMPLE DATA' }}
        </span>
        <button
          type="button"
          class="refresh-button"
          data-spatial-focus
          :disabled="dashboard.loadStatus === 'loading'"
          @click="dashboard.load()"
        >
          {{ dashboard.loadStatus === 'loading' ? 'Refreshing…' : 'Refresh' }}
        </button>
      </div>
    </header>
    <div v-if="auth.authState === 'revoked'" class="connection-hint connection-hint-revoked" role="alert">
      <span>Pairing revoked on workstation — Re-pair TV</span>
      <button type="button" class="refresh-button" data-spatial-focus @click="router.push('/pair')">
        Re-pair TV
      </button>
    </div>
    <p v-else-if="auth.authState === 'offline'" class="connection-hint" role="status">
      Gateway sleeping or unreachable — will reconnect automatically
    </p>
    <template v-if="dashboard.snapshot">
      <FeaturedMedia :media="dashboard.snapshot.featuredMedia" :data-mode="dashboard.dataSource" />
      <div class="support-grid">
        <ServiceStatus :services="dashboard.snapshot.services" />
        <RecentActivity :jobs="dashboard.snapshot.activeJobs" :data-mode="dashboard.dataSource" />
      </div>
      <section class="doorbell-summary-card" aria-labelledby="front-door-card-title">
        <div>
          <p class="section-label">Front Door · Eufy C31</p>
          <h2 id="front-door-card-title" class="doorbell-summary-state">
            Status: {{ doorbell.status.state }}
            <span v-if="doorbell.status.batteryPercent !== null" class="doorbell-summary-meta">
              · Battery {{ doorbell.status.batteryPercent }}%
            </span>
          </h2>
        </div>
        <button
          type="button"
          class="feature-button doorbell-summary-btn"
          data-spatial-focus
          @click="openDoorbellLive"
        >
          View Live
        </button>
      </section>
      <CapabilityPanels />
      <p class="snapshot-time">
        {{ dashboard.dataSource === 'live' ? 'Live gateway snapshot' : 'Sample snapshot' }} ·
        <time :datetime="dashboard.snapshot.updatedAt">
          {{ new Date(dashboard.snapshot.updatedAt).toLocaleString([], { timeZone: 'UTC', timeZoneName: 'short' }) }}
        </time>
      </p>
    </template>
    <p v-else-if="dashboard.loadStatus === 'loading'" role="status">Loading sample dashboard…</p>
    <p v-else role="alert">Sample dashboard is unavailable.</p>
  </main>
</template>
