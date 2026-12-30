import { describe, updated } from '../lib/describe.mjs';
import { anonymous, dayOf, ready, redis } from '../lib/store.mjs';

const reply = (status, body, cache = 'no-store') => Response.json(body ?? {}, { status, headers: { 'cache-control': cache } });
// OpenRouter allows 50 free requests a day for the whole site, so nobody gets more than a few.
const PER_VISITOR = 8;

// A second, simpler limit that works without the store: 4 a minute for each visitor.
const recent = new Map();
function tooFast(who) {
  const now = Date.now();
  if (recent.size > 5000) recent.clear();
  const times = (recent.get(who) ?? []).filter(t => now - t < 60_000);
  recent.set(who, [...times, now]);
  return times.length >= 4;
}

async function overLimit(request) {
  const mine = `w2p:asks:${anonymous(request, `ask${dayOf()}`)}`;
  const [n] = await redis([['INCR', mine], ['EXPIRE', mine, '86400']]);
  return n > PER_VISITOR;
}

/** /api/describe?q=... Good answers are kept by Vercel for a day, so a repeated search costs nothing. */
export async function GET(request) {
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return reply(403);
  const text = (new URL(request.url).searchParams.get('q') ?? '').replace(/[<>\s]+/g, ' ').trim().toLowerCase().slice(0, 200);
  if (text.length < 3) return reply(400);
  const ai = process.env.OPENROUTER_API_KEY;
  if (!ai) return reply(503);
  if (tooFast(request.headers.get('x-real-ip'))) return reply(429);
  const good = picks => reply(200, { picks }, 'public, max-age=3600, s-maxage=86400');
  try {
    const key = `w2p:asked:${updated}:${text}`;
    if (ready()) {
      const [saved] = await redis([['GET', key]]);
      if (saved) return good(JSON.parse(saved));
      if (await overLimit(request)) return reply(429);
    }
    const picks = await describe(text, ai);
    if (ready()) await redis([['SET', key, JSON.stringify(picks), 'EX', '604800']]);
    return good(picks);
  } catch (err) {
    console.error(err.message);
    return reply(err.status === 429 ? 429 : 502);
  }
}
