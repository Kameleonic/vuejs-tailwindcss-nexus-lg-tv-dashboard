<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import HomeIcon from './HomeIcon.vue'
import { useChannelLogos } from '../composables/useChannelLogos'
import { type RecentChannel, watchedAgo } from '../composables/useIptvRecent'

const props = defineProps<{ channels: RecentChannel[] }>()
const shown = computed(() => props.channels.slice(0, 4))
const now = ref(Date.now())
const { urls: logoUrls, load: loadLogo } = useChannelLogos()
let timer: ReturnType<typeof setInterval> | undefined

watch(shown, (list) => { for (const channel of list) void loadLogo(channel.id) }, { immediate: true })
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 60_000) })
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <section v-if="shown.length" class="home-continue home-iptv-recent" aria-labelledby="continue-iptv">
    <div class="home-media-heading">
      <h2 id="continue-iptv">Continue on IPTV</h2>
      <RouterLink to="/tv/guide" class="home-sample-label" data-spatial-focus>TV Guide</RouterLink>
    </div>
    <ul class="home-quick-grid">
      <li v-for="channel in shown" :key="channel.id">
        <RouterLink :to="{ path: '/tv/guide', query: { channel: channel.id } }" class="home-shortcut home-iptv-channel"
          :aria-label="`Watch ${channel.name}, last watched ${watchedAgo(channel.watchedAt, now).toLocaleLowerCase()}`"
          data-spatial-focus>
          <img v-if="logoUrls[channel.id]" class="home-iptv-logo" :src="logoUrls[channel.id]" alt="" />
          <HomeIcon v-else name="tv" class="home-shortcut-icon" />
          <span class="home-iptv-copy">
            <strong>{{ channel.name }}</strong>
            <small>{{ watchedAgo(channel.watchedAt, now) }}</small>
          </span>
        </RouterLink>
      </li>
    </ul>
  </section>
</template>
