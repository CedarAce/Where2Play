import { searchGames } from './search.js';

const BRANDS = [
  ['PlayStation Plus', [['ps-essential', 'Essential'], ['ps-extra', 'Extra'], ['ps-premium', 'Premium']]],
  ['Xbox Game Pass', [['gp-essential', 'Essential'], ['gp-premium', 'Premium'], ['gp-ultimate', 'Ultimate'], ['gp-pc', 'PC Game Pass']]],
  ['Nintendo', [['nso', 'Switch Online'], ['nso-exp', 'Switch Online + Expansion Pack']]],
  ['Others', [['ea', 'EA Play'], ['ubisoft', 'Ubisoft+ Classics']]],
];
const FULL_NAME = Object.fromEntries(BRANDS.flatMap(([brand, subs]) =>
  subs.map(([id, name]) => [id, brand === 'Others' || brand === 'Nintendo' || id === 'gp-pc' ? name : `${brand} ${name}`])));
const PLATFORM = { ps: 'PlayStation', xbox: 'Xbox', pc: 'PC', switch: 'Nintendo Switch' };
const STORE = { ps: 'View on PlayStation Store', ms: 'View on Xbox store', nin: 'View on Nintendo' };
const PAGE = 60;
const SAVED = 'where2play.subscriptions';

const $ = id => document.getElementById(id);
const el = (tag, className, ...children) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
};

let games = [];
let results = [];
let shown = 0;
const ticked = new Set(loadTicks());

function loadTicks() {
  try { return JSON.parse(localStorage.getItem(SAVED)).filter(id => id in FULL_NAME); }
  catch { return []; }
}
function saveTicks() {
  try { localStorage.setItem(SAVED, JSON.stringify([...ticked])); } catch { /* private browsing */ }
}

function platformIcons(platforms) {
  const wrap = el('span', 'platforms');
  for (const p of Object.keys(PLATFORM).filter(p => platforms.includes(p))) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', PLATFORM[p]);
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = PLATFORM[p];
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', `#i-${p}`);
    svg.append(title, use);
    wrap.append(svg);
  }
  return wrap;
}

function cover(game) {
  const box = el('span', game.system ? 'cover boxed' : 'cover');
  const fallback = () => box.replaceChildren(el('b', '', game.title));
  if (!game.image) { fallback(); return box; }
  const img = new Image();
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.onerror = fallback;
  img.src = game.image;
  box.append(img);
  return box;
}

/** Platforms this visitor can use: only those their ticked subscriptions cover. */
function playableOn(game) {
  const subs = Object.keys(game.subs).filter(id => !ticked.size || ticked.has(id));
  return [...new Set(subs.flatMap(id => game.subs[id]))];
}

function card(game) {
  const icons = platformIcons(playableOn(game));
  if (game.system) icons.append(game.system);
  const button = el('button', 'game', cover(game), el('span', 'title', game.title), icons);
  button.type = 'button';
  button.addEventListener('click', () => openDetails(game));
  return el('li', '', button);
}

function showMore() {
  if (shown >= results.length) return;
  $('grid').append(...results.slice(shown, shown + PAGE).map(card));
  shown += PAGE;
  // Keep filling while the end of the list is still near the screen.
  requestAnimationFrame(() => {
    if ($('more').getBoundingClientRect().top < innerHeight + 600) showMore();
  });
}

const SORTS = {
  az: () => 0, // the data file is already in this order
  new: (a, b) => (b.released ?? '').localeCompare(a.released ?? ''),
};

function update() {
  const query = $('search').value;
  const genre = $('genre').value;
  const mine = games.filter(g =>
    (!ticked.size || Object.keys(g.subs).some(id => ticked.has(id))) && (!genre || g.genres.includes(genre)));
  const searching = Boolean(query.trim());
  results = searching ? searchGames(mine, query) : mine.toSorted(SORTS[$('sort').value]);

  $('sort').disabled = searching; // search shows best matches first
  $('clear').hidden = !ticked.size;
  const n = results.length;
  $('count').textContent = `${n.toLocaleString('en-US')} ${n === 1 ? 'game' : 'games'}${ticked.size ? ' you can play' : ''}`;
  $('empty').hidden = n > 0;
  if (!n) {
    const elsewhere = searching && ticked.size ? searchGames(games, query).length : 0;
    $('empty').textContent = elsewhere
      ? `Nothing in your subscriptions matches. ${elsewhere} ${elsewhere === 1 ? 'game does' : 'games do'} on other services: clear your ticks to see ${elsewhere === 1 ? 'it' : 'them'}.`
      : searching ? 'No games match. Try fewer words, or a different name.' : 'No games in this genre. Try another one.';
  }
  shown = 0;
  $('grid').replaceChildren();
  showMore();
}

function openDetails(game) {
  const dialog = $('details');
  const close = el('button', 'close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => dialog.close());

  const heading = el('h2', '', game.title);
  heading.id = 'details-title';
  const facts = [game.system, game.released?.slice(0, 4), game.genres.join(', ')].filter(Boolean).join(', ');
  const included = el('ul', 'included', ...Object.keys(FULL_NAME).filter(id => game.subs[id])
    .map(id => el('li', '', FULL_NAME[id], platformIcons(game.subs[id]))));
  const stores = el('p', 'stores', ...Object.entries(game.links).map(([store, url]) => {
    const link = el('a', '', STORE[store]);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    return link;
  }));

  const text = el('div', '', heading, el('p', 'facts', facts));
  if (game.description) text.append(el('p', 'about', game.description));
  text.append(el('h3', '', 'Included with'), included, stores);
  dialog.replaceChildren(el('div', 'sheet', cover(game), text), close);
  dialog.showModal();
  dialog.scrollTop = 0;
}

function buildPicker() {
  $('brands').append(...BRANDS.map(([brand, subs]) => {
    const options = el('div', 'options', ...subs.map(([id, name]) => {
      const input = el('input');
      input.type = 'checkbox';
      input.value = id;
      input.checked = ticked.has(id);
      return el('label', 'option', input, el('span', '', name));
    }));
    const row = el('div', 'brand', el('span', 'brand-name', brand), options);
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', brand);
    return row;
  }));
}

buildPicker();
$('picker').addEventListener('submit', e => e.preventDefault());
$('picker').addEventListener('change', ({ target }) => {
  target.checked ? ticked.add(target.value) : ticked.delete(target.value);
  saveTicks();
  update();
});
$('clear').addEventListener('click', () => {
  ticked.clear();
  saveTicks();
  for (const input of $('picker').querySelectorAll('input')) input.checked = false;
  update();
});
let typing;
$('search').addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(() => {
    update();
    const top = document.querySelector('.bar').offsetTop - document.querySelector('.top').offsetHeight - 16;
    if ($('search').value.trim()) scrollTo({ top });
  }, 150);
});
$('genre').addEventListener('change', update);
$('sort').addEventListener('change', update);
$('details').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

try {
  const res = await fetch('data/games.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  games = data.games;
  const genres = [...new Set(games.flatMap(g => g.genres))].sort();
  $('genre').append(...genres.map(g => new Option(g, g)));
  const date = new Date(`${data.updated}T12:00:00`).toLocaleDateString('en-US', { dateStyle: 'long' });
  $('updated').textContent = `Checked daily. Lists last changed ${date}.`;
  update();
  new IntersectionObserver(([entry]) => entry.isIntersecting && showMore(), { rootMargin: '600px' }).observe($('more'));
} catch (err) {
  console.error(err);
  $('count').textContent = 'The game list did not load. Refresh the page to try again.';
}
