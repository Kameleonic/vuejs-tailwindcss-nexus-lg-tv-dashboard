<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import HomeIcon from '../components/HomeIcon.vue'
import { useIptv } from '../composables/useIptv'
import { refreshFailure, refreshOptions, useIptvProviders, type Provider } from '../composables/useIptvProviders'

const { channels, groups, snapshot, busy, checked, error, refresh } = useIptv()
const providerState = useIptvProviders()
const heading = ref<HTMLElement>()
const pendingDelete = ref('')
const newName = ref('')
const newPlaylist = ref('')
const newGuide = ref('')
const newRefresh = ref<number>(12)
const newPlayback = ref(false)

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

function summary(provider: Provider) {
  const parts = [provider.enabled ? 'Enabled' : 'Disabled']
  parts.push(provider.sourceConfigured ? 'Playlist stored privately' : 'No playlist source')
  parts.push(`Refresh every ${provider.refreshHours} h`)
  parts.push(provider.playback ? 'Playback on' : 'Playback off')
  return parts.join(' · ')
}

function lastRefresh(provider: Provider) {
  return provider.lastRefreshAt ? `Last refreshed ${format.format(Date.parse(provider.lastRefreshAt))}` : 'Not refreshed yet'
}

async function addProvider() {
  const name = newName.value.trim()
  const playlistUrl = newPlaylist.value.trim()
  const guideUrl = newGuide.value.trim()
  // Clear the URL fields first so the address does not stay in the DOM after submit.
  newPlaylist.value = ''
  newGuide.value = ''
  await providerState.create({
    name,
    playlistUrl,
    guideUrl: guideUrl || null,
    refreshHours: newRefresh.value,
    playback: newPlayback.value,
  })
  if (!providerState.error.value) {
    newName.value = ''
    newPlayback.value = false
  }
}

function toggle(provider: Provider) {
  return providerState.update(provider.id, { enabled: !provider.enabled })
}

function togglePlayback(provider: Provider) {
  return providerState.update(provider.id, { playback: !provider.playback })
}

function askDelete(provider: Provider) {
  pendingDelete.value = pendingDelete.value === provider.id ? '' : provider.id
}

async function confirmDelete(provider: Provider) {
  pendingDelete.value = ''
  await providerState.remove(provider.id)
}

onMounted(() => {
  heading.value?.focus()
  void providerState.load()
})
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

    <section aria-labelledby="provider-list">
      <h2 id="provider-list"><HomeIcon name="tv" /> Providers</h2>
      <p>Playlist and guide addresses are stored on the gateway and are not shown again after you save them.</p>
      <p v-if="providerState.error.value" role="alert">{{ providerState.error.value }}</p>
      <p v-if="!providerState.providers.value.length && !providerState.busy.value">No providers yet. Add one below.</p>
      <ul class="provider-list">
        <li v-for="provider in providerState.providers.value" :key="provider.id" class="provider-item">
          <h3>{{ provider.name }}</h3>
          <p>{{ summary(provider) }}</p>
          <p>{{ lastRefresh(provider) }}</p>
          <p v-if="refreshFailure(provider.lastError)" role="status">{{ refreshFailure(provider.lastError) }}</p>
          <div class="provider-actions">
            <button type="button" data-spatial-focus :disabled="providerState.busy.value || !provider.sourceConfigured"
              @click="providerState.refreshNow(provider.id)">Refresh now</button>
            <button type="button" data-spatial-focus :disabled="providerState.busy.value"
              @click="toggle(provider)">{{ provider.enabled ? 'Disable' : 'Enable' }}</button>
            <button type="button" data-spatial-focus :disabled="providerState.busy.value"
              @click="togglePlayback(provider)">{{ provider.playback ? 'Turn playback off' : 'Turn playback on' }}</button>
            <button type="button" data-spatial-focus :disabled="providerState.busy.value"
              @click="askDelete(provider)">{{ pendingDelete === provider.id ? 'Cancel delete' : 'Delete' }}</button>
            <button v-if="pendingDelete === provider.id" type="button" data-spatial-focus class="danger"
              :disabled="providerState.busy.value" @click="confirmDelete(provider)">Confirm delete</button>
          </div>
        </li>
      </ul>

      <form class="provider-form" aria-labelledby="add-provider" @submit.prevent="addProvider">
        <h3 id="add-provider">Add a provider</h3>
        <label>Name
          <input v-model="newName" name="name" type="text" maxlength="80" required autocomplete="off" data-spatial-focus />
        </label>
        <label>Playlist address (M3U)
          <input v-model="newPlaylist" name="playlist" type="url" required autocomplete="off" spellcheck="false" data-spatial-focus />
        </label>
        <label>Guide address (XMLTV, optional)
          <input v-model="newGuide" name="guide" type="url" autocomplete="off" spellcheck="false" data-spatial-focus />
        </label>
        <label>Refresh every
          <select v-model.number="newRefresh" name="refresh" data-spatial-focus>
            <option v-for="hours in refreshOptions" :key="hours" :value="hours">{{ hours === 168 ? 'week' : hours + ' h' }}</option>
          </select>
        </label>
        <label class="provider-check">
          <input v-model="newPlayback" name="playback" type="checkbox" data-spatial-focus />
          Allow channel playback (HLS only)
        </label>
        <button type="submit" data-spatial-focus :disabled="providerState.busy.value">Add provider</button>
      </form>
      <p v-if="providerState.busy.value" role="status">Saving…</p>
    </section>
  </main>
</template>

<style scoped>
.providers section { max-width: 1180px; padding: 1.6vw 2vw; margin-top: 1.4vw; border: 1px solid #355071; border-radius: 1vw; background: linear-gradient(115deg,#102440,#0b1629 65%,#231735); }
.providers h2, .providers nav { display: flex; align-items: center; gap: .7em; flex-wrap: wrap; }
.providers h2 { font-size: clamp(22px,2vw,38px); }
.providers h3 { font-size: clamp(18px,1.5vw,28px); margin: .3em 0; }
.providers svg { width: 1.3em; color: #ff84cf; }
.providers p, .providers dl, .providers nav, .providers label { font-size: clamp(15px,1.18vw,23px); }
.providers p { color: #c2d6ea; margin: .55em 0; }
.providers [role=alert] { color: #ffb1db; }
.providers dl { display: grid; grid-template-columns: repeat(5,1fr); margin: 1.2em 0; gap: 1em; }
.providers dd { margin: .15em 0 0; color: #6cf6ed; font-size: 2em; font-weight: 700; }
.providers nav { margin-top: 1.2em; }
.providers a, .providers button, .providers input, .providers select { border: 1px solid #516a89; border-radius: 9px; color: white; background: #112740; font: inherit; padding: .75em 1em; }
.providers nav a:first-child { background: #6cf6ed; color: #081326; font-weight: 700; }
.providers button:disabled { opacity: .5; }
.providers button.danger { border-color: #ff84cf; color: #ffb1db; }
.provider-list { list-style: none; padding: 0; margin: 0; }
.provider-item { padding: .8em 0; border-top: 1px solid #2b4663; }
.provider-actions { display: flex; flex-wrap: wrap; gap: .6em; margin-top: .6em; }
.provider-form { display: grid; gap: .8em; margin-top: 1.4em; max-width: 46em; }
.provider-form label { display: grid; gap: .35em; color: #c2d6ea; }
.provider-form .provider-check { display: flex; align-items: center; gap: .6em; }
.provider-form input[type=text], .provider-form input[type=url] { width: 100%; box-sizing: border-box; }
.provider-form button { justify-self: start; background: #6cf6ed; color: #081326; font-weight: 700; }
@media (max-width: 700px) { .providers dl { grid-template-columns: repeat(2,1fr); } }
</style>
