<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import HomeIcon from '../components/HomeIcon.vue'
import ScreenHeader from '../components/ScreenHeader.vue'
import { readPcPreferences, resetPcPreferences, savePcPreferences } from '../data/pcPreferences'
import type { LaunchChoice, PcMode, PcPreferences } from '../data/pcPreferences'

const props = defineProps<{ mode: PcMode }>()
const root = ref<HTMLElement>()
const preferences = ref(readPcPreferences(props.mode))
const feedback = ref('')
const failed = ref(false)
const modeName = computed(() => props.mode === 'gaming' ? 'Gaming' : 'PC Desktop')
const choices: ReadonlyArray<{ id: LaunchChoice; label: string; icon: string }> = [
  { id: 'moonlight', label: 'Moonlight', icon: 'play' },
  { id: 'hdmi1', label: 'HDMI 1', icon: 'desktop' },
  { id: 'hdmi2', label: 'HDMI 2', icon: 'desktop' },
]

function save(next: PcPreferences) {
  failed.value = !savePcPreferences(props.mode, next)
  if (!failed.value) preferences.value = next
  feedback.value = failed.value ? 'This device could not save your preferences.' : 'Preferences saved.'
}

function reset() {
  failed.value = !resetPcPreferences(props.mode)
  if (!failed.value) preferences.value = readPcPreferences(props.mode)
  feedback.value = failed.value ? 'This device could not reset your preferences.' : 'Preferences reset.'
}

function focusHeading() {
  root.value?.querySelector<HTMLElement>('#pc-settings-title')?.focus({ preventScroll: true })
}

onMounted(focusHeading)
watch(() => props.mode, (mode) => {
  preferences.value = readPcPreferences(mode)
  feedback.value = ''
  failed.value = false
  focusHeading()
}, { flush: 'post' })
</script>

<template>
  <main ref="root" class="dashboard nexus-screen pc-settings" :data-mode="mode" aria-labelledby="pc-settings-title">
    <ScreenHeader :title="`${modeName} settings`" :icon="mode" title-id="pc-settings-title" />
    <section class="pc-settings-panel" aria-labelledby="pc-launch-choice">
      <h2 id="pc-launch-choice">Preferred launch method</h2>
      <p>Choose which button appears first on the {{ modeName }} screen. Nothing opens automatically.</p>
      <div class="pc-choices" role="group" aria-labelledby="pc-launch-choice">
        <button v-for="choice in choices" :key="choice.id" type="button" data-spatial-focus
          :aria-pressed="preferences.preferred === choice.id"
          @click="save({ ...preferences, preferred: choice.id })">
          <HomeIcon :name="choice.icon" />
          <span>{{ choice.label }}</span>
          <span v-if="preferences.preferred === choice.id" aria-hidden="true" class="pc-choice-mark">✓</span>
        </button>
      </div>
      <div class="pc-guide-row">
        <div>
          <h2 id="pc-guide-title">Setup guide</h2>
          <p>Show the how-to steps on the {{ modeName }} screen.</p>
        </div>
        <button type="button" role="switch" aria-labelledby="pc-guide-title" :aria-checked="preferences.showGuide"
          data-spatial-focus @click="save({ ...preferences, showGuide: !preferences.showGuide })">
          <span class="pc-switch-track" aria-hidden="true"></span>
          {{ preferences.showGuide ? 'On' : 'Off' }}
        </button>
      </div>
    </section>
    <footer class="pc-settings-footer">
      <div>
        <RouterLink :to="`/${mode}`" class="pc-settings-primary" data-spatial-focus>
          <HomeIcon :name="mode" /> Open {{ modeName }}
        </RouterLink>
        <RouterLink to="/settings" data-spatial-focus>Back to Settings</RouterLink>
        <button type="button" data-spatial-focus @click="reset">Reset preferences</button>
      </div>
      <p class="pc-settings-feedback" :data-error="failed" role="status">{{ feedback }}</p>
    </footer>
  </main>
</template>

<style scoped>
.pc-settings { --pc-accent: #5ee7ff; --pc-halo: #1c6e8d4d; }
.pc-settings[data-mode='gaming'] { --pc-accent: #ff91da; --pc-halo: #a73c844d; }
.pc-settings :deep(.screen-header) { min-height: clamp(153px, 14vw, 260px); }
.pc-settings :deep(.screen-header-title svg) { color: var(--pc-accent); }
.pc-settings-panel {
  max-width: 1060px;
  padding: clamp(15px, 1.8vw, 34px);
  border: 1px solid #405873;
  border-radius: 18px;
  background: radial-gradient(ellipse at 100% 0%, var(--pc-halo), transparent 62%), #0b172a;
}
.pc-settings-panel h2 { font-size: clamp(18px, 1.65vw, 30px); font-weight: 680; line-height: 1.15; }
.pc-settings-panel p { margin-top: .32em; color: #c4d4e7; font-size: clamp(13px, 1.06vw, 20px); }
.pc-choices { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: clamp(8px, .9vw, 17px); margin-top: .95em; }
.pc-choices button, .pc-guide-row button, .pc-settings-footer button, .pc-settings-footer a {
  display: inline-flex;
  align-items: center;
  gap: .5em;
  min-height: 44px;
  padding: .45em .84em;
  border: 1px solid #47627c;
  border-radius: 10px;
  background: #11283d;
  color: #f4f8ff;
  font-size: clamp(13px, 1.05vw, 20px);
  font-weight: 620;
  text-align: left;
}
.pc-choices button { min-height: clamp(49px, 4.5vw, 83px); }
.pc-choices button:hover, .pc-guide-row button:hover, .pc-settings-footer button:hover, .pc-settings-footer a:hover { background: #1b3b54; }
.pc-choices button[aria-pressed='true'] { border-color: var(--pc-accent); box-shadow: inset 0 0 13px var(--pc-halo); }
.pc-choices svg, .pc-settings-footer svg { width: 1.4em; flex: none; color: var(--pc-accent); }
.pc-choice-mark { margin-left: auto; color: var(--pc-accent); }
.pc-guide-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 1em; padding-top: 1em; border-top: 1px solid #3c536b; }
.pc-guide-row button { min-width: 5.5em; }
.pc-switch-track { display: inline-flex; width: 1.8em; padding: .12em; border-radius: 99px; background: #4c6176; }
.pc-switch-track::after { width: .7em; height: .7em; border-radius: 50%; background: #f7fcff; content: ''; }
.pc-guide-row [aria-checked='true'] .pc-switch-track { justify-content: flex-end; background: var(--pc-accent); }
.pc-guide-row [aria-checked='true'] .pc-switch-track::after { background: #101b31; }
.pc-settings-footer { margin-top: clamp(12px, 1.4vw, 24px); }
.pc-settings-footer > div { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.pc-settings-footer .pc-settings-primary { border-color: var(--pc-accent); background: var(--pc-accent); color: #0b1928; }
.pc-settings-footer .pc-settings-primary:hover { filter: brightness(1.12); }
.pc-settings-footer .pc-settings-primary svg { color: inherit; }
.pc-settings-feedback { min-height: 1.45em; margin-top: .52em; color: var(--pc-accent); }
.pc-settings-feedback[data-error='true'] { color: #ffafa8; }
.pc-settings [data-spatial-focus]:focus-visible { outline-color: var(--pc-accent); }
@media (max-width: 418px) {
  .pc-choices { grid-template-columns: 1fr; }
}
</style>
