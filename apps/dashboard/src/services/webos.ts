export interface WebOsLaunchTarget {
  id: string
  label: string
  category: 'app' | 'input'
  description: string
}

export interface WebOsLaunchResult {
  ok: boolean
  simulated: boolean
  appId: string
  message: string
}

export interface WebOsServiceBridge {
  request(
    uri: string,
    options: {
      parameters?: Record<string, unknown>
      onSuccess?: (res: unknown) => void
      onFailure?: (err: { errorText?: string; errorCode?: number }) => void
    },
  ): void
}

/** The Luna bridge built into every webOS web app; webOSTV.js wraps it as webOS.service. */
export interface PalmServiceBridgeLike {
  onservicecallback: ((message: string) => void) | null
  call(uri: string, payload: string): void
  cancel?(): void
}

export interface WebOsWindowLike {
  webOS?: {
    service?: WebOsServiceBridge
  }
  PalmServiceBridge?: new () => PalmServiceBridgeLike
}

// A bridge must stay referenced until its reply arrives, or it can be collected and the call dropped.
const pendingBridges = new Set<PalmServiceBridgeLike>()

function bridgeService(Bridge: new () => PalmServiceBridgeLike): WebOsServiceBridge {
  return {
    request(uri, { parameters, onSuccess, onFailure }) {
      const bridge = new Bridge()
      pendingBridges.add(bridge)
      bridge.onservicecallback = (message) => {
        pendingBridges.delete(bridge)
        let reply: { returnValue?: boolean; errorText?: string; errorCode?: number } = {}
        try {
          reply = JSON.parse(message)
        } catch {
          reply = { returnValue: false, errorText: 'Unreadable reply from the TV.' }
        }
        if (reply.returnValue === false || reply.errorCode !== undefined) onFailure?.(reply)
        else onSuccess?.(reply)
      }
      try {
        bridge.call(uri, JSON.stringify(parameters ?? {}))
      } catch (error) {
        pendingBridges.delete(bridge)
        throw error
      }
    },
  }
}

/** webOS.service when webOSTV.js is loaded, otherwise the built-in PalmServiceBridge, otherwise null. */
export function webOsService(win: WebOsWindowLike | undefined = globalThis.window as WebOsWindowLike | undefined): WebOsServiceBridge | null {
  const service = win?.webOS?.service
  if (service && typeof service.request === 'function') return service
  if (typeof win?.PalmServiceBridge === 'function') return bridgeService(win.PalmServiceBridge)
  return null
}

export const WEBOS_APP_IDS = Object.freeze({
  liveTv: 'com.webos.app.livetv',
  youtube: 'youtube.leanback.v4',
  netflix: 'netflix',
  primeVideo: 'amazon',
  disneyPlus: 'com.disney.disneyplus-prod',
  spotify: 'spotify-beehive',
  moonlight: 'com.limelight.webos',
  hdmi1: 'com.webos.app.hdmi1',
  hdmi2: 'com.webos.app.hdmi2',
  hdmi3: 'com.webos.app.hdmi3',
  hdmi4: 'com.webos.app.hdmi4',
})

export const WEBOS_APPS: readonly WebOsLaunchTarget[] = Object.freeze([
  { id: WEBOS_APP_IDS.liveTv, label: 'Live TV', category: 'app', description: 'LG native broadcast tuner' },
  { id: WEBOS_APP_IDS.youtube, label: 'YouTube', category: 'app', description: '4K Leanback TV app' },
  { id: WEBOS_APP_IDS.netflix, label: 'Netflix', category: 'app', description: 'Native streaming app' },
  { id: WEBOS_APP_IDS.primeVideo, label: 'Prime Video', category: 'app', description: 'Amazon Prime Video' },
  { id: WEBOS_APP_IDS.disneyPlus, label: 'Disney+', category: 'app', description: 'Disney+ native app' },
  { id: WEBOS_APP_IDS.moonlight, label: 'Moonlight', category: 'app', description: 'PC game & desktop streaming' },
])

export const WEBOS_INPUTS: readonly WebOsLaunchTarget[] = Object.freeze([
  { id: WEBOS_APP_IDS.hdmi1, label: 'HDMI 1', category: 'input', description: 'Switch input to HDMI 1' },
  { id: WEBOS_APP_IDS.hdmi2, label: 'HDMI 2', category: 'input', description: 'Switch input to HDMI 2' },
  { id: WEBOS_APP_IDS.hdmi3, label: 'HDMI 3', category: 'input', description: 'Switch input to HDMI 3' },
  { id: WEBOS_APP_IDS.hdmi4, label: 'HDMI 4', category: 'input', description: 'Switch input to HDMI 4' },
])

export function isWebOsRuntime(win: WebOsWindowLike | undefined = globalThis.window as WebOsWindowLike | undefined): boolean {
  return webOsService(win) !== null
}

export function launchWebOsApp(
  appId: string,
  params?: Record<string, unknown>,
  win: WebOsWindowLike | undefined = globalThis.window as WebOsWindowLike | undefined,
): Promise<WebOsLaunchResult> {
  const service = webOsService(win)
  if (!service) {
    return Promise.resolve({
      ok: false,
      simulated: true,
      appId,
      message: `Browser preview: would launch ${appId} on webOS TV 24.`,
    })
  }

  return new Promise((resolve) => {
    try {
      service.request('luna://com.webos.applicationManager/launch', {
        parameters: params ? { id: appId, params } : { id: appId },
        onSuccess: () => {
          resolve({
            ok: true,
            simulated: false,
            appId,
            message: `Launched ${appId}.`,
          })
        },
        onFailure: (err) => {
          resolve({
            ok: false,
            simulated: false,
            appId,
            message: err?.errorText || `Failed to launch ${appId}.`,
          })
        },
      })
    } catch {
      resolve({
        ok: false,
        simulated: false,
        appId,
        message: `Unexpected error launching ${appId}.`,
      })
    }
  })
}
