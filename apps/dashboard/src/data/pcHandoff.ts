export interface HandoffScreen {
  id: 'gaming' | 'desktop'
  title: string
  status: string
  summary: string
  steps: readonly string[]
  limits: readonly string[]
}

export const gamingScreen: HandoffScreen = Object.freeze({
  id: 'gaming',
  title: 'Gaming',
  status: 'Disconnected · no PC host configured',
  summary:
    'Open Moonlight to stream games from your PC, or switch to the HDMI input connected to your PC or console.',
  steps: [
    'Set up a streaming host on the PC. Game files stay on the PC.',
    'Install Moonlight on the TV, then open it using the button above.',
    'Pair Moonlight with the PC while both are on the same home network.',
    'Select a game from the host in Moonlight.',
  ],
  limits: [
    'Moonlight handles pairing and streaming.',
    'Controller support and latency are unverified on any TV model.',
  ],
})

export const desktopScreen: HandoffScreen = Object.freeze({
  id: 'desktop',
  title: 'Desktop',
  status: 'Disconnected · no PC desktop host configured',
  summary:
    'Open your PC desktop in Moonlight or switch to the HDMI input connected to your PC.',
  steps: [
    'Set up desktop streaming on your PC and sign in.',
    'Open Moonlight on the TV and connect to your paired PC.',
    'Select the desktop session and use your paired keyboard and mouse.',
    'End the session in Moonlight when you are finished.',
  ],
  limits: [
    'Keyboard and pointer support varies by client and is unverified.',
    'The gateway reports host availability. Moonlight handles the session.',
  ],
})
