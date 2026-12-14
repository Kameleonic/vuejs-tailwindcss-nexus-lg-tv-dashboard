import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { appearance } from '../data/appearance'

const editable = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
const minute = 60_000

export function useAmbientIdle(interrupted: () => boolean) {
  const ambientActive = ref(false)
  let previousFocus: HTMLElement | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastActivity = 0
  let wakeKey: string | null = null

  function startsBlocked() {
    return document.hidden || interrupted() || Boolean(document.activeElement?.closest(editable))
      || Boolean(document.querySelector('.player-overlay, dialog[open], [aria-modal="true"]'))
      || Array.from(document.querySelectorAll<HTMLMediaElement>('audio, video'))
        .some(player => !player.paused && !player.ended)
  }

  function open() {
    if (ambientActive.value || startsBlocked()) return false
    clearTimeout(timer)
    timer = undefined
    const active = document.activeElement
    previousFocus = active instanceof HTMLElement && active !== document.body ? active : null
    previousFocus?.blur()
    ambientActive.value = true
    return true
  }

  function schedule(delay = appearance.idleMinutes * minute) {
    clearTimeout(timer)
    timer = undefined
    if (ambientActive.value || document.hidden || interrupted() || appearance.idleMinutes <= 0) return
    timer = setTimeout(() => {
      const remaining = appearance.idleMinutes * minute - (performance.now() - lastActivity)
      if (remaining > 0) schedule(remaining)
      else if (!open()) schedule(2500)
    }, delay)
  }

  function reset() {
    lastActivity = performance.now()
    if (timer === undefined) schedule()
  }

  function close(restoreFocus: boolean) {
    if (!ambientActive.value) return
    ambientActive.value = false
    const focus = previousFocus
    previousFocus = null
    reset()
    if (restoreFocus) void nextTick(() => {
      const target = focus?.isConnected ? focus : document.querySelector<HTMLElement>('[data-nav-focus][aria-current]')
      target?.focus({ preventScroll: true })
    })
  }

  function stop(event: Event) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  function keydown(event: KeyboardEvent) {
    const key = event.code || event.key || String(event.keyCode)
    if (ambientActive.value) {
      wakeKey = key
      stop(event)
      close(true)
    } else if (wakeKey === key && event.repeat) {
      stop(event)
    } else {
      reset()
    }
  }

  function keyup(event: KeyboardEvent) {
    const key = event.code || event.key || String(event.keyCode)
    if (key !== wakeKey) return
    stop(event)
    wakeKey = null
  }

  function pointer(event: Event) {
    if (ambientActive.value) {
      stop(event)
      if (event.type !== 'pointerdown') close(true)
    } else reset()
  }

  function refresh() {
    if (document.hidden || interrupted()) close(false)
    lastActivity = performance.now()
    schedule()
  }

  watch([interrupted, () => appearance.idleMinutes], refresh)

  onMounted(() => {
    reset()
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('keyup', keyup, true)
    window.addEventListener('click', pointer, true)
    window.addEventListener('pointerdown', pointer, true)
    window.addEventListener('pointermove', reset, { passive: true })
    window.addEventListener('wheel', pointer, { capture: true, passive: false })
    window.addEventListener('nexus:ambient-preview', open)
    document.addEventListener('visibilitychange', refresh)
  })

  onBeforeUnmount(() => {
    clearTimeout(timer)
    window.removeEventListener('keydown', keydown, true)
    window.removeEventListener('keyup', keyup, true)
    window.removeEventListener('click', pointer, true)
    window.removeEventListener('pointerdown', pointer, true)
    window.removeEventListener('pointermove', reset)
    window.removeEventListener('wheel', pointer, true)
    window.removeEventListener('nexus:ambient-preview', open)
    document.removeEventListener('visibilitychange', refresh)
  })

  return { ambientActive, close, refresh }
}
