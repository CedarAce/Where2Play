// Refreshes public/data/games.json. A source that fails keeps its last good list.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { shardOf, SHARDS } from '../public/shard.js';
import { addStorePages, genesis, nintendo, playstation, xbox } from './sources.mjs';
import { criticScores, setScores } from './scores.mjs';
import { guard, keepReleased, markAdded, mergeGames } from './merge.mjs';

const STORE = new URL('../data/last-good.json', import.meta.url);
const LEFT = new URL('../data/left.json', import.meta.url);
const OUT = new URL('../public/data/games.json', import.meta.url);
const CHECKED = new URL('../public/data/checked.json', import.meta.url);
const SHOTS = new URL('../public/data/shots/', import.meta.url);
const read = async url => {
  try { return JSON.parse(await readFile(url, 'utf8')); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
};

// Store each game once and let the lists refer to it by id.
const pack = sources => {
  const games = {}, lists = {};
  for (const [name, entries] of Object.entries(sources)) {
    lists[name] = {};
    for (const { platforms, ...game } of [...entries].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      games[game.id] = game;
      lists[name][game.id] = [...platforms].sort();
    }
  }
  return { lists, games };
};
const unpack = stored => Object.fromEntries(Object.entries(stored?.lists ?? {}).map(([name, list]) =>
  [name, Object.entries(list).map(([id, platforms]) => ({ ...stored.games[id], platforms }))]));

const lastGood = unpack(await read(STORE));
const sources = {};
const problems = [];

const jobs = [
  [['ps-essential'], async () => ({ 'ps-essential': await playstation('plus-monthly-games-list') })],
  [['ps-extra'], async () => ({ 'ps-extra': await playstation('plus-games-list') })],
  [['ubisoft'], async () => ({ ubisoft: await playstation('ubisoft-classics-list') })],
  [['ps-premium'], async () => ({ 'ps-premium': await playstation('plus-classics-list') })],
  [['gp-essential', 'gp-premium', 'gp-ultimate', 'gp-pc', 'ea'], xbox],
  [['nso', 'nso-exp'], nintendo],
  [['genesis'], async () => ({ genesis: await genesis() })],
];

const results = await Promise.allSettled(jobs.map(([, run]) => run()));
jobs.forEach(([names], i) => {
  for (const name of names) { // fixed order keeps the output stable
    try {
      if (results[i].status === 'rejected') throw results[i].reason;
      const fresh = results[i].value[name];
      guard(name, lastGood[name], fresh);
      sources[name] = fresh;
    } catch (err) {
      problems.push(`${name}: ${err.message}`);
      sources[name] = lastGood[name] ?? [];
    }
    console.log(name.padEnd(14), sources[name].length);
  }
});

const known = new Map(Object.values(lastGood).flat().map(g => [g.id, g]));
await addStorePages(['ps-essential', 'ps-extra', 'ubisoft', 'ps-premium'].flatMap(name => sources[name]), known);

const { genesis: sega, ...rest } = sources;
const games = mergeGames({ ...rest, 'nso-exp': [...rest['nso-exp'], ...sega] });

const previous = await read(OUT);
const today = new Date().toISOString().slice(0, 10);
keepReleased(games, previous?.games);
const scores = await criticScores(games).catch(err => { console.warn(`Critic scores kept from last time. ${err.message}`); return new Map(); });
setScores(games, previous?.games, scores);
console.log('Critic scores ', games.filter(g => g.score).length);
const left = markAdded(games, previous?.games, today, await read(LEFT) ?? {});

// Screenshots go in small separate files that the page loads when a game is opened.
const shards = Array.from({ length: SHARDS }, () => ({}));
for (const g of games) {
  if (g.shots?.length) shards[shardOf(g.id)][g.id] = g.shots;
  g.shots = g.shots?.length || undefined;
}
await mkdir(SHOTS, { recursive: true });
await Promise.all(shards.map((shard, i) => writeFile(new URL(`${i}.json`, SHOTS), JSON.stringify(shard))));

if (JSON.stringify(previous?.games) !== JSON.stringify(games)) {
  await writeFile(OUT, JSON.stringify({ updated: today, games }));
  await writeFile(LEFT, JSON.stringify(left, null, 1));
  await writeFile(STORE, JSON.stringify(pack(sources), null, 1));
  console.log(`Saved ${games.length} games`);
} else {
  console.log(`No changes (${games.length} games)`);
}

// Shown at the bottom of the site. Saving it every time also keeps GitHub from pausing the schedule.
if (!problems.length) await writeFile(CHECKED, JSON.stringify({ checked: new Date().toISOString() }));

if (problems.length) {
  console.error(`\nKept the last good list for:\n${problems.join('\n')}`);
  process.exitCode = 1;
}
