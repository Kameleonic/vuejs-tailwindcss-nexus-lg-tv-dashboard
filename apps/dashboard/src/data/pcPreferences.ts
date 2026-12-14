export type PcMode = 'gaming' | 'desktop'
export type LaunchChoice = 'moonlight' | 'hdmi1' | 'hdmi2'

export interface PcPreferences {
  preferred: LaunchChoice
  showGuide: boolean
}

const defaults: PcPreferences = { preferred: 'moonlight', showGuide: true }
const storageKey = (mode: PcMode) => `nexus.pc.${mode}.v1`

function isLaunchChoice(value: unknown): value is LaunchChoice {
  return value === 'moonlight' || value === 'hdmi1' || value === 'hdmi2'
}

export function readPcPreferences(mode: PcMode): PcPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(mode)) ?? 'null') as Partial<PcPreferences> | null
    return {
      preferred: isLaunchChoice(value?.preferred) ? value.preferred : defaults.preferred,
      showGuide: typeof value?.showGuide === 'boolean' ? value.showGuide : defaults.showGuide,
    }
  } catch {
    return { ...defaults }
  }
}

export function savePcPreferences(mode: PcMode, value: PcPreferences): boolean {
  try {
    if (!value || !isLaunchChoice(value.preferred) || typeof value.showGuide !== 'boolean') return false
    const { preferred, showGuide } = value
    localStorage.setItem(storageKey(mode), JSON.stringify({ preferred, showGuide }))
    return true
  } catch {
    return false
  }
}

export function resetPcPreferences(mode: PcMode): boolean {
  try {
    localStorage.removeItem(storageKey(mode))
    return true
  } catch {
    return false
  }
}
