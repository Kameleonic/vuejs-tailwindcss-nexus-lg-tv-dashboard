import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  appearance, appearanceThemes, currentTheme, orderedShortcuts, resetAppearance, validateAppearance, wallpaperUrl,
} from '../src/data/appearance.ts';

describe('appearance settings', () => {
  it('validates idle and motion values and repairs an incomplete shortcut order', () => {
    assert.deepEqual(validateAppearance({
      theme: 'unknown',
      wallpaper: 'arctic-pulse',
      motion: 'false',
      living: false,
      idleMinutes: 0,
      shortcuts: ['doorbell', 'unknown', 'doorbell', 'tv'],
    }), {
      theme: 'neon-horizon',
      wallpaper: 'arctic-pulse',
      motion: true,
      living: false,
      idleMinutes: 0,
      shortcuts: ['doorbell', 'tv', 'library', 'gaming'],
    });
    assert.equal(validateAppearance({ idleMinutes: -1 }).idleMinutes, 5);
  });

  it('publishes the selected palette, independent wallpaper and home shortcut order, and can reset', () => {
    Object.assign(appearance, {
      theme: 'tokyo-midnight',
      wallpaper: 'obsidian',
      motion: false,
      idleMinutes: 30,
      shortcuts: ['gaming', 'doorbell', 'tv', 'library'],
    });
    assert.equal(currentTheme.value.id, 'tokyo-midnight');
    assert.equal(wallpaperUrl.value, appearanceThemes[5].url);
    assert.deepEqual(orderedShortcuts.value.map(({ icon }) => icon), appearance.shortcuts);
    resetAppearance();
    assert.deepEqual(appearance, validateAppearance(null));
  });
});
