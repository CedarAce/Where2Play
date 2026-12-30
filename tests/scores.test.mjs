import test from 'node:test';
import assert from 'node:assert/strict';
import { pickScore, readRows, setScores } from '../scripts/scores.mjs';

const row = (k, item, v, y, on) => ({ k: { value: k }, item: { value: item }, v: { value: v },
  ...(y && { y: { value: `${y}-01-01T00:00:00Z` } }), ...(on && { on: { value: on } }) });

test('readRows keeps the latest score and skips ones that are not out of 100', () => {
  const found = readRows([row('Hades', 'q1', '90/100', 2020, '2020-10-01'), row('Hades', 'q1', '93/100', 2021, '2021-10-01'), row('Odd', 'q2', 'tbd')]);
  assert.deepEqual(found.get('hades').map(h => h.score), [93]);
  assert.equal(found.has('odd'), false);
});

test('pickScore prefers the store id, and only trusts a name when the year fits', () => {
  const byId = readRows([row('9abc', 'q1', '88/100')]);
  const byName = readRows([row('Resident Evil 2', 'q2', '92/100', 2019)]);
  assert.equal(pickScore({ title: 'X', links: { ms: 'https://x/x/9ABC' } }, byId, byName), 88);
  assert.equal(pickScore({ title: 'RESIDENT EVIL 2', released: '2019-01-25', links: {} }, byId, byName), 92);
  assert.equal(pickScore({ title: 'Resident Evil 2', released: '1998-01-21', links: {} }, byId, byName), undefined);
});

test('setScores keeps the last score when there is no fresh one', () => {
  const games = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  setScores(games, [{ id: 'a', score: 70, metacritic: true }, { id: 'b', score: 60, metacritic: true }], new Map([['b', 81]]));
  assert.deepEqual(games, [{ id: 'a', score: 70, metacritic: true }, { id: 'b', score: 81 }, { id: 'c' }]);
});

test('a hand-checked name finds the score even when the store date is years off', () => {
  const byName = new Map([['valorant', [{ score: 81, years: new Set([2020]) }]], ['doom', [{ score: 85, years: new Set([2016]) }]]]);
  assert.equal(pickScore({ title: 'VALORANT', released: '2022-12-12', links: {} }, new Map(), byName), 81);
  assert.equal(pickScore({ title: 'DOOM', released: '2022-12-12', links: {} }, new Map(), byName), undefined);
});
