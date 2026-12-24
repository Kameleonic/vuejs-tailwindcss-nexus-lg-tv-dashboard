<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import HomeIcon from '../components/HomeIcon.vue'
import HomeSupportIcon from '../components/HomeSupportIcon.vue'
import StudioPreview from '../components/StudioPreview.vue'
import ThemeAmbience from '../components/ThemeAmbience.vue'
import { scenes, isSceneId } from '../ambience/scenes'
import { appearance, appearanceThemes, currentTheme, idleOptions, orderedShortcuts, resetAppearance, wallpaperUrl } from '../data/appearance'
import { isBackKey, unlessSteppedBack } from '../composables/useBackLayer'
import './studio.css'

const router = useRouter()
const sections = [
  { key: 'theme', label: 'Theme', icon: 'theme' },
  { key: 'wallpaper', label: 'Background', icon: 'wallpaper' },
  { key: 'shortcuts', label: 'Quick access', icon: 'library' },
  { key: 'motion', label: 'Animation', icon: 'play' },
  { key: 'ambient', label: 'Ambient screen', icon: 'clock' },
] as const
const selected = ref<typeof sections[number]['key']>('theme')
const rail = ref<HTMLElement>()
const shortcutsPanel = ref<HTMLElement>()
const status = ref('')
const wallpaperTheme = computed(() => appearanceThemes.find(({ id }) => id === appearance.wallpaper) ?? appearanceThemes[0])
const sceneLabel = (id: string) => isSceneId(id) ? scenes[id].label : ''
const gridCopy = computed(() => selected.value === 'theme'
  ? { title: 'Theme', copy: 'Sets the accent colours across Nexus and switches to its matching animated background.' }
  : { title: 'Background', copy: 'Choose a different animated background and keep your current theme colours.' })

function selectAppearance(value: string) {
  if (selected.value === 'theme') appearance.theme = value
  appearance.wallpaper = value
  const name = appearanceThemes.find(({ id }) => id === value)?.name ?? ''
  status.value = selected.value === 'theme' ? `${name} theme applied.` : `${name} background applied.`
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
  if (!isBackKey(event)) return
  event.preventDefault()
  event.stopPropagation()
  unlessSteppedBack(() => void router.push('/settings'))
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
        <div class="studio-hero-ambience" aria-hidden="true">
          <ThemeAmbience :scene="appearance.wallpaper" :position-x="1" preview />
        </div>
        <div class="studio-hero-copy">
          <div class="studio-brand"><HomeIcon name="brand" /> <span>NEXUS</span></div>
          <h1 id="studio-title">Customisation Studio</h1>
          <p>Personalise Nexus with themes, animated backgrounds, quick access and the ambient screen.</p>
          <dl class="studio-now">
            <div><dt>Theme</dt><dd>{{ currentTheme.name }}</dd></div>
            <div><dt>Background</dt><dd>{{ wallpaperTheme.name }}</dd></div>
          </dl>
        </div>
        <StudioPreview />
      </header>

      <div v-if="selected === 'theme' || selected === 'wallpaper'" class="studio-section-head">
        <h2 id="studio-grid-title">{{ gridCopy.title }}</h2>
        <p>{{ gridCopy.copy }}</p>
      </div>
      <section v-if="selected === 'theme' || selected === 'wallpaper'" class="studio-options" aria-labelledby="studio-grid-title">
        <button v-for="theme in appearanceThemes" :key="theme.id" type="button" class="studio-theme"
          :aria-pressed="appearance[selected] === theme.id" :aria-describedby="`studio-scene-${theme.id}`"
          data-spatial-focus @click="selectAppearance(theme.id)">
          <img :src="theme.url" alt="" />
          <ThemeAmbience v-if="appearance[selected] === theme.id" class="studio-theme-ambience" :scene="theme.id" :resolution="0.5" preview />
          <span :id="`studio-scene-${theme.id}`" class="studio-scene">{{ sceneLabel(theme.id) }}</span>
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
        <h2 id="studio-motion-title">Animation</h2>
        <p>Turn animation down if the TV feels slow, or off if you prefer a still screen.</p>
        <div class="studio-switches">
          <button type="button" role="switch" :aria-checked="appearance.living" data-spatial-focus @click="appearance.living = !appearance.living">
            <span class="studio-switch-copy"><strong>Animated backgrounds</strong>
              <small>{{ wallpaperTheme.name }}: {{ sceneLabel(wallpaperTheme.id).toLowerCase() }}</small></span>
            <span class="studio-switch" aria-hidden="true"><i></i></span>
          </button>
          <button type="button" role="switch" :aria-checked="appearance.motion" data-spatial-focus @click="appearance.motion = !appearance.motion">
            <span class="studio-switch-copy"><strong>Interface animations</strong>
              <small>Transitions and effects. Off also stills the backgrounds.</small></span>
            <span class="studio-switch" aria-hidden="true"><i></i></span>
          </button>
        </div>
      </section>

      <section v-else class="studio-panel" aria-labelledby="studio-idle-title">
        <h2 id="studio-idle-title">Ambient screen</h2>
        <p>After this long without a button press, Nexus shows the clock over your animated background.</p>
        <div class="studio-controls" aria-label="Idle time">
          <button v-for="minutes in idleOptions" :key="minutes" type="button" :aria-pressed="appearance.idleMinutes === minutes"
            data-spatial-focus @click="appearance.idleMinutes = minutes">{{ minutes ? `${minutes} min` : 'Off' }}</button>
        </div>
        <button type="button" class="studio-preview-action" data-spatial-focus @click="previewAmbient">Preview ambient screen</button>
      </section>

      <footer class="studio-footer">
        <p role="status">{{ status }}</p>
        <button type="button" data-spatial-focus @click="reset"><HomeSupportIcon name="refresh" /> Reset to defaults</button>
      </footer>
    </main>
  </div>
</template>
