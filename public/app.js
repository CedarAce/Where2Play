import { searchGames, foundElsewhere } from './search.js';
import { shardOf } from './shard.js';
import { serviceOf, servicesOf } from './services.js';
import { track } from './track.js';

// Each service has one plan at a time. `start` is the plan the first tap picks: the one with every game.
const SERVICES = [
  { icon: 'ps', name: 'PlayStation', full: 'PlayStation Plus', store: 'ps', start: 'ps-premium', plans: [['ps-essential', 'Essential'], ['ps-extra', 'Extra'], ['ps-premium', 'Premium']] },
  { icon: 'xbox', name: 'Xbox', full: 'Xbox Game Pass', store: 'ms', start: 'gp-ultimate', plans: [['gp-essential', 'Essential'], ['gp-premium', 'Premium'], ['gp-ultimate', 'Ultimate'], ['gp-pc', 'PC']] },
  { icon: 'switch', name: 'Nintendo', full: 'Nintendo', store: 'nin', start: 'nso-exp', plans: [['nso', 'Switch Online'], ['nso-exp', 'Expansion Pack']] },
];
const FULL_NAME = {
  'ps-essential': 'PlayStation Plus Essential', 'ps-extra': 'PlayStation Plus Extra', 'ps-premium': 'PlayStation Plus Premium',
  'gp-essential': 'Xbox Game Pass Essential', 'gp-premium': 'Xbox Game Pass Premium', 'gp-ultimate': 'Xbox Game Pass Ultimate',
  'gp-pc': 'PC Game Pass', nso: 'Nintendo Switch Online', 'nso-exp': 'Switch Online + Expansion Pack',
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
const FEEDBACK = false; // turn on once the Upstash store is connected, or messages cannot be saved
const SUBSCRIPTIONS = 'where2play.subscriptions';
const FAVORITES = 'where2play.favorites';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const $ = id => document.getElementById(id);
const el = (tag, className, ...children) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
};

const load = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const save = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private browsing */ }
};

let games = [];
let results = [];
let shown = 0;
let sort = 'added';
let onlyFavorites = false;
let found = 'search'; // how the last search went: search, elsewhere or nothing
let similarFor = ''; // the search for which the visitor asked to see similar games
const genres = new Set();
let friends = false; // only games for two or more people
let size = 'all';
const SIZES = {
  all: ['All games', () => true],
  aaa: ['AAA', g => g.aaa],
  other: ['Everything else', g => !g.aaa],
};
const ticked = new Set([].concat(load(SUBSCRIPTIONS, [])).filter(id => id in FULL_NAME));
// Titles are kept too, so a favorite can still be named after it leaves every service.
const favorites = new Map(Object.entries(load(FAVORITES, {})));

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
  const all = Object.keys(game.subs);
  const mine = all.filter(id => ticked.has(id));
  const subs = mine.length ? mine : all;
  return [...new Set(subs.flatMap(id => game.subs[id]))];
}

const button = (className, label, ...children) => {
  const node = el('button', className, ...children);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  return node;
};

function paintStar(node, game) {
  const on = favorites.has(game.id);
  node.setAttribute('aria-pressed', on);
  node.title = on ? 'Remove from favorites' : 'Add to favorites';
  const text = node.querySelector('span');
  if (text) text.textContent = on ? 'Favorited' : 'Favorite';
}

function toggleFavorite(game) {
  if (!favorites.delete(game.id)) {
    favorites.set(game.id, game.title);
    track('action', 'favorite');
  }
  save(FAVORITES, Object.fromEntries(favorites));
  for (const node of document.querySelectorAll(`[data-star="${CSS.escape(game.id)}"]`)) paintStar(node, game);
  paintFavorites();
  if (onlyFavorites) update();
}

function starButton(game, className, ...children) {
  const node = button(className, children.length ? '' : `Favorite ${game.title}`, icon('star'), ...children);
  node.dataset.star = game.id;
  node.addEventListener('click', () => toggleFavorite(game));
  paintStar(node, game);
  return node;
}

/** The last day this game joined one of the visitor's services, or any service if none of theirs has it. */
const addedOn = game => {
  const subs = Object.keys(game.subs);
  const mine = subs.filter(id => ticked.has(id));
  return (mine.length ? mine : subs).reduce((last, id) => {
    const date = game.added?.[serviceOf(id)] ?? '';
    return date > last ? date : last;
  }, '');
};

/** The cheapest way in for each service, such as "PlayStation Plus Extra, PC Game Pass". */
const whereToPlay = game => SERVICES.flatMap(({ plans }) => {
  const ids = plans.map(([id]) => id).filter(id => game.subs[id]);
  return ids.filter((id, i) => i === 0 || id === 'gp-pc'); // PC Game Pass is sold on its own, so it is always named
}).map(id => FULL_NAME[id]).join(', ');

function card(game) {
  const icons = platformIcons(playableOn(game));
  if (game.system) icons.append(game.system);
  const open = button('game', '', cover(game), el('span', 'title', game.title), icons);
  if (sort === 'score' && game.score && !$('search').value.trim()) icons.append(el('span', 'score', String(game.score)));
  if (!isMine(game) && !onlyFavorites) open.append(el('span', 'where', whereToPlay(game)));
  open.addEventListener('click', () => openDetails(game));
  const item = el('li', '', open, starButton(game, 'star'));
  return item;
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
  for (const g of pool.toSorted(SORTS.new[1])) {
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
    ring.getAnimations().filter(a => !(a instanceof CSSAnimation)).forEach(a => a.cancel());
    if (!calm.matches) {
      ring.animate([{ rotate: 'y 32deg' }, { rotate: 'y 0deg' }],
        { duration: 1100, easing: 'cubic-bezier(.16, 1, .3, 1)', composite: 'add' });
      // Fade the parent: opacity on the ring itself would flatten its 3D.
      ring.parentElement.animate([{ opacity: 0 }, {}], 500);
    }
  }
}

const SORTS = {
  added: ['Newest added', (a, b) => addedOn(b).localeCompare(addedOn(a)) || SORTS.new[1](a, b)],
  new: ['Newest release', (a, b) => (b.released ?? '').localeCompare(a.released ?? '')],
  score: ['Top rated', (a, b) => (b.score ?? 0) - (a.score ?? 0) || SORTS.new[1](a, b)],
  az: ['A to Z', () => 0], // the data file is already in this order
};

function update() {
  const query = $('search').value;
  const searching = Boolean(query.trim());
  const filtered = games.filter(g => SIZES[size][1](g) && (!friends || g.players?.couch || g.players?.online) && (!genres.size || g.genres.some(name => genres.has(name))));
  const pool = filtered.filter(g => (onlyFavorites ? favorites.has(g.id) : isMine(g)));
  results = searching ? searchGames(pool, query) : pool.toSorted(SORTS[sort][1]);
  const similar = results.length;
  const elsewhere = searching && ticked.size && !onlyFavorites && similarFor !== query
    ? foundElsewhere(pool, filtered.filter(g => !isMine(g)), query) : [];
  if (elsewhere.length) results = elsewhere;

  $('sort').lastElementChild.textContent = searching ? 'Best match' : SORTS[sort][0];
  $('sort').title = 'Change the order';
  $('sort').disabled = searching;
  $('surprise').disabled = !results.length;
  $('clear').hidden = !(ticked.size || genres.size || friends || size !== 'all' || onlyFavorites || searching);
  const n = results.length;
  found = elsewhere.length ? 'elsewhere' : n ? 'search' : 'nothing';
  const noun = onlyFavorites ? 'favorite' : 'game';
  $('count').textContent = `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}${ticked.size && !onlyFavorites ? ' you can play' : ''}`;
  if (elsewhere.length) $('count').textContent = 'Not in your subscriptions';

  const gone = onlyFavorites ? [...favorites].filter(([id]) => !games.some(g => g.id === id)) : [];
  $('note').hidden = !gone.length && !elsewhere.length;
  if (gone.length) {
    const forget = button('', '', 'Remove');
    forget.addEventListener('click', () => {
      for (const [id] of gone) favorites.delete(id);
      save(FAVORITES, Object.fromEntries(favorites));
      update();
    });
    $('note').replaceChildren(`No longer in any subscription: ${gone.map(([, title]) => title).join(', ')}. `, forget);
  }

  if (elsewhere.length) {
    $('note').replaceChildren(n === 1 ? `${results[0].title} is on ${whereToPlay(results[0])}. ` : `Found ${n} on other services. `);
    if (similar) {
      const show = button('', '', `Show ${similar} similar ${similar === 1 ? 'game' : 'games'} you can play`);
      show.addEventListener('click', () => { similarFor = query; track('action', 'similar'); update(); });
      $('note').append(show);
    }
  }

  $('empty').hidden = n > 0;
  if (!n) $('empty').textContent = emptyText(query, searching);
  shown = 0;
  $('grid').replaceChildren();
  showMore();
}

function emptyText(query, searching) {
  if (onlyFavorites && !favorites.size) return 'Tap the star on any game to keep it here. Favorites are saved in this browser, no account needed.';
  if (onlyFavorites) return 'None of your favorites match these filters.';
  const elsewhere = searching && ticked.size ? searchGames(games, query).length : 0;
  if (elsewhere) return `Nothing in your subscriptions matches, but ${elsewhere} ${elsewhere === 1 ? 'game does' : 'games do'} on other services.`;
  return searching ? 'No games match. Try fewer words, or a different name.' : 'No games match these filters. Try removing one.';
}

/** Height of the search bar and buttons that stay on screen while the list scrolls. */
const stuck = () => $('dock').offsetHeight + $('tools').offsetHeight;

/** After a filter change, bring the start of the list back under the search bar. */
function toResults(always) {
  const top = document.querySelector('.bar').offsetTop - stuck();
  if (always || scrollY > top) scrollTo({ top });
}

// ---------- Game details ----------
const shotFiles = new Map();
function shotsOf(game) {
  const file = shardOf(game.id);
  if (!shotFiles.has(file)) {
    shotFiles.set(file, fetch(`data/shots/${file}.json`).then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }).catch(err => { shotFiles.delete(file); throw err; }));
  }
  return shotFiles.get(file).then(all => all[game.id] ?? []);
}

function gallery(game) {
  const slides = el('div', 'slides');
  slides.tabIndex = 0;
  slides.setAttribute('role', 'group');
  slides.setAttribute('aria-label', 'Screenshots');
  const back = button('round arrow back', 'Previous screenshot', icon('down'));
  const next = button('round arrow next', 'Next screenshot', icon('down'));
  const place = el('span', 'place', `1 of ${game.shots}`);
  const box = el('div', 'gallery', slides, back, next, place);

  const current = () => Math.round(slides.scrollLeft / (slides.clientWidth || 1));
  const paint = () => {
    const total = slides.children.length || game.shots;
    place.textContent = `${current() + 1} of ${total}`;
    back.disabled = current() === 0;
    next.disabled = current() >= total - 1;
    // Fetch the neighbours too, so the next picture is ready.
    for (const img of [...slides.children].slice(0, current() + 2)) img.src ||= img.dataset.src;
  };
  const go = step => slides.scrollTo({ left: (current() + step) * slides.clientWidth, behavior: calm.matches ? 'auto' : 'smooth' });
  back.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  slides.addEventListener('scroll', paint);
  back.disabled = true;

  shotsOf(game).then(urls => {
    slides.append(...urls.map((url, i) => {
      const img = new Image();
      img.alt = `${game.title} screenshot ${i + 1}`;
      img.dataset.src = `${url}?w=1280${url.includes('s-microsoft.com') ? '&q=85' : ''}`;
      img.onerror = () => { img.remove(); slides.children.length ? paint() : box.remove(); };
      return img;
    }));
    paint();
  }).catch(() => box.remove());
  return box;
}

const link = (className, text, url, event) => {
  const node = el('a', className, text);
  node.href = url;
  node.target = '_blank';
  node.rel = 'noopener';
  node.addEventListener('click', () => track(...event));
  return node;
};

function shareButton(game) {
  const node = button('chip', '', 'Share');
  node.addEventListener('click', async () => {
    track('action', 'share');
    const url = `${location.origin}${location.pathname}#${encodeURIComponent(game.id)}`;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: game.title, url });
      await navigator.clipboard.writeText(url);
      node.textContent = 'Link copied';
    } catch (err) {
      if (err.name !== 'AbortError') prompt('Copy this link', url);
    }
  });
  return node;
}

/** One service on a game's page: its logo, the plans that include the game, and its store. */
function includedRow(game, service) {
  const { full, store, plans } = SERVICES.find(s => s.icon === service);
  const included = plans.filter(([id]) => game.subs[id]);
  const devices = new Set(included.flatMap(([id]) => game.subs[id]));
  const where = service !== 'xbox' ? '' : devices.size > 1 ? 'Console and PC' : devices.has('pc') ? 'PC only' : 'Console only';
  const list = el('p', 'plans-in', ...included.map(([id, name]) => {
    // Say so when one plan covers fewer devices than the others. "PC" already does.
    const fewer = id !== 'gp-pc' && game.subs[id].length < devices.size;
    const plan = el('span', ticked.has(id) ? 'mine' : '', name + (fewer ? ` (${game.subs[id][0] === 'pc' ? 'PC' : 'console'} only)` : ''));
    if (ticked.has(id)) plan.title = 'Your plan';
    return plan;
  }));
  const row = el('li', '', icon(service, ''), el('div', '', el('b', '', full), ...(where ? [' ', el('small', '', where)] : []), list));
  if (game.links[store]) {
    const open = link('chip store', 'Store', game.links[store], ['store', store]);
    open.setAttribute('aria-label', STORE[store]);
    row.append(open);
  }
  return row;
}

function showDetails(game) {
  track('game', game.id);
  const dialog = $('details');
  const close = button('round close', 'Close', '×');
  close.addEventListener('click', () => dialog.close());

  const heading = el('h2', '', game.title);
  heading.id = 'details-title';
  const facts = [game.system, releasedText(game.released), game.genres.join(', ')].filter(Boolean).join(', ');
  const stats = statsOf(game);
  const trailer = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${game.title} ${game.system ? `${game.system} gameplay` : 'game trailer'}`)}`;
  const sheet = el('div', 'sheet', cover(game), heading, el('p', 'facts', facts),
    ...(stats.length ? [el('ul', 'stats', ...stats.map(([value, label]) => el('li', '', el('b', '', value), ' ', el('span', '', label))))] : []),
    el('div', 'actions', starButton(game, 'chip fav', el('span')), link('chip', game.system ? 'Watch gameplay' : 'Watch trailer', trailer, ['action', 'trailer']), shareButton(game)));
  if (game.description) sheet.append(el('p', 'about', game.description));
  sheet.append(
    el('h3', '', 'Included with'),
    el('ul', 'included', ...servicesOf(game).map(service => includedRow(game, service))));
  if (FEEDBACK) {
    const report = button('report', '', 'Report a mistake');
    report.addEventListener('click', () => openFeedback(game));
    sheet.append(report);
  }
  dialog.replaceChildren(close, ...(game.shots ? [gallery(game)] : []), sheet);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

// The open game is kept in the address, so it can be shared and Back closes it.
function openDetails(game) {
  history.pushState({ game: true }, '', `#${encodeURIComponent(game.id)}`);
  showDetails(game);
}
function followAddress() {
  let id = '';
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { /* not one of our links */ }
  const game = id && games.find(g => g.id === id);
  if (game) showDetails(game);
  else if ($('details').open) $('details').close();
}

// ---------- Feedback ----------
let feedbackAbout = null;
function openFeedback(game) {
  feedbackAbout = game;
  $('feedback-title').textContent = game ? 'Report a mistake' : 'Send feedback';
  $('feedback-about').textContent = game ? `What is wrong with ${game.title}?` : 'A wrong game, a missing one, or an idea.';
  $('feedback-status').textContent = '';
  $('feedback').showModal();
  $('feedback-text').focus();
}
$('feedback-open').parentElement.hidden = !FEEDBACK;
$('feedback-open').addEventListener('click', () => openFeedback(null));
$('feedback-close').addEventListener('click', () => $('feedback').close());
$('feedback').addEventListener('submit', async e => {
  e.preventDefault();
  const send = e.target.querySelector('[type=submit]');
  send.disabled = true;
  $('feedback-status').textContent = 'Sending';
  try {
    const res = await fetch('/api/feedback', { method: 'POST', body: JSON.stringify({ text: $('feedback-text').value, about: feedbackAbout?.title }) });
    if (res.status === 429) throw new Error('That is a lot of messages. Try again in an hour.');
    if (!res.ok) throw new Error('It did not send. Try again later.');
    $('feedback-text').value = '';
    $('feedback-status').textContent = 'Sent. Thank you!';
  } catch (err) {
    $('feedback-status').textContent = err instanceof TypeError ? 'It did not send. Check your connection.' : err.message;
  }
  send.disabled = false;
});

// ---------- Controls ----------
let openService = null;

/** Picks a plan for a service, or with no id, takes the service off. */
function choose(service, id) {
  for (const [other] of service.plans) ticked.delete(other);
  if (id) {
    ticked.add(id);
    track('plan', id);
  }
  save(SUBSCRIPTIONS, [...ticked]);
  paintServices();
  update();
  updateWall();
}

function paintServices() {
  SERVICES.forEach((service, i) => {
    const node = $('services').children[i];
    const plan = service.plans.find(([id]) => ticked.has(id));
    node.classList.toggle('on', Boolean(plan));
    node.setAttribute('aria-expanded', openService === service);
    node.querySelector('small').textContent = plan?.[1] ?? '';
  });
  for (const chip of $('tiers').querySelectorAll('.chip')) chip.setAttribute('aria-pressed', ticked.has(chip.dataset.id));
  slidePill();
}

/** Moves the colored highlight behind the chosen plan. */
function slidePill() {
  const pill = $('tiers').querySelector('.pill');
  const chip = $('tiers').querySelector('.chip[aria-pressed=true]');
  if (!pill || !chip) return;
  pill.style.width = `${chip.offsetWidth}px`;
  pill.style.translate = `${chip.offsetLeft}px`;
}

function showPlans(service) {
  openService = service;
  if (service) {
    const plans = el('div', `plans ${service.icon}`, el('span', 'pill'), ...service.plans.map(([id, name]) => {
      const total = games.filter(g => g.subs[id]).length;
      const chip = button('chip', id === 'gp-pc' ? `${FULL_NAME[id]} ${total}` : '', name, el('small', '', total ? `${total}` : ''));
      chip.dataset.id = id;
      chip.addEventListener('click', () => { if (!ticked.has(id)) choose(service, id); });
      return chip;
    }));
    $('tiers').firstElementChild.replaceChildren(plans);
  }
  $('tiers').classList.toggle('open', Boolean(service));
}

/** First tap turns a service on and shows its plans. Tapping it again turns it off. */
function tapService(service) {
  const on = service.plans.some(([id]) => ticked.has(id));
  if (on && openService === service) {
    showPlans(null);
    choose(service);
  } else {
    showPlans(service);
    if (on) paintServices();
    else choose(service, service.start);
  }
}

function buildServices() {
  // Earlier versions allowed two Xbox plans at once. Keep the first.
  for (const { plans } of SERVICES) plans.filter(([id]) => ticked.has(id)).slice(1).forEach(([id]) => ticked.delete(id));
  $('tiers').before(...SERVICES.map(service => {
    const node = button(`service ${service.icon}`, '', icon(service.icon), service.name, el('small', ''));
    node.setAttribute('aria-controls', 'tiers');
    node.addEventListener('click', () => tapService(service));
    return node;
  }));
  addEventListener('resize', slidePill);
  paintServices();
}

function paintFilters() {
  const active = [];
  if (size !== 'all') active.push(size === 'aaa' ? 'AAA' : 'Not AAA');
  if (friends) active.push('Friends');
  if (genres.size) active.push(genres.size > 1 ? `${genres.size} genres` : [...genres][0]);
  $('filter-toggle').firstElementChild.textContent = (active.length > 2 ? `${active.length} filters` : active.join(', ')) || 'Filters';
  $('filter-toggle').classList.toggle('active', active.length > 0);
  for (const chip of $('filters').querySelectorAll('.chip')) {
    chip.setAttribute('aria-pressed', chip.dataset.size ? chip.dataset.size === size : chip.id === 'friends' ? friends : genres.has(chip.textContent));
  }
}

/** Such as "September 2023". Stores use January 1 when they only know the year. */
function releasedText(date) {
  if (!date || date.endsWith('-01-01')) return date?.slice(0, 4);
  return new Date(date).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The row of facts on a game's page, as [value, label] pairs. */
function statsOf({ score, metacritic, hours, players: { solo, couch, online } = {} }) {
  // Above these, stores mean linked consoles or a whole server, so the number says little.
  const upTo = (most, limit) => (Number(most) > 1 && most <= limit ? `${most} max` : 'Yes');
  return [
    score && [score, metacritic ? 'Metacritic' : 'OpenCritic'],
    hours && [`${hours} hr`, 'To finish'],
    couch && [upTo(couch, 8), 'Same room'],
    online && [upTo(online, 100), 'Online'],
    solo && !couch && !online && ['1', 'Player'],
  ].filter(Boolean);
}

function buildFilters() {
  $('sizes').append(...Object.entries(SIZES).map(([key, [name]]) => {
    const chip = button('chip', '', name);
    chip.dataset.size = key;
    chip.addEventListener('click', () => {
      size = key;
      if (key === 'aaa') track('action', 'aaa');
      paintFilters();
      update();
      toResults();
    });
    return chip;
  }));
  const together = button('chip', '', 'With friends');
  together.id = 'friends';
  together.title = 'Games for two or more people, in the same room or online';
  together.addEventListener('click', () => {
    friends = !friends;
    if (friends) track('action', 'friends');
    paintFilters();
    update();
    toResults();
  });
  $('filters').firstElementChild.append(together);
  const names = [...new Set(games.flatMap(g => g.genres))].sort();
  $('filters').firstElementChild.append(...names.map(name => {
    const chip = button('chip', '', name);
    chip.addEventListener('click', () => {
      if (!genres.delete(name)) {
        genres.add(name);
        track('genre', name);
      }
      paintFilters();
      update();
      toResults();
    });
    return chip;
  }));
  paintFilters();
}

function paintFavorites() {
  $('favorites').setAttribute('aria-pressed', onlyFavorites);
  const n = games.filter(g => favorites.has(g.id)).length;
  $('favorite-count').textContent = n || '';
  $('favorite-count').hidden = !n;
  $('favorites').setAttribute('aria-label', n ? `Favorites, ${n}` : 'Favorites');
}

buildServices();
paintFavorites();

$('filter-toggle').addEventListener('click', () => {
  // The panel sits at the top of the list. Bring it into view if the list is scrolled.
  const top = $('filters').offsetTop - stuck();
  const away = scrollY > top + 40;
  const open = away || !$('filters').classList.contains('open');
  $('filters').classList.toggle('open', open);
  $('filter-toggle').setAttribute('aria-expanded', open);
  if (away) scrollTo({ top, behavior: calm.matches ? 'auto' : 'smooth' });
});
$('sort').addEventListener('click', () => {
  const choices = Object.keys(SORTS);
  sort = choices[(choices.indexOf(sort) + 1) % choices.length];
  update();
  toResults();
});
$('favorites').addEventListener('click', () => {
  onlyFavorites = !onlyFavorites;
  if (onlyFavorites) track('action', 'favorites');
  paintFavorites();
  update();
  toResults();
});
$('surprise').addEventListener('click', () => {
  track('action', 'surprise');
  openDetails(results[Math.floor(Math.random() * results.length)]);
});
$('clear').addEventListener('click', () => {
  ticked.clear();
  genres.clear();
  friends = false;
  size = 'all';
  onlyFavorites = false;
  $('search').value = '';
  save(SUBSCRIPTIONS, []);
  showPlans(null);
  paintServices();
  paintFilters();
  paintFavorites();
  update();
  updateWall();
});
let typing, settled;
$('search').addEventListener('input', () => {
  clearTimeout(typing);
  clearTimeout(settled);
  settled = setTimeout(() => { // count finished searches, not every letter
    const text = $('search').value.toLowerCase().replace(/[^\p{L}\p{N} .:&'-]/gu, '').trim().slice(0, 40);
    if (text.length > 1) track(found, text);
  }, 1500);
  typing = setTimeout(() => {
    similarFor = '';
    update();
    toResults(Boolean($('search').value.trim()));
  }, 150);
});
$('details').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$('details').addEventListener('close', () => {
  if (!location.hash) return;
  if (history.state?.game) history.back(); // opened from the list
  else history.replaceState(null, '', location.pathname); // opened from a shared link
});
addEventListener('popstate', followAddress);
// Once the wall is out of sight, stop moving it and give the search bar a solid background.
new IntersectionObserver(([entry]) => document.querySelector('main').classList.toggle('scrolled', !entry.isIntersecting))
  .observe(document.querySelector('.screen'));

try {
  const res = await fetch('data/games.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  games = data.games;
  const date = new Date(`${data.updated}T12:00:00`).toLocaleDateString('en-US', { dateStyle: 'long' });
  $('updated').textContent = `Lists last changed ${date}.`;
  fetch('data/checked.json').then(r => r.json()).then(({ checked }) => {
    const time = new Date(checked).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short', hourCycle: 'h23', timeZone: 'GMT' });
    $('updated').textContent = `Last checked ${time} GMT. Lists last changed ${date}.`;
  }).catch(() => { /* the date above is enough */ });
  buildFilters();
  paintFavorites();
  update();
  updateWall();
  followAddress();
  new IntersectionObserver(([entry]) => entry.isIntersecting && showMore(), { rootMargin: '600px' }).observe($('more'));
} catch (err) {
  console.error(err);
  $('count').textContent = 'The game list did not load. Refresh the page to try again.';
}
