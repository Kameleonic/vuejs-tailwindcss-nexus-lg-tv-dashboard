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
    'Choose a game below to start it on your PC and stream it to this TV through Moonlight, or switch to the HDMI input connected to your PC or console.',
  steps: [
    'Set up Sunshine on the PC and add your games to it. Game files stay on the PC.',
    'Install Moonlight on the TV and pair it with the PC once, on the same home network.',
    'List the same games in the Nexus gateway catalogue so they appear here.',
    'Choose a game. Nexus checks the PC, then Moonlight starts the game and plays the stream.',
  ],
  limits: [
    'Moonlight handles pairing, streaming and controller input.',
    'Quit a running game in Moonlight before starting a different one.',
    'Controller support and latency are unverified on this TV.',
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
