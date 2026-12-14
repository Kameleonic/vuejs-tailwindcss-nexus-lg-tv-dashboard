const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const CACHE_MS = 15 * 60 * 1000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;
const MAX_LOCATIONS = 12;
const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';

function parseProviderTime(value, timeZone = 'GMT') {
  if (typeof value !== 'string') return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value)) {
    const explicit = Date.parse(value);
    return Number.isFinite(explicit) ? new Date(explicit).toISOString() : null;
  }
  const parts = value.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?$/);
  if (!parts) return null;
  const wall = Date.UTC(+parts[1], +parts[2] - 1, +parts[3], +parts[4], +parts[5], +(parts[6] ?? 0));
  const milliseconds = Number(`0.${parts[7] ?? 0}`) * 1000;
  const check = new Date(wall);
  if (check.getUTCFullYear() !== +parts[1] || check.getUTCMonth() !== +parts[2] - 1 || check.getUTCDate() !== +parts[3]) return null;
  try {
    let instant = wall;
    const formatter = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    for (let i = 0; i < 3; i++) {
      const formatted = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(({ type, value: part }) => [type, part]));
      const rendered = Date.UTC(+formatted.year, +formatted.month - 1, +formatted.day, +formatted.hour, +formatted.minute, +formatted.second);
      instant += wall - rendered;
    }
    return new Date(instant + milliseconds).toISOString();
  } catch {
    return null;
  }
}

/** Reads optional, bounded coordinates. Both values are required to enable weather. */
export function readWeatherCoordinates(env = process.env) {
  const latRaw = env.NEXUS_WEATHER_LATITUDE?.trim();
  const lonRaw = env.NEXUS_WEATHER_LONGITUDE?.trim();
  if (!latRaw || !lonRaw || !/^-?\d+(?:\.\d+)?$/.test(latRaw) || !/^-?\d+(?:\.\d+)?$/.test(lonRaw)) return null;
  const latitude = Number(latRaw);
  const longitude = Number(lonRaw);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

export function normalizeWeatherTown(value) {
  if (typeof value !== 'string') return null;
  const town = value.trim().replace(/\s+/g, ' ');
  if (!town || town.length > 80 || !/^[\p{L}\p{M}\p{N} .,'’-]+$/u.test(town)) return null;
  return town;
}

function normalizeForecast(body) {
  const daily = body?.daily;
  const hourly = body?.hourly;
  const zone = typeof body?.timezone === 'string' ? body.timezone : 'GMT';
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { return null; }
  const arrays = ['time', 'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'sunrise', 'sunset', 'wind_speed_10m_max', 'uv_index_max'];
  if (!daily || arrays.some((key) => !Array.isArray(daily[key]) || daily[key].length !== 7)) return null;
  const hours = ['time', 'temperature_2m', 'precipitation_probability'];
  if (!hourly || hours.some((key) => !Array.isArray(hourly[key]) || hourly[key].length < 24 || hourly[key].length > 192)) return null;
  if (!hours.every((key) => hourly[key].length === hourly.time.length)) return null;
  const days = daily.time.map((date, index) => {
    const code = daily.weather_code[index];
    const high = daily.temperature_2m_max[index];
    const low = daily.temperature_2m_min[index];
    const wind = daily.wind_speed_10m_max[index];
    const uv = daily.uv_index_max[index];
    const sunrise = parseProviderTime(daily.sunrise[index], zone);
    const sunset = parseProviderTime(daily.sunset[index], zone);
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(code) || code < 0 || code > 99
      || !Number.isFinite(high) || high < -100 || high > 70 || !Number.isFinite(low) || low < -100 || low > 70
      || !Number.isFinite(wind) || wind < 0 || wind > 500 || !Number.isFinite(uv) || uv < 0 || uv > 50 || !sunrise || !sunset) return null;
    return { date, weatherCode: code, temperatureMaxC: high, temperatureMinC: low, sunrise, sunset, windMaxKmh: wind, uvIndexMax: uv };
  });
  if (days.some((day) => !day)) return null;
  const hourlyForecast = hourly.time.map((time, index) => {
    const temperatureC = hourly.temperature_2m[index];
    const precipitationProbability = hourly.precipitation_probability[index];
    const at = parseProviderTime(time, zone);
    if (!at || !Number.isFinite(temperatureC) || temperatureC < -100 || temperatureC > 70
      || !Number.isFinite(precipitationProbability) || precipitationProbability < 0 || precipitationProbability > 100) return null;
    return { at, temperatureC, precipitationProbability };
  });
  if (hourlyForecast.some((hour) => !hour)) return null;
  return { timezone: zone, days, hourly: hourlyForecast };
}

/** Creates a cached weather reader; stale values are served for at most 24 hours. */
export function createWeatherService({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 5000, now = Date.now } = {}) {
  const coordinates = readWeatherCoordinates(env);
  const cache = new Map();
  const inFlight = new Map();
  return {
    async getCurrent(requestedTown) {
      const town = requestedTown === undefined ? null : normalizeWeatherTown(requestedTown);
      if (requestedTown !== undefined && !town) return null;
      if (!town && !coordinates) return null;
      const key = town ? `town:${town.toLocaleLowerCase('en-GB')}` : 'coordinates:default';
      const cached = cache.get(key);
      const age = cached ? now() - cached.fetchedAt : Infinity;
      if (age < CACHE_MS) return { ...cached.value, stale: false };
      if (inFlight.has(key)) return inFlight.get(key);
      if (inFlight.size >= MAX_LOCATIONS) return null;
      const request = (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
          let location = coordinates;
          let resolvedTown = null;
          if (town) {
            const geocodeUrl = new URL(GEOCODING_URL);
            geocodeUrl.search = new URLSearchParams({ name: town, count: '1', language: 'en', countryCode: 'GB' }).toString();
            const geocodeResponse = await fetchImpl(geocodeUrl, { signal: controller.signal });
            if (!geocodeResponse.ok) throw new Error('weather_geocoding_failed');
            const geocodeBody = await geocodeResponse.json();
            const result = geocodeBody?.results?.[0];
            if (typeof result?.name !== 'string' || !result.name.trim() || result.name.length > 80 || !Number.isFinite(result.latitude) || result.latitude < -90 || result.latitude > 90 || !Number.isFinite(result.longitude) || result.longitude < -180 || result.longitude > 180 || result.country_code !== 'GB') throw new Error('weather_geocoding_failed');
            location = { latitude: result.latitude, longitude: result.longitude };
            resolvedTown = result.name;
          }
          const url = new URL(OPEN_METEO_URL);
          url.search = new URLSearchParams({
            latitude: String(location.latitude), longitude: String(location.longitude),
            current: 'temperature_2m,weather_code,is_day',
            hourly: 'temperature_2m,precipitation_probability',
            daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,wind_speed_10m_max,uv_index_max',
            forecast_days: '7', timezone: 'auto', wind_speed_unit: 'kmh',
          }).toString();
          const response = await fetchImpl(url, { signal: controller.signal });
          if (!response.ok) throw new Error('weather_upstream_failed');
          const body = await response.json();
          const current = body?.current;
          const timeZone = typeof body?.timezone === 'string' ? body.timezone : 'GMT';
          const updatedAt = parseProviderTime(current?.time, timeZone);
          if (!Number.isFinite(current?.temperature_2m) || !Number.isInteger(current?.weather_code) || current.weather_code < 0 || current.weather_code > 99 || ![0, 1].includes(current?.is_day) || !updatedAt) throw new Error('invalid_weather_payload');
          const forecast = normalizeForecast(body);
          const value = { temperatureC: current.temperature_2m, weatherCode: current.weather_code, isDay: current.is_day === 1, updatedAt, stale: false, ...(resolvedTown ? { town: resolvedTown } : {}), ...(forecast ? { forecast } : {}) };
          cache.delete(key);
          cache.set(key, { value, fetchedAt: now() });
          while (cache.size > MAX_LOCATIONS) cache.delete(cache.keys().next().value);
          return value;
        } catch {
          const staleEntry = cache.get(key);
          const staleAge = staleEntry ? now() - staleEntry.fetchedAt : Infinity;
          return staleAge <= MAX_STALE_MS ? { ...staleEntry.value, stale: true } : null;
        } finally {
          clearTimeout(timeout);
          inFlight.delete(key);
        }
      })();
      inFlight.set(key, request);
      return request;
    },
  };
}
