// Turns raw per-service lists into one list of game cards.
import { isAAA, looksAAA } from './aaa.mjs';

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
      const key = entry.system ? `${entry.system}:${titleKey(entry.title)}` : titleKey(entry.title);
      const title = cleanTitle(entry.title);
      let card = cards.get(key);
      if (!card) cards.set(key, card = { id: key.replace(/[^\p{L}\p{N}]+/gu, '-'), title, genres: [], subs: {}, links: {} });
      if (title.length < card.title.length) card.title = title;
      card.image ??= entry.image;
      card.description ||= entry.description;
      card.about ||= entry.about;
      card.aaa ||= looksAAA(entry);
      if (!card.shots?.length) card.shots = entry.shots;
      card.system ??= entry.system;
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

/** Dates games that were not in the previous list. The first run has nothing to compare with. */
export function markAdded(games, previous, today) {
  const before = new Map((previous ?? []).filter(g => g.id).map(g => [g.id, g]));
  if (!before.size) return;
  for (const g of games) {
    const added = before.has(g.id) ? before.get(g.id).added : today;
    if (added) g.added = added;
  }
}
