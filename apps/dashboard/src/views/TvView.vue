<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { sampleChannels, tvNotice, type SampleChannel } from '../data/channels'

const root = ref<HTMLElement>()
const selectedId = ref(sampleChannels[0].id)

const selected = computed<SampleChannel>(
  () => sampleChannels.find((channel) => channel.id === selectedId.value) ?? sampleChannels[0],
)

// Enter (or click) selects a channel and updates the sample guide beside it.
function select(channel: SampleChannel) {
  selectedId.value = channel.id
}

// Focus the selected channel on entry so directional keys start inside the list.
onMounted(() => root.value?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus())
</script>

<template>
  <main ref="root" class="dashboard" aria-labelledby="tv-title">
    <header class="dashboard-header">
      <h1 id="tv-title" tabindex="-1">Live TV</h1>
      <span class="simulator-label">SAMPLE DATA · PLAYBACK UNAVAILABLE</span>
    </header>

    <div class="tv-grid">
      <section aria-labelledby="channel-list-title">
        <h2 id="channel-list-title" class="list-heading">Sample channels</h2>
        <ul class="channel-list">
          <li v-for="channel in sampleChannels" :key="channel.id">
            <button
              type="button"
              class="channel-button"
              data-spatial-focus
              :aria-pressed="channel.id === selected.id ? 'true' : 'false'"
              @click="select(channel)"
            >
              <span class="channel-number">{{ channel.number }}</span>
              <span>{{ channel.name }}</span>
            </button>
          </li>
        </ul>
      </section>

      <section class="guide" aria-labelledby="guide-title">
        <p class="section-label">Sample programme guide</p>
        <h2 id="guide-title" class="detail-title">{{ selected.name }}</h2>
        <ol class="guide-list">
          <li v-for="programme in selected.programmes" :key="programme.start + programme.title" class="guide-item">
            <time class="guide-time">{{ programme.start }}</time>
            <div>
              <p class="guide-title">{{ programme.title }}</p>
              <p class="guide-description">{{ programme.description }}</p>
            </div>
          </li>
        </ol>
        <p class="guide-note">Playback is unavailable in this build. No stream is opened.</p>
      </section>
    </div>

    <p class="snapshot-time">{{ tvNotice }}</p>
  </main>
</template>
