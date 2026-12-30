import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, lastDays, saveFeedback } from '../lib/store.mjs';
import { GET, page, signIn } from '../api/hq.js';

const ask = login => new Request('https://x/hq', { headers: login ? { authorization: `Basic ${btoa(login)}` } : {} });
/** A stand-in for Redis that only counts. */
function counter() {
  const n = {};
  return async commands => commands.map(([c, k]) => {
    if (c === 'INCR') return (n[k] = (n[k] ?? 0) + 1);
    if (c === 'DECR') return --n[k];
    if (c === 'DEL') delete n[k];
    return 1;
  });
}

test('only the right name and password get in', async () => {
  process.env.HQ_PASSWORD = 'test-only';
  const run = counter();
  assert.equal(await signIn(ask(), run), 'ask');
  assert.equal(await signIn(ask('admin:wrong'), run), 'ask');
  assert.equal(await signIn(ask('someone:test-only'), run), 'ask');
  assert.equal(await signIn(ask('admin:test-only'), run), 'in');
});

test('guessing is cut off, even if a later guess is right', async () => {
  const run = counter();
  for (let i = 0; i < 5; i++) assert.equal(await signIn(ask(`admin:${i}`), run), 'ask');
  assert.equal(await signIn(ask('admin:test-only'), run), 'locked');
});

test('stays shut when it is not set up', async () => {
  delete process.env.HQ_PASSWORD;
  assert.equal((await GET(ask('admin:undefined'))).status, 503);
});

test('drops anything that is not a known event', () => {
  assert.deepEqual(clean([['search', 'halo'], ['search', '<script>'], ['plan', 'nso'], ['plan', 'x'], ['constructor', 'a'], ['game', 5], null]),
    ['search:halo', 'plan:nso']);
  assert.deepEqual(clean('no'), []);
});

test('the page escapes what visitors typed', () => {
  const html = page(['2026-12-29'], { visitors: [1], visits: [1], counts: { search: [['<b>x', 1]] } });
  assert.ok(!html.includes('<b>x') && html.includes('&#60;b&#62;x'));
});

test('lists days in order across a month end', () => {
  assert.deepEqual(lastDays(3, '2027-01-01'), ['2026-12-30', '2026-12-31', '2027-01-01']);
});

test('feedback is escaped and limited to five an hour', async () => {
  const html = page(['2026-12-29'], { visitors: [0], visits: [0], counts: {} }, [{ day: '2026-12-29', text: '<img src=x>', about: '<i>' }]);
  assert.ok(!html.includes('<img src=x>') && !html.includes('<i>,') && html.includes('&#60;img'));
  const run = counter();
  const sent = [];
  for (let i = 0; i < 6; i++) sent.push(await saveFeedback(ask(), { text: 'hi' }, run));
  assert.deepEqual(sent, [true, true, true, true, true, false]);
});
