import { computed, reactive, watchEffect } from 'vue'

export const appearanceThemes = [
  { id: 'neon-horizon', name: 'Neon Horizon', url: new URL('../assets/home.png', import.meta.url).href, colors: ['#00f1dc', '#ff32ad', '#7540e5'] },
  { id: 'tokyo-midnight', name: 'Tokyo Midnight', url: new URL('../assets/tokyo.png', import.meta.url).href, colors: ['#ff69b7', '#8530e4', '#b983f7'] },
  { id: 'arctic-pulse', name: 'Arctic Pulse', url: new URL('../assets/aurora.png', import.meta.url).href, colors: ['#58e9fc', '#49cced', '#79b7ff'] },
  { id: 'solar-flare', name: 'Solar Flare', url: new URL('../assets/afterlight.png', import.meta.url).href, colors: ['#ffbe72', '#ff825a', '#ffe289'] },
  { id: 'synthwave', name: 'Synthwave', url: new URL('../assets/synthwave.png', import.meta.url).href, colors: ['#ff76c9', '#ab64ff', '#8365f8'] },
  { id: 'obsidian', name: 'Obsidian', url: new URL('../assets/obsidian.png', import.meta.url).href, colors: ['#d6e4f4', '#8c9db0', '#f9fbff'] },
] as const

export const shortcutLinks = [
  { icon: 'library', name: 'Library', to: '/library', color: 'var(--home-accent)' },
  { icon: 'tv', name: 'Live TV', to: '/tv', color: '#00c3ff' },
  { icon: 'gaming', name: 'Gaming', to: '/gaming', color: 'var(--appearance-secondary)' },
  { icon: 'doorbell', name: 'Front Door', to: '/doorbell', color: 'var(--home-accent)' },
] as const

export const idleOptions = [0, 1, 3, 5, 10, 15, 30, 60]
const storageKey = 'nexus.appearance.v1'
const themeIds: readonly string[] = appearanceThemes.map(({ id }) => id)
const shortcutIds: readonly string[] = shortcutLinks.map(({ icon }) => icon)

interface Appearance {
  theme: string
  wallpaper: string
  motion: boolean
  living: boolean
  idleMinutes: number
  shortcuts: string[]
}

function defaultAppearance(): Appearance {
  return { theme: themeIds[0], wallpaper: themeIds[0], motion: true, living: true, idleMinutes: 5, shortcuts: [...shortcutIds] }
}

export function validateAppearance(value: unknown): Appearance {
  const defaults = defaultAppearance()
  if (!value || typeof value !== 'object') return defaults
  const { theme, wallpaper, motion, living, idleMinutes, shortcuts } = value as Partial<Appearance>
  const ordered = Array.isArray(shortcuts) ? [...new Set(shortcuts.filter((id) => shortcutIds.includes(id)))] : []
  return {
    theme: typeof theme === 'string' && themeIds.includes(theme) ? theme : defaults.theme,
    wallpaper: typeof wallpaper === 'string' && themeIds.includes(wallpaper) ? wallpaper : defaults.wallpaper,
    motion: typeof motion === 'boolean' ? motion : defaults.motion,
    living: typeof living === 'boolean' ? living : defaults.living,
    idleMinutes: typeof idleMinutes === 'number' && idleOptions.includes(idleMinutes) ? idleMinutes : defaults.idleMinutes,
    shortcuts: [...ordered, ...shortcutIds.filter((id) => !ordered.includes(id))],
  }
}

function readAppearance() {
  try {
    return validateAppearance(JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? 'null'))
  } catch {
    return defaultAppearance()
  }
}

export const appearance = reactive(readAppearance())
export const currentTheme = computed(() => appearanceThemes.find(({ id }) => id === appearance.theme) ?? appearanceThemes[0])
export const wallpaperUrl = computed(() => appearanceThemes.find(({ id }) => id === appearance.wallpaper)?.url ?? appearanceThemes[0].url)
export const orderedShortcuts = computed(() =>
  appearance.shortcuts.flatMap((id) => shortcutLinks.filter(({ icon }) => icon === id)),
)

export function resetAppearance() {
  Object.assign(appearance, defaultAppearance())
}

watchEffect(() => {
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(validateAppearance(appearance)))
  } catch {
    // The active settings still work in this session when storage is unavailable.
  }
})
