import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import { fetchPublicMedia } from '../src/iptv-fetch.mjs';

// Network boundary tests. DNS and sockets are mocked, so no real connection is made.
// Each test installs its own mocks through t.mock, which restores them afterwards.

const realSetTimeout = globalThis.setTimeout;
const GENERIC = 'Media fetch failed.';
const PUBLIC_A = '93.184.216.34';
const PUBLIC_B = '151.101.1.69';

function installDns(t, answers) {
  t.mock.method(dns, 'lookup', async (host) => {
    const records = answers[host];
    if (!records) throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    return records.map((address) => ({ address, family: 4 }));
  });
}

// route(url, options) returns { status, headers, body } or 'hang'.
function installTransport(t, route) {
  const requests = [];
  const make = (url, options, callback) => {
    const request = new EventEmitter();
    request.destroyed = false;
    request.destroy = () => { request.destroyed = true; };
    request.end = () => {
      const target = url instanceof URL ? url : new URL(url);
      requests.push({ url: target.href, headers: { ...options.headers }, lookup: options.lookup });
      const spec = route(target, options, requests.length);
      if (spec === 'hang') return;
      setImmediate(() => {
        if (request.destroyed) return;
        const response = new EventEmitter();
        response.statusCode = spec.status;
        response.headers = spec.headers ?? {};
        response.destroy = () => {};
        callback(response);
        if (spec.body !== undefined) response.emit('data', Buffer.from(spec.body));
        response.emit('end');
      });
    };
    return request;
  };
  t.mock.method(https, 'request', make);
  t.mock.method(http, 'request', make);
  return requests;
}

function pinnedAddress(lookup) {
  return new Promise((resolve, reject) => {
    lookup('ignored.example', { all: true }, (error, records) => (error ? reject(error) : resolve(records)));
  });
}

async function flush() {
  await new Promise((resolve) => setImmediate(resolve));
}

describe('public media fetch network boundaries', () => {
  it('pins the connection to the validated public address and forwards only the bounded Range header', async (t) => {
    installDns(t, { 'media.example.test': [PUBLIC_A] });
    const requests = installTransport(t, () => ({ status: 206, headers: { 'content-type': 'video/mp2t' }, body: 'abc' }));

    const result = await fetchPublicMedia('https://media.example.test/a.ts', { range: 'bytes=0-2' });

    assert.equal(result.status, 206);
    assert.equal(result.body.toString(), 'abc');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://media.example.test/a.ts');
    assert.deepEqual(requests[0].headers, { Accept: '*/*', 'User-Agent': 'NexusTV/1.0 (HLS player)', Range: 'bytes=0-2' });
    assert.deepEqual(await pinnedAddress(requests[0].lookup), [{ address: PUBLIC_A, family: 4 }]);
  });

  it('keeps the validated address when DNS later answers with a private address (rebinding)', async (t) => {
    const answers = { 'media.example.test': [PUBLIC_A] };
    installDns(t, answers);
    const requests = installTransport(t, () => ({ status: 200, headers: {}, body: 'ok' }));

    await fetchPublicMedia('https://media.example.test/a.ts');
    answers['media.example.test'] = ['127.0.0.1'];

    assert.deepEqual(await pinnedAddress(requests[0].lookup), [{ address: PUBLIC_A, family: 4 }]);
  });

  it('rejects a hostname with any private record before opening a socket', async (t) => {
    installDns(t, { 'mixed.example.test': [PUBLIC_A, '10.0.0.5'] });
    const requests = installTransport(t, () => ({ status: 200, headers: {}, body: 'ok' }));

    await assert.rejects(fetchPublicMedia('https://mixed.example.test/a.ts'), { message: GENERIC });
    assert.equal(requests.length, 0);
  });

  it('forwards open-ended and suffix ranges upstream and refuses malformed ones before any request', async (t) => {
    installDns(t, { 'media.example.test': [PUBLIC_A] });
    const requests = installTransport(t, () => ({ status: 206, headers: {}, body: 'ok' }));

    await fetchPublicMedia('https://media.example.test/a.ts', { range: 'bytes=10-' });
    await fetchPublicMedia('https://media.example.test/a.ts', { range: 'bytes=-500' });
    assert.deepEqual(requests.map((request) => request.headers.Range), ['bytes=10-', 'bytes=-500']);

    for (const range of ['bytes=-0', 'bytes=10-9']) {
      await assert.rejects(fetchPublicMedia('https://media.example.test/a.ts', { range }), { message: GENERIC });
    }
    assert.equal(requests.length, 2, 'malformed ranges open no socket');
  });

  it('refuses an https to http downgrade on redirect', async (t) => {
    installDns(t, { 'media.example.test': [PUBLIC_A] });
    const requests = installTransport(t, () => ({
      status: 302, headers: { location: 'http://media.example.test/b.ts' },
    }));

    await assert.rejects(fetchPublicMedia('https://media.example.test/a.ts'), { message: GENERIC });
    assert.equal(requests.length, 1);
  });

  for (const location of [
    'https://127.0.0.1/x.ts',
    'https://[::1]/x.ts',
    'https://internal.example.test/x.ts',
    'https://media.example.test:8443/x.ts',
    'https://user:pass@media.example.test/x.ts',
    'ftp://media.example.test/x.ts',
  ]) {
    it(`refuses a redirect to ${location.replace(/\/\/[^@]*@/, '//[credentials]@')} before a second request`, async (t) => {
      installDns(t, { 'media.example.test': [PUBLIC_A], 'internal.example.test': ['10.1.2.3'] });
      const requests = installTransport(t, () => ({ status: 302, headers: { location } }));

      await assert.rejects(fetchPublicMedia('https://media.example.test/a.ts'), { message: GENERIC });
      assert.equal(requests.length, 1);
    });
  }

  it('follows a public redirect chain to its final response', async (t) => {
    installDns(t, { 'media.example.test': [PUBLIC_A], 'hop.example.test': [PUBLIC_B] });
    const requests = installTransport(t, (_target, _options, count) => (count <= 2
      ? { status: 302, headers: { location: `https://hop.example.test/${count}.ts` } }
      : { status: 200, headers: { 'content-type': 'video/mp2t' }, body: 'final' }));

    const result = await fetchPublicMedia('https://media.example.test/a.ts');

    assert.equal(result.url, 'https://hop.example.test/2.ts');
    assert.equal(result.body.toString(), 'final');
    assert.equal(requests.length, 3);
    assert.deepEqual(await pinnedAddress(requests[2].lookup), [{ address: PUBLIC_B, family: 4 }]);
  });

  it('stops a redirect loop after the hop limit', async (t) => {
    installDns(t, { 'media.example.test': [PUBLIC_A], 'hop.example.test': [PUBLIC_B] });
    const requests = installTransport(t, (_target, _options, count) => ({
      status: 302, headers: { location: `https://hop.example.test/${count}.ts` },
    }));

    await assert.rejects(fetchPublicMedia('https://media.example.test/a.ts'), { message: GENERIC });
    assert.equal(requests.length, 5, 'one initial request plus four redirects, then refused');
  });

  it('times out after 12 seconds with the generic message when the upstream stays silent', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    installDns(t, { 'slow.example.test': [PUBLIC_A] });
    const requests = installTransport(t, () => 'hang');

    let settled = false;
    const outcome = fetchPublicMedia('https://slow.example.test/a.ts').then(
      () => 'resolved',
      (error) => error.message,
    ).finally(() => { settled = true; });

    await flush();
    assert.equal(requests.length, 1, 'request is in flight before the timer fires');
    t.mock.timers.tick(11_999);
    await flush();
    assert.equal(settled, false, 'not yet timed out at 11.999 s');
    t.mock.timers.tick(1);
    // Guard with the real timer so a missing timeout fails fast instead of hanging.
    const guard = new Promise((_, reject) => realSetTimeout(() => reject(new Error('still pending at 12 s')), 2_000));
    assert.equal(await Promise.race([outcome, guard]), GENERIC);
  });

  it('aborts an in-flight fetch when the caller cancels', async (t) => {
    installDns(t, { 'slow.example.test': [PUBLIC_A] });
    const requests = installTransport(t, () => 'hang');
    const controller = new AbortController();

    const outcome = fetchPublicMedia('https://slow.example.test/a.ts', { signal: controller.signal })
      .then(() => 'resolved', (error) => error.message);
    await flush();
    assert.equal(requests.length, 1);
    controller.abort();

    assert.equal(await outcome, GENERIC);
  });
});
