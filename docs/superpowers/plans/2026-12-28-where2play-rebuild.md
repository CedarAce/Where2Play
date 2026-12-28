# Where2Play Rebuild Implementation Plan

**Goal:** A free, self-updating site showing every game included in the subscriptions a visitor ticks.
**Architecture:** A daily Node script saves one last-good file per source, then merges them into `public/data/games.json`. A static page reads that file.
**Tech stack:** Node 22 (no dependencies), plain HTML/CSS/JS modules, GitHub Actions, Vercel static hosting from `public/`.
**Spec:** `docs/superpowers/specs/2026-12-28-where2play-rebuild-design.md`
**Execution:** native, in one session (owner said to build straight away).

## Constraints
No API keys or paid services. US catalog. No neon or glow. Partial lists are labelled.

## Review focus
- A source returns empty or far fewer games: keep the last good list and fail the job.
- Same title, different game (retro original and modern remake): separate cards.
- Titles containing HTML characters: rendered as text.
- Search with only filler words or symbols: no crash.
- Saved ticks that no longer exist: ignored.

## Tasks
- [x] 1. `scripts/merge.mjs`: `cleanTitle`, `titleKey`, `mapGenres`, `guard(prev, next)`, `mergeGames(sources)`. Tests: `tests/merge.test.mjs`.
- [x] 2. `scripts/sources.mjs` (one fetcher per source) and `scripts/update.mjs`. Check: a real run writes plausible counts.
- [x] 3. `public/search.js`: `searchGames(games, query)`, with `public/keywords.js`. Tests: typos, "hitman in ancient times", empty and symbol queries.
- [x] 4. `public/index.html`, `style.css`, `app.js`. Check: browser at desktop and phone widths, keyboard, saved ticks.
- [x] 5. `.github/workflows/update-games.yml`, README, removal of old files.
