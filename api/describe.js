import { describe, updated } from '../lib/describe.mjs';
import { anonymous, dayOf, ready, redis } from '../lib/store.mjs';

const reply = (status, body) => Response.json(body ?? {}, { status, headers: { 'cache-control': 'no-store' } });
const PER_VISITOR = 30; // a day
const EVERYONE = 1500; // a day, so one busy day cannot use up the month

// A second, simpler limit that works without the store: 8 a minute for each visitor.
const recent = new Map();
function tooFast(who) {
  const now = Date.now();
  if (recent.size > 5000) recent.clear();
  const times = (recent.get(who) ?? []).filter(t => now - t < 60_000);
  recent.set(who, [...times, now]);
  return times.length >= 8;
}

async function overLimit(request) {
  const day = dayOf();
  const mine = `w2p:asks:${anonymous(request, `ask${day}`)}`, all = `w2p:asks:${day}`;
  const [n, , total] = await redis([['INCR', mine], ['EXPIRE', mine, '86400'], ['INCR', all], ['EXPIRE', all, '172800']]);
  return n > PER_VISITOR || total > EVERYONE;
}

export async function POST(request) {
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== request.headers.get('host')) return reply(403);
  let text;
  try { ({ text } = JSON.parse((await request.text()).slice(0, 2000))); } catch { return reply(400); }
  text = typeof text === 'string' ? text.replace(/[<>\s]+/g, ' ').trim().slice(0, 200) : '';
  if (text.length < 3) return reply(400);
  if (tooFast(request.headers.get('x-real-ip'))) return reply(429);
  const token = request.headers.get('x-vercel-oidc-token');
  if (!token) return reply(503);
  try {
    const key = `w2p:asked:${updated}:${text.toLowerCase()}`;
    if (ready()) {
      const [saved] = await redis([['GET', key]]);
      if (saved) return reply(200, { picks: JSON.parse(saved) });
      if (await overLimit(request)) return reply(429);
    }
    const picks = await describe(text, token);
    if (ready()) await redis([['SET', key, JSON.stringify(picks), 'EX', '604800']]);
    return reply(200, { picks });
  } catch (err) {
    console.error(err.message);
    return reply(err.status === 429 || err.status === 402 ? 429 : 502);
  }
}
