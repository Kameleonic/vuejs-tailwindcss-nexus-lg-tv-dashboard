import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { createPinia, setActivePinia } from 'pinia';
import { createSpatialFocusController } from '../src/composables/useSpatialNavigation.ts';
import { createGatewayDashboardRepository } from '../src/data/dashboard.ts';
import { useDashboardStore } from '../src/stores/dashboard.ts';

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
