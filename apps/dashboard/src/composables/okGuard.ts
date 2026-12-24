// One press of OK does one thing. When a button goes away, the focus lands on another one, and an OK
// that is held down or pressed twice would press that too: Stop could start the camera again.

/** Longer than a hurried second press, short enough not to feel stuck. */
const IGNORE_OK_MS = 1000

let ignoreUntil = 0

/** Call when the app itself moves the focus, or closes something the user may be pressing. */
export function ignoreOk() {
  ignoreUntil = Date.now() + IGNORE_OK_MS
}

/** Installs the guard. Call before the app mounts. Only OK on buttons and links is ever ignored. */
export function installOkGuard(target: Pick<Window, 'addEventListener'> = window) {
  let pressedAt = 0
  let released = true
  target.addEventListener('keyup', (event) => {
    if (event.key === 'Enter') released = true
  }, true)
  target.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    const now = Date.now()
    // A TV may not mark the presses of a held key as repeats. The time limit keeps OK working if it
    // never reports a release either.
    const held = event.repeat || (!released && now - pressedAt < IGNORE_OK_MS)
    released = false
    pressedAt = now
    if (!held && now >= ignoreUntil) return
    if (!(event.target as Element | null)?.closest?.('button, a')) return
    // The event goes on, because the idle screen also follows held keys.
    event.preventDefault()
  }, true)
}
