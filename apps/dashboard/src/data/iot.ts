export interface IotDevice {
  id: string
  name: string
  kind: string
  room: string | null
  state: string | null
  online: boolean
  updated_at: string | null
  stale: boolean
  attributes: {
    programme: string | null
    phase: string | null
    remaining_min: number | null
    door_locked: boolean | null
    error: string | null
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function label(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const cleaned = value.trim().slice(0, 160)
  return cleaned && !/^(unknown|unavailable)$/i.test(cleaned) ? cleaned : null
}

export function readIotDevices(value: unknown): { configured: boolean; devices: IotDevice[] } | null {
  const { configured, devices } = record(value)
  if (typeof configured !== 'boolean' || !Array.isArray(devices)) return null
  const result = new Map<string, IotDevice>()
  for (const entry of devices) {
    const { id, name, kind, room, state, online, updated_at, stale, attributes } = record(entry)
    const deviceName = label(name)
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) || !deviceName
      || typeof online !== 'boolean' || typeof stale !== 'boolean' || result.has(id)) return null
    const { programme, phase, remaining_min, door_locked, error } = record(attributes)
    result.set(id, {
      id, name: deviceName, kind: label(kind) ?? 'device', room: label(room), state: label(state), online, stale,
      updated_at: typeof updated_at === 'string' && Number.isFinite(Date.parse(updated_at)) ? updated_at : null,
      attributes: {
        programme: label(programme), phase: label(phase), error: label(error),
        remaining_min: typeof remaining_min === 'number' && Number.isFinite(remaining_min) && remaining_min >= 0 ? remaining_min : null,
        door_locked: typeof door_locked === 'boolean' ? door_locked : null,
      },
    })
  }
  return { configured, devices: Array.from(result.values()) }
}

export function isLaundry(device: IotDevice) {
  return ['washer', 'dryer', 'washer_dryer'].includes(device.kind)
}

function cycleValue(value: string | null) {
  const state = value?.toLowerCase().replace(/[_ -]+/g, ' ') ?? ''
  if (/^(finished|completed?|cycle complete|end|ended)$/.test(state)) return 'complete'
  if (/^(run|running|wash|washing|rinse|rinsing|spin|spinning|dry|drying)$/.test(state)) return 'active'
  return null
}

export function cycleState(device: IotDevice) {
  if (!isLaundry(device) || !device.online || device.stale) return null
  return cycleValue(device.state) ?? cycleValue(device.attributes.phase)
}

export function devicePhaseLabel(device: IotDevice) {
  const cycle = cycleState(device)
  if (cycle === 'complete') return 'Cycle complete'
  const phase = device.attributes.phase
  const raw = cycle === 'active' && cycleValue(phase) === 'complete' ? device.state : phase ?? device.state
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1).replace(/_/g, ' ') : 'Status unknown'
}
