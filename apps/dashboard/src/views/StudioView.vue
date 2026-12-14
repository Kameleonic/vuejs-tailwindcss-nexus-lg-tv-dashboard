<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import HomeIcon from '../components/HomeIcon.vue'
import HomeSupportIcon from '../components/HomeSupportIcon.vue'
import StudioPreview from '../components/StudioPreview.vue'
import { appearance, appearanceThemes, idleOptions, orderedShortcuts, resetAppearance, wallpaperUrl } from '../data/appearance'
import './studio.css'

const router = useRouter()
const sections = [
  { key: 'theme', label: 'Theme', icon: 'theme' },
  { key: 'wallpaper', label: 'Wallpaper', icon: 'wallpaper' },
  { key: 'shortcuts', label: 'Quick access', icon: 'library' },
  { key: 'motion', label: 'Motion', icon: 'play' },
  { key: 'ambient', label: 'Ambient display', icon: 'clock' },
] as const
const selected = ref<typeof sections[number]['key']>('theme')
const rail = ref<HTMLElement>()
const shortcutsPanel = ref<HTMLElement>()
const status = ref('')

function selectAppearance(value: string) {
  if (selected.value === 'theme') appearance.theme = value
  appearance.wallpaper = value
  status.value = ''
}

async function moveShortcut(index: number, direction: number) {
  const destination = index + direction
  const ordered = [...appearance.shortcuts]
  if (destination < 0 || destination >= ordered.length) return
  const moved = ordered[index]
  ordered[index] = ordered[destination]
  ordered[destination] = moved
  appearance.shortcuts = ordered
  status.value = `Shortcut moved to position ${destination + 1}.`
  await nextTick()
  shortcutsPanel.value?.querySelector<HTMLElement>(`[data-move="${moved}:${direction}"]`)?.focus()
}

function reset() {
  resetAppearance()
  status.value = 'Appearance reset to defaults.'
}

function previewAmbient() {
  window.dispatchEvent(new CustomEvent('nexus:ambient-preview'))
}

function backKey(event: KeyboardEvent) {
  if (!['Escape', 'Backspace', 'BrowserBack', 'GoBack'].includes(event.key) && event.keyCode !== 461) return
  event.preventDefault()
  event.stopPropagation()
  void router.push('/settings')
}

onMounted(async () => {
  document.documentElement.classList.add('studio-route')
  await nextTick()
  rail.value?.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true })
})
onBeforeUnmount(() => document.documentElement.classList.remove('studio-route'))
</script>

<template>
  <div class="studio" @keydown="backKey">
    <aside ref="rail" class="studio-rail">
      <div class="studio-brand"><HomeIcon name="brand" /> <span>NEXUS</span></div>
      <nav aria-label="Studio sections" class="studio-nav">
        <button v-for="section in sections" :key="section.key" type="button"
          :aria-current="section.key === selected ? 'location' : undefined"
          data-nav-focus data-spatial-focus @click="selected = section.key; status = ''">
          <svg v-if="section.icon === 'theme'" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M16 3a13 13 0 1 0 0 26c4 0 5-3 3-5s-1-4 3-4h3c7 0 6-17-9-17Z" />
            <circle cx="10" cy="12" r="1.1" /><circle cx="16" cy="8" r="1.1" /><circle cx="23" cy="11" r="1.1" /><circle cx="8" cy="19" r="1.1" />
          </svg>
          <svg v-else-if="section.icon === 'wallpaper'" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <rect x="2" y="4" width="28" height="24" rx="3" /><circle cx="23" cy="11" r="2" /><path d="m2 25 9-10 7 7 4-4 8 8" />
          </svg>
          <HomeSupportIcon v-else-if="section.icon === 'clock'" name="clock" />
          <HomeIcon v-else :name="section.icon" />
          {{ section.label }}
        </button>
      </nav>
      <RouterLink to="/settings" class="studio-back" data-spatial-focus><HomeIcon name="pair" /> Back to Settings</RouterLink>
    </aside>
    <main class="studio-main" aria-labelledby="studio-title">
      <header class="studio-hero" :style="{ '--studio-wallpaper': `url('${wallpaperUrl}')` }">
        <div class="studio-hero-copy">
          <div class="studio-brand"><HomeIcon name="brand" /> <span>NEXUS</span></div>
          <h1 id="studio-title">Customisation Studio</h1>
          <p>Personalise your Nexus TV experience with themes, wallpapers, quick access and motion.</p>
        </div>
        <StudioPreview />
      </header>

      <section v-if="selected === 'theme' || selected === 'wallpaper'" class="studio-options" :aria-label="selected === 'theme' ? 'Themes' : 'Wallpapers'">
        <button v-for="theme in appearanceThemes" :key="theme.id" type="button" class="studio-theme"
          :aria-pressed="appearance[selected] === theme.id" data-spatial-focus @click="selectAppearance(theme.id)">
          <img :src="theme.url" alt="" />
          <span v-if="appearance[selected] === theme.id" class="studio-selected" aria-hidden="true">✓</span>
          <span class="studio-theme-caption">
            {{ theme.name }}
            <span class="studio-swatches" aria-hidden="true"><i v-for="color in theme.colors" :key="color" :style="{ backgroundColor: color }"></i></span>
          </span>
        </button>
      </section>

      <section v-else-if="selected === 'shortcuts'" ref="shortcutsPanel" class="studio-panel" aria-labelledby="studio-shortcuts-title">
        <h2 id="studio-shortcuts-title">Quick access order</h2>
        <ol class="studio-shortcuts">
          <li v-for="(shortcut, index) in orderedShortcuts" :key="shortcut.icon">
            <HomeIcon :name="shortcut.icon" />
            <span>{{ shortcut.name }}</span>
            <button type="button" data-spatial-focus :aria-label="`Move ${shortcut.name} up`"
              :data-move="`${shortcut.icon}:-1`" :aria-disabled="index === 0" @click="moveShortcut(index, -1)">↑</button>
            <button type="button" data-spatial-focus :aria-label="`Move ${shortcut.name} down`"
              :data-move="`${shortcut.icon}:1`" :aria-disabled="index === orderedShortcuts.length - 1" @click="moveShortcut(index, 1)">↓</button>
          </li>
        </ol>
      </section>

      <section v-else-if="selected === 'motion'" class="studio-panel" aria-labelledby="studio-motion-title">
        <h2 id="studio-motion-title">Motion</h2>
        <p>Control interface animations and the animated layers of the wallpaper.</p>
        <div class="studio-controls">
          <button type="button" role="switch" :aria-checked="appearance.motion" data-spatial-focus @click="appearance.motion = !appearance.motion">
            Interface motion <span>{{ appearance.motion ? 'On' : 'Off' }}</span>
          </button>
          <button type="button" role="switch" :aria-checked="appearance.living" data-spatial-focus @click="appearance.living = !appearance.living">
            Living wallpaper <span>{{ appearance.living ? 'On' : 'Off' }}</span>
          </button>
        </div>
      </section>

      <section v-else class="studio-panel" aria-labelledby="studio-idle-title">
        <h2 id="studio-idle-title">Ambient display</h2>
        <p>Choose how long Nexus TV stays idle before opening the ambient display.</p>
        <div class="studio-controls" aria-label="Idle time">
          <button v-for="minutes in idleOptions" :key="minutes" type="button" :aria-pressed="appearance.idleMinutes === minutes"
            data-spatial-focus @click="appearance.idleMinutes = minutes">{{ minutes ? `${minutes} min` : 'Off' }}</button>
        </div>
        <button type="button" class="studio-preview-action" data-spatial-focus @click="previewAmbient">Preview ambient display</button>
      </section>

      <footer class="studio-footer">
        <p role="status">{{ status }}</p>
        <button type="button" data-spatial-focus @click="reset"><HomeSupportIcon name="refresh" /> Reset to defaults</button>
      </footer>
    </main>
  </div>
</template>
