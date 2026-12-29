import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { anonymous, lastDays, readFeedback, ready, redis, report } from '../lib/store.mjs';

const RANGES = { 1: 'Today', 7: '7 days', 30: '30 days', 90: '90 days' };
const HEADERS = {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex',
  'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; base-uri 'none'; form-action 'none'",
};
const esc = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = n => n.toLocaleString('en-US');
const hash = text => createHash('sha256').update(text).digest();

const PER_VISITOR = 5; // wrong passwords allowed in 15 minutes
const EVERYONE = 100; // and in an hour, from anywhere

/** Returns 'in', 'ask' or 'locked'. Each try is counted before it is checked, so tries cannot be raced. */
export async function signIn(request, run = redis) {
  const [scheme, code] = (request.headers.get('authorization') ?? '').split(' ');
  if (scheme !== 'Basic' || !code) return 'ask';
  const mine = `w2p:login:${anonymous(request, 'login')}`;
  const all = 'w2p:login:all';
  const [tries, , total] = await run([
    ['INCR', mine], ['EXPIRE', mine, '900', 'NX'], ['INCR', all], ['EXPIRE', all, '3600', 'NX']]);
  if (tries > PER_VISITOR || total > EVERYONE) return 'locked';
  if (!timingSafeEqual(hash(Buffer.from(code, 'base64').toString()), hash(`admin:${process.env.HQ_PASSWORD}`))) return 'ask';
  await run([['DEL', mine], ['DECR', all]]);
  return 'in';
}

const NAMES = {
  'ps-essential': 'PlayStation Plus Essential', 'ps-extra': 'PlayStation Plus Extra', 'ps-premium': 'PlayStation Plus Premium',
  'gp-essential': 'Game Pass Essential', 'gp-premium': 'Game Pass Premium', 'gp-ultimate': 'Game Pass Ultimate', 'gp-pc': 'PC Game Pass',
  nso: 'Switch Online', 'nso-exp': 'Switch Online + Expansion Pack', ea: 'EA Play', ubisoft: 'Ubisoft+ Classics',
  ps: 'PlayStation Store', ms: 'Xbox store', nin: 'Nintendo', direct: 'Direct or unknown',
  phone: 'Phone', tablet: 'Tablet', computer: 'Computer', yes: 'Been here before', no: 'First visit',
  favorite: 'Added a favorite', share: 'Shared a game', trailer: 'Opened a trailer', surprise: 'Surprise me',
  similar: 'Showed similar games', favorites: 'Opened favorites', aaa: 'AAA filter',
  recent: 'Recently added',
};
let titles;
function titleOf(id) {
  try {
    titles ??= new Map(JSON.parse(readFileSync(new URL('../public/data/games.json', import.meta.url))).games.map(g => [g.id, g.title]));
  } catch { titles = new Map(); }
  return titles.get(id) ?? id;
}
const countries = new Intl.DisplayNames('en', { type: 'region' });

function list(title, rows = [], { name = v => NAMES[v] ?? v, hint = '' } = {}) {
  const most = rows[0]?.[1] ?? 1;
  const row = ([value, n]) => `<li><span>${esc(name(value))}</span><b>${num(n)}</b><i style="width:${(n / most) * 100}%"></i></li>`;
  const body = rows.length
    ? `<ol>${rows.slice(0, 10).map(row).join('')}</ol>${rows.length > 10
      ? `<details><summary>Show ${Math.min(rows.length, 100) - 10} more</summary><ol>${rows.slice(10, 100).map(row).join('')}</ol></details>` : ''}`
    : '<p class="none">Nothing yet</p>';
  return `<section><h2>${title}</h2>${hint && `<p class="hint">${hint}</p>`}${body}</section>`;
}

const shortDay = day => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function chart(days, visitors, visits) {
  const top = Math.max(...visitors, 1);
  const bars = days.map((d, i) => `<div class="day" tabindex="0"><i style="height:${(visitors[i] / top) * 100}%"></i>
    <span class="tip">${shortDay(d)}<b>Visitors: ${num(visitors[i])}</b>Visits: ${num(visits[i])}</span></div>`).join('');
  return `<section class="wide"><h2>Visitors per day</h2><div class="plot"><span class="max">${num(top)}</span>${bars}</div>
    <div class="ends"><span>${shortDay(days[0])}</span><span>${shortDay(days.at(-1))}</span></div>
    <details><summary>Show as a table</summary><table><tr><th>Day<th>Visitors<th>Visits</tr>${days.map((d, i) =>
    `<tr><td>${shortDay(d)}<td>${num(visitors[i])}<td>${num(visits[i])}</tr>`).reverse().join('')}</table></details></section>`;
}

const messages = all => `<section class="wide"><h2>Feedback</h2>${all.length ? `<ol>${all.map(m =>
  `<li class="msg"><span>${esc(m.text)}</span><small>${shortDay(m.day)}${m.about ? `, about ${esc(m.about)}` : ''}</small></li>`).join('')}</ol>`
  : '<p class="none">Nothing yet</p>'}</section>`;

export function page(days, { visitors, visits, counts }, feedback = []) {
  const sum = (...types) => types.flatMap(t => counts[t] ?? []).reduce((n, [, c]) => n + c, 0);
  const tiles = [
    ['Visitors', visitors.reduce((a, b) => a + b, 0)], ['Visits', sum('source')],
    ['Searches', sum('search', 'elsewhere', 'nothing')], ['Games opened', sum('game')], ['Store clicks', sum('store')],
  ];
  return shell(`<header><h1>Where2Play HQ</h1><nav>${Object.entries(RANGES).map(([n, name]) =>
    `<a href="?days=${n}"${Number(n) === days.length ? ' aria-current="page"' : ''}>${name}</a>`).join('')}</nav></header>
  <div class="tiles">${tiles.map(([name, n]) => `<div><span>${name}</span><b>${num(n)}</b></div>`).join('')}</div>
  <main>${days.length > 1 ? chart(days, visitors, visits) : ''}
  ${list('Where they came from', counts.source, { hint: 'Add ?from=name to a link to see it here' })}
  ${list('Subscriptions picked', counts.plan)}
  ${list('Games opened', counts.game, { name: titleOf })}
  ${list('Searches', counts.search, { hint: 'Found in their subscriptions, or in the full list' })}
  ${list('Wanted, but not in their subscriptions', counts.elsewhere)}
  ${list('Searches that found nothing', counts.nothing)}
  ${list('Asked the AI', counts.asked)}
  ${list('Store clicks', counts.store)}
  ${list('Buttons used', counts.action)}
  ${list('Genres picked', counts.genre)}
  ${list('New or returning', counts.returning)}
  ${list('Devices', counts.device)}
  ${list('Countries', counts.country, { name: c => countries.of(c) })}
  ${messages(feedback)}
  </main><footer>Days are in Eastern time. A person who comes back on another day counts as a visitor again. Visitors who ask not to be tracked are left out. Data is kept for 100 days.</footer>`);
}

const shell = body => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Where2Play HQ</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Mona+Sans:wdth,wght@75..125,400..900&display=swap"><style>
:root{color-scheme:dark;--panel:#17181b;--up:#26282d;--quiet:#a7abb4;--gold:#ffd60a}
*{box-sizing:border-box;margin:0}body{background:#000;color:#fff;font:400 1rem/1.4 'Mona Sans',system-ui,sans-serif;max-width:76rem;margin:0 auto;padding:1.25rem clamp(1rem,4vw,2.5rem) 3rem}
header{display:flex;flex-wrap:wrap;gap:1rem;align-items:center;justify-content:space-between;margin-bottom:1.25rem}
h1{font-size:1.6rem;font-weight:800;font-stretch:118%;letter-spacing:-.04em}h2{font-size:1.05rem;font-weight:700}
nav{display:flex;padding:.25rem;border-radius:1.6rem;background:var(--panel)}nav a{padding:.6rem 1rem;border-radius:1.4rem;color:inherit;text-decoration:none;font-size:.9375rem;font-weight:550}
nav a[aria-current]{background:#fff;color:#000}:focus-visible{outline:3px solid #fff;outline-offset:2px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(9.5rem,1fr));gap:.75rem;margin-bottom:.75rem}
.tiles div,section{background:var(--panel);border-radius:1.25rem;padding:1.1rem 1.25rem}.tiles span{display:block;color:var(--quiet);font-size:.9rem}.tiles b{font-size:2rem;font-weight:750;letter-spacing:-.03em;line-height:1.2}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr));gap:.75rem;align-items:start}.wide{grid-column:1/-1}
.hint,.none,footer{color:var(--quiet);font-size:.875rem}ol{list-style:none;padding:0;margin-top:.7rem}
li{display:grid;grid-template-columns:1fr auto;gap:.15rem 1rem;padding:.35rem 0}li span{overflow-wrap:anywhere}li b,td{font-variant-numeric:tabular-nums}li i{grid-column:1/-1;height:.25rem;min-width:.25rem;border-radius:.125rem;background:var(--gold)}
.none{margin-top:.7rem}.msg{display:block;padding:.6rem 0}.msg span{display:block;white-space:pre-line}.msg small{color:var(--quiet)}summary{cursor:pointer;color:var(--quiet);padding:.6rem 0;font-size:.9rem}
.plot{position:relative;display:flex;align-items:flex-end;gap:2px;height:11rem;margin-top:2rem;border-bottom:1px solid #3a3d45}.max{position:absolute;top:-1.5rem;left:0;color:var(--quiet);font-size:.8rem}
.day{position:relative;flex:1;height:100%;display:flex;align-items:flex-end;justify-content:center}.day i{width:100%;max-width:1.5rem;border-radius:4px 4px 0 0;background:var(--gold)}.day:hover i{background:#fff}
.tip{display:none;position:absolute;z-index:1;bottom:calc(100% - 3rem);left:50%;translate:-50% 0;padding:.5rem .8rem;border-radius:.7rem;background:#fff;color:#000;font-size:.85rem;white-space:nowrap;pointer-events:none}.tip b{display:block}.day:is(:hover,:focus-visible) .tip{display:block}
.day:nth-last-child(-n+3) .tip{left:auto;right:0;translate:none}.day:nth-child(-n+4) .tip{left:0;translate:none}
.ends{display:flex;justify-content:space-between;color:var(--quiet);font-size:.8rem;margin-top:.4rem}table{border-collapse:collapse}td,th{padding:.3rem 1.5rem .3rem 0;text-align:left}footer{margin-top:1.5rem;max-width:70ch}
</style></head><body>${body}</body></html>`;

const say = (status, text, more) => new Response(shell(`<h1>${text}</h1>`), { status, headers: { ...HEADERS, ...more } });

export async function GET(request) {
  if (!ready() || !process.env.HQ_PASSWORD) return say(503, 'HQ is not set up yet.');
  try {
    const state = await signIn(request);
    if (state === 'locked') return say(429, 'Too many tries. Wait a while and try again.');
    if (state !== 'in') return say(401, 'Sign in to see this page.', { 'www-authenticate': 'Basic realm="Where2Play HQ", charset="UTF-8"' });
    const asked = Number(new URL(request.url, 'https://x').searchParams.get('days'));
    const days = lastDays(RANGES[asked] ? asked : 7);
    return new Response(page(days, ...await Promise.all([report(days), readFeedback()])), { headers: HEADERS });
  } catch (err) {
    console.error(err.message);
    return say(500, 'The numbers did not load. Try again in a minute.');
  }
}
