import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { createPinia, setActivePinia } from 'pinia';
import { createSpatialFocusController } from '../src/composables/useSpatialNavigation.ts';
import { createGatewayDashboardRepository } from '../src/data/dashboard.ts';
import { createGatewayLibraryRepository } from '../src/data/library.ts';
import { isWebOsRuntime, launchWebOsApp, WEBOS_APP_IDS } from '../src/services/webos.ts';
import { useDashboardStore } from '../src/stores/dashboard.ts';
import { useDoorbellStore } from '../src/stores/doorbell.ts';
import { useGatewayAuthStore } from '../src/stores/gatewayAuth.ts';
import { useLibraryStore } from '../src/stores/library.ts';

interface FakeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface FakeElement {
  id: string;
  rect: FakeRect;
  focused: boolean;
  disabled?: boolean;
  isNav?: boolean;
  isCurrentNav?: boolean;
  focus(): void;
  getBoundingClientRect(): FakeRect;
  getClientRects(): FakeRect[];
  matches(selector: string): boolean;
  closest(selector: string): null;
}

function makeControl(id: string, rect: FakeRect, opts: { isNav?: boolean; isCurrentNav?: boolean } = {}): FakeElement {
  const el: FakeElement = {
    id,
    rect,
    focused: false,
    isNav: opts.isNav,
    isCurrentNav: opts.isCurrentNav,
    focus() {
      el.focused = true;
      (globalThis.document as unknown as { activeElement: FakeElement }).activeElement = el;
    },
    getBoundingClientRect() {
      return el.rect;
    },
    getClientRects() {
      return [el.rect];
    },
    matches(selector: string) {
      return selector === ':disabled' ? Boolean(el.disabled) : false;
    },
    closest() {
      return null;
    },
  };
  return el;
}

function installFakeDocument(controls: FakeElement[], active: FakeElement | null) {
  const body = { id: 'body' };
  const fakeDoc = {
    body,
    activeElement: active ?? body,
    querySelector(selector: string) {
      if (selector.includes('aria-current="location"')) {
        return controls.find((c) => c.isNav && c.isCurrentNav) ?? null;
      }
      if (selector.includes('data-nav-focus')) {
        return controls.find((c) => c.isNav) ?? null;
      }
      return null;
    },
    querySelectorAll(selector: string) {
      if (selector === '[data-spatial-focus]') {
        return controls;
      }
      return [];
    },
  };
  Object.defineProperty(globalThis, 'document', {
    value: fakeDoc,
    configurable: true,
    writable: true,
  });
}

function keyEvent(key: string, extra: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key,
    keyCode: extra.keyCode ?? 0,
    defaultPrevented: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    ...extra,
  } as KeyboardEvent;
}

describe('useSpatialNavigation edge scroll fallback', () => {
  const originalDocument = globalThis.document;

  afterEach(() => {
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
  });

  it('moves focus to the nearest control in the arrow direction', () => {
    const nav = makeControl('nav-now', { left: 20, top: 100, width: 160, height: 60 }, { isNav: true, isCurrentNav: true });
    const topBtn = makeControl('btn-top', { left: 300, top: 100, width: 200, height: 50 });
    const bottomBtn = makeControl('btn-bottom', { left: 300, top: 260, width: 200, height: 50 });
    installFakeDocument([nav, topBtn, bottomBtn], topBtn);

    const controller = createSpatialFocusController();
    const handled = controller.handleKey(keyEvent('ArrowDown'));

    assert.equal(handled, true);
    assert.equal(bottomBtn.focused, true);
  });

  it('returns false when no control exists further in that direction so native scrolling works', () => {
    const nav = makeControl('nav-now', { left: 20, top: 100, width: 160, height: 60 }, { isNav: true, isCurrentNav: true });
    const bottomBtn = makeControl('btn-bottom', { left: 300, top: 260, width: 200, height: 50 });
    installFakeDocument([nav, bottomBtn], bottomBtn);

    const controller = createSpatialFocusController();
    const handled = controller.handleKey(keyEvent('ArrowDown'));

    assert.equal(handled, false);
    assert.equal(globalThis.document.activeElement, bottomBtn as unknown as Element);
  });

  it('returns focus to the current nav item on webOS Back (keyCode 461)', () => {
    const nav = makeControl('nav-now', { left: 20, top: 100, width: 160, height: 60 }, { isNav: true, isCurrentNav: true });
    const btn = makeControl('btn-top', { left: 300, top: 100, width: 200, height: 50 });
    installFakeDocument([nav, btn], btn);

    const controller = createSpatialFocusController();
    const handled = controller.handleKey(keyEvent('Unidentified', { keyCode: 461 }));

    assert.equal(handled, true);
    assert.equal(nav.focused, true);
  });
});

describe('useDashboardStore live vs sample fallback', () => {
  it('loads live gateway status and sets dataSource to live when reachable', async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          mode: 'mock',
          services: [
            { id: 'nas', name: 'Network storage', state: 'available' },
            { id: 'home-assistant', name: 'Home Assistant', state: 'unknown' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    await store.load(createGatewayDashboardRepository({ fetchImpl: fakeFetch, timeoutMs: 500 }));

    assert.equal(store.loadStatus, 'ready');
    assert.equal(store.dataSource, 'live');
    assert.equal(store.snapshot?.dataMode, 'live');
    assert.deepEqual(store.snapshot?.services, [
      { id: 'gateway', label: 'Local gateway', state: 'available' },
      { id: 'nas', label: 'Network storage', state: 'available' },
      { id: 'home-assistant', label: 'Home Assistant', state: 'unknown' },
    ]);
  });

  it('falls back to sample data when the gateway is offline or returns an error', async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    const offlineFetch: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };

    await store.load(createGatewayDashboardRepository({ fetchImpl: offlineFetch, timeoutMs: 200 }));

    assert.equal(store.loadStatus, 'ready');
    assert.equal(store.dataSource, 'sample');
    assert.equal(store.snapshot?.dataMode, 'sample');
    assert.equal(store.snapshot?.featuredMedia?.title, 'The Quiet Orbit');
  });

  it('falls back to sample data when the gateway returns HTTP 503', async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    const errorFetch: typeof fetch = async () => new Response('unavailable', { status: 503 });

    await store.load(createGatewayDashboardRepository({ fetchImpl: errorFetch, timeoutMs: 200 }));

    assert.equal(store.loadStatus, 'ready');
    assert.equal(store.dataSource, 'sample');
  });
});

describe('useDoorbellStore event history', () => {
  it('loads the selected range, keeps the newest response, and ignores a stale one', async () => {
    setActivePinia(createPinia());
    const store = useDoorbellStore();
    const requested: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      requested.push(url);
      const range = new URL(url, 'http://gateway.test').searchParams.get('range');
      const events = [{ id: 'e1', type: 'ring', at: '2026-12-13T09:00:00.000Z', message: 'Front Door Ringing' }];
      return new Response(
        JSON.stringify({ range, since: '2026-12-13T00:00:00.000Z', total: events.length, events }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    await store.loadHistory('today', fakeFetch);
    assert.equal(store.historyRange, 'today');
    assert.equal(store.history.length, 1);
    assert.equal(store.history[0].type, 'ring');
    assert.equal(store.historyTotal, 1);
    assert.ok(requested[0].startsWith('/api/v1/doorbell/history?range=today&limit=200'));

    await store.loadHistory('30d', fakeFetch);
    assert.equal(store.historyRange, '30d');
    assert.ok(requested[1].includes('range=30d'));
  });

  it('leaves the previous history in place when the gateway is unreachable', async () => {
    setActivePinia(createPinia());
    const store = useDoorbellStore();
    const fakeFetch: typeof fetch = async () => {
      throw new TypeError('network down');
    };
    store.history = [{ id: 'kept', type: 'motion', at: '2026-12-13T08:00:00.000Z' }];
    await store.loadHistory('today', fakeFetch);
    assert.equal(store.history.length, 1);
    assert.equal(store.historyLoading, false);
  });
});

describe('useDoorbellStore start, stop, ring, and offline fallback lifecycle', () => {
  it('fetches status, starts live stream with countdown, and stops cleanly', async () => {
    setActivePinia(createPinia());
    const store = useDoorbellStore();
    const expiresAt = new Date(Date.now() + 90_000).toISOString();

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === '/api/v1/doorbell/status' && init?.method === 'GET') {
        return new Response(
          JSON.stringify({
            model: 'Eufy Video Doorbell C31 (T8223)',
            mode: 'mock',
            state: 'sleeping',
            powerMode: 'wired_or_battery',
            batteryPercent: 86,
            lastEvent: null,
            session: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/v1/doorbell/stream/start' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            sessionId: 'c31-test01',
            state: 'live',
            streamUrl: '/api/v1/doorbell/mock/feed?session=c31-test01',
            protocol: 'mock-live-stage',
            expiresAt,
            remainingSeconds: 90,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/v1/doorbell/stream/stop' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ stopped: true, reason: 'user_stopped', state: 'sleeping' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    };

    await store.fetchStatus(fakeFetch);
    assert.equal(store.gatewayReachable, true);
    assert.equal(store.status.state, 'sleeping');

    const session = await store.startLive(fakeFetch);
    assert.equal(session?.sessionId, 'c31-test01');
    assert.equal(store.isLive, true);
    assert.ok(store.remainingSeconds > 0);

    const stopped = await store.stopLive(fakeFetch);
    assert.equal(stopped, true);
    assert.equal(store.isLive, false);
    assert.equal(store.status.state, 'sleeping');
    assert.equal(store.remainingSeconds, 0);
    store.disconnectEvents();
  });

  it('surfaces and dismisses ring alert banner via mock ring trigger', async () => {
    setActivePinia(createPinia());
    const store = useDoorbellStore();

    const ringFetch: typeof fetch = async (input) => {
      assert.equal(String(input), '/api/v1/doorbell/mock/ring');
      return new Response(
        JSON.stringify({
          type: 'ring',
          message: 'Front Door Ringing — Press OK to View Live',
          at: '2026-12-12T16:15:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const ok = await store.triggerMockRing(ringFetch);
    assert.equal(ok, true);
    assert.equal(store.ringBanner.visible, true);
    assert.equal(store.ringBanner.message, "Someone's at the front door.", 'the wording is this app\'s own, whatever an older gateway sends');

    store.dismissRingBanner();
    assert.equal(store.ringBanner.visible, false);
    store.disconnectEvents();
  });

  it('falls back to offline state cleanly when gateway is unreachable', async () => {
    setActivePinia(createPinia());
    const store = useDoorbellStore();
    const offlineFetch: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };

    await store.fetchStatus(offlineFetch);
    assert.equal(store.gatewayReachable, false);
    assert.equal(store.status.state, 'offline');
    store.disconnectEvents();
  });
});

describe('useLibraryStore live vs sample fallback', () => {
  it('loads opaque-ID live media catalog when gateway returns live items', async () => {
    setActivePinia(createPinia());
    const store = useLibraryStore();
    const liveFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          mode: 'live',
          items: [
            {
              id: '0123456789abcdef',
              title: 'Demo Reel',
              mediaType: 'video',
              extension: 'mp4',
              sizeBytes: 10485760,
              streamUrl: '/api/v1/library/items/0123456789abcdef/stream',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    await store.load(createGatewayLibraryRepository({ fetchImpl: liveFetch, timeoutMs: 200 }));

    assert.equal(store.loadStatus, 'ready');
    assert.equal(store.dataSource, 'live');
    assert.equal(store.items.length, 1);
    assert.equal(store.items[0].streamUrl, '/api/v1/library/items/0123456789abcdef/stream');
  });

  it('falls back to sample library when gateway is offline or returns sample mode', async () => {
    setActivePinia(createPinia());
    const store = useLibraryStore();
    const sampleFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ mode: 'sample', items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await store.load(createGatewayLibraryRepository({ fetchImpl: sampleFetch, timeoutMs: 200 }));

    assert.equal(store.loadStatus, 'ready');
    assert.equal(store.dataSource, 'sample');
    assert.equal(store.items.length, 5);
  });
});

describe('useGatewayAuthStore pairing, headers, and URL token injection', () => {
  it('pairs with PIN, builds Bearer headers, injects query tokens, and unpairs cleanly', async () => {
    setActivePinia(createPinia());
    const auth = useGatewayAuthStore();
    assert.equal(auth.isPaired, false);
    assert.deepEqual(auth.authHeaders(), {});
    assert.equal(auth.withAuthToken('/api/v1/doorbell/events'), '/api/v1/doorbell/events');

    const pairFetch: typeof fetch = async (input, init) => {
      assert.equal(String(input), 'http://192.168.99.10:8787/api/v1/pair/claim');
      assert.equal(init?.method, 'POST');
      return new Response(
        JSON.stringify({
          deviceId: 'tv-abc123',
          token: 'secret-tv-token',
          deviceName: 'Living Room C2',
          pairedAt: '2026-12-12T16:30:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const result = await auth.pairWithPin(
      { gatewayUrl: 'http://192.168.99.10:8787/', pin: '123456', deviceName: 'Living Room C2' },
      pairFetch,
    );
    assert.equal(result.ok, true);
    assert.equal(auth.isPaired, true);
    assert.equal(auth.deviceName, 'Living Room C2');
    assert.deepEqual(auth.authHeaders(), { Authorization: 'Bearer secret-tv-token' });
    assert.equal(
      auth.withAuthToken('/api/v1/doorbell/events'),
      'http://192.168.99.10:8787/api/v1/doorbell/events?token=secret-tv-token',
    );
    assert.equal(
      auth.withAuthToken('/api/v1/library/items/abc/stream?quality=hd'),
      'http://192.168.99.10:8787/api/v1/library/items/abc/stream?quality=hd&token=secret-tv-token',
    );

    auth.unpair();
    assert.equal(auth.isPaired, false);
    assert.deepEqual(auth.authHeaders(), {});
  });
});

describe('live Home feed mapping and webOS TV 24 native launcher', () => {
  it('maps live recentActivity and featuredMedia from gateway /api/v1/status', async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    const liveFeedFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          mode: 'live',
          services: [{ id: 'devswarm', name: 'DevSwarm', state: 'available' }],
          recentActivity: [
            { id: 'devswarm-7', label: 'DevSwarm Run #7 · running (nexus-dev)', source: 'devswarm' },
          ],
          featuredMedia: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    await store.load(createGatewayDashboardRepository({ fetchImpl: liveFeedFetch, timeoutMs: 200 }));

    assert.equal(store.dataSource, 'live');
    assert.equal(store.snapshot?.featuredMedia, undefined);
    assert.deepEqual(store.snapshot?.activeJobs, [
      { id: 'devswarm-7', label: 'DevSwarm Run #7 · running (nexus-dev)', source: 'devswarm' },
    ]);
  });

  it('launches webOS apps via Luna service and falls back safely in desktop browsers', async () => {
    assert.equal(isWebOsRuntime({}), false);
    const fallback = await launchWebOsApp(WEBOS_APP_IDS.youtube, undefined, {});
    assert.equal(fallback.ok, false);
    assert.equal(fallback.simulated, true);
    assert.match(fallback.message, /youtube\.leanback\.v4/);

    let requestedUri = '';
    let requestedId = '';
    const fakeWebOsWindow = {
      webOS: {
        service: {
          request(uri: string, options: { parameters?: Record<string, unknown>; onSuccess?: (r: unknown) => void }) {
            requestedUri = uri;
            requestedId = String(options.parameters?.id ?? '');
            options.onSuccess?.({ returnValue: true });
          },
        },
      },
    };
    assert.equal(isWebOsRuntime(fakeWebOsWindow), true);
    const launched = await launchWebOsApp(WEBOS_APP_IDS.moonlight, undefined, fakeWebOsWindow);
    assert.equal(launched.ok, true);
    assert.equal(launched.simulated, false);
    assert.equal(requestedUri, 'luna://com.webos.applicationManager/launch');
    assert.equal(requestedId, 'com.limelight.webos');
  });
});

describe('power-cycle pairing persistence and auto-reconnect state transitions', () => {
  it('preserves deviceToken & gatewayBaseUrl on network error / 503, flags revoked on 401, and recovers on 200', async () => {
    setActivePinia(createPinia());
    const auth = useGatewayAuthStore();
    const dashboard = useDashboardStore();

    // Pair first so deviceToken and gatewayBaseUrl are stored.
    const pairResult = await auth.pairWithPin(
      { gatewayUrl: 'http://192.168.99.10:8787', pin: '654321', deviceName: 'LG webOS TV 24' },
      async () =>
        new Response(
          JSON.stringify({
            deviceId: 'tv-wake01',
            token: 'persisted-token-xyz',
            deviceName: 'LG webOS TV 24',
            pairedAt: '2026-12-12T17:28:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    assert.equal(pairResult.ok, true);
    assert.equal(auth.authState, 'ready');

    // 1. Transient network error (PC sleeping) -> authState='offline', credentials preserved.
    await dashboard.load(
      createGatewayDashboardRepository({
        endpoint: auth.apiUrl('/api/v1/status'),
        headers: auth.authHeaders(),
        onHttpStatus: (s) => auth.reportHttpStatus(s),
        onNetworkError: () => auth.reportNetworkError(),
        fetchImpl: async () => {
          throw new TypeError('network unreachable');
        },
        timeoutMs: 200,
      }),
    );
    assert.equal(auth.authState, 'offline');
    assert.equal(auth.deviceToken, 'persisted-token-xyz');
    assert.equal(auth.gatewayBaseUrl, 'http://192.168.99.10:8787');
    assert.equal(dashboard.dataSource, 'none', 'a paired TV never shows sample data in an outage');
    assert.equal(dashboard.snapshot, undefined);

    // 2. Transient 503 -> still authState='offline', credentials still preserved.
    await dashboard.load(
      createGatewayDashboardRepository({
        endpoint: auth.apiUrl('/api/v1/status'),
        headers: auth.authHeaders(),
        onHttpStatus: (s) => auth.reportHttpStatus(s),
        onNetworkError: () => auth.reportNetworkError(),
        fetchImpl: async () => new Response('starting', { status: 503 }),
        timeoutMs: 200,
      }),
    );
    assert.equal(auth.authState, 'offline');
    assert.equal(auth.deviceToken, 'persisted-token-xyz');
    assert.equal(auth.gatewayBaseUrl, 'http://192.168.99.10:8787');

    // 3. Verified 401 -> authState='revoked', gatewayBaseUrl preserved for 1-step re-pair.
    await dashboard.load(
      createGatewayDashboardRepository({
        endpoint: auth.apiUrl('/api/v1/status'),
        headers: auth.authHeaders(),
        onHttpStatus: (s) => auth.reportHttpStatus(s),
        onNetworkError: () => auth.reportNetworkError(),
        fetchImpl: async () => new Response('{"error":"unauthorized"}', { status: 401 }),
        timeoutMs: 200,
      }),
    );
    assert.equal(auth.authState, 'revoked');
    assert.equal(auth.gatewayBaseUrl, 'http://192.168.99.10:8787');

    // 4. Subsequent 200 -> restores authState='ready' and dataSource='live'.
    await dashboard.load(
      createGatewayDashboardRepository({
        endpoint: auth.apiUrl('/api/v1/status'),
        headers: auth.authHeaders(),
        onHttpStatus: (s) => auth.reportHttpStatus(s),
        onNetworkError: () => auth.reportNetworkError(),
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              mode: 'live',
              services: [{ id: 'nas', name: 'Network storage', state: 'available' }],
              recentActivity: [],
              featuredMedia: null,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        timeoutMs: 200,
      }),
    );
    assert.equal(auth.authState, 'ready');
    assert.equal(dashboard.dataSource, 'live');
  });
});

describe('persistent pairing and proxied doorbell feed', () => {
  async function pairTestTv(pin = '123456', token = 'paired-tv-token') {
    const auth = useGatewayAuthStore();
    const ok = await auth.pairWithPin(
      { gatewayUrl: 'http://192.168.99.10:8787', pin, deviceName: 'LG webOS TV 24' },
      async () =>
        new Response(
          JSON.stringify({ deviceId: 'tv-proxy01', token, deviceName: 'LG webOS TV 24', pairedAt: '2026-12-13T00:00:00Z' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    assert.equal(ok.ok, true);
    return { auth, token };
  }

  it('starts a stream with the stored token, never re-pairs, and resolves the opaque feed URL', async () => {
    setActivePinia(createPinia());
    const { auth, token } = await pairTestTv();
    const store = useDoorbellStore();
    const requested: string[] = [];
    const expiresAt = new Date(Date.now() + 90_000).toISOString();
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith('/api/v1/doorbell/stream/start')) {
        assert.equal((init?.headers as Record<string, string>)?.Authorization, `Bearer ${token}`);
        return new Response(
          JSON.stringify({
            sessionId: 'c31-feed01',
            state: 'live',
            streamUrl: '/api/v1/doorbell/feed/c31-feed01',
            protocol: 'mse-mp4',
            expiresAt,
            remainingSeconds: 90,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/doorbell/stream/stop')) {
        return new Response(JSON.stringify({ stopped: true, state: 'sleeping' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    const session = await store.startLive(fakeFetch);
    assert.equal(session?.protocol, 'mse-mp4');
    assert.equal(requested.some((url) => url.includes('/pair/claim') || url.includes('/pair/start')), false);
    assert.equal(
      auth.withAuthToken(session!.streamUrl),
      `http://192.168.99.10:8787/api/v1/doorbell/feed/c31-feed01?token=${token}`,
    );
    assert.equal(session!.streamUrl.includes('127.0.0.1:1984'), false);

    assert.equal(await store.stopLive(fakeFetch), true);
    assert.equal(auth.authState, 'ready');
    assert.equal(auth.deviceToken, token);
    store.disconnectEvents();
  });

  it('classifies a real 401 as revoked and a network drop as offline, preserving the token', async () => {
    setActivePinia(createPinia());
    const { auth, token } = await pairTestTv();
    const store = useDoorbellStore();
    store.classifyAuthStatus(async () => new Response('{"error":"unauthorized"}', { status: 401 }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(auth.authState, 'revoked');
    assert.equal(auth.deviceToken, token);

    store.classifyAuthStatus(async () => {
      throw new TypeError('fetch failed');
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(auth.authState, 'offline');
    assert.equal(auth.deviceToken, token);
    store.disconnectEvents();
  });

  it('marks revoked on a 401 during stream start without clearing pairing', async () => {
    setActivePinia(createPinia());
    const { auth, token } = await pairTestTv();
    const store = useDoorbellStore();
    const session = await store.startLive(async () => new Response('{"error":"unauthorized"}', { status: 401 }));
    assert.equal(session, null);
    assert.equal(auth.authState, 'revoked');
    assert.equal(auth.deviceToken, token);
    store.disconnectEvents();
  });
});
