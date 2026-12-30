import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTitle, gameKey, titleKey, mapGenres, guard, keepReleased, markAdded, mergeGames } from '../scripts/merge.mjs';
import { isAAA, looksAAA } from '../scripts/aaa.mjs';
import { parseStorePage, xboxPlayers } from '../scripts/sources.mjs';

test('cleanTitle removes platform and storefront noise', () => {
  assert.equal(cleanTitle('A Little to the Left PS4 & PS5'), 'A Little to the Left');
  assert.equal(cleanTitle('Arcade Paradise PS4™ & PS5™'), 'Arcade Paradise');
  assert.equal(cleanTitle('Dead Cells (PS4® & PS5®)'), 'Dead Cells');
  assert.equal(cleanTitle('GRIS | PS4 & PS5'), 'GRIS');
  assert.equal(cleanTitle('Green Hell PS4 + PS5 Free Upgrade'), 'Green Hell');
  assert.equal(cleanTitle('Hogwarts Legacy PS5 Version'), 'Hogwarts Legacy');
  assert.equal(cleanTitle('Cities: Skylines - Windows 10 Edition'), 'Cities: Skylines');
  assert.equal(cleanTitle('Battlefield™ 6 - PC'), 'Battlefield 6');
  assert.equal(cleanTitle('Worms [PS1 Emulation]'), 'Worms');
  assert.equal(cleanTitle('Minecraft Legends for Windows + Launcher'), 'Minecraft Legends');
  assert.equal(cleanTitle('RESIDENT EVIL 3 for Xbox'), 'RESIDENT EVIL 3');
  assert.equal(cleanTitle('Farming Simulator 25 (PC)'), 'Farming Simulator 25');
});

test('titleKey joins editions but keeps remasters and sequels apart', () => {
  assert.equal(titleKey('Assassin’s Creed® IV Black Flag™'), titleKey("Assassin's Creed IV Black Flag - Gold Edition"));
  assert.equal(titleKey('DOOM Eternal Standard Edition'), titleKey('DOOM Eternal'));
  assert.notEqual(titleKey('Horizon Zero Dawn Remastered'), titleKey('Horizon Zero Dawn: Complete Edition'));
  assert.notEqual(titleKey('Dead Space 2'), titleKey('Dead Space'));
  assert.notEqual(titleKey('DOOM (1993)'), titleKey('DOOM'));
});

test('mapGenres gives one shared vocabulary', () => {
  assert.deepEqual(mapGenres(['Action & adventure']), ['Action', 'Adventure']);
  assert.deepEqual(mapGenres(['ROLE_PLAYING_GAMES', 'ACTION', 'ACTION']), ['Role-playing', 'Action']);
  assert.deepEqual(mapGenres(['Nonsense']), []);
});

test('guard rejects empty and sharply smaller lists', () => {
  const list = n => Array.from({ length: n }, (_, i) => ({ id: String(i) }));
  assert.throws(() => guard('x', list(100), []), /empty/);
  assert.throws(() => guard('x', list(100), list(59)), /shrank/);
  assert.doesNotThrow(() => guard('x', list(100), list(61)));
  assert.doesNotThrow(() => guard('x', list(5), list(2)));
  assert.doesNotThrow(() => guard('x', undefined, list(3)));
});

const e = (id, title, platforms, extra = {}) => ({ id, title, platforms, genres: [], ...extra });

test('higher PlayStation tiers include lower ones', () => {
  const games = mergeGames({
    'ps-essential': [e('ps:1', 'One', ['ps'])],
    'ps-extra': [e('ps:2', 'Two', ['ps'])],
    ubisoft: [e('ps:3', 'Three', ['ps'])],
    'ps-premium': [e('ps:4', 'Four', ['ps'])],
  });
  const subs = Object.fromEntries(games.map(g => [g.title, Object.keys(g.subs).sort()]));
  assert.deepEqual(subs.One, ['ps-essential', 'ps-extra', 'ps-premium']);
  assert.deepEqual(subs.Two, ['ps-extra', 'ps-premium']);
  assert.deepEqual(subs.Three, ['ps-extra', 'ps-premium']);
  assert.deepEqual(subs.Four, ['ps-premium']);
});

test('EA Play is not a choice of its own', () => {
  const games = mergeGames({
    'gp-pc': [e('ms:1', 'One', ['pc'])],
    ea: [e('ms:1', 'One', ['pc']), e('ms:2', 'Two', ['xbox'])],
  });
  assert.deepEqual(games.map(g => [g.title, Object.keys(g.subs)]), [['One', ['gp-pc']]]);
});

test('one game on two services is one card, with platforms kept per service', () => {
  const games = mergeGames({
    'ps-extra': [e('ps:1', 'Abiotic Factor', ['ps'])],
    'gp-pc': [e('ms:1', 'Abiotic Factor™', ['pc'], { description: 'Survive.' })],
  });
  assert.equal(games.length, 1);
  assert.deepEqual(games[0].subs['ps-extra'], ['ps']);
  assert.deepEqual(games[0].subs['gp-pc'], ['pc']);
  assert.equal(games[0].description, 'Survive.');
});

test('Nintendo originals never merge with modern namesakes or each other', () => {
  const games = mergeGames({
    'ps-extra': [e('ps:1', 'Tetris', ['ps'])],
    nso: [e('n:1', 'Tetris', ['switch'], { system: 'NES' }), e('n:2', 'Tetris', ['switch'], { system: 'Game Boy' })],
  });
  assert.equal(games.length, 3);
});

test('Expansion Pack includes the standard Nintendo games', () => {
  const [g] = mergeGames({ nso: [e('n:1', 'Tetris', ['switch'], { system: 'NES' })] });
  assert.deepEqual(Object.keys(g.subs).sort(), ['nso', 'nso-exp']);
});

test('source order does not change the result', () => {
  const a = e('ms:1', 'Halo', ['pc'], { image: 'a' }), b = e('ms:2', 'Halo', ['xbox'], { image: 'b' });
  assert.deepEqual(mergeGames({ 'gp-ultimate': [a, b] }), mergeGames({ 'gp-ultimate': [b, a] }));
});

test('mergeGames gives ids and prefers the first real screenshots and Xbox text', () => {
  const [game] = mergeGames({
    'ps-extra': [{ id: 'ps:1', title: 'Halo: Test', genres: [], platforms: ['ps'], shots: [], about: 'Long text' }],
    'gp-pc': [{ id: 'ms:1', title: 'Halo Test', genres: [], platforms: ['pc'], shots: ['a'], description: 'Short' }],
  });
  assert.equal(game.id, 'halo-test');
  assert.deepEqual(game.shots, ['a']);
  assert.equal(game.description, 'Short');
  assert.equal('about' in game, false);
});

test('markAdded dates games that are new on a service, and nothing on the first run', () => {
  const ps = { 'ps-extra': ['ps'] }, xbox = { 'gp-ultimate': ['xbox'] };
  const first = [{ id: 'a', subs: ps }];
  markAdded(first, undefined, '2026-01-01');
  assert.equal(first[0].added, undefined);
  const next = [{ id: 'a', subs: ps }, { id: 'b', subs: ps }, { id: 'c', subs: { ...ps, ...xbox } }];
  markAdded(next, [{ id: 'a', subs: ps }, { id: 'c', subs: ps, added: { ps: '2025-12-01' } }], '2026-01-02');
  assert.deepEqual(next.map(g => g.added), [undefined, { ps: '2026-01-02' }, { ps: '2025-12-01', xbox: '2026-01-02' }]);
});

test('markAdded keeps the date through a short glitch or a rename, but not a real return', () => {
  const subs = { 'gp-pc': ['pc'] }, added = { xbox: '2025-05-01' };
  const left = markAdded([{ id: 'z', subs }], [{ id: 'z', subs }, { id: 'a', subs, added }], '2026-01-01');
  assert.deepEqual(left, { a: { xbox: { added: '2025-05-01', on: '2026-01-01' } } });
  const back = [{ id: 'z', subs }, { id: 'a', subs }];
  assert.deepEqual(markAdded(back, [{ id: 'z', subs }], '2026-01-03', left), {});
  assert.deepEqual(back[1].added, added);
  assert.deepEqual(markAdded([{ id: 'z', subs }], [{ id: 'z', subs }], '2026-02-01', left), {});
  const renamed = [{ id: 'new-name', subs, links: { ms: 'https://x/new-name/9ABC' } }];
  markAdded(renamed, [{ id: 'old-name', subs, added, links: { ms: 'https://x/old-name/9ABC' } }], '2026-01-01');
  assert.deepEqual(renamed[0].added, added);
});

test('gameKey joins listings of the same game but keeps real versions apart', () => {
  const same = [['Mass Effect 2', 'Mass Effect 2 (2010 Edition)'], ['Dragon Age 2', 'Dragon Age II'], ['Far Cry 6', 'FARCRY 6'],
    ['Watch Dogs 2', 'Watch Dogs2'], ['It Takes Two', 'It Takes Two - Digital Version'], ['FAR CRY 3', 'FARCRY 3 Classic Edition'],
    ['Minecraft', 'Minecraft: Java & Bedrock Edition'], ['Persona 5 Royal', 'Persona5 Royal Ultimate Edition']];
  for (const [a, b] of same) assert.equal(gameKey(a), gameKey(b), `${a} / ${b}`);
  const apart = [['DOOM', 'DOOM (1993)'], ['Crysis', 'Crysis Remastered'], ['Dead Space', 'Dead Space - 2008'], ['Mega Man X', 'Mega Man 10'],
    ['DEATH STRANDING', 'DEATH STRANDING DIRECTOR’S CUT'], ['Football Manager 27', 'Football Manager 27 Console'], ['Mass Effect 2', 'Mass Effect 3']];
  for (const [a, b] of apart) assert.notEqual(gameKey(a), gameKey(b), `${a} / ${b}`);
});

test('keepReleased keeps the earliest date', () => {
  const games = [{ id: 'a', released: '2026-07-21' }, { id: 'b', released: '2001-01-01' }, { id: 'c' }, { id: 'd' }];
  keepReleased(games, [{ id: 'a', released: '2021-10-07' }, { id: 'b', released: '2002-01-01' }, { id: 'c', released: '1999-01-01' }]);
  assert.deepEqual(games.map(g => g.released), ['2021-10-07', '2001-01-01', '1999-01-01', undefined]);
});

test('parseStorePage reads screenshots and text', () => {
  const page = '{"role":"SCREENSHOT","type":"IMAGE","url":"https://x/1.jpg"},{"role":"SCREENSHOT","type":"IMAGE","url":"https://x/1.jpg"},'
    + '{"type":"LEGAL","value":"no"},{"type":"LONG","value":"Say \\"hi\\"<br/>Tom &amp; Co"}';
  const shop = '{"publisherName":"Sony","totalRatingsCount":1234,"basePrice":"$69.99"}';
  assert.deepEqual(parseStorePage(page + shop),
    { shots: ['https://x/1.jpg'], about: 'Say "hi" Tom & Co', publisher: 'Sony', ratings: 1234, price: 69.99, players: {} });
  assert.deepEqual(parseStorePage('<html>'), { shots: [], publisher: '', ratings: 0, price: 0, players: {} });
});

test('player counts are read from both stores and joined on one card', () => {
  const page = '{"type":"NO_OF_PLAYERS","value":"2"},{"type":"NO_OF_NETWORK_PLAYERS_PS_PLUS","value":"8"}';
  assert.deepEqual(parseStorePage(page).players, { solo: true, couch: 2, online: 8 });
  assert.deepEqual(parseStorePage('{"type":"NO_OF_PLAYERS","value":"1"},{"type":"NO_OF_NETWORK_PLAYERS","value":"1"}').players, { solo: true });
  const xbox = xboxPlayers([{ Name: 'SinglePlayer' }, { Name: 'XblLocalCoop', Minimum: 2, Maximum: 4 }, { Name: 'XblCrossPlatformMultiPlayer' }]);
  assert.deepEqual(xbox, { solo: true, couch: 4, online: true });
  assert.deepEqual(xboxPlayers(), {});
  const base = { title: 'Game', genres: [], platforms: ['ps'] };
  const [card] = mergeGames({ 'ps-extra': [{ ...base, id: 'ps:1', players: { solo: true, couch: 2, online: 8 } }], 'gp-pc': [{ ...base, id: 'ms:1', players: xbox }] });
  assert.deepEqual(card.players, { solo: 1, couch: 4, online: 8 });
});

test('looksAAA needs a major publisher and either many ratings or a full price', () => {
  assert.equal(looksAAA({ publisher: 'Sony Interactive Entertainment', ratings: 50, price: 69.99 }), true);
  assert.equal(looksAAA({ publisher: 'Bethesda Softworks', ratings: 137905, price: 19.99 }), true);
  assert.equal(looksAAA({ publisher: 'Electronic Arts', ratings: 900, price: 19.99 }), false);
  assert.equal(looksAAA({ publisher: 'Team Cherry', ratings: 19368, price: 19.99 }), false);
  assert.equal(looksAAA({}), false);
});

test('isAAA corrects known series both ways', () => {
  assert.equal(isAAA('Mass Effect 2 (2010 Edition)', false), true);
  assert.equal(isAAA('Assassin’s Creed Brotherhood', false), true);
  assert.equal(isAAA('Assassin’s Creed Chronicles: China', false), false);
  assert.equal(isAAA('Microsoft Solitaire Collection', true), false);
  assert.equal(isAAA('Microsoft Flight Simulator 2024', true), true);
  assert.equal(isAAA('Prey: Mooncrash (Add-On)', true), false);
  assert.equal(isAAA('Some New Game', true), true);
});
