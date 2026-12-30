import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, describe, MODELS, readPicks } from '../lib/describe.mjs';
import { GET } from '../api/describe.js';

const answer = picks => Response.json({ choices: [{ message: { content: JSON.stringify({ picks }) } }] });

test('keeps only real, unrepeated picks from the AI', () => {
  const picks = readPicks(JSON.stringify({ picks: [{ n: 3, why: 'a' }, { n: 3, why: 'b' }, { n: 999999, why: 'c' }, { n: -1, why: 'd' }, null, { n: 5, why: 'e'.repeat(500) }] }));
  assert.equal(picks.length, 2);
  assert.equal(picks[1].why.length, 80);
  assert.ok(picks.every(p => typeof p.id === 'string'));
  assert.equal(readPicks('```json\n{"picks":[{"n":3,"why":"a"}]}\n```').length, 1);
  assert.throws(() => readPicks('not json'));
});

test('the catalog stays small', () => {
  assert.ok(catalog.length < 120_000, `${catalog.length} characters`);
});

test('only free models are used', () => {
  assert.ok(MODELS.every(m => m.model.endsWith(':free')));
});

test('a second model steps in when the first fails', async t => {
  const asked = [];
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    asked.push(JSON.parse(body).model);
    return asked.length === 1 ? Response.json({ error: { code: 503, message: 'down' } }, { status: 503 }) : answer([{ n: 1, why: 'x' }]);
  });
  assert.equal((await describe('test', 'key')).length, 1);
  assert.deepEqual(asked, MODELS.map(m => m.model));
});

test('the endpoint needs a key, our own page, and a description', async t => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const get = (q, site = 'same-origin') => GET(new Request(`https://x.test/api/describe?q=${encodeURIComponent(q)}`, { headers: { 'sec-fetch-site': site } }));
  delete process.env.OPENROUTER_API_KEY;
  assert.equal((await get('gta in history')).status, 503);
  process.env.OPENROUTER_API_KEY = 'test';
  t.after(() => { delete process.env.OPENROUTER_API_KEY; });
  assert.equal((await get('gta in history', 'cross-site')).status, 403);
  assert.equal((await get('a')).status, 400);
  t.mock.method(globalThis, 'fetch', async () => answer([{ n: 1, why: 'x' }]));
  const ok = await get('gta in history');
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('cache-control'), /s-maxage/);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code: 429 } }, { status: 429 }));
  const busy = await get('gta in history');
  assert.equal(busy.status, 429);
  assert.equal(busy.headers.get('cache-control'), 'no-store');
});
