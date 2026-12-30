// One fetcher per service. All are public, free and need no key.
import { mapGenres } from './merge.mjs';

async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; where2play)' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res[as]();
    } catch (err) {
      if (attempt === 3) throw new Error(`${new URL(url).hostname}: ${err.message}`);
      await new Promise(r => setTimeout(r, attempt * 2000));
    }
  }
}

function validDate(value) {
  const year = Number(value?.slice(0, 4));
  return year >= 1975 && year <= new Date().getUTCFullYear() + 1 ? value.slice(0, 10) : undefined;
}

const MAX_SHOTS = 8;
const shorten = text => (text.length > 400 ? `${text.slice(0, 400).replace(/\s\S*$/, '')}…` : text);

// ---------- PlayStation ----------
export async function playstation(list) {
  const groups = await get(`https://www.playstation.com/bin/imagic/gameslist?locale=en-us&categoryList=${list}`);
  return groups.flatMap(g => g.games).map(g => ({
    id: `ps:${g.conceptId}:${g.name}`, // several games can share one conceptId
    title: g.name,
    image: `${g.imageUrl}?w=440`,
    genres: mapGenres(g.genre ?? []),
    released: validDate(g.releaseDate),
    link: g.conceptUrl,
    platforms: ['ps'],
  }));
}

/**
 * How a game can be played: { solo, couch, online }. The last two hold the most players,
 * or `true` when the store does not give a number. Empty when the store says nothing.
 */
const playersOf = (solo, couch, online) => ({
  ...(solo && { solo: true }), ...((couch === true || couch > 1) && { couch }), ...((online === true || online > 1) && { online }),
});

function psPlayers(html) {
  const most = kind => Math.max(0, ...[...html.matchAll(new RegExp(`"type":"${kind}","value":"(\\d+)"`, 'g'))].map(m => Number(m[1])));
  const room = most('NO_OF_PLAYERS');
  return playersOf(room > 0, room, most('NO_OF_NETWORK_PLAYERS(?:_PS_PLUS)?'));
}

export function xboxPlayers(attributes = []) {
  const most = pattern => {
    const found = attributes.filter(a => pattern.test(a.Name));
    return Math.max(0, ...found.map(a => a.Maximum ?? 0)) || found.length > 0;
  };
  return playersOf(attributes.some(a => a.Name === 'SinglePlayer'),
    most(/^(XblLocal(Coop|MultiPlayer)|CoopSupportLocal|LocalMultiplayer|SharedSplitScreen)$/),
    most(/^(XblOnline(Coop|MultiPlayer)|XblCrossPlatform(Coop|MultiPlayer)|CoopSupportOnline|OnlineMultiplayerWithGold|CrossPlatform(MultiPlayer|CoOp))$/));
}

/** Reads the screenshots and description out of a PlayStation Store page. */
export function parseStorePage(html) {
  const shots = [...new Set([...html.matchAll(/"role":"SCREENSHOT","type":"IMAGE","url":"([^"]+)"/g)].map(m => m[1]))];
  const raw = html.match(/"type":"LONG",(?:"subType":"\w+",)?"value":("(?:[^"\\]|\\.)*")/)?.[1];
  const about = raw && decode(JSON.parse(raw).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  return {
    shots: shots.slice(0, MAX_SHOTS),
    ...(about && { about: shorten(about) }),
    publisher: html.match(/"publisherName":"([^"]*)"/)?.[1] ?? '',
    ratings: Number(html.match(/"totalRatingsCount":(\d+)/)?.[1] ?? 0),
    price: Number(html.match(/"basePrice":"\$([\d.]+)"/)?.[1] ?? 0),
    players: psPlayers(html),
  };
}

/**
 * Adds screenshots and descriptions to PlayStation games. `known` holds games from
 * the last run, so each store page is only fetched once.
 */
export async function addStorePages(games, known) {
  const sharing = {};
  for (const g of games) (sharing[g.link] ??= new Set()).add(g.id);
  const pages = new Map();
  for (const g of games) {
    const old = known.get(g.id);
    if (old?.publisher !== undefined) {
      const { shots, about, publisher, ratings, price, players } = old;
      Object.assign(g, { shots, ...(about && { about }), publisher, ratings, price, ...(players && { players }) });
    }
    if (g.link && (old?.publisher === undefined || !old.players)) pages.set(g.link, [...(pages.get(g.link) ?? []), g]);
  }
  const queue = [...pages];
  let failed = 0;
  const worker = async () => {
    for (let job; (job = queue.shift());) {
      try {
        const extra = parseStorePage(await get(job[0], 'text'));
        // Sony sometimes sends a page with nothing on it. Keep what we had and try again next run.
        if (!extra.publisher && job[1].some(g => g.publisher)) throw new Error('blank page');
        // Two games on one page are editions of the same game. Three or more are a
        // collection, where the screenshots could belong to any of them.
        if (sharing[job[0]].size > 2) { extra.shots = []; delete extra.about; }
        for (const g of job[1]) Object.assign(g, extra);
      } catch { failed++; } // tried again on the next run
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`Store pages: ${pages.size - failed} read, ${failed} failed`);
}

// ---------- Xbox and PC ----------
const sigl = async url => (await get(url)).filter(x => x.id).map(x => x.id);
const flat = id => sigl(`https://catalog.gamepass.com/sigls/v2?id=${id}&language=en-us&market=US`);
const tier = (id, sub, platform) => sigl(
  `https://catalog.gamepass.com/sigls/v3?id=${id}&language=en-us&market=US&subscriptionContext=${sub}&platformContext=${encodeURIComponent(platform)}`);

const TIERS = {
  'gp-essential': ['34031711-5a70-4196-bab7-45757dc2294e', 'cfq7ttc0k5dj'],
  'gp-premium': ['09a72c0d-c466-426a-9580-b78955d8173a', 'cfq7ttc0p85b'],
  'gp-ultimate': ['97c6c862-d28a-4907-a3d5-c401f2296a53', 'cfq7ttc0khs0'],
};

async function xboxDetails(ids) {
  const batches = [];
  for (let i = 0; i < ids.length; i += 20) batches.push(ids.slice(i, i + 20));
  const details = new Map();
  const worker = async () => {
    for (let batch; (batch = batches.shift());) {
      const { Products } = await get(
        `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${batch}&market=US&languages=en-us`);
      for (const p of Products) {
        const l = p.LocalizedProperties[0];
        const art = ['BoxArt', 'FeaturePromotionalSquareArt', 'Poster', 'Logo']
          .map(kind => l.Images.find(i => i.ImagePurpose === kind)).find(Boolean);
        const slug = l.ProductTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game';
        const text = (l.ShortDescription || l.ProductDescription || '').replace(/\s+/g, ' ').trim();
        const shots = new Map(l.Images.filter(i => i.ImagePurpose === 'Screenshot' && i.Width > i.Height)
          .map(i => [i.UnscaledImageSHA256Hash || i.Uri, `https:${i.Uri.replace(/^https?:/, '')}`]));
        details.set(p.ProductId, {
          id: `ms:${p.ProductId}`,
          title: l.ProductTitle,
          image: art && `https:${art.Uri.replace(/^https?:/, '')}?w=440&h=440`,
          genres: mapGenres([p.Properties.Category, ...(p.Properties.Categories ?? [])].filter(Boolean)),
          description: shorten(text),
          shots: [...shots.values()].slice(0, MAX_SHOTS),
          released: validDate(p.MarketProperties[0]?.OriginalReleaseDate),
          link: `https://www.xbox.com/en-US/games/store/${slug}/${p.ProductId}`,
          publisher: (l.PublisherName ?? '').trim(),
          ratings: p.MarketProperties[0]?.UsageData?.find(u => u.AggregateTimeSpan === 'AllTime')?.RatingCount ?? 0,
          players: xboxPlayers(p.Properties.Attributes ?? undefined),
          price: Math.max(0, ...p.DisplaySkuAvailabilities.flatMap(s =>
            s.Availabilities.map(a => a.OrderManagementData?.Price?.MSRP ?? 0))),
        });
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (details.size < ids.length * 0.9) throw new Error(`Xbox details: got ${details.size} of ${ids.length}`);
  return details;
}

export async function xbox() {
  const lists = {}; // subscription -> Map(product id -> platforms)
  const add = (sub, ids, platform) => {
    lists[sub] ??= new Map();
    for (const id of ids) lists[sub].set(id, [...(lists[sub].get(id) ?? []), platform]);
  };
  const jobs = Object.entries(TIERS).flatMap(([sub, [id, context]]) => [
    tier(id, context, 'ConsoleGen8;ConsoleGen9').then(ids => add(sub, ids, 'xbox')),
    tier(id, context, 'pc').then(ids => add(sub, ids, 'pc')),
  ]);
  jobs.push(
    flat('fdd9e2a7-0fee-49f6-ad69-4354098401ff').then(ids => add('gp-pc', ids, 'pc')),
    flat('b8900d09-a491-44cc-916e-32b5acae621b').then(ids => add('ea', ids, 'xbox')),
  );
  await Promise.all(jobs);

  const details = await xboxDetails([...new Set(Object.values(lists).flatMap(m => [...m.keys()]))]);

  // Microsoft's EA list is console-only. EA's PC games appear in Ultimate's PC
  // list but not in the plain PC Game Pass one, which also includes EA Play.
  const eaPc = [...lists['gp-ultimate']]
    .filter(([id, platforms]) => platforms.includes('pc') && /electronic arts/i.test(details.get(id)?.publisher))
    .map(([id]) => id);
  add('ea', eaPc.filter(id => !lists.ea.get(id)?.includes('pc')), 'pc');
  add('gp-pc', eaPc.filter(id => !lists['gp-pc'].has(id)), 'pc');

  return Object.fromEntries(Object.entries(lists).map(([sub, members]) => [
    sub,
    [...members].filter(([id]) => details.has(id)).map(([id, platforms]) => {
      return { ...details.get(id), platforms };
    }),
  ]));
}

// ---------- Nintendo ----------
const NINTENDO_PAGE = 'https://www.nintendo.com/us/online/nintendo-switch-online/classic-games/';
const STANDARD = new Set(['NES', 'Super NES', 'Game Boy']);

export async function nintendo() {
  const html = await get(NINTENDO_PAGE, 'text');
  const json = html.match(/__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1];
  const systems = json && JSON.parse(json).props.pageProps.page.classicGamesData;
  if (!systems) throw new Error('Nintendo: game list not found on page');
  const out = { nso: [], 'nso-exp': [] };
  for (const [system, games] of Object.entries(systems)) {
    if (!Array.isArray(games)) continue;
    for (const g of games) {
      const title = (g.caption || g.alt || '').trim();
      const art = g.primary?.assetPath;
      if (!title || !art) continue;
      out[STANDARD.has(system) ? 'nso' : 'nso-exp'].push({
        id: `nin:${system}/${title}`,
        title, system,
        image: `https://assets.nintendo.com/image/upload/q_auto/f_auto/c_limit,w_440,h_440/${art.split('/').map(encodeURIComponent).join('/')}`,
        genres: ['Classics'],
        link: NINTENDO_PAGE,
        platforms: ['switch'],
      });
    }
  }
  return out;
}

const decode = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Nintendo's page leaves out SEGA Genesis, so those come from Wikipedia. */
export async function genesis() {
  const data = await get('https://en.wikipedia.org/w/api.php?action=parse&page=Nintendo_Classics&prop=text&format=json');
  const section = data.parse.text['*'].split(/<h[23]/).find(s => /Sega Genesis[^<]*<\/h/.test(s));
  if (!section) throw new Error('Wikipedia: Genesis section not found');
  const games = [];
  for (const row of section.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
    const cells = row.match(/<td[\s\S]*?<\/td>/g) ?? [];
    // The last two cells are always NA/PAL and Japan availability.
    if (cells.length < 4 || !/alt="Yes"/.test(cells.at(-2))) continue;
    const title = decode(cells.at(-4).replace(/<sup[\s\S]*?<\/sup>/g, '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!title) continue;
    games.push({
      id: `nin:SEGA Genesis/${title}`, title, system: 'SEGA Genesis',
      genres: ['Classics'], link: NINTENDO_PAGE, platforms: ['switch'],
    });
  }
  return games;
}
