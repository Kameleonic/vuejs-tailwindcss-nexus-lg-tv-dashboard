export type LibraryMediaType = 'film' | 'series' | 'documentary' | 'music'

export interface LibraryItem {
  id: string
  title: string
  description: string
  mediaType: LibraryMediaType
}

export interface LibraryRepository {
  getItems(): Promise<readonly LibraryItem[]>
}

export const libraryNotice = 'Fictional sample catalogue · playback and connections are not available'

export const mediaTypeLabels: Readonly<Record<LibraryMediaType, string>> = {
  film: 'Film',
  series: 'Series',
  documentary: 'Documentary',
  music: 'Music',
}

const sampleItems: readonly LibraryItem[] = Object.freeze([
  {
    id: 'harbour-lights',
    title: 'Harbour Lights',
    description: 'A fictional coastal drama about a lighthouse keeper’s final season on a rock no map shows.',
    mediaType: 'film',
  },
  {
    id: 'paper-meridian',
    title: 'Paper Meridian',
    description: 'An invented mystery series set in a city of tram lines, night markets and missing letters.',
    mediaType: 'series',
  },
  {
    id: 'glasswing-notes',
    title: 'Glasswing Field Notes',
    description: 'An imaginary nature study of insects that trade in light across a made-up valley.',
    mediaType: 'documentary',
  },
  {
    id: 'velvet-orbit',
    title: 'Velvet Orbit Sessions',
    description: 'Invented live recordings from a fictional planetarium band, captured in a single winter.',
    mediaType: 'music',
  },
  {
    id: 'cartographers-winter',
    title: 'The Cartographers’ Winter',
    description: 'A made-up adventure in which two mapmakers chase a river that appears only after snowfall.',
    mediaType: 'film',
  },
])

export const sampleLibrary: LibraryRepository = {
  async getItems() {
    return sampleItems
  },
}
