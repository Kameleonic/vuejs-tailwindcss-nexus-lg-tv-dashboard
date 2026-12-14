import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { appearance } from '../data/appearance'

export function useAmbientAudio(audio: Ref<HTMLAudioElement | undefined>) {
  const name = ref('')
  const feedback = ref('')
  const playing = ref(false)
  const quietBars = [16, 25, 46, 72, 100, 72, 50, 65, 43, 28, 16]
  const bars = ref(quietBars)
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let objectUrl = ''
  let audioContext: AudioContext | undefined
  let analyser: AnalyserNode | undefined
  let frame = 0
  const samples = new Uint8Array(128)

  function draw() {
    if (!analyser) return
    analyser.getByteFrequencyData(samples)
    bars.value = quietBars.map((_, index) => Math.max(8, samples[Math.floor(1.45 ** index)] / 2.55))
    frame = requestAnimationFrame(draw)
  }

  function updateVisualiser() {
    cancelAnimationFrame(frame)
    frame = 0
    if (!document.hidden && !motion.matches && appearance.motion && playing.value) draw()
    else bars.value = quietBars
  }

  watch(() => appearance.motion, updateVisualiser)

  function selectFile(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    const player = audio.value
    if (!file || !player) return
    player.pause()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl = URL.createObjectURL(file)
    name.value = file.name.replace(/\.[^.]+$/, '') || file.name
    feedback.value = ''
    player.src = objectUrl
    input.value = ''
  }

  function setupAnalyser(player: HTMLAudioElement) {
    if (analyser || typeof AudioContext === 'undefined') return
    const context = new AudioContext()
    const node = context.createAnalyser()
    node.fftSize = samples.length * 2
    node.smoothingTimeConstant = 0.84
    context.createMediaElementSource(player).connect(node).connect(context.destination)
    audioContext = context
    analyser = node
  }

  function playbackError() {
    playing.value = false
    feedback.value = 'This file could not be played. Choose another audio file.'
    updateVisualiser()
  }

  async function togglePlayback() {
    const player = audio.value
    if (!player || !objectUrl) return
    if (!player.paused) {
      player.pause()
      return
    }
    feedback.value = ''
    try {
      setupAnalyser(player)
      await Promise.all([audioContext?.resume(), player.play()])
    } catch {
      playbackError()
    }
  }

  function setPlaying(value: boolean) {
    playing.value = value
    updateVisualiser()
  }

  onMounted(() => {
    document.addEventListener('visibilitychange', updateVisualiser)
    motion.addEventListener('change', updateVisualiser)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', updateVisualiser)
    motion.removeEventListener('change', updateVisualiser)
    cancelAnimationFrame(frame)
    audio.value?.pause()
    audio.value?.removeAttribute('src')
    audio.value?.load()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    if (audioContext) void audioContext.close().catch(() => {})
  })

  return { name, feedback, playing, bars, selectFile, togglePlayback, playbackError, setPlaying }
}
