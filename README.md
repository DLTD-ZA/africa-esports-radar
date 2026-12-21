# Africa Esports Radar

Aggregated esports news for South Africa and the rest of Africa. A static
front end (`public/`) reads three Vercel serverless functions:

| Endpoint | What it does | Edge cache |
| --- | --- | --- |
| `/api/feeds` | Fetches every source in `api/sources.js` (RSS, YouTube, Telegram via RSSHub, Google News search feeds, Cloudflare-blocked outlets via Google News `site:` searches), filters, dedups and merges them | 1 h, 24 h stale |
| `/api/esports` | Liquipedia page-edit tracker for a fixed list of African tournament and team pages | 1 h, 24 h stale |
| `/api/health` | Returns **200** when healthy, **503** when degraded. Point an uptime monitor at it | 15 min |

Deploys automatically from `main` to the Vercel project `aer-v2.1-package`.

## How a source is processed

1. Fetched with native `fetch` (max 3 requests in flight per host). 429, 5xx
   and timeouts are retried twice with backoff while there is time left.
2. Items older than 60 days are dropped (`MAX_AGE_DAYS`).
3. If the source has `keywords`, the title plus the first 600 characters of
   the summary must contain one of them (word-start match). A list of lists
   means one match is needed from **each** list.
4. Exact duplicate links are removed, then near-identical headlines from
   different web outlets within 12 hours are merged into one item.

Each entry in `source_status` reports `fetched` (items in the feed), `too_old`,
`count` (items shown) and `newest_in_feed`, so a broken feed and an
over-strict filter can be told apart. The same table is shown under
**Source health** at the bottom of the site.

## Adding a source

Add an entry to `SOURCES` in `api/sources.js`, then run `npm test`. For a
Google News query, add a line to the `googleNews(...)` list.

## Health rules (`/api/health`)

Degraded when any of these is true:

- fewer than 80% of sources answer
- no item newer than 48 hours
- every FlareSolverr source fails (only applies if that route is re-enabled)

## Cloudflare-blocked SA outlets

NAG, MyBroadband, Glitched, Hypertext and HLTV block Vercel. Since v0.8.0 they
are read through Google News `site:` searches, which needs no server. The old
FlareSolverr route (a home server behind a Cloudflare Tunnel, see `flare/`) is
kept as `FLARESOLVERR_SOURCES` in `api/sources.js` but is not used. To bring it
back, run the `flare/` stack on a machine with a residential IP, set
`FLARESOLVERR_URL`, `FLARESOLVERR_CLIENT_ID` and `FLARESOLVERR_CLIENT_SECRET`
on Vercel, and swap the array back into `SOURCES`.

## Known limits

- Reddit is not used. It stopped taking new API access requests on
  31 Oct 2026 and switched off subreddit RSS feeds in November 2026, so the
  r/ feeds were removed in v0.8.1.
- YouTube's public channel feeds throttle cloud servers (503). Set
  `YOUTUBE_API_KEY` (YouTube Data API v3, restricted to that API) on Vercel
  and channels are read through the API instead: 1 quota unit per channel per
  run, about 300 of the free 10,000 a day.
- There is no archive yet: the page shows what the feeds list right now.

## Development

```bash
npm install
npm test
npx vercel dev
```
