import { onBeforeUnmount, watch } from 'vue'
import type { Router } from 'vue-router'

// One place decides what the remote's Back button does. By default webOS turns Back into a browser
// history step and may not send a key at all; desktop browsers send only a key; some TVs may send
// both. Open players and dialogs register here, and one press closes exactly one of them.

/** How long a key and a history step can be apart and still be the same press. */
const SAME_PRESS_MS = 300

type Close = () => void
const layers: Close[] = []
let keyClosedAt = 0
let steppedBackAt = 0

export function isBackKey(event: Pick<KeyboardEvent, 'key' | 'keyCode'>) {
  return ['Escape', 'Backspace', 'BrowserBack', 'GoBack'].includes(event.key) || event.keyCode === 461
}

function closeTopLayer() {
  const close = layers.pop()
  close?.()
  return Boolean(close)
}

/** Installs the handler. Call before the app mounts, so it sees Back before any other listener. */
export function installBackNavigation(router: Router, target: Pick<Window, 'addEventListener'> = window) {
  let stepping = false
  router.options.history.listen(() => { stepping = true })
  router.beforeEach(() => {
    if (!stepping) return
    stepping = false
    steppedBackAt = Date.now()
    if (Date.now() - keyClosedAt < SAME_PRESS_MS) {
      keyClosedAt = 0
      return false
    }
    // Returning false makes the router undo the history step, so the screen stays as it was.
    if (closeTopLayer()) return false
  })
  target.addEventListener('keydown', (event) => {
    if (!isBackKey(event)) return
    const editing = (event.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]')
    if (event.key === 'Backspace' && editing) return
    const alreadyHandled = Date.now() - steppedBackAt < SAME_PRESS_MS
    if (!alreadyHandled && !event.repeat) {
      if (!closeTopLayer()) return
      keyClosedAt = Date.now()
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  }, true)
}

/** While `open` is true, Back calls `close` instead of leaving the screen. The newest layer goes first. */
export function useBackLayer(open: () => boolean, close: Close) {
  const layer = () => close()
  const remove = () => {
    const index = layers.indexOf(layer)
    if (index >= 0) layers.splice(index, 1)
  }
  watch(open, (isOpen) => {
    remove()
    if (isOpen) layers.push(layer)
  }, { immediate: true, flush: 'sync' })
  onBeforeUnmount(remove)
}

/** For a Back key that changes screen: acts only if the TV does not go back by itself. */
export function unlessSteppedBack(action: () => void) {
  const pressedAt = Date.now()
  setTimeout(() => { if (steppedBackAt < pressedAt) action() }, SAME_PRESS_MS)
}
