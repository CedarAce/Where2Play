# Where2Play rebuild: design

Status: awaiting approval

## Intent
Gamers tick the subscriptions they have and see every game they can play, in a
clean cover-art grid with platform icons.

## Goals
- Covers PS Plus, Game Pass, Nintendo Switch Online, EA Play and Ubisoft+.
- No routine upkeep: lists refresh themselves.
- Completely free to run: no paid services, no API keys.
- Minimal, modern look.

## Non-goals
Accounts, reviews, prices, regions other than the US, AI calls at search time.

## Must not happen
- Showing games that have left a service because an update silently failed.
- Presenting a partial list as complete.

## Approaches
**Lists**
1. Daily job writes one data file; static site reads it. **Picked:** fast, and
   the last good list survives a broken source.
2. Fetch live in the browser. Rejected: slow, and an outage breaks the site.

**Search**
1. AI model on the server. Rejected by the owner: must be completely free.
2. Name, genre, description and keyword matching in the browser. **Picked.**
3. Small AI model in the browser. Rejected: 23-34 MB, and both models tried
   failed "hitman in ancient times" on 824 real listings.

## Data
A Node script run daily by GitHub Actions writes `data/games.json` and commits
it only when it changes.

| Subscription | Source (all tested 2026-12-28) |
|---|---|
| PS Plus Essential | playstation.com `plus-monthly-games-list` |
| PS Plus Extra | Essential + `plus-games-list` + `ubisoft-classics-list` |
| PS Plus Premium | Extra + `plus-classics-list` |
| Game Pass Essential / Premium / Ultimate | catalog.gamepass.com `sigls/v3`, console and PC |
| PC Game Pass | catalog.gamepass.com `sigls/v2` |
| EA Play | catalog.gamepass.com EA Play list |
| Nintendo Switch Online, and + Expansion Pack | nintendo.com classics page, split by original console |
| Ubisoft+ Classics | `ubisoft-classics-list` |

Xbox titles, art, genres and descriptions come from Microsoft's
`displaycatalog` service.

- **Merging:** editions of the same game become one card by normalised title.
  Remasters and numbered sequels stay separate.
- **Safety:** each source is checked on its own. If it fails, is empty, or a
  large list shrinks by more than 40%, its last good list is kept and the job
  is marked failed so GitHub can notify the owner.
- **Known gaps:** Ubisoft+ is Classics only, from PlayStation's list, and is
  labelled that way. EA Play is Xbox's list and may differ on other platforms.
  Sega Genesis games did not appear in the Nintendo page data, so check
  Wikipedia's Nintendo Classics tables for them. PlayStation's feed has no
  descriptions, so PS-only games rely on names, genres and keywords.

## Page
- Top bar: logo and search box.
- "What do you have?": tickable subscriptions, grouped by brand and remembered
  on the device. With nothing ticked, all games show.
- Result count, genre filter, and sort (A-Z, newest where dates exist).
- Grid of cover, title and platform icons. More cards load on scroll.
- Clicking a card shows details, which subscriptions include it, and a store
  link where the source provides one.
- Footer: last-updated date and a note that the site is unofficial.
- Dark neutral background, one accent color, no neon or glow. Works on phones
  and by keyboard.

## Search
- Tolerates typos and partial names; name matches rank first.
- Also matches genres, descriptions and a hand-written keyword file for
  well-known series. Example: Assassin's Creed = hitman, assassin, ancient,
  Egypt, Greece, Vikings, history.
- "hitman in ancient times" must return Assassin's Creed. Obscure games or
  unusual wording may miss; new series work by name and genre straight away.
- Searches within the ticked subscriptions.

## Build and hosting
Plain HTML, CSS and JavaScript, as today, with no framework. Hosted on Vercel
from the GitHub repo, so each daily commit redeploys. The owner connects Vercel
and the domain.

Removed: the old Xbox CSV, sample games, stock photos and unused Google client
ID file.

## Checks
Tests cover merging, tier rules, the safety check and search (including the
example above and misspelled names), plus a browser check on desktop and phone.
