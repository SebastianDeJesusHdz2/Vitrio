const assert = require('node:assert/strict');
const test = require('node:test');
const { openStore } = require('../backend/store.cjs');

test('Series preserves legacy progress without double-counting and restores the last season watched', async () => {
  const { isWatched, markThrough, seriesProgress, toggleEpisode } = await import('../frontend/src/series-progress.mjs');
  const store = openStore(':memory:');
  const item = store.saveItem({ type: 'series', title: 'Serie de prueba', episodeCounts: { 1: 3 }, episodes: ['1.2', '1.5', '2.2'] });
  assert.deepEqual(seriesProgress(item), { counts: { 1: 4, 2: 1 }, total: 5, lastSeason: 2 });

  const layout = [{ number:1, episodes:[1,2,3,4,5].map(number=>({number})) }, { number:2, episodes:[1,2,4,5].map(number=>({number})) }];
  toggleEpisode(item, 2, 5);
  markThrough(item, layout, 2, 3);
  assert.equal(isWatched(item,2,1),false);
  markThrough(item, layout, 2, 4);
  toggleEpisode(item, 1, 2);
  const saved = store.saveItem(item);
  assert.equal(isWatched(saved,1,2),false);
  assert.equal(isWatched(saved,2,3),false);
  assert.equal(isWatched(saved,2,5),true);
  assert.deepEqual(seriesProgress(saved), { counts:{ 1:4, 2:4 }, total:8, lastSeason:2 });
  markThrough(saved,layout,2,4);
  assert.deepEqual(seriesProgress(saved), { counts:{ 1:5, 2:4 }, total:9, lastSeason:2 });
});
