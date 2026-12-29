// Nobody publishes an official AAA label, so this is an estimate: a major publisher,
// plus either a lot of player ratings or a full launch price. New games need no upkeep.

const MAJOR = new RegExp(`^(?:${[
  'activision', 'bandai namco', 'bethesda', 'blizzard', 'bungie', 'capcom', 'cd projekt', 'electronic arts', 'epic games',
  'konami', 'microsoft', '2k', 'rockstar', 'take-two', 'sega', 'sony', 'playstation', 'square enix', 'ubisoft', 'warner bros', 'wb games',
  'xbox', 'eidos', 'crystal dynamics', 'deep silver', 'techland', 'atlus', 'disney', 'koei tecmo', 'cognosphere', 'hoyoverse',
].join('|')})`, 'i');

export const looksAAA = ({ publisher, ratings = 0, price = 0 }) =>
  MAJOR.test(publisher ?? '') && (ratings >= 10_000 || price >= 49.99);

// Corrections, matched against the start of the title. Stores list many older
// big games with no ratings or price, and some small games with a great many.
const starts = list => new RegExp(`^(?:${list.join('|')})`, 'i');
const ALWAYS = starts([
  "assassin'?s creed (?!chronicles)", 'batman: arkham', 'battlefield', 'bioshock', 'burnout paradise', 'call of duty', 'crackdown 3', 'crysis',
  'dead space (?!ignition)', "dante's inferno", 'dishonored', 'doom 3', 'dragon age', 'ea sports', 'f1 ', 'fable', 'far cry \\d', 'gears',
  'halo: the master chief', 'halo wars', '(?:senua.s saga: )?hellblade ii', 'madden', 'mass effect', 'medal of honor', "mirror'?s edge",
  'need for speed', 'nhl \\d\\d$', 'prey$', 'rage(?: 2)?$', 'resident evil 3$', 'ryse', 'skate(?: 3|\\.)', 'star wars: squadrons', 'the sims 4',
  'warhammer 40,000: space marine 2',
]);
const NEVER = starts([
  'a way out', 'alienation', 'atelier', 'brawlhalla', 'captain tsubasa', 'child of light', 'concrete genie', 'disneyland', 'doom ii$',
  'doom \\(1993', 'entwined', 'erica$', 'football manager', 'halo: spartan', 'max: the curse', 'microsoft (?!flight)', 'minecraft preview',
  'nobunaga', 'ori and', 'peggle', 'resogun', 'rush: a disney', 'sly ', 'strider', 'super mega', 'the legend of dragoon', 'the lego movie',
  'lego ninjago', 'trackmania', 'trials', 'uno$', 'unravel', 'valiant hearts', 'zoo tycoon', 'human: fall', 'undertale',
]);
const EXTRA = /season pass|add-on|the ancient gods|freedom chronicles|sewer missions/i;

/** `looks` is true when any store's version of the game passed looksAAA. */
export function isAAA(title, looks) {
  const name = title.replaceAll('’', "'");
  if (NEVER.test(name) || EXTRA.test(name)) return false;
  return Boolean(looks) || ALWAYS.test(name);
}
