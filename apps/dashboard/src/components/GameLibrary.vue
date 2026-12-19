<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import HomeIcon from './HomeIcon.vue'
import { hostLabel, type Game, type HostState } from '../data/gaming'
import { useGamingLibrary } from '../composables/useGamingLibrary'

const { catalog, loaded, art, phase, message, activeGameId, runningGame, refresh, launch, cancel } = useGamingLibrary()

const emit = defineEmits<{ host: [state: HostState, label: string] }>()

const games = computed(() => catalog.value.games)
watch(catalog, value => emit('host', value.host.state, hostLabel(value)), { immediate: true })
const working = computed(() => phase.value === 'checking' || phase.value === 'waking' || phase.value === 'opening')
const resumable = computed(() => {
  const id = runningGame.value?.id
  return id ? games.value.find(game => game.id === id) ?? null : null
})
const emptyText = computed(() => {
  if (!loaded.value) return 'Loading your games…'
  if (catalog.value.catalog === 'invalid') return 'The game list on the Nexus gateway could not be read. Check the gateway log.'
  if (catalog.value.catalog === 'unconfigured') return 'No game list is set up yet. Add games to the gateway catalogue file.'
  return 'The game list is empty.'
})

function initials(title: string) {
  return title.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase()
}

function choose(game: Game) {
  if (working.value) return
  void launch(game)
}

async function retryStatus() {
  cancel()
  await refresh()
}

// Keep host state current while the screen is open, but never mid-launch: the launch owns it then.
const statusIntervalMs = 15_000
let statusTimer: ReturnType<typeof setInterval> | undefined
function pollStatus() {
  if (!working.value && document.visibilityState !== 'hidden') void refresh()
}

onMounted(() => {
  void refresh()
  statusTimer = setInterval(pollStatus, statusIntervalMs)
  document.addEventListener('visibilitychange', pollStatus)
})
onBeforeUnmount(() => {
  clearInterval(statusTimer)
  document.removeEventListener('visibilitychange', pollStatus)
})
</script>

<template>
  <section class="game-library" aria-labelledby="game-library-title">
    <div class="game-library-heading">
      <h2 id="game-library-title">Games</h2>
      <span class="game-host" :data-state="catalog.host.state">{{ hostLabel(catalog) }}</span>
    </div>

    <ul v-if="games.length" class="game-grid" aria-label="Games on your PC">
      <li v-for="game in games" :key="game.id">
        <button
          type="button"
          class="game-tile"
          :class="{ 'game-tile-active': activeGameId === game.id && working }"
          :aria-busy="activeGameId === game.id && working ? 'true' : 'false'"
          :aria-label="`Play ${game.title}${game.platform ? ` (${game.platform})` : ''}`"
          data-spatial-focus
          @click="choose(game)"
        >
          <img v-if="art[game.id]" class="game-art" :src="art[game.id]" alt="" />
          <span v-else class="game-art game-art-placeholder" aria-hidden="true">{{ initials(game.title) }}</span>
          <span class="game-title">{{ game.title }}</span>
          <span v-if="game.platform" class="game-platform">{{ game.platform }}</span>
        </button>
      </li>
    </ul>
    <p v-else class="game-empty">{{ emptyText }}</p>

    <div v-if="phase !== 'idle'" class="game-launch" :data-phase="phase">
      <p role="status" aria-live="polite">{{ message }}</p>
      <div class="game-launch-actions">
        <button v-if="phase === 'busy' && resumable" type="button" class="game-action game-action-primary" data-spatial-focus @click="launch(resumable)">
          <HomeIcon name="play" /> Resume {{ resumable.title }}
        </button>
        <button v-if="working" type="button" class="game-action" data-spatial-focus @click="cancel">Cancel</button>
        <button v-else type="button" class="game-action" data-spatial-focus @click="retryStatus">Refresh status</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.game-library {
  padding: clamp(18px, 1.8vw, 34px);
  border: 1px solid var(--screen-border);
  border-radius: clamp(12px, 1vw, 20px);
  background: linear-gradient(128deg, #102240, var(--screen-panel) 63%, #071426);
}

.game-library-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: clamp(12px, 1vw, 20px);
}

.game-library-heading h2 { font-size: clamp(23px, 1.85vw, 36px); font-weight: 725; }
.game-host { color: #d1dcec; font-size: clamp(15px, 1vw, 20px); }
.game-host[data-state='free'] { color: var(--teal, #00f1dc); }
.game-host[data-state='offline'] { color: #ffd1b1; }

.game-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(clamp(112px, 7.6vw, 150px), 1fr));
  gap: clamp(12px, 1vw, 20px);
  margin: 0;
  padding: 0;
  list-style: none;
}

.game-tile {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  padding: 0 0 10px;
  border: 2px solid transparent;
  border-radius: 10px;
  background: #0b1a30;
  color: #f5faff;
  text-align: left;
  overflow: hidden;
  transition: transform 120ms ease, border-color 120ms ease;
}

.game-tile:focus-visible, .game-tile:hover { border-color: var(--teal, #00f1dc); transform: scale(1.04); outline: none; }
.game-tile-active { border-color: var(--teal, #00f1dc); }

.game-art {
  display: block;
  width: 100%;
  aspect-ratio: 2 / 3;
  object-fit: cover;
  background: #172a47;
}

.game-art-placeholder {
  display: grid;
  place-items: center;
  color: var(--teal, #00f1dc);
  font-size: clamp(26px, 2.1vw, 42px);
  font-weight: 750;
  letter-spacing: 0.04em;
}

.game-title, .game-platform { padding: 0 10px; }
.game-title { font-size: clamp(15px, 1.02vw, 20px); font-weight: 650; line-height: 1.2; }
.game-platform { color: #9fb2cc; font-size: clamp(13px, 0.85vw, 16px); }
.game-empty { color: #d1dcec; }

.game-launch {
  /* Message above left-aligned actions, so Down from a tile reaches them before the side rail. */
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  margin-top: clamp(14px, 1.1vw, 22px);
  padding: 12px 16px;
  border-radius: 8px;
  background: #0b1a30;
  color: #f5faff;
}

.game-launch[data-phase='error'] { color: #ffd1b1; }
.game-launch p { margin: 0; }
.game-launch-actions { display: flex; flex-wrap: wrap; gap: 10px; }

.game-action {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: clamp(40px, 3vw, 56px);
  padding: 0 clamp(12px, 1.2vw, 22px);
  border: 1px solid #647d9b;
  border-radius: 8px;
  background: #172a47;
  color: #f5faff;
  font-size: clamp(15px, 1vw, 20px);
  font-weight: 650;
}

.game-action svg { width: 1.2em; }
.game-action-primary { border-color: var(--teal, #00f1dc); background: var(--teal, #00f1dc); color: #071422; }
.game-action-primary:hover { filter: brightness(1.14); }

@media (prefers-reduced-motion: reduce) {
  .game-tile { transition: none; }
  .game-tile:focus-visible, .game-tile:hover { transform: none; }
}
</style>
