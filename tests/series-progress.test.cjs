const assert = require('node:assert/strict');
const test = require('node:test');
const { openStore } = require('../backend/store.cjs');

test('Series preserves legacy progress without double-counting and restores the last season watched', async () => {
  const { markThrough, seriesProgress } = await import('../frontend/src/series-progress.mjs');
  const store = openStore(':memory:');
  const item = store.saveItem({ type: 'series', title: 'Serie de prueba', episodeCounts: { 1: 3 }, episodes: ['1.2', '1.5', '2.2'] });
  assert.deepEqual(seriesProgress(item), { counts: { 1: 4, 2: 1 }, total: 5, lastSeason: 2 });

  markThrough(item, 2, 4);
  markThrough(item, 1, 5);
  const saved = store.saveItem(item);
  assert.deepEqual(saved.episodes, []);
  assert.deepEqual(seriesProgress(saved), { counts: { 1: 5, 2: 4 }, total: 9, lastSeason: 1 });
  markThrough(saved, 1, 0);
  assert.deepEqual(seriesProgress(saved), { counts: { 2: 4 }, total: 4, lastSeason: 2 });
});
