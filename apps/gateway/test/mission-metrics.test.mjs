import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createPairingAuth } from '../src/auth.mjs';
import { createRequestHandler } from '../src/routes.mjs';
import { createMissionMetrics, parseWindowsNetworkCounters, readLinuxNetworkCounters } from '../src/mission-metrics.mjs';

describe('gateway host mission metrics', () => {
  it('parses Linux and Windows host counters without exposing interface names', () => {
    const linux = 'Inter-| Receive | Transmit\n face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed\n eth0: 1200 0 0 0 0 0 0 0 900 0 0 0 0 0 0 0\n lo: 7000 0 0 0 0 0 0 0 7000 0 0 0 0 0 0 0';
    assert.deepEqual(readLinuxNetworkCounters(linux), { rxBytes: 1200, txBytes: 900 });
    assert.deepEqual(parseWindowsNetworkCounters('Interface Statistics\n\n              Received      Sent\nBytes         1,234,567     765,432'), { rxBytes: 1234567, txBytes: 765432 });
    assert.equal(parseWindowsNetworkCounters('No counter row'), null);
  });

  it('returns measured resource percentages and delta throughput, null before a baseline', async () => {
    let time = 1000;
    let sample = 0;
    let cpuTick = 100;
    const metrics = createMissionMetrics({
      platform: 'linux', now: () => time,
      readCpus: () => [{ times: { user: cpuTick / 4, system: cpuTick / 4, idle: cpuTick / 2, nice: 0, irq: 0 } }],
      readMemory: () => ({ total: 1000, free: 250 }),
      readFilesystem: () => ({ blocks: 100, bavail: 40 }),
      readNetwork: () => sample++ === 0 ? { rxBytes: 0, txBytes: 0 } : { rxBytes: 1_000_000, txBytes: 500_000 },
    });
    const first = await metrics.getSnapshot();
    assert.deepEqual(first, { checkedAt: new Date(1000).toISOString(), cpu: null, memory: 75, storage: 60, downMbps: null, upMbps: null });
    time = 2000;
    cpuTick = 200;
    const second = await metrics.getSnapshot();
    assert.equal(second.cpu, 50);
    assert.equal(sample, 1);
    time = 3000;
    cpuTick = 300;
    const third = await metrics.getSnapshot();
    assert.equal(third.downMbps, 4);
    assert.equal(third.upMbps, 2);
    assert.equal(sample, 2);
  });
});

describe('GET /api/v1/mission', () => {
  it('uses bearer auth and returns the exact host metrics contract', async () => {
    const auth = createPairingAuth({ lanAuthRequired: true });
    const { pin } = auth.startPairing();
    const { data } = auth.claimPairing({ pin, deviceName: 'Test TV' });
    const metrics = { async getSnapshot() { return { checkedAt: '2026-12-14T12:00:00.000Z', cpu: 21.5, memory: 62, storage: null, downMbps: null, upMbps: null }; } };
    const handler = createRequestHandler({ env: {}, auth, doorbell: {}, library: {}, missionMetrics: metrics });
    const invoke = async (authorization) => {
      const res = { writeHead(status) { this.status = status; }, end(body) { this.body = body; } };
      await handler({ method: 'GET', url: '/api/v1/mission', headers: authorization ? { authorization } : {} }, res);
      return res;
    };
    assert.equal((await invoke()).status, 401);
    const response = await invoke(`Bearer ${data.token}`);
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.body), await metrics.getSnapshot());
  });
});
