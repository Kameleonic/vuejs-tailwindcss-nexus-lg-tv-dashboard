import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import type Hls from 'hls.js'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

export function useIptvPlayback(video: Ref<HTMLVideoElement | undefined>, channelId: () => string) {
  const auth = useGatewayAuthStore()
  const message = ref('')
  const failed = ref(false)
  const muted = ref(true)
  let instance: Hls | undefined
  let generation = 0
  let timeout: ReturnType<typeof setTimeout>
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  // A fatal network error (for example relay links reset by a guide refresh) reconnects with a fresh
  // playlist. At most RECONNECT_LIMIT times per RECONNECT_WINDOW_MS, so a broken stream still ends in an error.
  const RECONNECT_LIMIT = 2
  const RECONNECT_WINDOW_MS = 60_000
  const RECONNECT_DELAY_MS = 1500
  let reconnects = 0
  let reconnectWindowStart = 0
  let mediaRecovered = false

  function canReconnect() {
    const now = Date.now()
    if (now - reconnectWindowStart > RECONNECT_WINDOW_MS) {
      reconnects = 0
      reconnectWindowStart = now
    }
    return reconnects < RECONNECT_LIMIT
  }

  function stop() {
    generation++
    clearTimeout(timeout)
    clearTimeout(reconnectTimer)
    instance?.destroy()
    instance = undefined
    video.value?.pause()
    video.value?.removeAttribute('src')
    video.value?.load()
  }

  function fail(reason: string) {
    stop()
    failed.value = true
    message.value = reason
  }

  function waiting() {
    if (!instance || failed.value) return
    message.value = 'Buffering…'
    clearTimeout(timeout)
    timeout = setTimeout(() => fail('Stream timed out. Try another channel.'), 25000)
  }

  function playing() {
    if (!instance) return
    clearTimeout(timeout)
    message.value = ''
  }

  // A user start (first load, Retry or a new channel) clears the automatic recovery budget.
  function start() {
    reconnects = 0
    reconnectWindowStart = 0
    mediaRecovered = false
    return connect()
  }

  async function connect() {
    stop()
    const current = generation
    const player = video.value
    if (!player || document.hidden) return
    failed.value = false
    message.value = 'Connecting…'
    try {
      const { default: Hls } = await import('hls.js')
      if (current !== generation) return
      if (!Hls.isSupported()) return fail('This browser cannot play HLS through Media Source Extensions.')
      const base = new URL(auth.apiUrl('/api/v1/iptv/media/'), location.href)
      const hls = new Hls({
        enableWorker: false, lowLatencyMode: false, maxBufferLength: 18, backBufferLength: 12,
        xhrSetup(xhr, address) {
          const url = new URL(address)
          if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw Error('Unexpected media origin')
          xhr.open('GET', address, true)
          xhr.setRequestHeader('X-Nexus-Playback', '1')
          for (const [key, value] of Object.entries(auth.authHeaders())) xhr.setRequestHeader(key, value)
        },
      })
      instance = hls
      waiting()
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (current !== generation) return
        // Diagnostic only: error type, detail name and HTTP status, for fatal errors and failed requests. No URL is logged.
        if (data.fatal || data.response?.code) console.warn('[iptv] hls error', { type: data.type, details: data.details, status: data.response?.code, fatal: data.fatal })
        if (!data.fatal) return
        if (data.response?.code === 401) return fail('Pair this TV with the gateway to play channels.')
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
          mediaRecovered = true
          hls.recoverMediaError()
          return
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && canReconnect()) {
          reconnects++
          stop()
          message.value = 'Reconnecting…'
          reconnectTimer = setTimeout(() => { void connect() }, RECONNECT_DELAY_MS)
          return
        }
        fail('Stream unavailable or unsupported. Retry or choose another channel.')
      })
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (current !== generation) return
        player.muted = muted.value
        void player.play().catch(() => {
          if (current === generation) fail('Playback stopped. Press Retry to reconnect.')
        })
      })
      hls.attachMedia(player)
      hls.loadSource(new URL(channelId() + '.m3u8', base).href)
    } catch {
      if (current === generation) fail('Could not open the player.')
    }
  }

  function visibility() {
    if (document.hidden) fail('Playback paused while Nexus was hidden.')
  }
  watch(channelId, start)
  onMounted(() => {
    document.addEventListener('visibilitychange', visibility)
    void start()
  })
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', visibility)
    stop()
  })
  return { start, muted, failed, message, waiting, playing }
}
