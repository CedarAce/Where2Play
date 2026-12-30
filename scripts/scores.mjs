// Critic scores: OpenCritic's average from professional critics, read from Wikidata (free, CC0, no key).
import { cleanTitle } from './merge.mjs';

const productId = link => link?.split('/').pop();
// Checked by hand: the same game, but the store uses another name or a much later date.
const KNOWN_AS = {
  'albion online': 'Albion Online',
  'brawlhalla': 'Brawlhalla',
  'call of duty: modern warfare - digital': 'Call of Duty: Modern Warfare',
  'doom eternal: the ancient gods - part two': 'Doom Eternal: The Ancient Gods – Part Two',
  'league of legends': 'League of Legends',
  'legend of mana': 'Legend of Mana',
  'legends of runeterra': 'Legends of Runeterra',
  "marvel's spider-man remastered": 'Spider-Man Remastered',
  'microsoft flight simulator (2020) standard 40th anniversary edition': 'Microsoft Flight Simulator',
  'ryse: legendary edition': 'Ryse: Son of Rome',
  'shadowrun: hong kong - extended edition': 'Shadowrun: Hong Kong',
  'surgeon simulator: a&e anniversary edition': 'Surgeon Simulator: Anniversary Edition',
  'trials of mana': 'Trials of Mana',
  'valorant': 'Valorant',
  'wolfenstein ii': 'Wolfenstein II: The New Colossus',
  'wrc generations – the fia wrc official game': 'WRC Generations',
};
/** The names to look a game up by. Shouted words are also tried as "Heat" for "HEAT". */
const namesOf = title => [title, cleanTitle(title)].flatMap(t => [t, t.replace(/\p{Lu}{4,}/gu, w => w[0] + w.slice(1).toLowerCase())]);
const year = date => Number(date?.slice(0, 4));

async function ask(select, keys) {
  const query = `SELECT ?k ?item ?v ?on ?y { VALUES ?k {${keys.join(' ')}} ${select}
    ?item p:P444 ?s . ?s pq:P447 wd:Q21039459 ; pq:P459 wd:Q114712322 ; ps:P444 ?v .
    OPTIONAL { ?s pq:P585 ?on } OPTIONAL { ?item wdt:P577 ?y } }`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch('https://query.wikidata.org/sparql', {
        method: 'POST',
        headers: { 'user-agent': 'where2play/1.0 (https://where2play.vercel.app)', accept: 'application/sparql-results+json' },
        body: new URLSearchParams({ query }),
        signal: AbortSignal.timeout(40_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()).results.bindings;
    } catch (err) {
      if (attempt === 2) throw new Error(`Wikidata: ${err.message}`);
      await new Promise(r => setTimeout(r, 4000));
    }
  }
}

/** Groups rows into key -> [{ score, years }], one entry per game, with its latest score. */
export function readRows(rows) {
  const found = new Map();
  for (const { k, item, v, on, y } of rows) {
    const score = Number(v.value.match(/^(\d{1,3})(?:\.\d+)?(?:\/100)?$/)?.[1]);
    if (!(score > 0 && score <= 100)) continue;
    const key = k.value.toLowerCase();
    if (!found.has(key)) found.set(key, new Map());
    const old = found.get(key).get(item.value) ?? { score, on: '', years: new Set() };
    if ((on?.value ?? '') > old.on) Object.assign(old, { score, on: on.value });
    if (y) old.years.add(year(y.value));
    found.get(key).set(item.value, old);
  }
  return new Map([...found].map(([key, items]) => [key, [...items.values()]]));
}

/** The score for a game: by store id first, then by exact name if the year fits, so remakes stay apart. */
export function pickScore(game, byId, byName) {
  for (const link of [game.links.ms, game.links.ps]) {
    const hit = byId.get(productId(link)?.toLowerCase());
    if (hit) return hit[0].score;
  }
  const known = byName.get(KNOWN_AS[game.title.toLowerCase()]?.toLowerCase());
  if (known?.length === 1) return known[0].score;
  const named = [game.title, cleanTitle(game.title)].map(t => byName.get(t.toLowerCase())).find(Boolean) ?? [];
  const fits = named.filter(({ years }) => [...years].some(y => Math.abs(y - year(game.released)) <= 1));
  return fits.length === 1 ? fits[0].score : undefined;
}

export async function criticScores(games) {
  const pool = games.filter(g => !g.system);
  const quote = JSON.stringify;
  const ids = store => [...new Set(pool.map(g => productId(g.links[store])).filter(Boolean))];
  const names = [...new Set(pool.flatMap(g => [...namesOf(g.title), KNOWN_AS[g.title.toLowerCase()]].filter(Boolean)))];
  const jobs = [
    () => ask('?item wdt:P5885 ?k .', ids('ms').flatMap(id => [quote(id), quote(id.toLowerCase())])),
    () => ask('?item wdt:P12332 ?k .', ids('ps').map(quote)),
  ];
  for (let i = 0; i < names.length; i += 250) {
    jobs.push(() => ask('?item rdfs:label ?k .', names.slice(i, i + 250).flatMap(n => [`${quote(n)}@en`, `${quote(n)}@mul`])));
  }
  const rows = [];
  const queue = [...jobs.entries()];
  await Promise.all([0, 1].map(async () => { // two at a time, to be gentle
    for (let job; (job = queue.shift());) rows[job[0]] = await job[1]();
  }));
  const byId = readRows([...rows[0], ...rows[1]]);
  const byName = readRows(rows.slice(2).flat());
  return new Map(pool.map(g => [g.id, pickScore(g, byId, byName)]).filter(([, score]) => score));
}

/** Uses the fresh scores and keeps the last known one for every other game. */
export function setScores(games, previous, fresh) {
  const before = new Map((previous ?? []).map(g => [g.id, g]));
  for (const g of games) {
    const old = before.get(g.id);
    if (old?.hours) g.hours = old.hours;
    if (fresh.has(g.id)) g.score = fresh.get(g.id);
    else if (old?.score) {
      g.score = old.score;
      if (old.metacritic) g.metacritic = true;
    }
  }
}
