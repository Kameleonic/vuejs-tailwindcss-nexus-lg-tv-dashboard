export interface HandoffScreen {
  id: 'gaming' | 'desktop'
  title: string
  status: string
  summary: string
  steps: readonly string[]
  limits: readonly string[]
}

// Copy only: no host discovery, pairing, launch, network or executable behaviour exists in this build.
export const gamingScreen: HandoffScreen = Object.freeze({
  id: 'gaming',
  title: 'Gaming',
  status: 'Disconnected · no PC host configured',
  summary:
    'Games run on a PC, not on this TV. A future streaming setup would send the PC’s picture to the TV and controller input back to the PC. Nothing is connected in this build.',
  steps: [
    'On the PC, install a game streaming host and sign in. Game files stay on the PC.',
    'On the TV, a streaming client app is also needed. This dashboard does not include one.',
    'Pair the TV with the PC while both are on the same home network.',
    'Start a game from the PC side, then play from the TV.',
  ],
  limits: [
    'No games, ROMs or emulators are included or referenced.',
    'There is no connect action yet; pairing is not implemented.',
    'Controller support and latency are unverified on any TV model.',
  ],
})

export const desktopScreen: HandoffScreen = Object.freeze({
  id: 'desktop',
  title: 'Desktop',
  status: 'Disconnected · no PC desktop host configured',
  summary:
    'A remote desktop view would show the PC’s screen on the TV, with keyboard and mouse input sent back to the PC. Nothing is connected in this build.',
  steps: [
    'On the PC, enable a desktop streaming host and sign in to Windows as usual.',
    'On the TV, a client app and a paired keyboard, mouse or remote are needed. Support depends on the TV model.',
    'Start the session from the PC or a paired client. This screen does not open a session.',
    'End the session on the PC when you are finished.',
  ],
  limits: [
    'No remote shell, launcher or executable is started from this app.',
    'Keyboard and pointer support varies by client and is unverified.',
    'No network calls are made from this screen.',
  ],
})
