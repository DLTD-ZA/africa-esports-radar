# Africa Esports Radar

Aggregated esports news for South Africa and the rest of Africa. A static
front end (`public/`) reads three Vercel serverless functions:

| Endpoint | What it does | Edge cache |
| --- | --- | --- |
| `/api/feeds` | Fetches every source in `api/sources.js` (RSS, YouTube, Reddit, Telegram via RSSHub, Google News search feeds, Cloudflare-blocked sites via FlareSolverr), filters, dedups and merges them | 1 h, 24 h stale |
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
- every FlareSolverr source fails (usually the home tunnel is down)

## FlareSolverr (Cloudflare-blocked SA outlets)

NAG, MyBroadband, Glitched, Hypertext and HLTV block Vercel. They are fetched
through FlareSolverr running on the Unraid box at home, published through a
Cloudflare Tunnel. See `flare/README.md`. Required Vercel env vars:
`FLARESOLVERR_URL`, `FLARESOLVERR_CLIENT_ID`, `FLARESOLVERR_CLIENT_SECRET`.
If those sources fail with HTTP 530, the tunnel is down: restart the stack.

## Known limits

- Reddit rate-limits unauthenticated requests from cloud servers; it needs
  Reddit's OAuth API to be reliable.
- YouTube's channel feeds sometimes return 503 to cloud servers; retries
  help, the YouTube Data API would fix it.
- There is no archive yet: the page shows what the feeds list right now.

## Development

```bash
npm install
npm test
npx vercel dev
```
