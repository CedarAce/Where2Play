// Screenshots are split over this many small files. Shared by the updater and the page.
export const SHARDS = 64;
export const shardOf = id => [...id].reduce((sum, c) => (sum * 31 + c.codePointAt(0)) % 65521, 7) % SHARDS;
