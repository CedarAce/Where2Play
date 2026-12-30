// Turns raw per-service lists into one list of game cards.
import { isAAA, looksAAA } from './aaa.mjs';
import { servicesOf } from '../public/services.js';

const PLATFORM_WORD = String.raw`(?:PS ?[1-5]|PlayStation ?[1-5]|PC|Windows(?: 10| 11)?|Win10|Xbox One|Xbox Series X ?[|&] ?S)`;
const PLATFORM_LIST = `${PLATFORM_WORD}(?:\\s*(?:&|\\+|and|/|,)\\s*${PLATFORM_WORD})*`;
const NOISE = [
  /\s*[[(](?:PS1|PS2|PSP) Emulation[\])]\s*$/i,
  /\s*\((?:Game Preview|PC Game Preview)\)\s*$/i,
  /\s+Free Upgrade\s*$/i,
  /\s+PS2 Emulation(?= \()/i,
  /\s*\((?:PlayStation Plus|Classic(?:, \d{4})?)\)\s*$/i,
  /\s+for (?:Xbox|Windows(?: \+ Launcher)?)\s*$/i,
  new RegExp(`\\s*[-–|:]?\\s*[\\[(]\\s*${PLATFORM_LIST}(?: Edition| Version)?\\s*[\\])]\\s*$`, 'i'),
  new RegExp(`\\s*[-–|:]?\\s*(?:for\\s+)?${PLATFORM_LIST}(?: Edition| Version)?\\s*$`, 'i'),
  /\s*[-–:]?\s*(?:Cross-Gen|Console|Standard|Digital|EA Play)(?: Edition| Bundle)\s*$/i,
];

export function cleanTitle(raw) {
  let title = raw.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
  for (let before; before !== title;) {
    before = title;
    for (const rule of NOISE) {
      const next = title.replace(rule, '').trim();
      if (next) title = next;
    }
  }
  return title;
}

const EDITION = /\s*[-–:]?\s*(?:(?:digital )?deluxe|gold|premium|ultimate|complete|game of the year|goty|celebration|special|legendary deluxe|year \d+)\s+edition\s*$/i;

export function titleKey(raw) {
  return cleanTitle(raw)
    .replace(EDITION, '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’‘`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// The same game sold under a slightly different name. Remasters and remakes are real differences, so they stay apart.
const SAME_GAME = [
  /\s*\((?:19|20)\d\d Edition\)\s*$/i,
  /\s*[-–]\s*(?:Digital|Digital Version|Standalone)\s*$/i,
  /\s*\+ Expansion Pass Set\s*$/i,
  /\s*[-–:]?\s*(?:Classic|Jumbo|Slayer|Collector['’]s|Full Time) Edition\s*$/i,
  /\s+Standard\s*$/i,
];
const ALSO = { // key as sold -> the game it is
  'minecraft java and bedrock edition': 'minecraft',
  'pillars of eternity definitive edition': 'pillars of eternity',
};
const ROMAN = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9' };

/** One key per game, so the PC, console and bundle listings of it become one card. */
export function gameKey(raw) {
  const key = titleKey(SAME_GAME.reduce((title, rule) => title.replace(rule, '') || title, cleanTitle(raw)))
    .replace(/\bfarcry\b/, 'far cry')
    .replace(/(\p{L}{4,})(\d)/gu, '$1 $2')
    .split(' ').map((word, i) => (i && ROMAN[word]) || word).join(' ');
  return ALSO[key] ?? key;
}

/** Shorter names win, unless they only differ by a missing space ("FARCRY 6"). */
function betterTitle(a, b) {
  const squash = t => t.toLowerCase().replace(/\s/g, '');
  if (squash(a) === squash(b)) return b.length > a.length ? b : a;
  return b.length < a.length ? b : a;
}

const GENRES = {
  'action & adventure': ['Action', 'Adventure'], action: ['Action'], adventure: ['Adventure'],
  'role playing': ['Role-playing'], 'role playing games': ['Role-playing'],
  shooter: ['Shooter'], strategy: ['Strategy'], 'card & board': ['Strategy'],
  simulation: ['Simulation'], simulator: ['Simulation'], sports: ['Sports'],
  'racing & flying': ['Racing'], racing: ['Racing'], puzzle: ['Puzzle'], 'puzzle & trivia': ['Puzzle'],
  'brain training': ['Puzzle'], fighting: ['Fighting'], horror: ['Horror'], platformer: ['Platformer'],
  'family & kids': ['Family'], family: ['Family'], party: ['Family'], educational: ['Family'],
  music: ['Music'], 'music/rhythm': ['Music'], classics: ['Classics'], arcade: ['Classics'],
};

export function mapGenres(raw) {
  return [...new Set(raw.flatMap(g => GENRES[g.toLowerCase().replaceAll('_', ' ')] ?? []))];
}

/** Throws when a fresh list looks broken, so the last good one is kept. */
export function guard(name, prev, next) {
  if (!next?.length) throw new Error(`${name}: list is empty`);
  if (prev?.length >= 20 && next.length < prev.length * 0.6) {
    throw new Error(`${name}: list shrank from ${prev.length} to ${next.length}`);
  }
}

// Which subscriptions each source list belongs to.
const INCLUDED_IN = {
  'ps-essential': ['ps-essential', 'ps-extra', 'ps-premium'],
  'ps-extra': ['ps-extra', 'ps-premium'],
  ubisoft: ['ps-extra', 'ps-premium'],
  // Not offered on the site: its list covers Xbox and PC, not PlayStation. Those games also come with Game Pass.
  ea: [],
  nso: ['nso', 'nso-exp'],
};

export function mergeGames(sources) {
  const cards = new Map();
  for (const [source, entries] of Object.entries(sources)) {
    // Sources return games in varying order; sorting keeps the output identical between runs.
    for (const entry of [...entries].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const key = entry.system ? `${entry.system}:${titleKey(entry.title)}` : gameKey(entry.title);
      const title = cleanTitle(entry.title);
      let card = cards.get(key);
      if (!card) cards.set(key, card = { id: key.replace(/[^\p{L}\p{N}]+/gu, '-'), title, genres: [], subs: {}, links: {} });
      card.title = betterTitle(card.title, title);
      card.image ??= entry.image;
      card.description ||= entry.description;
      card.about ||= entry.about;
      card.aaa ||= looksAAA(entry);
      if (!card.shots?.length) card.shots = entry.shots;
      card.system ??= entry.system;
      for (const [way, most] of Object.entries(entry.players ?? {})) {
        const old = card.players?.[way];
        (card.players ??= {})[way] = Number(most) > 1 || !old ? Math.max(Number(old ?? 0), Number(most)) : old;
      }
      if (entry.released && (!card.released || entry.released < card.released)) card.released = entry.released;
      card.genres = [...new Set([...card.genres, ...entry.genres])];
      for (const sub of INCLUDED_IN[source] ?? [source]) {
        card.subs[sub] = [...new Set([...(card.subs[sub] ?? []), ...entry.platforms])].sort();
      }
      if (entry.link) card.links[entry.id.split(':')[0]] ??= entry.link;
    }
  }
  for (const [key, card] of cards) if (!Object.keys(card.subs).length) cards.delete(key);
  for (const card of cards.values()) {
    card.description ||= card.about; // Xbox descriptions are written to be short, so they go first
    delete card.about;
    card.aaa = (!card.system && isAAA(card.title, card.aaa)) || undefined;
  }
  return [...cards.values()].sort((a, b) => a.title.localeCompare(b.title, 'en') || (a.system ?? '').localeCompare(b.system ?? ''));
}

/** Keeps the earliest release date seen. Stores move the date when they list a game again. */
export function keepReleased(games, previous) {
  const before = new Map((previous ?? []).map(g => [g.id, g.released]));
  for (const g of games) {
    const old = before.get(g.id);
    if (old && !(g.released <= old)) g.released = old;
  }
}

const REMEMBER = 14 * 864e5; // a game that drops off a list for less than this was a glitch, in ms

/** The product part of a store link, which stays the same when a game is renamed. */
const productKeys = game => Object.entries(game.links ?? {}).filter(([store]) => store !== 'nin')
  .map(([store, link]) => `${store}:${link.split('/').pop()}`);

/**
 * Sets `added` to the day each game joined each service, such as { ps: '2026-12-15' }.
 * Dates carry over from the previous list, and a game that is new on a service gets today.
 * Games whose date is unknown stay undated. Returns the games that recently left, to pass in next time.
 */
export function markAdded(games, previous, today, left = {}) {
  const before = new Map((previous ?? []).filter(g => g.id).map(g => [g.id, g]));
  if (!before.size) return left;
  const renamed = new Map([...before.values()].flatMap(g => productKeys(g).map(key => [key, g])));
  const now = new Map(games.map(g => [g.id, g]));
  for (const g of games) {
    const old = before.get(g.id) ?? productKeys(g).map(key => renamed.get(key)).find(o => o && !now.has(o.id));
    const added = {};
    for (const service of servicesOf(g)) {
      const known = old && servicesOf(old).includes(service);
      const date = known ? old.added?.[service] : left[g.id]?.[service] ? left[g.id][service].added : today;
      if (date) added[service] = date;
    }
    if (Object.keys(added).length) g.added = added;
  }
  const gone = {};
  const keep = (id, service, entry) => {
    if (now.has(id) && servicesOf(now.get(id)).includes(service)) return;
    if (Date.parse(today) - Date.parse(entry.on) < REMEMBER) (gone[id] ??= {})[service] = entry;
  };
  for (const [id, services] of Object.entries(left)) for (const [s, entry] of Object.entries(services)) keep(id, s, entry);
  for (const g of before.values()) for (const s of servicesOf(g)) keep(g.id, s, { added: g.added?.[s], on: today });
  return gone;
}
