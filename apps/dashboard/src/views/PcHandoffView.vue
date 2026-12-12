<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import type { HandoffScreen } from '../data/pcHandoff'

const props = defineProps<{ screen: HandoffScreen }>()
const heading = ref<HTMLElement>()

// No actions exist on this screen, so focus the heading; Esc or Left returns to the rail.
function focusHeading() {
  heading.value?.focus()
}

onMounted(focusHeading)
watch(() => props.screen.id, focusHeading, { flush: 'post' })
</script>

<template>
  <main class="dashboard" :aria-labelledby="`${props.screen.id}-title`">
    <header class="dashboard-header">
      <h1 :id="`${props.screen.id}-title`" ref="heading" tabindex="-1">{{ props.screen.title }}</h1>
      <span class="simulator-label">NOT CONNECTED · NOT CONFIGURED</span>
    </header>

    <div class="handoff">
      <section class="handoff-status" aria-labelledby="handoff-state">
        <p id="handoff-state" class="section-label">Status</p>
        <p class="handoff-state-text" data-state="disconnected">{{ props.screen.status }}</p>
        <p class="handoff-summary">{{ props.screen.summary }}</p>
      </section>

      <div class="handoff-columns">
        <section aria-labelledby="handoff-steps-title">
          <h2 id="handoff-steps-title" class="list-heading">How the handoff works</h2>
          <ol class="handoff-steps">
            <li v-for="step in props.screen.steps" :key="step">{{ step }}</li>
          </ol>
        </section>

        <section aria-labelledby="handoff-limits-title">
          <h2 id="handoff-limits-title" class="list-heading">Limits in this build</h2>
          <ul class="handoff-limits">
            <li v-for="limit in props.screen.limits" :key="limit">{{ limit }}</li>
          </ul>
        </section>
      </div>
    </div>
  </main>
</template>
