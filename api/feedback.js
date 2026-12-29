import { ready, saveFeedback } from '../lib/store.mjs';

const reply = status => new Response(null, { status });

export async function POST(request) {
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== request.headers.get('host')) return reply(403);
  if (!ready()) return reply(503);
  try {
    const raw = await request.text();
    if (raw.length > 8000) return reply(400);
    let body;
    try { body = JSON.parse(raw); } catch { return reply(400); }
    if (typeof body?.text !== 'string' || !body.text.trim()) return reply(400);
    const about = typeof body.about === 'string' ? body.about.slice(0, 150) : undefined;
    return reply(await saveFeedback(request, { text: body.text.trim().slice(0, 1000), about }) ? 204 : 429);
  } catch (err) {
    console.error(err.message);
    return reply(500);
  }
}
