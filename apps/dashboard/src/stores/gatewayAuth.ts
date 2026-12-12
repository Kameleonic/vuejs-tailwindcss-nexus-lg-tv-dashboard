import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

const STORAGE_KEY = 'nexus_tv_gateway_auth_v1'

interface StoredGatewayAuth {
  gatewayBaseUrl: string
  deviceToken: string
  deviceName: string
  deviceId: string
}

export function normalizeGatewayBaseUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  return trimmed.replace(/\/+$/, '')
}

export function buildAuthHeaders(token: string): Record<string, string> {
  const clean = token.trim()
  return clean ? { Authorization: `Bearer ${clean}` } : {}
}

export function appendAuthToken(url: string, token: string): string {
  const clean = token.trim()
  if (!clean) return url
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}token=${encodeURIComponent(clean)}`
}

function readStoredAuth(): StoredGatewayAuth {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) {
      return { gatewayBaseUrl: '', deviceToken: '', deviceName: '', deviceId: '' }
    }
    const parsed = JSON.parse(raw) as Partial<StoredGatewayAuth>
    return {
      gatewayBaseUrl: normalizeGatewayBaseUrl(parsed.gatewayBaseUrl ?? ''),
      deviceToken: typeof parsed.deviceToken === 'string' ? parsed.deviceToken : '',
      deviceName: typeof parsed.deviceName === 'string' ? parsed.deviceName : '',
      deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : '',
    }
  } catch {
    return { gatewayBaseUrl: '', deviceToken: '', deviceName: '', deviceId: '' }
  }
}

function writeStoredAuth(state: StoredGatewayAuth) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage unavailability in private mode or Node tests.
  }
}

export type GatewayAuthState = 'ready' | 'offline' | 'revoked'

export const useGatewayAuthStore = defineStore('gatewayAuth', () => {
  const initial = readStoredAuth()
  const gatewayBaseUrl = ref(initial.gatewayBaseUrl)
  const deviceToken = ref(initial.deviceToken)
  const deviceName = ref(initial.deviceName)
  const deviceId = ref(initial.deviceId)
  const authState = ref<GatewayAuthState>('ready')
  const pairing = ref(false)
  const lastError = ref('')

  const isPaired = computed(() => deviceToken.value.trim().length > 0)

  function persist() {
    writeStoredAuth({
      gatewayBaseUrl: gatewayBaseUrl.value,
      deviceToken: deviceToken.value,
      deviceName: deviceName.value,
      deviceId: deviceId.value,
    })
  }

  function setGatewayBaseUrl(url: string) {
    gatewayBaseUrl.value = normalizeGatewayBaseUrl(url)
    persist()
  }

  function apiUrl(path: string): string {
    if (/^https?:\/\//i.test(path)) return path
    const base = normalizeGatewayBaseUrl(gatewayBaseUrl.value)
    return base ? `${base}${path}` : path
  }

  function authHeaders(): Record<string, string> {
    return buildAuthHeaders(deviceToken.value)
  }

  function reportHttpStatus(statusCode: number) {
    if (statusCode >= 200 && statusCode < 300) {
      authState.value = 'ready'
      return
    }
    if (statusCode === 401 && isPaired.value) {
      // Never wipe gatewayBaseUrl; keep it so the user can re-pair in one step.
      authState.value = 'revoked'
      return
    }
    if (statusCode === 0 || statusCode >= 500) {
      // Transient PC sleep / reboot / gateway offline: preserve deviceToken & gatewayBaseUrl.
      authState.value = 'offline'
    }
  }

  function reportNetworkError() {
    // Transient offline/timeout: never clear stored pairing credentials.
    authState.value = 'offline'
  }

  function withAuthToken(url: string): string {
    return appendAuthToken(apiUrl(url), deviceToken.value)
  }

  async function pairWithPin(
    params: { gatewayUrl?: string; pin: string; deviceName?: string },
    fetchImpl: typeof fetch = globalThis.fetch,
  ): Promise<{ ok: boolean; error?: string }> {
    pairing.value = true
    lastError.value = ''
    const base = normalizeGatewayBaseUrl(params.gatewayUrl ?? gatewayBaseUrl.value)
    const claimUrl = base ? `${base}/api/v1/pair/claim` : '/api/v1/pair/claim'

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3000)
    try {
      const res = await fetchImpl(claimUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          pin: params.pin.trim(),
          deviceName: params.deviceName?.trim() || 'LG webOS TV 24',
        }),
        signal: controller.signal,
      })
      const payload = (await res.json().catch(() => ({}))) as {
        token?: string
        deviceId?: string
        deviceName?: string
        error?: { message?: string }
      }
      if (!res.ok || !payload.token) {
        const message = payload?.error?.message || `Pairing failed (HTTP ${res.status}).`
        lastError.value = message
        return { ok: false, error: message }
      }
      gatewayBaseUrl.value = base
      deviceToken.value = payload.token
      deviceId.value = payload.deviceId ?? ''
      deviceName.value = payload.deviceName ?? 'LG webOS TV 24'
      authState.value = 'ready'
      persist()
      return { ok: true }
    } catch {
      const message = 'Could not reach gateway to claim pairing PIN.'
      lastError.value = message
      authState.value = 'offline'
      return { ok: false, error: message }
    } finally {
      clearTimeout(timer)
      pairing.value = false
    }
  }

  function unpair() {
    deviceToken.value = ''
    deviceId.value = ''
    deviceName.value = ''
    authState.value = 'ready'
    lastError.value = ''
    persist()
  }

  return {
    gatewayBaseUrl,
    deviceToken,
    deviceName,
    deviceId,
    authState,
    pairing,
    lastError,
    isPaired,
    setGatewayBaseUrl,
    apiUrl,
    authHeaders,
    withAuthToken,
    reportHttpStatus,
    reportNetworkError,
    pairWithPin,
    unpair,
  }
})
