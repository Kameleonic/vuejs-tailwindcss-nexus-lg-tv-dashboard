import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { createPinia, setActivePinia } from 'pinia';
import { type DashboardRepository, type DashboardSnapshot, sampleDashboard } from '../src/data/dashboard.ts';
import { useDashboardStore } from '../src/stores/dashboard.ts';

async function snapshot(
  dataMode: DashboardSnapshot['dataMode'],
  label: string,
): Promise<DashboardSnapshot> {
  const base = await sampleDashboard.getSnapshot();
  return { ...base, dataMode, activeJobs: [{ id: label, label }] };
}

function repo(next: () => Promise<DashboardSnapshot>): DashboardRepository {
  return { getSnapshot: next };
}

describe('useDashboardStore quiet live refresh', () => {
  afterEach(() => {
    setActivePinia(createPinia());
  });

  it('replaces the snapshot with newer live data without showing loading', async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    await store.load(repo(async () => snapshot('live', 'first')));
    assert.equal(store.loadStatus, 'ready');

    let observedLoading = false;
    const pending = store.refreshLive(
      repo(async () => {
        observedLoading = store.loadStatus === 'loading';
        return snapshot('live', 'second');
      }),
    );
    await pending;

    assert.equal(observedLoading, false);
    assert.equal(store.dataSource, 'live');
    assert.equal(store.snapshot?.activeJobs[0]?.id, 'second');
    assert.equal(store.loadStatus, 'ready');
  });

  it('keeps the last live snapshot when a refresh falls back to sample data', async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    await store.load(repo(async () => snapshot('live', 'kept')));

    await store.refreshLive(repo(async () => snapshot('sample', 'transient-failure')));

    assert.equal(store.dataSource, 'live');
    assert.equal(store.snapshot?.activeJobs[0]?.id, 'kept');
  });

  it('keeps the last live snapshot when a refresh throws', async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    await store.load(repo(async () => snapshot('live', 'kept')));

    await store.refreshLive(
      repo(async () => {
        throw new Error('network down');
      }),
    );

    assert.equal(store.dataSource, 'live');
    assert.equal(store.snapshot?.activeJobs[0]?.id, 'kept');
    assert.equal(store.loadStatus, 'ready');
  });

  it('drops overlapping refreshes instead of queueing them', async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow = repo(async () => {
      calls += 1;
      await gate;
      return snapshot('live', 'slow');
    });

    const first = store.refreshLive(slow);
    const second = store.refreshLive(slow);
    release();
    await Promise.all([first, second]);

    assert.equal(calls, 1);
    assert.equal(store.dataSource, 'live');
  });

  it('starts and stops polling without leaving a timer behind', async () => {
    setActivePinia(createPinia());
    const store = useDashboardStore();
    store.startPolling(60_000);
    store.stopPolling();
    // Stopping twice, or before starting, must be harmless.
    store.stopPolling();
    store.startPolling(60_000);
    store.stopPolling();
    assert.equal(store.dataSource, 'sample');
  });
});
