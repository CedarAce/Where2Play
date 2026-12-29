import { searchGames } from './search.js';

const BRANDS = [
  ['PlayStation Plus', 'ps', [['ps-essential', 'Essential'], ['ps-extra', 'Extra'], ['ps-premium', 'Premium']]],
  ['Xbox Game Pass', 'xbox', [['gp-essential', 'Essential'], ['gp-premium', 'Premium'], ['gp-ultimate', 'Ultimate'], ['gp-pc', 'PC Game Pass']]],
  ['Nintendo Switch Online', 'switch', [['nso', 'Standard'], ['nso-exp', 'Expansion Pack']]],
  ['EA Play', 'ea', [['ea', 'EA Play']]],
  ['Ubisoft+', 'ubisoft', [['ubisoft', 'Classics']]],
];
const FULL_NAME = {
  ...Object.fromEntries(BRANDS.flatMap(([brand, , subs]) => subs.map(([id, name]) => [id, `${brand} ${name}`]))),
  'gp-pc': 'PC Game Pass', nso: 'Nintendo Switch Online', 'nso-exp': 'Switch Online + Expansion Pack', ea: 'EA Play',
};
// Well-known games go on the wall first. Any that leave a service are replaced by the newest games.
const FAMOUS = [
  'God of War Ragnarök', 'Forza Horizon 6', 'Cyberpunk 2077', 'Hollow Knight: Silksong', 'Ghost of Tsushima',
  'Halo Infinite', 'The Last of Us Part I', 'Minecraft', "Marvel's Spider-Man: Miles", 'Diablo IV',
  'Horizon Forbidden West', 'Battlefield 6', 'Far Cry 6', "Assassin's Creed", 'It Takes Two', 'Super Metroid',
  'The Legend of Zelda', 'Super Mario',
];
const WALL = 13;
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

function icon(name, label) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', `#i-${name}`);
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = label;
    svg.append(title);
  } else svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function platformIcons(platforms) {
  return el('span', 'platforms', ...Object.keys(PLATFORM).filter(p => platforms.includes(p)).map(p => icon(p, PLATFORM[p])));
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
  box.style.setProperty('--art', `url("${encodeURI(decodeURI(game.image))}")`);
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

const isMine = game => !ticked.size || Object.keys(game.subs).some(id => ticked.has(id));

/** Fills the curved wall with covers from the ticked subscriptions, best known in the middle. */
function updateWall() {
  const pool = games.filter(g => g.image && isMine(g));
  const picks = new Set(FAMOUS.map(name => pool.find(g => g.title.replaceAll('’', "'").startsWith(name))).filter(Boolean));
  for (const g of pool.toSorted(SORTS.new)) {
    if (picks.size >= WALL) break;
    picks.add(g);
  }
  const chosen = [...picks].slice(0, WALL);
  for (const ring of document.querySelectorAll('.ring')) {
    ring.replaceChildren(...chosen.map((game, n) => {
      const img = new Image();
      img.alt = '';
      img.src = game.image;
      img.onerror = () => img.remove();
      img.style.setProperty('--i', n % 2 ? (n + 1) / 2 : -n / 2);
      if (ring.id) img.addEventListener('click', () => openDetails(game));
      return img;
    }));
    ring.getAnimations().forEach(a => a.cancel());
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      ring.animate([{ rotate: 'y 32deg' }, { rotate: 'y 0deg' }],
        { duration: 1100, easing: 'cubic-bezier(.16, 1, .3, 1)' });
      // Fade the parent: opacity on the ring itself would flatten its 3D.
      ring.parentElement.animate([{ opacity: 0 }, {}], 500);
    }
  }
}

const SORTS = {
  az: () => 0, // the data file is already in this order
  new: (a, b) => (b.released ?? '').localeCompare(a.released ?? ''),
};

function update() {
  const query = $('search').value;
  const genre = $('genre').value;
  const mine = games.filter(g =>
    isMine(g) && (!genre || g.genres.includes(genre)));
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
  $('brands').append(...BRANDS.map(([brand, logo, subs]) => {
    const options = el('div', 'options', ...subs.map(([id, name]) => {
      const input = el('input');
      input.type = 'checkbox';
      input.value = id;
      input.checked = ticked.has(id);
      return el('label', 'option', input, el('span', '', name));
    }));
    const row = el('div', `brand ${logo}`, el('span', 'brand-name', icon(logo), brand), options);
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
  updateWall();
});
$('clear').addEventListener('click', () => {
  ticked.clear();
  saveTicks();
  for (const input of $('picker').querySelectorAll('input')) input.checked = false;
  update();
  updateWall();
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
  updateWall();
  new IntersectionObserver(([entry]) => entry.isIntersecting && showMore(), { rootMargin: '600px' }).observe($('more'));
} catch (err) {
  console.error(err);
  $('count').textContent = 'The game list did not load. Refresh the page to try again.';
}
