import keywords from './keywords.js';

const FILLER = new Set(('a an and the of in on at to for with where you your i me my is are it that this some any like about '
  + 'game games play playing video something set time times one can').split(' '));

export const normalise = text => text
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/['’‘`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const words = text => normalise(text).split(' ').filter(Boolean);
const stem = w => (w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '') : w);

/** Edit distance (a swapped pair counts once), giving up beyond `max`. */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let older, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    older = prev; prev = row;
  }
  return prev[b.length];
}

const indexes = new WeakMap();
function indexOf(game) {
  let entry = indexes.get(game);
  if (!entry) {
    const name = normalise(game.title);
    entry = {
      name,
      squashed: name.replaceAll(' ', ''),
      name_words: [...new Set(name.split(' ').map(stem))],
      extra: new Set(keywords.filter(([t]) => ` ${name} `.includes(` ${t} `) || ` ${name}`.includes(` ${t}s `))
        .flatMap(([, k]) => words(k).map(stem))),
      genre: new Set(words([...(game.genres ?? []), game.system ?? ''].join(' ')).map(stem)),
      about: new Set(words(game.description ?? '').map(stem)),
    };
    indexes.set(game, entry);
  }
  return entry;
}

function wordScore(word, entry) {
  if (entry.name_words.includes(word)) return 12;
  if (word.length >= 2 && entry.name_words.some(w => w.startsWith(word))) return 9;
  if (entry.extra.has(word)) return 7;
  const slack = word.length < 4 ? 0 : word.length < 8 ? 1 : 2;
  if (slack && entry.name_words.some(w => w.length > 3 && w[0] === word[0] && distance(word, w, slack) <= slack)) return 6;
  if (entry.genre.has(word)) return 5;
  if (entry.about.has(word)) return 3;
  return 0;
}

function parse(query) {
  const phrase = normalise(query);
  const all = phrase.split(' ');
  const useful = all.filter(w => !FILLER.has(w));
  return { phrase, terms: (useful.length ? useful : all).map(stem), squashed: phrase.replaceAll(' ', '') };
}

/** Best matches first. A blank query returns the list untouched. */
export function searchGames(games, query) {
  const { phrase, terms, squashed } = parse(query);
  if (!phrase) return query.trim() ? [] : games;

  const scored = [];
  for (const game of games) {
    const entry = indexOf(game);
    let total = 0, hits = 0;
    for (const term of terms) {
      const s = wordScore(term, entry);
      if (s) { total += s; hits++; }
    }
    const base = (total / terms.length) * (hits / terms.length);
    let score = base;
    if (entry.name === phrase) score += 30;
    else if (squashed.length >= 3 && entry.squashed.startsWith(squashed)) score += 15;
    else if (squashed.length >= 4 && entry.squashed.includes(squashed)) score += 10;
    if (score) scored.push({ game, score, base });
  }
  scored.sort((a, b) => b.score - a.score);
  const cutoff = Math.max(0, ...scored.map(s => s.base)) * 0.3;
  return scored.filter(s => s.score >= cutoff).map(s => s.game);
}

/**
 * Games in `others` that the query names, when nothing in `mine` is a real match.
 * A word found only in a description does not count as a real match.
 */
export function foundElsewhere(mine, others, query) {
  const { phrase, terms, squashed } = parse(query);
  if (!phrase) return [];
  const matches = (game, least) => {
    const entry = indexOf(game);
    return (squashed.length >= 4 && entry.squashed.includes(squashed)) || terms.every(t => wordScore(t, entry) >= least);
  };
  if (mine.some(game => matches(game, 5))) return []; // name, series keyword or genre
  return searchGames(others.filter(game => matches(game, 9)), query); // name only, no typos
}
