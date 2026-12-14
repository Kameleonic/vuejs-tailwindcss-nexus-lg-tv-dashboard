<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import HomeIcon from '../components/HomeIcon.vue'
import { useIptv } from '../composables/useIptv'

const { channels, groups, snapshot, busy, checked, error, refresh } = useIptv()
const heading = ref<HTMLElement>()
const metrics = computed(() => [
  ['Channels', channels.value.length],
  ['Categories', groups.value.length],
  ['HLS sources', channels.value.filter(item => item.playable).length],
  ['With listings', channels.value.filter(item => item.hasGuide).length],
  ['On now', channels.value.filter(item => item.now).length],
] as const)
const format = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
})
onMounted(() => heading.value?.focus())
</script>

<template>
  <main class="dashboard nexus-screen providers" aria-labelledby="screen-title">
    <ScreenHeader title="IPTV providers" icon="tv" />
    <section aria-labelledby="local-playlist">
      <h2 ref="heading" id="local-playlist" tabindex="-1"><HomeIcon name="tv" /> Local playlist</h2>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-else-if="snapshot?.importedAt">
        <p>Imported {{ format.format(Date.parse(snapshot.importedAt)) }} · {{ snapshot.programmeCount.toLocaleString('en-GB') }} programme listings</p>
        <dl>
          <div v-for="[label, value] in metrics" :key="label">
            <dt>{{ label }}</dt><dd>{{ value.toLocaleString('en-GB') }}</dd>
          </div>
        </dl>
        <p v-if="!snapshot.guideEnd">No guide matches. Import an XMLTV file on the gateway.</p>
        <p v-else-if="snapshot.guideEnd <= checked" role="alert">Listings have expired. Import a newer XMLTV file on the gateway.</p>
        <p v-else>Last listing ends {{ format.format(snapshot.guideEnd) }}. Coverage varies by channel.</p>
      </template>
      <p v-else-if="!busy">Import an M3U playlist on the gateway, then reload the guide here.</p>
      <p role="status">{{ busy ? 'Reading gateway…' : checked && !error ? 'Last checked ' + new Date(checked).toLocaleTimeString('en-GB') : '' }}</p>
      <nav aria-label="Guide controls">
        <RouterLink to="/tv/guide" data-spatial-focus>Channel guide</RouterLink>
        <button data-spatial-focus :aria-disabled="busy" @click="refresh">Reload from gateway</button>
        <RouterLink to="/settings" data-spatial-focus>Back to Settings</RouterLink>
      </nav>
    </section>
  </main>
</template>

<style scoped>
.providers section { max-width: 1180px; padding: 1.6vw 2vw; border: 1px solid #355071; border-radius: 1vw; background: linear-gradient(115deg,#102440,#0b1629 65%,#231735); }
.providers h2, .providers nav { display: flex; align-items: center; gap: .7em; flex-wrap: wrap; }
.providers h2 { font-size: clamp(22px,2vw,38px); }
.providers svg { width: 1.3em; color: #ff84cf; }
.providers p, .providers dl, .providers nav { font-size: clamp(15px,1.18vw,23px); }
.providers p { color: #c2d6ea; margin: .55em 0; }
.providers [role=alert] { color: #ffb1db; }
.providers dl { display: grid; grid-template-columns: repeat(5,1fr); margin: 1.2em 0; gap: 1em; }
.providers dd { margin: .15em 0 0; color: #6cf6ed; font-size: 2em; font-weight: 700; }
.providers nav { margin-top: 1.2em; }
.providers a, .providers button { border: 1px solid #516a89; border-radius: 9px; color: white; background: #112740; font: inherit; padding: .75em 1em; }
.providers nav a:first-child { background: #6cf6ed; color: #081326; font-weight: 700; }
@media (max-width: 700px) { .providers dl { grid-template-columns: repeat(2,1fr); } }
</style>
