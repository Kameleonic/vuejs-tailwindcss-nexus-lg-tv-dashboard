import type { DoorbellStatus } from '../stores/doorbell'

const PC_UNREACHABLE = "Can't reach Nexus. Check that the Nexus PC is on."
const SERVICE_UNREACHABLE = "Nexus can't reach the camera service on the PC."

/** Why a live view failed, in plain words. Codes come from the gateway or the player. */
const PROBLEMS: Readonly<Record<string, string>> = {
  gateway_unreachable: PC_UNREACHABLE,
  feed_ended: 'The camera stopped sending video.',
  feed_stalled: 'The picture froze, so live view was stopped.',
  feed_no_video: 'The camera did not send a picture.',
  feed_unreachable: SERVICE_UNREACHABLE,
  camera_busy: "The camera isn't available to this screen. Another screen may be using it.",
  viewer_failed: 'A screen could not show the picture, so live view was stopped.',
  upstream_unreachable: SERVICE_UNREACHABLE,
  eufy_bridge_unreachable: SERVICE_UNREACHABLE,
  eufy_start_failed: 'The doorbell did not start its camera.',
  eufy_livestream_failed: 'The doorbell did not start its camera.',
  eufy_provider_not_configured: 'The doorbell is not set up yet.',
  bridge_not_configured: 'The doorbell is not set up yet.',
  doorbell_not_configured: 'The doorbell is not set up yet.',
  doorbell_mode_invalid: 'The doorbell setting on the Nexus PC is not valid.',
  codec_unsupported: "This TV can't play the camera's video.",
  unauthorized: 'This TV is not paired with Nexus.',
}

const NORMAL_STOPS = new Set(['user_stopped', 'ttl_expired'])

export function isDoorbellProblem(reason: unknown): reason is string {
  return typeof reason === 'string' && reason !== '' && !NORMAL_STOPS.has(reason)
}

export function doorbellProblemText(reason: string) {
  return PROBLEMS[reason] ?? 'Live view stopped unexpectedly.'
}

export type DoorbellSetup = 'checking' | 'unpaired' | 'unreachable' | 'unset' | 'invalid' | 'incomplete' | 'demo' | 'ready'

export function doorbellSetup(status: Pick<DoorbellStatus, 'mode' | 'configured'>, reachable: boolean, checked: boolean): DoorbellSetup {
  if (!reachable) return checked ? 'unreachable' : 'checking'
  if (status.mode === 'unset' || status.mode === 'invalid') return status.mode
  if (status.configured === false) return 'incomplete'
  return status.mode === 'mock' ? 'demo' : 'ready'
}

/** The short state shown on Home. A demo doorbell always says so. */
export function doorbellSummary(setup: DoorbellSetup, state: string) {
  if (setup === 'checking') return 'Checking…'
  if (setup === 'unpaired') return 'Not paired'
  if (setup === 'unreachable') return "Can't reach Nexus"
  if (setup === 'unset') return 'Not set up'
  if (setup === 'invalid') return 'Setting not valid'
  if (setup === 'incomplete') return 'Setup not finished'
  return setup === 'demo' ? `Demo · ${state}` : state
}

/** Says that rings are being missed, or '' when they arrive or this doorbell does not report them. */
export function ringAlertText(ringAlerts: DoorbellStatus['ringAlerts']) {
  switch (ringAlerts) {
    case 'not_receiving': return "Doorbell rings aren't reaching Nexus. Trying to reconnect."
    case 'not_signed_in': return "Doorbell rings aren't reaching Nexus. The doorbell service on the PC may need signing in."
    case 'device_missing': return "Doorbell rings aren't reaching Nexus. The doorbell service on the PC can't find this doorbell."
    default: return ''
  }
}
