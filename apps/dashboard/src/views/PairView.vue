<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useDoorbellStore } from '../stores/doorbell'
import { useGatewayAuthStore } from '../stores/gatewayAuth'

const auth = useGatewayAuthStore()
const doorbell = useDoorbellStore()

const gatewayUrlInput = ref(auth.gatewayBaseUrl)
const pinInput = ref('')
const deviceNameInput = ref(auth.deviceName || 'LG webOS TV 24')
const statusMessage = ref('')
const heading = ref<HTMLElement>()

async function submitPairing() {
  statusMessage.value = ''
  const result = await auth.pairWithPin({
    gatewayUrl: gatewayUrlInput.value,
    pin: pinInput.value,
    deviceName: deviceNameInput.value,
  })
  if (result.ok) {
    pinInput.value = ''
    statusMessage.value = `Paired as ${auth.deviceName}.`
    doorbell.disconnectEvents()
    doorbell.connectEvents()
  } else {
    statusMessage.value = result.error || 'Pairing failed.'
  }
}

function handleUnpair() {
  auth.unpair()
  doorbell.disconnectEvents()
  statusMessage.value = 'Device unpaired. Local token cleared.'
}

onMounted(() => {
  heading.value?.focus()
})
</script>

<template>
  <main class="dashboard" aria-labelledby="pair-title">
    <header class="dashboard-header">
      <h1 id="pair-title" ref="heading" tabindex="-1">Pair TV</h1>
      <span class="simulator-label" :data-mode="auth.isPaired && auth.authState !== 'revoked' ? 'live' : 'sample'">
        {{
          auth.authState === 'revoked'
            ? 'PAIRING REVOKED · RE-PAIR REQUIRED'
            : auth.isPaired
              ? `PAIRED · ${auth.deviceName}`
              : 'UNPAIRED · LOOPBACK DEFAULT'
        }}
      </span>
    </header>

    <p v-if="auth.authState === 'revoked'" class="connection-hint connection-hint-revoked" role="alert">
      Pairing revoked on workstation — Re-pair TV using a fresh 6-digit PIN below.
    </p>
    <p v-else-if="auth.authState === 'offline'" class="connection-hint" role="status">
      Gateway sleeping or unreachable — will reconnect automatically when available.
    </p>

    <section class="pair-card" aria-labelledby="pair-form-title">
      <p class="section-label">LAN Gateway Pairing</p>
      <h2 id="pair-form-title" class="pair-title">Connect to Nexus Gateway</h2>
      <p class="pair-copy">
        On your workstation, start pairing via <code>POST http://127.0.0.1:8787/api/v1/pair/start</code>
        to generate a 6-digit one-time PIN (valid for 120 seconds), then enter it below.
      </p>

      <form class="pair-form" @submit.prevent="submitPairing">
        <label class="pair-field">
          <span>Gateway URL (leave blank for local dev proxy)</span>
          <input
            v-model="gatewayUrlInput"
            type="url"
            placeholder="http://192.168.99.10:8787"
            autocomplete="off"
          />
        </label>

        <label class="pair-field">
          <span>6-Digit Pairing PIN</span>
          <input
            v-model="pinInput"
            type="text"
            inputmode="numeric"
            maxlength="6"
            placeholder="000000"
            autocomplete="one-time-code"
            required
          />
        </label>

        <label class="pair-field">
          <span>TV Name</span>
          <input
            v-model="deviceNameInput"
            type="text"
            maxlength="64"
            placeholder="LG webOS TV 24"
            autocomplete="off"
          />
        </label>

        <div class="pair-actions">
          <button
            type="submit"
            class="feature-button pair-submit"
            data-spatial-focus
            :disabled="auth.pairing"
          >
            {{ auth.pairing ? 'Pairing…' : 'Pair TV' }}
          </button>

          <button
            v-if="auth.isPaired"
            type="button"
            class="refresh-button pair-unpair"
            data-spatial-focus
            @click="handleUnpair"
          >
            Unpair Device
          </button>
        </div>
      </form>

      <p v-if="statusMessage" class="pair-feedback" role="status">{{ statusMessage }}</p>
    </section>
  </main>
</template>
