export const WEATHER_TOWN_KEY = 'nexus.weather.town'
export const WEATHER_TOWN_MAX_LENGTH = 80

export function readWeatherTown() {
  try {
    return localStorage.getItem(WEATHER_TOWN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveWeatherTown(town: string) {
  if (town) localStorage.setItem(WEATHER_TOWN_KEY, town)
  else localStorage.removeItem(WEATHER_TOWN_KEY)
}
