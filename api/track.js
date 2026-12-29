import { clean, ready, save } from '../lib/store.mjs';

export async function POST(request) {
  const done = new Response(null, { status: 204 });
  const origin = request.headers.get('origin');
  if (!ready() || !origin || new URL(origin).host !== request.headers.get('host')) return done;
  if (/bot|crawl|spider|preview|headless/i.test(request.headers.get('user-agent') ?? '')) return done;
  try {
    const text = await request.text();
    const fields = text.length < 10_000 ? clean(JSON.parse(text)) : [];
    const country = request.headers.get('x-vercel-ip-country');
    if (/^[A-Z]{2}$/.test(country) && fields.some(f => f.startsWith('source:'))) fields.push(`country:${country}`);
    if (fields.length) await save(request, fields);
  } catch (err) { console.error(err.message); }
  return done;
}
