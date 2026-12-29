import test from 'node:test';
import assert from 'node:assert/strict';
import { searchGames, foundElsewhere } from '../public/search.js';

const g = (title, description = '', genres = []) => ({ title, description, genres });
const games = [
  g('Assassin’s Creed Odyssey', 'Write your own legend.', ['Action', 'Adventure']),
  g('Hitman World of Assassination', 'Agent 47 returns.', ['Action']),
  g('DOOM Eternal: The Ancient Gods', 'Demons.', ['Shooter']),
  g('Marvel’s Spider-Man', '', ['Action']),
  g('Grand Theft Auto V', '', ['Action']),
  g('Pokémon Puzzle League', '', ['Puzzle']),
  g('Red Dead Redemption', '', ['Action']),
  g('Skate 3', 'Skateboarding with friends.', ['Sports']),
];
const top = q => searchGames(games, q)[0]?.title;

test('finds names with typos, partial words and missing punctuation', () => {
  assert.equal(top('asassins cred'), 'Assassin’s Creed Odyssey');
  assert.equal(top('assasin'), 'Assassin’s Creed Odyssey');
  assert.equal(top('spiderman'), 'Marvel’s Spider-Man');
  assert.equal(top('pokemon'), 'Pokémon Puzzle League');
  assert.equal(top('redem'), 'Red Dead Redemption');
});

test('understands descriptions of well-known series', () => {
  assert.equal(top('hitman in ancient times'), 'Assassin’s Creed Odyssey');
  assert.equal(top('gta'), 'Grand Theft Auto V');
});

test('a plain name still puts that game first', () => {
  assert.equal(top('hitman'), 'Hitman World of Assassination');
  assert.equal(top('skateboarding'), 'Skate 3');
});

test('blank, filler-only and symbol-only queries are safe', () => {
  assert.equal(searchGames(games, '  ').length, games.length);
  assert.doesNotThrow(() => searchGames(games, 'the a in'));
  assert.doesNotThrow(() => searchGames(games, '.*+?[('));
  assert.equal(searchGames(games, 'zzqqxx').length, 0);
});

const gow = g('God of War Ragnarök', '', ['Action']);
const farm = g('Farming Simulator 25', '', ['Simulation']);
const names = (mine, others, q) => foundElsewhere(mine, others, q).map(x => x.title);

test('says when the named game is only on another service', () => {
  const mine = [g('DOOM Eternal: The Ancient Gods', 'Join the war against Hell.', ['Shooter']), g('Gears of War'), g('Football Manager 27')];
  assert.deepEqual(names(mine, [gow, farm], 'god of war'), ['God of War Ragnarök']);
  assert.deepEqual(names(mine, [gow, g('Marvel’s Spider-Man')], 'spiderman'), ['Marvel’s Spider-Man']);
  assert.deepEqual(names(mine, [gow], 'spider-man'), []);
});

test('stays quiet when the visitor already has a real match', () => {
  assert.deepEqual(names([g('God of War')], [gow], 'god of war'), []);
  assert.deepEqual(names([g('Forza Horizon 6', '', ['Racing'])], [g('Hot Racing')], 'racing'), []);
  assert.deepEqual(names([], [gow], '  '), []);
});
