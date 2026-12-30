# Where2Play

Tick the gaming subscriptions you have and see every game you can play: PlayStation Plus, Xbox Game Pass, PC Game Pass and Nintendo Switch Online.

## How it works
- `public/` is the whole website: plain HTML, CSS and JavaScript with no build step.
- `npm run update` refreshes `public/data/games.json` from free public sources. No API keys.
- GitHub Actions runs that twice a day and commits any changes. `public/data/checked.json` holds the time of the last run where every source worked.
- Each game remembers the day it joined each service. New arrivals are dated by the daily update. Earlier dates come from the [Game Pass](https://docs.google.com/spreadsheets/d/1kspw-4paT-eE5-mrCrc4R9tg70lH2ZTFrJOUmOtOytg/) and [PlayStation Plus](https://docs.google.com/spreadsheets/d/19RorxFhWc2lHocg4c9zrVssSwZq1u2nPcpTsAvzdJQw/) master lists by u/ABattleVet, and from Wikipedia for Nintendo. The same lists corrected release dates that stores had moved.
- `scripts/scores.mjs` reads critic scores from OpenCritic through [Wikidata](https://www.wikidata.org) (CC0). Older games that OpenCritic does not cover keep a Metacritic score from the same master lists.
- Player counts come from the PlayStation and Xbox stores. Hours to finish come from the same master lists and are kept from run to run, so new games have none.
- Screenshots live in `public/data/shots/` and load when a game is opened. Each PlayStation Store page is read once, then remembered.
- `scripts/aaa.mjs` estimates which games are AAA from publisher, ratings and price, with a short list of corrections by series.
- Subscriptions and favorites are saved in the visitor's browser. There are no accounts.
- If a source breaks or suddenly shrinks, its last good list (`data/last-good.json`) is kept and the job is marked as failed.

## Run it locally
Needs Node 22 or newer.

    npm test
    npx serve public

## Teach search new words
Add a line to `public/keywords.js`, for example `['hitman', 'assassin contract killer stealth']`.

## Hosting
Import the repository in Vercel, choose the "Other" preset, and set the output directory to `public`. Every push to the main branch redeploys the site.

Unofficial and not affiliated with Sony, Microsoft, Nintendo, EA or Ubisoft. SEGA Genesis titles come from [Wikipedia](https://en.wikipedia.org/wiki/Nintendo_Classics) (CC BY-SA).

## Visitor numbers
`/hq` shows visits, searches and clicks. It needs two things in the Vercel project, then a redeploy:
- an Upstash Redis store connected from the Storage tab, which sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`
- an environment variable called `HQ_PASSWORD` (the user name is `admin`)

Add `?from=name` to a link to see how many visits it brought, for example `?from=r-gamepass`. No cookies or IP addresses are stored.

## AI search
`/api/describe` finds games from a description with free open models on [OpenRouter](https://openrouter.ai). It needs `OPENROUTER_API_KEY` in the Vercel project. Accounts that have not bought credits get 50 free requests a day; answers are kept for a day, so repeated searches do not count.
