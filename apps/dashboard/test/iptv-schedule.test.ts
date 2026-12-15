import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { programmeLine, validGuideMatch, validSlot } from '../src/composables/useIptv.ts';
import { validSchedule } from '../src/composables/useIptvSchedule.ts';

const ID = '0123456789abcdef01234567';
const slot = { title: 'Evening', start: 1_000, end: 2_000 };

describe('IPTV guide details', () => {
  it('accepts optional sub-title and episode on a guide slot and rejects other types', () => {
    assert.equal(validSlot({ ...slot, subTitle: 'Part 1', episode: 'S1 E2' }), true);
    assert.equal(validSlot(null), true);
    assert.equal(validSlot({ ...slot, episode: 3 } as never), false);
    assert.equal(validSlot({ ...slot, end: 1_000 }), false);
  });

  it('accepts only the feed and name guide matches', () => {
    assert.equal(validGuideMatch({}), true);
    assert.equal(validGuideMatch({ guideMatch: 'feed', guideName: 'Net National' }), true);
    assert.equal(validGuideMatch({ guideMatch: 'guess' } as never), false);
    assert.equal(validGuideMatch({ guideMatch: 'name', guideName: 4 } as never), false);
  });

  it('joins sub-title and episode for the guide row', () => {
    assert.equal(programmeLine({ subTitle: 'Part 1', episode: 'S1 E2' }), 'Part 1 · S1 E2');
    assert.equal(programmeLine({ episode: 'E4' }), 'E4');
    assert.equal(programmeLine({}), '');
    assert.equal(programmeLine({ title: '00s Replay', subTitle: '00s replay', episode: 'E1' }), 'E1');
  });

  it('validates a schedule for the requested channel only', () => {
    const schedule = {
      id: ID, name: 'Net', guideMatch: 'feed' as const, guideName: 'Net National',
      programmes: [{ ...slot, desc: 'Text', categories: ['News'] }],
    };
    assert.equal(validSchedule(schedule, ID), true);
    assert.equal(validSchedule(schedule, 'f'.repeat(24)), false);
    assert.equal(validSchedule({ ...schedule, programmes: [{ ...slot, desc: 1 }] } as never, ID), false);
    assert.equal(validSchedule({ ...schedule, programmes: [{ ...slot, categories: 'News' }] } as never, ID), false);
    assert.equal(validSchedule({ ...schedule, programmes: Array(49).fill(slot) }, ID), false);
  });
});
