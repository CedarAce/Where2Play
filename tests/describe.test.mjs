import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, readPicks } from '../lib/describe.mjs';

test('keeps only real, unrepeated picks from the AI', () => {
  const picks = readPicks(JSON.stringify({ picks: [{ n: 3, why: 'a' }, { n: 3, why: 'b' }, { n: 999999, why: 'c' }, { n: -1, why: 'd' }, { n: 5, why: 'e'.repeat(500) }] }));
  assert.equal(picks.length, 2);
  assert.equal(picks[1].why.length, 80);
  assert.ok(picks.every(p => typeof p.id === 'string'));
  assert.throws(() => readPicks('not json'));
});

test('the catalog stays small enough to be cheap', () => {
  assert.ok(catalog.length < 120_000, `${catalog.length} characters`);
});
