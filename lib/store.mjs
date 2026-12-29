// Visitor counts, kept in Upstash Redis. No cookies, no accounts, and no IP addresses are stored.
import { createHash } from 'node:crypto';

const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const ready = () => Boolean(url() && token());

/** Runs several Redis commands in one request and returns their results. */
export async function redis(commands) {
  const res = await fetch(`${url()}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token()}` },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Redis: HTTP ${res.status}`);
  return (await res.json()).map(r => {
    if (r.error) throw new Error(`Redis: ${r.error}`);
    return r.result;
  });
}

/** A scrambled stand-in for a visitor. `scope` changes it, so it cannot be followed over time. */
export const anonymous = (request, scope) => createHash('sha256').update([
  token(), scope,
  request.headers.get('x-real-ip') ?? '',
  scope.startsWith('login') ? '' : request.headers.get('user-agent') ?? '',
].join('|')).digest('hex').slice(0, 24);

const eastern = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
export const dayOf = (time = Date.now()) => eastern.format(time);
/** The last `n` days, oldest first. */
export function lastDays(n, today = dayOf()) {
  const noon = Date.parse(`${today}T12:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(noon - (n - 1 - i) * 864e5).toISOString().slice(0, 10));
}

const PLANS = /^(ps-(essential|extra|premium)|gp-(essential|premium|ultimate|pc)|nso|nso-exp|ea|ubisoft)$/;
const TEXT = /^[\p{L}\p{N} .:&'-]{1,40}$/u;
const TYPES = {
  source: /^[a-z0-9._-]{1,60}$/, device: /^(phone|tablet|computer)$/, returning: /^(yes|no)$/,
  search: TEXT, elsewhere: TEXT, nothing: TEXT, asked: TEXT,
  game: /^[\p{L}\p{N}._-]{1,100}$/u, plan: PLANS, store: /^(ps|ms|nin)$/,
  genre: /^[A-Za-z -]{1,20}$/, action: /^(favorite|share|trailer|surprise|similar|favorites|aaa|recent)$/,
};

/** Keeps only well-formed events, as "type:value". */
export const clean = events => (Array.isArray(events) ? events : []).slice(0, 50)
  .filter(e => Array.isArray(e) && Object.hasOwn(TYPES, e[0]) && typeof e[1] === 'string' && TYPES[e[0]].test(e[1]))
  .map(([type, value]) => `${type}:${value}`);

// One script, so a visit costs one command. Ignores floods and caps how many different things a day can hold.
export const SAVE = `
local n = redis.call('INCRBY', KEYS[3], #ARGV - 1)
if n == #ARGV - 1 then redis.call('EXPIRE', KEYS[3], 60) end
if n > 300 then return 0 end
local size = redis.call('HLEN', KEYS[1])
for i = 2, #ARGV do
  if size < 5000 or redis.call('HEXISTS', KEYS[1], ARGV[i]) == 1 then redis.call('HINCRBY', KEYS[1], ARGV[i], 1) end
end
redis.call('PFADD', KEYS[2], ARGV[1])
redis.call('EXPIRE', KEYS[1], 8640000)
redis.call('EXPIRE', KEYS[2], 8640000)
return 1`;

const countsKey = day => `w2p:counts:${day}`;
const visitorsKey = day => `w2p:visitors:${day}`;

export function save(request, fields) {
  const day = dayOf();
  return redis([['EVAL', SAVE, '3', countsKey(day), visitorsKey(day), `w2p:rate:${anonymous(request, `rate${day}`)}`,
    anonymous(request, day), ...fields]]);
}

const FEEDBACK = 'w2p:feedback';

/** Saves a message, or returns false when this visitor has sent five in the last hour. */
export async function saveFeedback(request, { text, about }, run = redis) {
  const key = `w2p:wrote:${anonymous(request, `feedback${dayOf()}`)}`;
  const [n] = await run([['INCR', key], ['EXPIRE', key, '3600', 'NX']]);
  if (n > 5) return false;
  await run([['LPUSH', FEEDBACK, JSON.stringify({ day: dayOf(), text, about })], ['LTRIM', FEEDBACK, '0', '499']]);
  return true;
}
export const readFeedback = async () => (await redis([['LRANGE', FEEDBACK, '0', '99']]))[0].map(m => JSON.parse(m));

/** Totals for a set of days: { visitors: [per day], counts: { type: [[value, n], most first] } } */
export async function report(days) {
  const out = await redis(days.flatMap(d => [['PFCOUNT', visitorsKey(d)], ['HGETALL', countsKey(d)]]));
  const sums = {};
  const visits = [];
  days.forEach((_, i) => {
    const flat = out[i * 2 + 1] ?? [];
    visits[i] = 0;
    for (let j = 0; j < flat.length; j += 2) {
      const cut = flat[j].indexOf(':');
      const type = flat[j].slice(0, cut), value = flat[j].slice(cut + 1), n = Number(flat[j + 1]);
      (sums[type] ??= new Map()).set(value, (sums[type].get(value) ?? 0) + n);
      if (type === 'source') visits[i] += n;
    }
  });
  return {
    visitors: days.map((_, i) => Number(out[i * 2])), visits,
    counts: Object.fromEntries(Object.entries(sums).map(([t, m]) => [t, [...m].sort((a, b) => b[1] - a[1])])),
  };
}
