export interface CapabilityStatus {
  id: string
  label: string
  state: string
  note: string
}

// Static empty and unavailable states. No live counts or measurements are represented here.
export const capabilityStatuses: readonly CapabilityStatus[] = Object.freeze([
  {
    id: 'live-tv',
    label: 'Live TV',
    state: 'Unavailable',
    note: 'No tuner or provider is connected. The TV screen shows a fictional sample guide only.',
  },
  {
    id: 'recordings',
    label: 'Recordings',
    state: 'Empty',
    note: 'This build stores no recordings.',
  },
  {
    id: 'downloads',
    label: 'Downloads',
    state: 'None active',
    note: 'Nothing is queued or fetched from the network.',
  },
  {
    id: 'devices',
    label: 'Connected devices',
    state: 'None paired',
    note: 'No gateway or PC host has been paired.',
  },
])
