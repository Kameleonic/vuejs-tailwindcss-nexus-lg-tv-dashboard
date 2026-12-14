import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { refreshFailure, refreshOptions } from '../src/composables/useIptvProviders.ts';

describe('IPTV provider refresh messages', () => {
  it('maps every gateway failure code to a plain message that keeps the previous listings', () => {
    for (const code of ['fetch_failed', 'invalid_source', 'limit', 'hls_playlist', 'empty']) {
      assert.match(refreshFailure(code), /previous listings are kept/, code);
    }
    assert.equal(refreshFailure('no_source'), 'No playlist source is configured for this provider.');
  });

  it('shows nothing when there is no error and a generic message for an unknown code', () => {
    assert.equal(refreshFailure(null), '');
    assert.equal(refreshFailure('something_new'), 'The last refresh failed.');
  });

  it('offers the supported refresh intervals, all within the gateway bounds', () => {
    assert.deepEqual([...refreshOptions], [1, 6, 12, 24, 168]);
    for (const hours of refreshOptions) assert.ok(hours >= 1 && hours <= 168);
  });
});
