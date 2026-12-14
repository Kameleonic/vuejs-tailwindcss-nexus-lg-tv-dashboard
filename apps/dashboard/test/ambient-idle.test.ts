import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRenderer, nextTick, ref } from 'vue'
import { useAmbientIdle } from '../src/composables/useAmbientIdle'
import { appearance } from '../src/data/appearance'

function setup() {
  const browser = new EventTarget()
  let dialogOpen = false
  let playing = false
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    body: {},
    activeElement: null as TestElement | null,
    querySelector: (selector: string) => selector.includes('dialog') && dialogOpen ? {} : null,
    querySelectorAll: () => [{ paused: !playing, ended: false }],
  })
  class TestElement {
    isConnected = true
    editing = false
    closest() { return this.editing ? this : null }
    blur() { document.activeElement = null }
    focus() { document.activeElement = this }
  }
  const button = new TestElement()
  button.focus()
  Object.assign(globalThis, { window: browser, document, HTMLElement: TestElement })
  const originalIdle = appearance.idleMinutes
  appearance.idleMinutes = 0
  const blocked = ref(false)
  const renderer = createRenderer({
    patchProp() {}, insert() {}, remove() {}, createElement: () => ({}),
    createText: () => ({}), createComment: () => ({}), setText() {}, setElementText() {},
    parentNode: () => null, nextSibling: () => null,
  })
  let state: ReturnType<typeof useAmbientIdle>
  const app = renderer.createApp({ setup() { state = useAmbientIdle(() => blocked.value); return () => null } })
  app.mount({})
  return {
    browser, button, document, blocked,
    active: () => state.ambientActive.value,
    preview: () => browser.dispatchEvent(new Event('nexus:ambient-preview')),
    dialog: (value: boolean) => { dialogOpen = value },
    playback: (value: boolean) => { playing = value },
    cleanup: () => { app.unmount(); appearance.idleMinutes = originalIdle },
  }
}

function keyEvent(type: string, repeat = false) {
  return Object.assign(new Event(type, { cancelable: true }), { code: 'Enter', repeat })
}

test('ambient preview consumes wake input and restores the previous control', async () => {
  const session = setup()
  try {
    session.preview()
    assert.equal(session.active(), true)
    assert.equal(session.document.activeElement, null)
    assert.equal(session.browser.dispatchEvent(keyEvent('keydown')), false)
    assert.equal(session.browser.dispatchEvent(keyEvent('keydown', true)), false)
    assert.equal(session.browser.dispatchEvent(keyEvent('keyup')), false)
    await nextTick()
    assert.equal(session.active(), false)
    assert.equal(session.document.activeElement, session.button)
    assert.equal(session.browser.dispatchEvent(keyEvent('keydown')), true)
  } finally {
    session.cleanup()
  }
})

test('ambient preview does not interrupt editing, playback, dialogs or an active alert', async () => {
  const session = setup()
  try {
    session.button.editing = true
    session.preview()
    assert.equal(session.active(), false)
    session.button.editing = false
    session.playback(true)
    session.preview()
    assert.equal(session.active(), false)
    session.playback(false)
    session.dialog(true)
    session.preview()
    assert.equal(session.active(), false)
    session.dialog(false)
    session.preview()
    assert.equal(session.active(), true)
    session.blocked.value = true
    await nextTick()
    assert.equal(session.active(), false)
  } finally {
    session.cleanup()
  }
})

test('inactivity enables ambient mode and the wake click cannot activate the page', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] })
  let elapsed = 0
  mock.method(performance, 'now', () => elapsed)
  const session = setup()
  try {
    appearance.idleMinutes = 1
    await nextTick()
    elapsed = 59_000
    mock.timers.tick(elapsed)
    assert.equal(session.active(), false)
    elapsed = 60_000
    mock.timers.tick(1000)
    assert.equal(session.active(), true)
    assert.equal(session.browser.dispatchEvent(new Event('click', { cancelable: true })), false)
    await nextTick()
    assert.equal(session.active(), false)
    assert.equal(session.document.activeElement, session.button)
  } finally {
    session.cleanup()
  }
})
