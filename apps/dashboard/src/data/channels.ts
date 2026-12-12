export interface SampleProgramme {
  start: string
  title: string
  description: string
}

export interface SampleChannel {
  id: string
  number: string
  name: string
  programmes: readonly SampleProgramme[]
}

export const tvNotice =
  'Fictional sample channels and times · not live · playback and provider connections are unavailable in this build'

// All channels, titles and times are invented for layout and focus testing.
export const sampleChannels: readonly SampleChannel[] = Object.freeze([
  {
    id: 'northlight-1',
    number: '101',
    name: 'Northlight One',
    programmes: [
      { start: '18:00', title: 'Lantern Street', description: 'A fictional neighbourhood drama about a shared garden.' },
      { start: '18:45', title: 'Tide Table', description: 'An invented quiz show about predicting harbour weather.' },
      { start: '19:30', title: 'Evening Bulletin', description: 'Sample news summary with placeholder headlines.' },
    ],
  },
  {
    id: 'tidewater',
    number: '102',
    name: 'Tidewater',
    programmes: [
      { start: '18:00', title: 'Glass Reef', description: 'An imaginary documentary about a coral that does not exist.' },
      { start: '19:00', title: 'Kite Season', description: 'A made-up travel series across three invented islands.' },
      { start: '19:40', title: 'Low Tide Cinema', description: 'A fictional film slot with no title rights attached.' },
    ],
  },
  {
    id: 'kestrel-sport',
    number: '205',
    name: 'Kestrel Sport',
    programmes: [
      { start: '18:15', title: 'Fictional League Preview', description: 'Sample pre-match talk for an invented league.' },
      { start: '19:00', title: 'Match Placeholder', description: 'A sample fixture; no real teams or scores are shown.' },
      { start: '21:00', title: 'Highlights Studio', description: 'Studio segment with made-up clips and commentary.' },
    ],
  },
  {
    id: 'lantern-arts',
    number: '310',
    name: 'Lantern Arts',
    programmes: [
      { start: '18:30', title: 'Paper Orchestra', description: 'Invented concert recorded in a fictional hall.' },
      { start: '19:30', title: 'Sketchbook Hour', description: 'A made-up drawing workshop for beginners.' },
      { start: '20:30', title: 'Late Gallery', description: 'Sample tour of an imaginary art collection.' },
    ],
  },
  {
    id: 'ember-docs',
    number: '412',
    name: 'Ember Docs',
    programmes: [
      { start: '18:00', title: 'Quarry Lights', description: 'An imaginary series about a town built around a mine.' },
      { start: '18:50', title: 'Field Notes Live', description: 'Sample factual programme with placeholder footage.' },
      { start: '19:50', title: 'Night Survey', description: 'A fictional study of invented night-time birds.' },
    ],
  },
])
