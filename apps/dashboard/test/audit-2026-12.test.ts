// Regression tests for the December 2026 audit (dashboard half).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { afterEach, describe, it, type TestContext } from 'node:test';
import { compileStyle, parse } from '@vue/compiler-sfc';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import { createRenderer, nextTick, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { installBackNavigation, unlessSteppedBack, useBackLayer } from '../src/composables/useBackLayer.ts';
import { useIptv } from '../src/composables/useIptv.ts';
import { doorbellProblemText, doorbellSetup, doorbellSummary, isDoorbellProblem } from '../src/data/doorbellText.ts';
import { createGatewayDashboardRepository, type DashboardRepository } from '../src/data/dashboard.ts';
import { createGatewayLibraryRepository } from '../src/data/library.ts';
import { createCatchUp, playFmp4Feed } from '../src/media/fmp4-mse.ts';
import { createPictureWatch } from '../src/media/picture-watch.ts';
import { useDashboardStore } from '../src/stores/dashboard.ts';
import { useDoorbellStore } from '../src/stores/doorbell.ts';
import { useGatewayAuthStore } from '../src/stores/gatewayAuth.ts';
import { useLibraryStore } from '../src/stores/library.ts';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const down: typeof fetch = async () => { throw new TypeError('network down'); };

function replaceGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => { if (previous) Object.defineProperty(globalThis, name, previous); else delete (globalThis as Record<string, unknown>)[name]; });
}

/** Runs setup code inside a real component, without a DOM. */
function mount<T>(setup: () => T, pinia?: Pinia) {
  const node = () => ({});
  const renderer = createRenderer<object, object>({
    createElement: node, createText: node, createComment: node, insert() {}, remove() {}, setText() {},
    setElementText() {}, patchProp() {}, parentNode: () => null, nextSibling: () => null,
  });
  let result!: T;
  const app = renderer.createApp({ setup() { result = setup(); return () => null; } });
  if (pinia) app.use(pinia);
  app.mount({});
  return { result, unmount: () => app.unmount() };
}

describe('Back closes one thing at a time', () => {
  async function screen() {
    const component = { render: () => null };
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component }, { path: '/guide', component }] });
    const typing = { on: false };
    const target = Object.assign(new EventTarget(), { closest: () => (typing.on ? {} : null) });
    installBackNavigation(router, target as unknown as Window);
    await router.push('/');
    await router.push('/guide');
    await wait(320); // Outside the window that joins a key and a history step into one press.
    const closed: string[] = [];
    const player = ref(true);
    const full = ref(true);
    const app = mount(() => {
      useBackLayer(() => player.value, () => { player.value = false; closed.push('player'); });
      useBackLayer(() => full.value, () => { full.value = false; closed.push('full'); });
    });
    const key = (init: object = {}) => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Unidentified', keyCode: 461, repeat: false, ...init });
      target.dispatchEvent(event);
      return event;
    };
    const step = async () => { router.back(); await wait(20); };
    return { typing, router, closed, player, full, key, step, app, path: () => router.currentRoute.value.path };
  }

  it('works when the TV sends only a history step', async () => {
    const s = await screen();
    await s.step();
    assert.deepEqual([s.closed, s.path()], [['full'], '/guide']);
    await s.step();
    assert.deepEqual([s.closed, s.path()], [['full', 'player'], '/guide']);
    await s.step();
    assert.equal(s.path(), '/');
    s.app.unmount();
  });

  it('works when it sends only a key', async () => {
    const s = await screen();
    assert.equal(s.key().defaultPrevented, true);
    s.key();
    assert.deepEqual([s.closed, s.path()], [['full', 'player'], '/guide']);
    assert.equal(s.key().defaultPrevented, false, 'with nothing open the key is left for the screen');
    s.app.unmount();
  });

  it('acts once when it sends both, in either order', async () => {
    const s = await screen();
    await s.step();
    s.key();
    assert.deepEqual([s.closed, s.path()], [['full'], '/guide'], 'step, then key');
    await wait(320);
    s.key();
    await s.step();
    assert.deepEqual([s.closed, s.path()], [['full', 'player'], '/guide'], 'key, then step');
    await wait(320);
    s.key();
    await s.step();
    assert.equal(s.path(), '/');
    s.app.unmount();
  });

  it('ignores a held key, and leaves Backspace alone while typing', async () => {
    const s = await screen();
    s.key();
    s.key({ repeat: true });
    assert.deepEqual(s.closed, ['full']);
    s.typing.on = true;
    assert.equal(s.key({ key: 'Backspace', keyCode: 8 }).defaultPrevented, false);
    assert.deepEqual(s.closed, ['full']);
    s.app.unmount();
  });

  it('needs no extra press after a layer was closed another way, or its screen was left', async () => {
    const s = await screen();
    s.full.value = false;
    s.player.value = false;
    await s.step();
    assert.deepEqual([s.closed, s.path()], [[], '/']);
    s.app.unmount();
    const other = await screen();
    other.app.unmount();
    await other.step();
    assert.deepEqual([other.closed, other.path()], [[], '/']);
  });

  it('changes screen itself only when the TV did not', async () => {
    const s = await screen();
    s.app.unmount();
    let moved = 0;
    unlessSteppedBack(() => { moved += 1; });
    await s.step();
    await wait(320);
    assert.equal(moved, 0);
    unlessSteppedBack(() => { moved += 1; });
    await wait(320);
    assert.equal(moved, 1);
  });
});

describe('live view tells the truth', () => {
  const seen = (currentTime: number, paused = false) => ({ currentTime, paused, seen: true });

  it('is live only while the picture moves', () => {
    const check = createPictureWatch(0);
    assert.equal(check({ currentTime: 0, paused: false, seen: false }, 1000), 'connecting');
    assert.equal(check(seen(1), 2000), 'moving');
    assert.equal(check(seen(1), 6000), 'moving', 'a camera that sends 4 s pieces is still live');
    assert.equal(check(seen(1), 7000), 'waiting');
    assert.equal(check(seen(2), 8000), 'moving');
    assert.equal(check(seen(2), 28000), 'stalled');
  });

  it('gives up on a picture that never comes, but not on a viewer who paused', () => {
    const check = createPictureWatch(0);
    assert.equal(check({ currentTime: 0, paused: true, seen: false }, 74000), 'connecting');
    assert.equal(check({ currentTime: 0, paused: true, seen: false }, 75000), 'no_video');
    const paused = createPictureWatch(0);
    paused(seen(5), 1000);
    assert.equal(paused(seen(5, true), 60000), 'paused');
    assert.equal(paused(seen(5), 61000), 'moving');
  });

  function fakeEvents(t: TestContext) {
    const listeners = new Map<string, (event: { data: string }) => void>();
    replaceGlobal(t, 'EventSource', class {
      addEventListener(name: string, fn: (event: { data: string }) => void) { if (!listeners.has(name)) listeners.set(name, fn); }
      close() {}
    });
    replaceGlobal(t, 'fetch', down);
    return (name: string, data: unknown) => listeners.get(name)?.({ data: JSON.stringify(data) });
  }

  it('keeps the reason and state the gateway gives when a session ends', (t) => {
    setActivePinia(createPinia());
    const send = fakeEvents(t);
    const store = useDoorbellStore();
    store.connectEvents();
    const live = { sessionId: 'c31-1', streamUrl: '/feed', protocol: 'mse-mp4', expiresAt: new Date(Date.now() + 60000).toISOString(), remainingSeconds: 60 };
    send('stream_live', live);
    send('stream_stopped', { reason: 'feed_stalled', state: 'sleeping' });
    assert.deepEqual([store.isLive, store.problem], [false, 'feed_stalled']);
    send('stream_live', live);
    assert.equal(store.problem, '');
    for (const reason of ['ttl_expired', 'user_stopped']) {
      send('stream_stopped', { reason, state: 'sleeping' });
      assert.equal(store.problem, '', `${reason} is not a fault`);
    }
    send('stream_stopped', { reason: 'eufy_bridge_unreachable', state: 'offline' });
    assert.equal(store.status.state, 'offline');
    store.disconnectEvents();
  });

  it('says why a start failed, and waits long enough for a slow doorbell', async (t) => {
    setActivePinia(createPinia());
    const store = useDoorbellStore();
    await store.startLive(async () => json({ error: { code: 'eufy_livestream_failed' } }, 502));
    assert.deepEqual([store.problem, store.gatewayReachable], ['eufy_livestream_failed', true]);
    await store.startLive(down);
    assert.deepEqual([store.problem, store.gatewayReachable], ['gateway_unreachable', false]);
    await store.startLive(async () => json({ sessionId: null, state: 'sleeping', remainingSeconds: 0 }));
    assert.equal(store.problem, '', 'a cancelled start is not a fault');

    t.mock.timers.enable({ apis: ['setTimeout'] });
    let signal: AbortSignal | null | undefined;
    const pending = store.startLive((_, init) => new Promise((_resolve, reject) => {
      signal = init?.signal;
      signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    t.mock.timers.tick(18500);
    assert.equal(signal?.aborted, false);
    t.mock.timers.tick(1500);
    await pending;
    assert.equal(store.problem, 'gateway_unreachable');
  });

  it('has a plain sentence for every reason the gateway can send', () => {
    const source = fs.readFileSync(new URL('../../gateway/src/doorbell.mjs', import.meta.url), 'utf8');
    const reasons = new Set([
      ...[...source.matchAll(/(?:stopStream|feedFailed|watchData)\('([a-z_]+)'/g)].map((m) => m[1]),
      ...[...source.matchAll(/(?:reason|code): '([a-z_]+)'/g)].map((m) => m[1]),
      ...[...source.matchAll(/'(doorbell_[a-z_]+)'/g)].map((m) => m[1]),
    ]);
    // Not a failed live view: a normal stop, the demo ring button, and the stream's default name.
    for (const other of ['user_stopped', 'ttl_expired', 'mock_mode_only']) reasons.delete(other);
    assert.ok(reasons.has('feed_ended') && reasons.has('doorbell_mode_invalid'), [...reasons].join());
    for (const reason of reasons) {
      assert.ok(isDoorbellProblem(reason));
      assert.notEqual(doorbellProblemText(reason), doorbellProblemText('something new'), `${reason} needs its own text`);
    }
  });

  it('names a doorbell for what it is', () => {
    const say = (mode: 'mock' | 'eufy' | 'unset' | 'invalid' | 'unknown', reachable = true, checked = true) =>
      doorbellSummary(doorbellSetup({ mode }, reachable, checked), 'sleeping');
    assert.equal(say('unset'), 'Not set up');
    assert.equal(say('invalid'), 'Setting not valid');
    assert.equal(say('mock'), 'Demo · sleeping');
    assert.equal(say('eufy'), 'sleeping');
    assert.equal(say('unknown', false), "Can't reach Nexus");
    assert.equal(say('unknown', false, false), 'Checking…');
  });

  it('never calls a real doorbell a demo because the gateway is down', async () => {
    setActivePinia(createPinia());
    const store = useDoorbellStore();
    await store.fetchStatus(down);
    assert.deepEqual([store.status.mode, store.setup, store.status.batteryPercent], ['unknown', 'unreachable', null]);
  });
});

describe('catching up with the live picture', () => {
  /** Plays a feed whose pieces last `piece` seconds; returns the jumps made. */
  function play(piece: number, seconds: number, backlog = 0) {
    const catchUp = createCatchUp();
    const jumps: number[] = [];
    let position = 0;
    let end = 0;
    for (let now = 0; now <= seconds; now += piece) {
      if (now > 0) position = Math.min(end, position + piece);
      // One piece arrives as several network chunks, each extending the buffer a little.
      const add = now === 0 ? piece + backlog : piece;
      for (let chunk = 0; chunk < 10; chunk += 1) {
        // Start part-way through a piece, so the check never lines up with the arrival of one.
        const jump = now === 0 && chunk < 9 ? null : catchUp(position, end, now * 1000 + chunk * 5);
        if (jump !== null) { jumps.push(jump - position); position = jump; }
        end += add / 10;
      }
    }
    return { jumps, behind: end - position };
  }

  for (const piece of [1, 2, 4]) {
    it(`plays ${piece} s pieces without jumping`, () => assert.deepEqual(play(piece, 60).jumps, []));
  }

  it('catches up once from a 10 s backlog', () => {
    const { jumps, behind } = play(1, 60, 10);
    assert.equal(jumps.length, 1);
    assert.ok(jumps[0] > 9 && jumps[0] <= 10, String(jumps[0]));
    assert.ok(behind < 2, String(behind));
  });
});

describe('the player reports a feed that ends', () => {
  function fakeMedia(t: TestContext) {
    replaceGlobal(t, 'MediaSource', class extends EventTarget { readyState = 'open'; endOfStream() {} static isTypeSupported() { return true; } });
    t.mock.method(URL, 'createObjectURL', () => 'blob:x');
    t.mock.method(URL, 'revokeObjectURL', () => {});
    t.mock.method(console, 'warn', () => {});
    return { removeAttribute() {}, load() {} } as unknown as HTMLVideoElement;
  }

  it('says so for a clean end, a dropped connection and a refusal, but not after leaving', async (t) => {
    const video = fakeMedia(t);
    const cases: Array<[typeof fetch, string]> = [
      [async () => new Response(new Uint8Array([1])), 'feed_ended'],
      [down, 'feed_ended'],
      [async () => json({}, 401), 'unauthorized'],
      [async () => json({}, 502), 'feed_unreachable'],
    ];
    for (const [fetchImpl, expected] of cases) {
      const reasons: string[] = [];
      await playFmp4Feed(video, '/feed', { signal: new AbortController().signal, fetchImpl, onError: (r) => reasons.push(r) });
      assert.deepEqual(reasons, [expected]);
    }
    const leaving = new AbortController();
    const reasons: string[] = [];
    await playFmp4Feed(video, '/feed', { signal: leaving.signal, onError: (r) => reasons.push(r), fetchImpl: async () => { leaving.abort(); return new Response(new Uint8Array([1])); } });
    assert.deepEqual(reasons, []);
  });
});

describe('a failed guide refresh', () => {
  it('keeps the guide and the channel being watched, and clears only when access is removed', async (t) => {
    const guide = { importedAt: null, programmeCount: 0, guideEnd: null, channels: [{ id: 'a'.repeat(24), name: 'One', group: 'News', now: null, next: null, hasGuide: false, playable: true }] };
    let answer: () => Response = () => json(guide);
    replaceGlobal(t, 'fetch', async () => answer());
    replaceGlobal(t, 'document', Object.assign(new EventTarget(), { hidden: false }));
    replaceGlobal(t, 'localStorage', { getItem: () => null, setItem() {} });
    const pinia = createPinia();
    setActivePinia(pinia);
    const { result: iptv, unmount } = mount(() => useIptv(), pinia);
    try {
      await wait(10);
      assert.equal(iptv.channels.value.length, 1);
      const checked = iptv.checked.value;
      for (const bad of [() => json({}, 503), () => json({ nonsense: true }), () => { throw new TypeError('down'); }]) {
        answer = bad;
        await iptv.refresh();
        assert.equal(iptv.channels.value.length, 1);
        assert.notEqual(iptv.error.value, '');
        assert.equal(iptv.checked.value, checked, 'the age shown is that of the guide on screen');
      }
      answer = () => json({}, 401);
      await iptv.refresh();
      assert.equal(iptv.channels.value.length, 0);
    } finally {
      unmount();
    }
  });
});

describe('sample content stays out of a real home', () => {
  const live = json.bind(null, { mode: 'live', services: [], recentActivity: [], featuredMedia: null });
  const status = (fetchImpl: typeof fetch): DashboardRepository => createGatewayDashboardRepository({ fetchImpl, timeoutMs: 200 });
  const library = (fetchImpl: typeof fetch) => createGatewayLibraryRepository({ fetchImpl, timeoutMs: 200 });
  const film = { mode: 'live', items: [{ id: '0123456789abcdef', title: 'Ours' }] };
  function stores(paired: boolean) {
    setActivePinia(createPinia());
    const auth = useGatewayAuthStore();
    if (paired) auth.deviceToken = 'test-token';
    return { dashboard: useDashboardStore(), library: useLibraryStore() };
  }

  it('shows nothing, rather than samples, when a paired TV has never had an answer', async () => {
    const s = stores(true);
    await s.dashboard.load(status(down));
    assert.deepEqual([s.dashboard.dataSource, s.dashboard.snapshot, s.dashboard.loadStatus], ['none', undefined, 'error']);
    await s.library.load(library(down));
    assert.deepEqual([s.library.items, s.library.loadStatus], [[], 'error']);
  });

  it('keeps the last real data, marked stale, then recovers', async () => {
    const s = stores(true);
    await s.dashboard.load(status(async () => live()));
    const updated = s.dashboard.snapshot?.updatedAt;
    for (const go of [() => s.dashboard.refreshLive(status(down)), () => s.dashboard.load(status(down))]) {
      await go();
      assert.deepEqual([s.dashboard.dataSource, s.dashboard.stale, s.dashboard.snapshot?.updatedAt], ['live', true, updated]);
    }
    await s.dashboard.refreshLive(status(async () => live()));
    assert.equal(s.dashboard.stale, false);
    await s.library.load(library(async () => json(film)));
    await s.library.load(library(down));
    assert.deepEqual([s.library.items.map((i) => i.title), s.library.stale], [['Ours'], true]);
  });

  it('shows an empty library as empty', async () => {
    const s = stores(true);
    await s.library.load(library(async () => json({ mode: 'sample', items: [] })));
    assert.deepEqual([s.library.items, s.library.loadStatus, s.library.stale], [[], 'ready', false]);
  });

  it('clears real data once this TV is no longer allowed to see it', async (t) => {
    const s = stores(true);
    await s.dashboard.load(status(async () => live()));
    await s.library.load(library(async () => json(film)));
    replaceGlobal(t, 'fetch', async () => json({}, 401));
    await s.dashboard.load();
    await s.library.load();
    assert.equal(s.dashboard.snapshot, undefined);
    assert.deepEqual(s.library.items, []);
  });

  it('still offers the demo on a TV that was never paired', async () => {
    const s = stores(false);
    await s.dashboard.load(status(down));
    await s.library.load(library(down));
    assert.deepEqual([s.dashboard.dataSource, s.library.dataSource, s.library.items.length], ['sample', 'sample', 5]);
  });
});

describe('turning animations off', () => {
  it('never styles the whole page from inside a component', () => {
    const root = new URL('../src/', import.meta.url);
    const files = fs.readdirSync(root, { recursive: true }).map(String).filter((name) => name.endsWith('.vue'));
    let checked = 0;
    for (const name of files) {
      const source = fs.readFileSync(new URL(name.replaceAll('\\', '/'), root), 'utf8');
      for (const style of parse(source).descriptor.styles) {
        const { code } = compileStyle({ source: style.content, filename: name, id: 'data-v-test', scoped: style.scoped });
        checked += code.includes('data-appearance-motion') ? 1 : 0;
        assert.doesNotMatch(code, /(?:^|[},])\s*\[data-appearance-motion=['"]?off['"]?\]\s*[,{]/m, name);
      }
    }
    assert.ok(checked > 0);
  });
});

afterEach(() => nextTick());
