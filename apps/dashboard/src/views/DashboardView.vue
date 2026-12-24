<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import CapabilityPanels from '../components/CapabilityPanels.vue'
import FeaturedMedia from '../components/FeaturedMedia.vue'
import HeaderWeather from '../components/HeaderWeather.vue'
import HomeContinueWatching from '../components/HomeContinueWatching.vue'
import HomeIcon from '../components/HomeIcon.vue'
import HomeIptvRecent from '../components/HomeIptvRecent.vue'
import HomeQuickAccess from '../components/HomeQuickAccess.vue'
import HomeSupportIcon from '../components/HomeSupportIcon.vue'
import LivingSky from '../components/LivingSky.vue'
import ThemeAmbience from '../components/ThemeAmbience.vue'
import { appearance } from '../data/appearance'
import { doorbellSummary } from '../data/doorbellText'
import RecentActivity from '../components/RecentActivity.vue'
import ServiceStatus from '../components/ServiceStatus.vue'
import { useIptvRecent, watchedAgo } from '../composables/useIptvRecent'
import { useDashboardStore } from '../stores/dashboard'
import { useDoorbellStore } from '../stores/doorbell'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

const auth = useGatewayAuthStore()
const dashboard = useDashboardStore()
const doorbell = useDoorbellStore()
const route = useRoute()
const router = useRouter()
const greeting = ref(localGreeting())
const { channels: recentChannels } = useIptvRecent()
const now = ref(Date.now())
// Recently watched IPTV channels lead the activity list; each one links back into the guide.
const activity = computed(() => [
  ...recentChannels.value.slice(0, 3).map((channel) => ({
    id: `iptv:${channel.id}`,
    label: `Watched ${channel.name}`,
    detail: watchedAgo(channel.watchedAt, now.value),
    source: 'iptv',
    to: { path: '/tv/guide', query: { channel: channel.id } },
  })),
  ...(dashboard.snapshot?.activeJobs ?? []),
])
const liveMedia = computed(() => dashboard.dataSource === 'live' ? dashboard.snapshot?.featuredMedia : undefined)
let greetingTimer: ReturnType<typeof setInterval> | undefined

function localGreeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function focusSection(hash: string) {
  if (!hash) return
  document.getElementById(hash.slice(1))?.focus()
}

const doorbellUsable = computed(() => doorbell.setup === 'ready' || doorbell.setup === 'demo')
const updatedTime = computed(() => dashboard.snapshot
  ? new Date(dashboard.snapshot.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')
const sourceLabel = computed(() => {
  if (auth.authState === 'revoked') return 'Not paired'
  if (dashboard.stale) return `Last update ${updatedTime.value}`
  if (dashboard.dataSource === 'live') return 'Local gateway'
  if (dashboard.dataSource === 'sample') return 'Sample data'
  return dashboard.loadStatus === 'loading' ? 'Connecting…' : "Can't reach Nexus"
})

function openDoorbellLive() {
  void router.push(doorbell.canView ? { path: '/doorbell', query: { autoplay: '1' } } : '/doorbell')
}

async function returnToHomeTop() {
  if (route.hash) await router.replace({ path: '/', query: route.query })
  window.scrollTo(0, 0)
  document.querySelector<HTMLElement>('.home-feature-primary')?.focus({ preventScroll: true })
}

function refreshSnapshot() {
  if (dashboard.loadStatus !== 'loading') void dashboard.load()
}

watch(() => route.hash, focusSection, { flush: 'post' })
onMounted(async () => {
  greetingTimer = setInterval(() => {
    greeting.value = localGreeting()
    now.value = Date.now()
  }, 60_000)
  await Promise.all([dashboard.load(), doorbell.fetchStatus()])
  await nextTick()
  focusSection(route.hash)
})
onBeforeUnmount(() => clearInterval(greetingTimer))
</script>

<template>
  <main class="dashboard nexus-home" :data-mode="dashboard.dataSource">
    <div class="home-art" aria-hidden="true">
      <ThemeAmbience :scene="appearance.wallpaper"
        :position-x="appearance.wallpaper === 'neon-horizon' ? 1 : 0.5" :position-y="0.53" />
      <LivingSky />
    </div>
    <header class="home-header">
      <span class="home-source">
        <HomeIcon name="wifi" />
        {{ sourceLabel }}
      </span>
      <HeaderWeather />
    </header>
    <h1 class="home-greeting">{{ greeting }}{{ dashboard.dataSource === 'sample' ? ', Alex' : '' }}</h1>
    <FeaturedMedia v-if="dashboard.snapshot" :media="liveMedia" :sample="dashboard.dataSource === 'sample'" />
    <p v-else-if="dashboard.loadStatus === 'loading'" class="home-loading" role="status">Loading home…</p>
    <p v-else class="home-loading" role="alert">{{ auth.authState === 'revoked' ? 'This TV is no longer paired with Nexus.' : "Can't reach Nexus. Check that the Nexus PC is on." }}</p>
    <HomeQuickAccess />
    <HomeIptvRecent :channels="recentChannels" />
    <HomeContinueWatching v-if="dashboard.snapshot && dashboard.dataSource === 'sample'" />
    <section class="home-support" aria-labelledby="gateway-overview">
      <header class="home-support-bar">
        <h2 id="gateway-overview">Gateway overview</h2>
        <div class="home-support-controls">
          <RouterLink to="/mission" class="refresh-button home-services" data-spatial-focus>
            <HomeIcon name="mission" /> Mission Control
          </RouterLink>
          <RouterLink v-if="dashboard.snapshot" :to="{ path: '/', hash: '#services' }" class="refresh-button home-services" data-spatial-focus>
            <HomeSupportIcon name="services" /> Services
          </RouterLink>
          <button type="button" class="refresh-button" data-spatial-focus
            :aria-disabled="dashboard.loadStatus === 'loading'" @click="refreshSnapshot">
            <HomeSupportIcon name="refresh" /> {{ dashboard.loadStatus === 'loading' ? 'Refreshing…' : 'Refresh' }}
          </button>
        </div>
      </header>
      <div v-if="auth.authState === 'revoked'" class="connection-hint connection-hint-revoked" role="alert">
        <span><HomeSupportIcon name="alert" /> Pairing revoked on workstation</span>
        <button type="button" class="refresh-button" data-spatial-focus @click="router.push('/pair')">
          Re-pair TV
        </button>
      </div>
      <p v-else-if="auth.authState === 'offline'" class="connection-hint" role="status">
        <span><HomeSupportIcon name="alert" /> Gateway sleeping or unreachable. Reconnecting automatically.
          <template v-if="dashboard.stale">Showing the last update, from {{ updatedTime }}.</template></span>
      </p>
      <template v-if="dashboard.snapshot">
        <div class="support-grid">
          <ServiceStatus :services="dashboard.snapshot.services" />
          <RecentActivity :jobs="activity" :data-mode="dashboard.snapshot.dataMode" />
        </div>
        <section class="doorbell-summary-card" aria-labelledby="front-door-card-title">
          <svg class="home-doorbell-art" viewBox="0 0 640 170" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <path d="M20 160 194 44 244 72 316 20 414 96 483 44 626 154M150 170V86m62 84V77m65 93V45m58 125V35m52 135V74m63 96V70m67 100V64m62 106V119" />
            <path d="M0 158Q191 106 388 140T650 110M0 168Q191 124 388 151T650 121M0 178Q191 138 388 162T650 132" />
          </svg>
          <div class="home-doorbell-label">
            <HomeIcon name="doorbell" class="home-doorbell-icon" />
            <div>
              <h2 id="front-door-card-title">Front Door <span v-if="doorbell.setup === 'ready'">· Eufy C31</span></h2>
              <p class="doorbell-summary-state">
                <span class="sr-only">Status</span>
                <span class="home-doorbell-state" :data-state="doorbell.status.state">{{ doorbellSummary(doorbell.setup, doorbell.status.state) }}</span>
                <span v-if="doorbellUsable && doorbell.status.batteryPercent !== null" class="doorbell-summary-meta">
                  · Battery {{ doorbell.status.batteryPercent }}%
                </span>
              </p>
              <p v-if="doorbell.ringNotice" class="doorbell-ring-notice" role="status">{{ doorbell.ringNotice }}</p>
            </div>
          </div>
          <button
            type="button"
            class="feature-button doorbell-summary-btn"
            data-spatial-focus
            @click="openDoorbellLive"
          >
            <HomeIcon :name="doorbell.canView ? 'play' : 'doorbell'" /> {{ doorbell.canView ? 'View Live' : 'Open Front Door' }}
          </button>
        </section>
        <CapabilityPanels v-if="dashboard.dataSource === 'sample'" />
        <footer class="home-support-footer">
          <p class="snapshot-time">
            <HomeSupportIcon name="clock" />
            <span>{{ dashboard.stale ? 'Last update received' : dashboard.dataSource === 'live' ? 'Live gateway snapshot' : 'Sample snapshot' }} ·
              <time :datetime="dashboard.snapshot.updatedAt">
                {{ new Date(dashboard.snapshot.updatedAt).toLocaleString([], { timeZone: 'UTC', timeZoneName: 'short' }) }}
              </time>
            </span>
          </p>
          <button type="button" class="refresh-button" data-spatial-focus @click="returnToHomeTop">
            <HomeSupportIcon name="up" /> Back to top
          </button>
        </footer>
      </template>
    </section>
  </main>
</template>
