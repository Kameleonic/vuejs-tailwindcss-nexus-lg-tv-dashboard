// The ring banner, Front Door and Home as they ship: the real components, mounted on a small fake page.
import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { h, nextTick, ref } from 'vue';
import App from '../src/App.vue';
import MissionNodeDetail from '../src/components/MissionNodeDetail.vue';
import RingBanner from '../src/components/RingBanner.vue';
import { installOkGuard } from '../src/composables/okGuard.ts';
import { installBackNavigation, useBackLayer } from '../src/composables/useBackLayer.ts';
import { parseEcosystemStatus } from '../src/composables/useMission.ts';
import { useDashboardStore } from '../src/stores/dashboard.ts';
import { useDoorbellStore, type DoorbellSession, type DoorbellStatus } from '../src/stores/doorbell.ts';
import { useGatewayAuthStore } from '../src/stores/gatewayAuth.ts';
import DashboardView from '../src/views/DashboardView.vue';
import DoorbellView from '../src/views/DoorbellView.vue';
import { FakeElement, openPage, page, setGlobal, show, type PressOptions } from './screen.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const offline = new TypeError('network down');
/** Lets promises and screen updates finish without moving a mocked clock. */
async function settle() { for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve)); }

const status = (over: Partial<DoorbellStatus> = {}): DoorbellStatus => ({
  model: 'Test doorbell', mode: 'bridge', configured: true, ringAlerts: null, state: 'sleeping', powerMode: 'battery',
  batteryPercent: null, lastEvent: null, session: null, ...over,
});

// Each test starts well after the one before, so an OK still being ignored cannot carry over.
let clock = 1_000_000;
const later = () => (clock += 1_000_000);

/** Presses OK the ways a hand does by accident. Every one must count as a single press. */
const ACCIDENTS: Array<[string, (press: (name: string, init?: PressOptions) => unknown, tick: (ms: number) => unknown) => Promise<void>]> = [
  ['twice, 150 ms apart', async (press, tick) => { press('Enter'); await settle(); await tick(150); press('Enter'); await settle(); }],
  ['twice, 400 ms apart', async (press, tick) => { press('Enter'); await settle(); await tick(400); press('Enter'); await settle(); }],
  ['held for 2 s', async (press, tick) => {
    press('Enter', { release: false });
    for (let ms = 0; ms < 2000; ms += 100) { await settle(); await tick(100); press('Enter', { repeat: true, release: false }); }
    press('Enter', { repeat: true }); await settle();
  }],
  ['held for 2 s on a TV that does not mark repeats', async (press, tick) => {
    for (let ms = 0; ms < 2000; ms += 100) { press('Enter', { release: false }); await settle(); await tick(100); }
    press('Enter'); await settle();
  }],
];

describe('ring banner', () => {
  async function banner(t: TestContext, { path = '/tv', mode = 'bridge' as DoorbellStatus['mode'], back = false } = {}) {
    const { pinia, window, press } = openPage(t, async () => { throw offline; });
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: later() });
    installOkGuard(window as unknown as Window);
    const root = new FakeElement('root');
    const film = Object.assign(new FakeElement('button'), { parent: root });
    let opened = 0;
    film.props.onClick = () => { opened += 1; };
    film.focus();
    const doorbell = useDoorbellStore();
    doorbell.status = status({ mode });
    const player = ref(false);
    const screen = await show({ setup() { useBackLayer(() => player.value, () => { player.value = false; }); }, components: { RingBanner }, render: () => null }, pinia, path);
    const shown = await show(RingBanner, pinia, path);
    if (back) installBackNavigation(shown.router, window as unknown as Window);
    const key = (name: string, init: object = {}) => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key: name, repeat: false, ...init });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const ring = async () => { doorbell.handleRingEvent(); await nextTick(); };
    const focus = () => (page.activeElement === film ? 'film' : page.activeElement === page.body ? 'nothing' : page.activeElement?.content ?? '');
    return { ...shown, screen, doorbell, player, film, key, press, opened: () => opened, ring, focus, tick: (ms: number) => t.mock.timers.tick(ms) };
  }

  it('appears without taking the focus or the OK button', async (t) => {
    const b = await banner(t);
    await b.ring();
    assert.match(b.text(), /Someone's at the front door/);
    assert.equal(b.focus(), 'film');
    b.tick(2000);
    assert.equal(b.key('Enter'), false);
    assert.equal(b.router.currentRoute.value.path, '/tv');
  });

  it('ignores an Up press already under way, then lets Up in', async (t) => {
    const b = await banner(t);
    await b.ring();
    b.tick(900);
    assert.equal(b.key('ArrowUp'), false);
    b.tick(200);
    assert.equal(b.key('ArrowUp', { repeat: true }), false);
    assert.equal(b.focus(), 'film');
    assert.equal(b.key('ArrowUp'), true);
    assert.match(b.focus(), /Press Up, then OK/);
  });

  it('goes back to a text field on Down', async (t) => {
    const b = await banner(t);
    const field = Object.assign(new FakeElement('input'), { parent: b.film.parent });
    field.focus();
    await b.ring();
    b.tick(1100);
    b.key('ArrowUp');
    assert.notEqual(page.activeElement, field);
    b.key('ArrowDown');
    assert.equal(page.activeElement, field);
  });

  it('moves between View and Dismiss with Left and Right', async (t) => {
    const b = await banner(t);
    await b.ring();
    b.tick(1100);
    b.key('ArrowUp');
    b.key('ArrowRight');
    assert.equal(b.focus(), 'Dismiss');
    b.key('ArrowLeft');
    assert.match(b.focus(), /front door/);
  });

  it('gives the focus back after Dismiss or the timeout, and copes if that control has gone', async (t) => {
    const b = await banner(t);
    for (const [how, gone] of [['dismiss', false], ['timeout', false], ['timeout', true]] as const) {
      b.film.focus();
      await b.ring();
      b.tick(1100);
      b.key('ArrowUp');
      if (gone) b.film.parent = null;
      if (how === 'dismiss') b.button('Dismiss')?.click();
      else b.tick(20000);
      await settle();
      assert.equal(b.text(), '');
      assert.equal(b.focus(), gone ? 'nothing' : 'film', how);
    }
  });

  it('opens Front Door with a live view, once', async (t) => {
    const b = await banner(t);
    await b.ring();
    b.button('front door')?.click();
    await settle();
    assert.equal(b.router.currentRoute.value.fullPath, '/doorbell?autoplay=1');
    assert.equal(b.text(), '');
    b.router.back();
    await settle();
    assert.equal(b.router.currentRoute.value.path, '/tv');
  });

  it('adds no extra Back step when Front Door is already open', async (t) => {
    const b = await banner(t);
    await b.router.push('/doorbell');
    await b.ring();
    b.button('front door')?.click();
    await settle();
    assert.equal(b.router.currentRoute.value.query.autoplay, '1');
    b.router.back();
    await settle();
    assert.equal(b.router.currentRoute.value.path, '/tv');
  });

  it('is the only thing Back closes', async (t) => {
    const b = await banner(t, { back: true });
    b.player.value = true;
    await b.ring();
    b.key('Escape');
    await settle();
    assert.deepEqual([b.text(), b.player.value], ['', true]);
  });

  it('offers only Dismiss in eufy mode, where live video cannot start yet', async (t) => {
    const b = await banner(t, { mode: 'eufy' });
    await b.ring();
    assert.equal(b.root.all().filter((node) => node.tag === 'button').length, 1);
    assert.doesNotMatch(b.text(), /Press Up/);
    assert.match(b.text(), /Press Back to dismiss/);
    b.tick(1100);
    b.key('ArrowUp');
    assert.equal(b.focus(), 'Dismiss');
    b.key('ArrowLeft');
    assert.equal(b.focus(), 'Dismiss');
  });

  for (const [how, act] of ACCIDENTS) {
    it(`presses nothing behind it when Dismiss is pressed ${how}`, async (t) => {
      const b = await banner(t, { mode: 'eufy' });
      await b.ring();
      b.tick(1100);
      b.press('ArrowUp');
      assert.equal(b.focus(), 'Dismiss');
      await act(b.press, b.tick);
      assert.deepEqual([b.text(), b.focus(), b.opened()], ['', 'film', 0]);
      b.tick(1100);
      b.press('Enter');
      assert.equal(b.opened(), 1, 'a later press works');
    });
  }

  it('presses nothing behind it when it times out just before OK, but lets other keys through', async (t) => {
    const b = await banner(t);
    await b.ring();
    b.tick(1100);
    b.press('ArrowUp');
    b.tick(18900);
    await settle();
    assert.equal(b.focus(), 'film');
    b.press('Enter');
    assert.equal(b.opened(), 0);
    for (const name of ['ArrowDown', 'Escape']) assert.equal(b.press(name), false, name);
    const field = Object.assign(new FakeElement('input'), { parent: b.film.parent });
    field.focus();
    assert.equal(b.press('Enter'), false, 'typing is left alone');
  });

  it('leaves OK alone when the banner never had the focus', async (t) => {
    const b = await banner(t);
    await b.ring();
    b.tick(20000);
    await settle();
    b.press('Enter');
    assert.equal(b.opened(), 1);
  });

  it('keeps OK working on a TV that never reports a release', async (t) => {
    const b = await banner(t);
    for (let i = 0; i < 3; i += 1) { b.press('Enter', { release: false }); b.tick(1100); }
    assert.equal(b.opened(), 3);
    b.press('Enter', { repeat: true });
    assert.equal(b.opened(), 3, 'a marked repeat never counts, however late it comes');
  });

  it('stops saying "ringing" when it goes away', async (t) => {
    const b = await banner(t);
    await b.ring();
    assert.equal(b.doorbell.status.state, 'ringing');
    b.tick(20000);
    assert.equal(b.doorbell.status.state, 'sleeping');
    await b.ring();
    b.doorbell.dismissRingBanner();
    assert.equal(b.doorbell.status.state, 'sleeping');
    b.doorbell.status = status({ state: 'live' });
    await b.ring();
    b.tick(20000);
    assert.equal(b.doorbell.status.state, 'live', 'a live view is left alone');
  });
});

describe('Front Door', () => {
  const session = (id = 'c31-1'): DoorbellSession => ({ sessionId: id, streamUrl: `/api/v1/doorbell/feed/${id}`, protocol: 'mse-mp4', expiresAt: '2100-01-01T00:00:00Z', remainingSeconds: 60 });

  /** A gateway whose answers each test sets. `calls` lists what the TV asked for, apart from the weather. */
  async function frontDoor(t: TestContext, { paired = true, first = status() as DoorbellStatus | number | 'down' } = {}) {
    const calls: string[] = [];
    const gateway = { status: first, feed: (): Response | Promise<Response> => new Promise<Response>(() => {}), stop: (): Response | Promise<Response> => json({ stopped: true, state: 'sleeping' }) };
    const { pinia, window, press } = openPage(t, async (input, init) => {
      const url = String(input);
      if (url.includes('/weather') || url.includes('/history')) throw offline;
      calls.push(`${init?.method ?? 'GET'} ${url.replace(/^.*\/doorbell\//, '')}`);
      if (url.includes('/feed/')) return gateway.feed();
      if (url.includes('/stream/start')) return json({ ...session(), state: 'live' });
      if (url.includes('/stream/stop')) return gateway.stop();
      if (gateway.status === 'down') throw offline;
      return typeof gateway.status === 'number' ? json({}, gateway.status) : json(gateway.status);
    });
    const listeners = new Map<string, Array<(event: { data: string }) => void>>();
    setGlobal('EventSource', class { addEventListener(name: string, fn: (event: { data: string }) => void) { listeners.set(name, [...(listeners.get(name) ?? []), fn]); } close() {} });
    setGlobal('MediaSource', class extends EventTarget { readyState = 'open'; endOfStream() {} static isTypeSupported() { return true; } });
    t.mock.method(URL, 'createObjectURL', () => 'blob:x');
    t.mock.method(URL, 'revokeObjectURL', () => {});
    t.mock.method(console, 'warn', () => {});
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: later() });
    installOkGuard(window as unknown as Window);
    const auth = useGatewayAuthStore();
    if (paired) auth.deviceToken = 'test-token';
    auth.gatewayBaseUrl = 'http://nexus.test:8787';
    const doorbell = useDoorbellStore();
    doorbell.connectEvents();
    const opened = await show(DoorbellView, pinia, '/doorbell');
    await settle();
    const send = async (name: string, data: unknown) => { for (const fn of listeners.get(name) ?? []) fn({ data: JSON.stringify(data) }); await settle(); };
    const tick = async (ms: number) => { t.mock.timers.tick(ms); await settle(); };
    const badge = () => opened.root.all().find((node) => node.props.class === 'simulator-label')?.content ?? '';
    const picture = async (to: number) => { const v = opened.find('video'); assert.ok(v); v.fire('onPlaying'); v.currentTime = to; await tick(1000); };
    const stops = () => calls.filter((call) => call.includes('stream/stop'));
    return { ...opened, calls, gateway, doorbell, auth, send, tick, press, badge, picture, stops };
  }

  it('says LIVE only while the picture moves', async (t) => {
    const f = await frontDoor(t);
    f.button('Start Live View')?.click();
    await settle();
    assert.match(f.badge(), /CONNECTING/);
    await f.picture(1);
    assert.match(f.badge(), /· LIVE/);
    await f.tick(6000);
    assert.match(f.badge(), /WAITING FOR PICTURE/);
    await f.picture(2);
    assert.match(f.badge(), /· LIVE/);
  });

  it('drops LIVE as soon as the feed ends, then reports it once and says why', async (t) => {
    const f = await frontDoor(t);
    let end = () => {};
    f.gateway.feed = () => new Response(new ReadableStream({ start(controller) { end = () => controller.close(); } }));
    f.gateway.stop = () => new Promise<Response>(() => {});
    f.button('Start Live View')?.click();
    await settle();
    await f.picture(1);
    end();
    await settle();
    assert.doesNotMatch(f.badge(), /LIVE/);
    await f.tick(1500);
    await f.tick(30000);
    assert.deepEqual(f.stops(), [`POST stream/stop?failedViewer=${f.doorbell.viewer}&session=c31-1`]);
    assert.match(f.text(), /The camera stopped sending video/);
    assert.equal(page.activeElement, f.button('Try again'));
  });

  it('reports nothing after the screen was left', async (t) => {
    const f = await frontDoor(t);
    f.gateway.feed = () => new Response(new Uint8Array([1]));
    f.button('Start Live View')?.click();
    await settle();
    f.close();
    await f.tick(30000);
    assert.deepEqual(f.stops(), ['POST stream/stop'], 'only the ordinary stop for leaving');
    assert.equal(f.doorbell.problem, '');
  });

  it('leaves a session alone when only this screen was refused', async (t) => {
    const f = await frontDoor(t);
    f.gateway.feed = () => json({}, 502);
    await f.send('stream_live', session());
    await f.tick(1500);
    assert.deepEqual(f.stops(), []);
    assert.match(f.text(), /Another screen may be using it/);
    assert.equal(f.root.all().some((node) => String(node.props.class).includes('doorbell-idle-icon')), false, 'the icon would cover the message');
    const feeds = () => f.calls.filter((call) => call.includes('feed/')).length;
    assert.equal(feeds(), 1);
    await f.send('status', status({ state: 'live', session: session() }));
    assert.equal(feeds(), 1, 'it does not reopen by itself');
    f.button('Try again')?.click();
    await settle();
    assert.equal(feeds(), 2);
    assert.match(f.calls.at(-1) ?? '', new RegExp(`feed/c31-1\\?viewer=${f.doorbell.viewer}`));
  });

  it("keeps its own reason when the gateway says a screen failed", async (t) => {
    const f = await frontDoor(t);
    await f.send('stream_live', session());
    void f.doorbell.failLive('codec_unsupported');
    await f.send('stream_stopped', { reason: 'viewer_failed', state: 'sleeping' });
    assert.match(f.text(), /This TV can't play the camera's video/);
  });

  it('forgets an old failure when the screen opens', async (t) => {
    const first = await frontDoor(t);
    first.doorbell.problem = 'feed_stalled';
    await settle();
    assert.match(first.text(), /The picture froze/);
    first.close();
    const again = await show(DoorbellView, first.doorbell.$pinia, '/doorbell');
    await settle();
    assert.doesNotMatch(again.text(), /froze/);
  });

  it('stops saying the PC is off once it answers', async (t) => {
    const f = await frontDoor(t, { first: 'down' });
    assert.match(f.text(), /Can't reach Nexus/);
    f.doorbell.problem = 'gateway_unreachable';
    await f.send('status', status());
    assert.doesNotMatch(f.text(), /Can't reach Nexus/);
    assert.match(f.text(), /Camera sleeping/);
  });

  it('shows what is wrong now ahead of an old failure', async (t) => {
    const f = await frontDoor(t);
    f.doorbell.problem = 'feed_stalled';
    f.gateway.status = 'down';
    await f.doorbell.fetchStatus();
    await settle();
    assert.match(f.text(), /Can't reach Nexus/);
    assert.doesNotMatch(f.text(), /froze/);
  });

  it('tells a TV that was never paired to pair, not that the PC is off', async (t) => {
    const f = await frontDoor(t, { paired: false, first: 401 });
    assert.match(f.text(), /Not paired/);
    assert.doesNotMatch(f.text(), /Can't reach|PC is on/);
    assert.equal(f.button('Start Live View')?.disabled, true);
  });

  it('says a half-finished setup is not finished, and offers no useless retry', async (t) => {
    const f = await frontDoor(t, { first: status({ configured: false, state: 'offline' }) });
    assert.match(f.text(), /Setup not finished Check the doorbell settings/);
    assert.equal(f.button('Start Live View')?.disabled, true);
    assert.equal(f.button('Try again'), undefined);
  });

  it('keeps a notice up while rings are not arriving', async (t) => {
    const f = await frontDoor(t, { first: status({ mode: 'eufy', ringAlerts: 'connecting' }) });
    assert.doesNotMatch(f.text(), /reaching Nexus/, 'a short interruption is not worth a notice');
    await f.send('status', status({ mode: 'eufy', ringAlerts: 'not_receiving' }));
    assert.match(f.text(), /rings aren't reaching Nexus\. Trying to reconnect/);
    await f.send('status', status({ mode: 'eufy', ringAlerts: 'not_signed_in' }));
    assert.match(f.text(), /may need signing in/);
    await f.send('status', status({ mode: 'eufy', ringAlerts: 'ready' }));
    assert.doesNotMatch(f.text(), /reaching Nexus/);
  });

  for (const [how, act] of ACCIDENTS) {
    it(`starts, and later stops, once when OK is pressed ${how}`, async (t) => {
      const f = await frontDoor(t);
      const asked = () => f.calls.filter((call) => call.includes('stream/')).map((call) => call.replace('POST stream/', ''));
      await f.tick(1100);
      assert.equal(page.activeElement, f.button('Start Live View'));
      await act(f.press, f.tick);
      assert.deepEqual(asked(), ['start']);
      assert.equal(page.activeElement, f.button('Stop'));
      await f.tick(1100);
      await act(f.press, f.tick);
      assert.deepEqual(asked(), ['start', 'stop']);
      assert.equal(page.activeElement, f.button('Start Live View'));
      await f.tick(1100);
      f.press('Enter');
      await settle();
      assert.deepEqual(asked(), ['start', 'stop', 'start'], 'a later press works');
    });
  }

  it('does not wake the camera when the view ends just as Stop is pressed', async (t) => {
    const f = await frontDoor(t);
    await f.tick(1100);
    f.press('Enter');
    await settle();
    await f.tick(5000);
    await f.send('stream_stopped', { reason: 'ttl_expired', state: 'sleeping' });
    assert.equal(page.activeElement, f.button('Start Live View'));
    f.press('Enter');
    await settle();
    assert.equal(f.calls.filter((call) => call.includes('stream/start')).length, 1);
  });

  it('does not wake the camera with a second press of the OK that opened the screen', async (t) => {
    const f = await frontDoor(t);
    f.press('Enter');
    await settle();
    assert.equal(f.calls.some((call) => call.includes('stream/start')), false);
  });

  it('leaves the remote and OK alone if the user left or moved on while the screen was opening', async (t) => {
    const f = await frontDoor(t);
    f.close();
    await f.tick(1100);
    const next = Object.assign(new FakeElement('button'), { parent: new FakeElement('root') });
    let pressed = 0;
    next.props.onClick = () => { pressed += 1; };
    const slow = async (meanwhile: (shown: Awaited<ReturnType<typeof show>>) => void) => {
      let answer = (_: Response) => {};
      setGlobal('fetch', async (input: unknown) => {
        if (String(input).includes('/doorbell/status')) return new Promise<Response>((resolve) => { answer = resolve; });
        throw offline;
      });
      next.focus();
      const shown = await show(DoorbellView, f.doorbell.$pinia, '/doorbell');
      meanwhile(shown);
      answer(json(status()));
      await settle();
      return shown;
    };
    await slow((shown) => shown.close());
    assert.equal(page.activeElement, next);
    f.press('Enter');
    assert.equal(pressed, 1, 'OK works at once on the next screen');
    const moved = await slow((shown) => shown.button('7 days')?.focus());
    assert.equal(page.activeElement, moved.button('7 days'));
    moved.close();
    const waited = await slow(() => {});
    assert.equal(page.activeElement, waited.button('Start Live View'), 'arriving from the menu still ends on Start');
  });

  it('judges the picture afresh after Nexus was hidden', async (t) => {
    const f = await frontDoor(t);
    f.button('Start Live View')?.click();
    await settle();
    await f.picture(1);
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    await f.tick(40000);
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    await f.tick(1000);
    assert.deepEqual([f.doorbell.problem, f.doorbell.isLive], ['', true]);
    await f.tick(21000);
    assert.equal(f.doorbell.problem, 'feed_stalled', 'a real freeze is still caught');
  });

  it('says eufy mode has ring alerts only, and offers no live view or retry', async (t) => {
    const f = await frontDoor(t, { first: status({ mode: 'eufy', ringAlerts: 'ready' }) });
    assert.match(f.text(), /Ring alerts only Live video isn't available with this doorbell connection yet\./);
    assert.equal(f.button('Start Live View')?.disabled, true);
    assert.equal(page.activeElement, f.button('Today'), 'the remote still has a place to be');
    f.doorbell.problem = 'eufy_livestream_failed';
    await f.router.push('/doorbell?autoplay=1');
    await settle();
    assert.doesNotMatch(f.text(), /Try again/);
    assert.equal(f.calls.some((call) => call.includes('stream/start')), false);
  });

  it('does not move the remote when it is already on something', async (t) => {
    const f = await frontDoor(t);
    const range = f.button('7 days');
    range?.focus();
    await f.send('stream_live', session());
    await f.tick(2000);
    assert.equal(page.activeElement, range);
  });
});

describe('Home', () => {
  const SAMPLES = /Neon Horizon|Aurora|Afterlight|Sample capabilities|Sample media/;
  async function home(t: TestContext, paired: boolean, answer: () => Response, doorbellNow = status({ mode: 'eufy', ringAlerts: 'not_receiving' })) {
    const { pinia } = openPage(t, async (input) => {
      if (String(input).includes('/doorbell/status')) return json(doorbellNow);
      if (String(input).includes('/api/v1/status')) return answer();
      throw offline;
    });
    if (paired) useGatewayAuthStore().deviceToken = 'test-token';
    const shown = await show(DashboardView, pinia);
    await settle();
    return { ...shown, dashboard: useDashboardStore(), doorbell: useDoorbellStore() };
  }
  const live = () => json({ mode: 'live', services: [], recentActivity: [], featuredMedia: null });

  it('shows no made-up films on a paired TV with an empty library, live or out of date', async (t) => {
    let answer = live;
    const h = await home(t, true, () => answer());
    assert.equal(h.dashboard.dataSource, 'live');
    assert.match(h.text(), /No films added yet/);
    assert.doesNotMatch(h.text(), SAMPLES);
    assert.ok(h.root.all().some((node) => node.props.id === 'now'), 'the menu links here');
    answer = () => { throw offline; };
    await h.dashboard.refreshLive();
    await settle();
    assert.equal(h.dashboard.stale, true);
    assert.doesNotMatch(h.text(), SAMPLES);
  });

  it('still shows the samples on a TV that was never paired', async (t) => {
    const h = await home(t, false, () => { throw offline; });
    assert.match(h.text(), SAMPLES);
  });

  it('offers live view only where it can work', async (t) => {
    const offers = async (now: DoorbellStatus) => {
      const h = await home(t, true, live, now);
      const found = [/Doorbell Live View/.test(h.text()), /View Live/.test(h.text()), /Open Front Door/.test(h.text())];
      h.close();
      return found;
    };
    assert.deepEqual(await offers(status()), [true, true, false]);
    assert.deepEqual(await offers(status({ mode: 'eufy' })), [false, false, true]);
    assert.deepEqual(await offers(status({ mode: 'unset', state: 'offline' })), [false, false, true]);
  });

  it('says on the Front Door card that rings are not arriving', async (t) => {
    const h = await home(t, true, live);
    assert.match(h.text(), /Doorbell rings aren't reaching Nexus/);
  });
});

describe('the app as a whole', () => {
  it('checks the doorbell again after one failed check, even while the rest is fine', async (t) => {
    let up = false;
    const { pinia } = openPage(t, async (input) => {
      const url = String(input);
      if (url.includes('/doorbell/status')) { if (up) return json(status()); throw offline; }
      if (url.includes('/api/v1/status')) return json({ mode: 'live', services: [], recentActivity: [], featuredMedia: null });
      throw offline;
    });
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
    useGatewayAuthStore().deviceToken = 'test-token';
    const doorbell = useDoorbellStore();
    await show(App, pinia);
    await doorbell.fetchStatus();
    await useDashboardStore().load();
    assert.deepEqual([doorbell.setup, useGatewayAuthStore().authState], ['unreachable', 'ready']);
    up = true;
    t.mock.timers.tick(15000);
    await settle();
    assert.equal(doorbell.setup, 'ready');
  });
});

describe('Mission Control', () => {
  it('closes the open node details when the TV goes back, and stays on the screen', async (t) => {
    const { pinia } = openPage(t, async () => { throw offline; });
    let closed = 0;
    const metrics = { cpu: null, memory: null, storage: null, downMbps: null, upMbps: null };
    const details = () => h(MissionNodeDetail, {
      nodeId: 'doorbell', live: true, pc: false, browser: true, status: '', metrics, ecosystem: parseEcosystemStatus({}), activeNodeCount: 0,
      onClose: () => { closed += 1; },
    });
    const shown = await show({ render: details }, pinia, '/');
    installBackNavigation(shown.router, window as unknown as Window);
    await shown.router.push('/mission');
    shown.router.back();
    await settle();
    assert.deepEqual([closed, shown.router.currentRoute.value.path], [1, '/mission']);
  });
});
