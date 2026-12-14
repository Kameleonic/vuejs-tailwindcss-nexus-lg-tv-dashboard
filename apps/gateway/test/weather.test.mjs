import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createWeatherService, readWeatherCoordinates } from '../src/weather.mjs';
import { createPairingAuth } from '../src/auth.mjs';
import { createRequestHandler } from '../src/routes.mjs';

const payload = () => new Response(JSON.stringify({ current: {
  temperature_2m: 12.4, weather_code: 3, is_day: 1, time: '2026-12-13T12:00',
} }), { status: 200 });

function forecastPayload() {
  const days = Array.from({ length: 7 }, (_, day) => new Date(Date.UTC(2026, 11, 13 + day)).toISOString().slice(0, 10));
  const hours = Array.from({ length: 168 }, (_, hour) => {
    const date = new Date(Date.UTC(2026, 11, 13, hour));
    return `${date.toISOString().slice(0, 16)}`;
  });
  return new Response(JSON.stringify({
    timezone: 'Europe/London', current: { temperature_2m: 8, weather_code: 2, is_day: 0, time: '2026-06-01T12:00' },
    daily: { time: days, weather_code: days.map(() => 2), temperature_2m_max: days.map(() => 10), temperature_2m_min: days.map(() => 4), sunrise: days.map((d) => `${d}T04:50`), sunset: days.map((d) => `${d}T21:15`), wind_speed_10m_max: days.map(() => 22), uv_index_max: days.map(() => 3.5) },
    hourly: { time: hours, temperature_2m: hours.map((_, i) => 8 + Math.sin(i / 8)), precipitation_probability: hours.map((_, i) => i % 4 * 20) },
  }), { status: 200 });
}

describe('weather configuration and cache', () => {
  it('requires valid coarse coordinates as a pair', () => {
    assert.equal(readWeatherCoordinates({ NEXUS_WEATHER_LATITUDE: '51.5' }), null);
    assert.equal(readWeatherCoordinates({ NEXUS_WEATHER_LATITUDE: '91', NEXUS_WEATHER_LONGITUDE: '0' }), null);
    assert.deepEqual(readWeatherCoordinates({ NEXUS_WEATHER_LATITUDE: '51.5', NEXUS_WEATHER_LONGITUDE: '-0.1' }), { latitude: 51.5, longitude: -0.1 });
  });

  it('normalizes town input and rejects unsafe or oversized names', async () => {
    const { normalizeWeatherTown } = await import('../src/weather.mjs');
    assert.equal(normalizeWeatherTown('  Codnor   Derbyshire '), 'Codnor Derbyshire');
    assert.equal(normalizeWeatherTown('Codnor<script>'), null);
    assert.equal(normalizeWeatherTown('x'.repeat(81)), null);
  });

  it('fetches current Open-Meteo data and reuses it for 15 minutes', async () => {
    let calls = 0;
    const service = createWeatherService({ env: { NEXUS_WEATHER_LATITUDE: '51.5', NEXUS_WEATHER_LONGITUDE: '-0.1' }, fetchImpl: async (url) => { calls++; assert.match(String(url), /current=temperature_2m/); return payload(); } });
    assert.deepEqual(await service.getCurrent(), { temperatureC: 12.4, weatherCode: 3, isDay: true, updatedAt: '2026-12-13T12:00:00.000Z', stale: false });
    await service.getCurrent();
    assert.equal(calls, 1);
  });

  it('geocodes an optional UK town and returns the resolved town with UTC time', async () => {
    const calls = [];
    const service = createWeatherService({
      env: {},
      fetchImpl: async (url) => {
        calls.push(String(url));
        if (String(url).includes('geocoding-api')) return new Response(JSON.stringify({ results: [{ name: 'Codnor', latitude: 53.04, longitude: -1.38, country_code: 'GB' }] }), { status: 200 });
        return payload();
      },
    });
    const current = await service.getCurrent('Codnor');
    assert.equal(current.town, 'Codnor');
    assert.equal(current.updatedAt, '2026-12-13T12:00:00.000Z');
    assert.match(calls[0], /countryCode=GB/);
    assert.match(calls[1], /latitude=53.04/);
  });

  it('normalizes seven daily and hourly forecasts with the provider timezone', async () => {
    const service = createWeatherService({ env: { NEXUS_WEATHER_LATITUDE: '51.5', NEXUS_WEATHER_LONGITUDE: '-0.1' }, fetchImpl: async () => forecastPayload() });
    const current = await service.getCurrent();
    assert.equal(current.updatedAt, '2026-06-01T11:00:00.000Z');
    assert.equal(current.forecast.timezone, 'Europe/London');
    assert.equal(current.forecast.days.length, 7);
    assert.equal(current.forecast.days[0].sunrise, '2026-12-13T04:50:00.000Z');
    assert.equal(current.forecast.days[0].windMaxKmh, 22);
    assert.equal(current.forecast.hourly.length, 168);
    assert.equal(current.forecast.hourly[0].precipitationProbability, 0);
  });

  it('serves bounded stale cache on upstream failure and returns unavailable without a cache', async () => {
    let time = 0;
    let fail = false;
    const service = createWeatherService({ env: { NEXUS_WEATHER_LATITUDE: '0', NEXUS_WEATHER_LONGITUDE: '0' }, now: () => time, fetchImpl: async () => { if (fail) throw Error('offline'); return payload(); } });
    await service.getCurrent();
    time = 16 * 60 * 1000;
    fail = true;
    assert.equal((await service.getCurrent()).stale, true);
    time = 25 * 60 * 60 * 1000;
    assert.equal(await service.getCurrent(), null);
    assert.equal(await createWeatherService({ env: {} }).getCurrent(), null);
  });
});

describe('weather route auth and response', () => {
  it('enforces paired auth and passes validated town through to the mocked reader', async () => {
    const auth = createPairingAuth({ lanAuthRequired: true });
    const { pin } = auth.startPairing();
    const { data } = auth.claimPairing({ pin, deviceName: 'Test' });
    const receivedTowns = [];
    const handler = createRequestHandler({
      env: {}, auth, doorbell: {}, library: {},
      weather: { async getCurrent(town) { receivedTowns.push(town); return { temperatureC: 8, weatherCode: 2, isDay: true, updatedAt: '2026-12-13T12:00:00.000Z', stale: false, town: 'Codnor' }; } },
    });
    const invoke = async (authorization, url = '/api/v1/weather?town=Codnor') => {
      const res = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } };
      await handler({ method: 'GET', url, headers: authorization ? { authorization } : {} }, res);
      return res;
    };
    assert.equal((await invoke()).status, 401);
    const response = await invoke(`Bearer ${data.token}`);
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.body), { temperatureC: 8, weatherCode: 2, isDay: true, updatedAt: '2026-12-13T12:00:00.000Z', stale: false, town: 'Codnor' });
    assert.deepEqual(receivedTowns, ['Codnor']);
    assert.equal((await invoke(`Bearer ${data.token}`, '/api/v1/weather?town=%3Cscript%3E')).status, 400);
  });
});
