import { onMounted, onUnmounted } from 'vue'
import { isBackKey, unlessSteppedBack } from './useBackLayer'

export interface SpatialFocusController {
  handleKey(event: KeyboardEvent): boolean
}

const directions: Record<string, readonly [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

function nearestControl(
  origin: Element,
  controls: HTMLElement[],
  [horizontal, vertical]: readonly [number, number],
) {
  const source = origin.getBoundingClientRect()
  let nearest: HTMLElement | undefined
  let shortest = Infinity

  for (const control of controls) {
    if (control === origin) continue
    const box = control.getBoundingClientRect()
    const x = box.left + box.width / 2 - source.left - source.width / 2
    const y = box.top + box.height / 2 - source.top - source.height / 2
    const forward = x * horizontal + y * vertical
    if (forward <= 0) continue
    const cross = Math.abs(x * vertical + y * horizontal)
    const distance = forward + 2 * cross
    if (distance < shortest) {
      shortest = distance
      nearest = control
    }
  }
  return nearest
}

export function createSpatialFocusController(): SpatialFocusController {
  function handleKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return false
    const active = document.activeElement
    if (active?.closest('input, textarea, select, [contenteditable="true"]')) return false
    const nav = document.querySelector<HTMLElement>('[data-nav-focus][aria-current="location"]')
      ?? document.querySelector<HTMLElement>('[data-nav-focus]')

    if (isBackKey(event)) {
      const ambientBack = document.querySelector<HTMLElement>('[data-ambient-back]')
      if (ambientBack) {
        unlessSteppedBack(() => ambientBack.click())
        return true
      }
      nav?.focus()
      return Boolean(nav)
    }

    const direction = directions[event.key]
    if (!direction) return false

    const controls = Array.from(document.querySelectorAll<HTMLElement>('[data-spatial-focus]'))
      .filter((control) => control.getClientRects().length > 0 && !control.matches(':disabled'))
    const next = active && active !== document.body ? nearestControl(active, controls, direction) : nav
    if (!next) return false
    next.focus()
    return true
  }

  return { handleKey }
}

export function useSpatialNavigation(): SpatialFocusController {
  const controller = createSpatialFocusController()

  function onKeydown(event: KeyboardEvent) {
    // A real Back button must still reach the browser, which returns to the previous screen.
    const browserGoesBack = event.key === 'BrowserBack' || event.key === 'GoBack' || event.keyCode === 461
    if (controller.handleKey(event) && !browserGoesBack) event.preventDefault()
  }

  onMounted(() => window.addEventListener('keydown', onKeydown))
  onUnmounted(() => window.removeEventListener('keydown', onKeydown))
  return controller
}
