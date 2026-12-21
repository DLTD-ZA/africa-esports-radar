// ============================================================================
// Africa Esports Radar — curated source list (v0.8.0)
// ============================================================================
//
// v0.8.0: added Google News search feeds (SA + pan-African press that has no
// RSS of its own: EWN, IOL, ITWeb, TechCabal, Pulse, Standard, …) and
// TechCabal's feed. Stuff SA moved to its main feed (category feed 404s).
// Dropped Dot Esports (403 from Vercel, almost no Africa coverage).
// `keywords` may now be a list of lists: one match needed from EACH list.
//
// v0.6.0 (Phase 3d): restored 5 Cloudflare-blocked SA news sources via
// self-hosted FlareSolverr behind a Cloudflare Access service token.
// Entries are flagged `useFlareSolverr: true` so feeds.js routes them
// through the tunnel instead of direct fetch.
//
// v0.3.0 (Phase 3a): added 11 SA/African YouTube channels via native
// youtube.com/feeds/videos.xml feeds (Atom).
//
// v0.2.2 baseline: 19 entries verified live after gzip fix.
//
// Still excluded (wrong URL / dead domain):
//   - SA Gamer, Esports Charts, Gaming and Esports SA, ACGL website
//
// ============================================================================

// RSSHub instance — used selectively for routes that work from Vercel
// (Telegram, generic XML bridges). NOT used for YouTube (native feeds beat it).
const RSSHUB = "https://aer-rsshub.vercel.app";

const AFRICA_KEYWORDS = [
  "africa", "african",
  "south africa", "south african",
  "carry1st", "mettlestate", "acgl",
  "bravado", "goliath gaming", "energy esports", "atk", "exdee",
  "white rabbit gaming", "royalty esports", "five fears", "nixuh",
  "anubis gaming", "anubis esports",
  "nigeria", "nigerian",
  "egypt", "egyptian",
  "morocco", "moroccan",
  "kenya", "kenyan",
  "ghana", "ghanaian",
  "tunisia", "tunisian",
  "mssa", "mind sports",
  "carry1st africa cup", "agc 2025", "agc25", "agc 2026", "agc26",
  "aces esports", "confederation of african esports",
  "pmgc africa", "pubg mobile africa",
  "free fire africa",
  "rlcs ssa", "sub-saharan africa",
  "techgirl", "tech girl",
];

// Relevance gate for SA/global sources that publish mixed gaming/tech content.
// v0.7.2 — tightened: drop ambiguous generic words (championship/league/cup/
// season/team/broadcast — motorsport uses all those) in favour of esports-
// specific phrases, named games, and named African orgs/teams.
const ESPORTS_KEYWORDS = [
  // Esports-specific phrases
  "esport", "e-sport",                    // catches esports / e-sports
  "esports tournament", "esports team", "esports league", "esports championship",
  "esports player", "esports fan", "esports event", "esports industry",
  "esports nations cup", "varsity esports", "mtn shift", "ediski",
  "red bull kumite", "red bull wings cup", "valza", "rage expo", "rage nation",
  "online qualifier", "lan event", "lan tournament",
  "playoff bracket", "showmatch", "scrim",
  "pro player", "pro team", "shoutcast", "shoutcaster",
  "twitch streamer", "kick streamer", "twitch stream", "kick stream",
  "competitive gaming", "competitive scene",

  // Named games (substring matches the longer forms too)
  "cs2", "counter-strike", "counter strike", "csgo", "cs:go",
  "valorant", "vct ", "vct/",
  "dota 2", "dota2",
  "league of legends", "lcs ", "lec ", "lcs/", "lec/",
  "mobile legends", "mlbb",
  "pubg", "pmgc",
  "free fire",
  "rocket league", "rlcs",
  "ea fc", "efootball", "fc 26", "fc 25", "fc 24", "fifa esports", "fifae",
  "apex legends",
  "overwatch league", "overwatch esports",
  "fortnite",
  "tekken", "street fighter", "evo championship", "evo tournament",
  "sim racing", "iracing", "esoccer",

  // African orgs / publishers / teams (high signal)
  "carry1st", "mettlestate", "acgl", "mssa", "vs gaming",
  "bravado gaming", "atk arena", "goliath gaming", "energy esports",
  "white rabbit gaming", "royalty esports", "exdee", "nixuh",
  "five fears", "anubis gaming", "anubis esports",
  "twareg esports", "sahara warriors",
  "fox gaming", "olympus gaming", "the black lotus",
];

// Google News search RSS. Region/locale pinned to South Africa so SA outlets
// rank first; the query itself decides the topic.
function googleNews(query, region, filter, name, days = 14) {
  const q = encodeURIComponent(`${query} when:${days}d`);
  return {
    url: `https://news.google.com/rss/search?q=${q}&hl=en-ZA&gl=ZA&ceid=ZA:en`,
    source: name || `Google News: ${query.replace(/"/g, "")}`,
    platform: "Web",
    category: "news",
    region,
    games: ["general"],
    googleNews: true,
    keywords:
      filter === "africa+esports" ? [AFRICA_KEYWORDS, ESPORTS_KEYWORDS]
      : filter === "esports" ? ESPORTS_KEYWORDS
      : filter === "africa" ? AFRICA_KEYWORDS
      : undefined,
  };
}

const SOURCES = [
  // ─── CLOUDFLARE-BLOCKED SA OUTLETS (via Google News site: search) ─────
  // NAG, MyBroadband, Glitched, Hypertext and HLTV block Vercel. Until Dec
  // 2026 they went through FlareSolverr on a home server (FLARESOLVERR_SOURCES
  // below, now unused). Google News indexes them, so a site: search gets their
  // headlines with no server to run. Credited to the outlet itself.
  googleNews("site:nag.co.za", "sa", "esports", "NAG (New Age Gaming)"),
  googleNews("site:glitched.online", "sa", "esports", "Glitched Africa"),
  googleNews("site:mybroadband.co.za esports OR gaming", "sa", "esports", "MyBroadband Gaming"),
  googleNews("site:htxt.co.za esports OR gaming", "sa", "esports", "Hypertext Gaming"),
  { ...googleNews("site:hltv.org Africa OR African OR \"South Africa\"", "global", "africa", "HLTV", 30), games: ["cs2"] },

  // ─── SA NEWS & MEDIA (WordPress /feed/) ────────────────────────────────
  // On-topic by name (no filter): Esports Central, Esports Africa News,
  //   Games Industry Africa.
  // Mixed content (filter via ESPORTS_KEYWORDS): Stuff SA, Tech Girl, Vamers.
  { url: "https://esportscentral.co.za/feed/",
    source: "Esports Central", platform: "Web",
    category: "news", region: "sa", games: ["general"] },

  { url: "https://stuff.co.za/feed/",
    source: "Stuff SA", platform: "Web",
    category: "news", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  { url: "https://esportsafricanews.com/feed/",
    source: "Esports Africa News", platform: "Web",
    category: "news", region: "africa", games: ["general"] },

  { url: "https://techgirl.co.za/feed/",
    source: "Tech Girl Blog", platform: "Web",
    category: "news", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  { url: "https://gamesindustryafrica.com/feed/",
    source: "Games Industry Africa", platform: "Web",
    category: "news", region: "africa", games: ["general"] },

  { url: "https://vamers.com/feed/",
    source: "Vamers", platform: "Web",
    category: "news", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  // ─── INTERNATIONAL ESPORTS MEDIA (Africa-filtered) ─────────────────────
  { url: "https://esportsinsider.com/feed",
    source: "Esports Insider", platform: "Web",
    category: "news", region: "global", games: ["multiple"],
    keywords: AFRICA_KEYWORDS },

  { url: "https://www.vlr.gg/rss/news",
    source: "VLR.gg (Valorant)", platform: "Web",
    category: "news", region: "global", games: ["valorant"],
    keywords: AFRICA_KEYWORDS,
    note: "Valorant news; nginx-hosted (no Cloudflare block from Vercel)" },

  { url: "https://techcabal.com/feed/",
    source: "TechCabal", platform: "Web",
    category: "news", region: "africa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  // Evetech's EveZone blog: mostly buying guides, but also monthly SA
  // tournament market data (CS2, Valorant) and SA esports explainers.
  { url: "https://evezone.evetech.co.za/rss.xml",
    source: "EveZone (Evetech)", platform: "Web",
    category: "news", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  // Varsity Sports (Wix blog): Varsity Esports university league.
  { url: "https://www.varsitysportssa.com/blog-feed.xml",
    source: "Varsity Sports SA", platform: "Web",
    category: "news", region: "sa", games: ["multiple"],
    keywords: ESPORTS_KEYWORDS },

  // ─── GOOGLE NEWS SEARCH FEEDS ─────────────────────────────────────────
  // One RSS feed per query. Catches mainstream outlets with no feed of their
  // own (EWN, IOL, ITWeb, Mail & Guardian, TechCentral, Pulse NG, Standard
  // Kenya, Capital FM …). Each item is credited to its real publisher; the
  // query name goes in `via`. `when:14d` keeps results recent.
  // [query, region, filter]
  //   filter "africa+esports": headline must name an African place/org AND an
  //     esports word (broad queries return lots of off-topic WEC/IESF news)
  //   filter null: query is specific enough on its own
  ...[
    ["esports South Africa", "sa", "africa+esports"],
    ["Mettlestate", "sa", null],
    ["ACGL esports", "sa", null],
    ["\"Varsity Esports\" South Africa", "sa", null],
    ["\"rAge\" esports South Africa", "sa", null],
    ["\"African esports\" OR \"esports in Africa\"", "africa", null],
    ["Carry1st esports OR \"Carry1st Africa Cup\"", "africa", null],
    ["esports Nigeria", "africa", "africa+esports"],
    ["esports Kenya", "africa", "africa+esports"],
    ["esports Egypt OR Morocco OR Tunisia OR Ghana", "africa", "africa+esports"],
    // Per-game SA searches (headline must name SA/Africa AND a game/esports word)
    ["\"Counter-Strike\" OR CS2 OR \"Dota 2\" \"South Africa\"", "sa", "africa+esports"],
    ["\"League of Legends\" OR Valorant OR \"Mobile Legends\" OR MLBB \"South Africa\"", "sa", "africa+esports"],
    ["eFootball OR eDiski OR \"EA FC\" OR FIFAe \"South Africa\"", "sa", "africa+esports"],
    ["Tekken OR \"Street Fighter\" OR \"Rocket League\" \"South Africa\"", "sa", "africa+esports"],
    ["\"MTN Shift\" OR \"Red Bull\" gaming South Africa", "sa", "africa+esports"],
    ["\"Esports Nations Cup\" Africa", "africa", null],
  ].map(([q, region, filter]) => googleNews(q, region, filter)),

  // ─── FEDERATIONS ───────────────────────────────────────────────────────
  { url: "https://esportscommentator.blogspot.com/feeds/posts/default",
    source: "MSSA Esports Commentator", platform: "Web",
    category: "announcement", region: "sa", games: ["multiple"] },

  // ─── REDDIT (native /.rss — rock solid) ────────────────────────────────
  { url: "https://www.reddit.com/r/southafrica/.rss",
    source: "r/southafrica", platform: "Reddit",
    category: "community", region: "sa", games: ["general"],
    keywords: ["gaming", "esports", "valorant", "csgo", "cs2", "league of legends",
              "dota", "fifa", "fc 24", "fc 25", "fc 26", "playstation", "xbox",
              "rocket league", "carry1st", "mettlestate", "acgl", "twitch", "stream"] },

  { url: "https://www.reddit.com/r/Esports/.rss",
    source: "r/Esports", platform: "Reddit",
    category: "community", region: "global", games: ["multiple"],
    keywords: AFRICA_KEYWORDS },

  { url: "https://www.reddit.com/r/GlobalOffensive/.rss",
    source: "r/GlobalOffensive", platform: "Reddit",
    category: "community", region: "global", games: ["cs2"],
    keywords: AFRICA_KEYWORDS },

  { url: "https://www.reddit.com/r/ValorantCompetitive/.rss",
    source: "r/ValorantCompetitive", platform: "Reddit",
    category: "community", region: "global", games: ["valorant"],
    keywords: AFRICA_KEYWORDS },

  { url: "https://www.reddit.com/r/MobileLegendsGame/.rss",
    source: "r/MobileLegendsGame", platform: "Reddit",
    category: "community", region: "global", games: ["mlbb"],
    keywords: AFRICA_KEYWORDS },

  { url: "https://www.reddit.com/r/PUBGMobile/.rss",
    source: "r/PUBGMobile", platform: "Reddit",
    category: "community", region: "global", games: ["pubgm"],
    keywords: AFRICA_KEYWORDS },

  { url: "https://www.reddit.com/r/FreeFireGlobal/.rss",
    source: "r/FreeFireGlobal", platform: "Reddit",
    category: "community", region: "global", games: ["freefire"],
    keywords: AFRICA_KEYWORDS },

  { url: "https://www.reddit.com/r/EAFC/.rss",
    source: "r/EAFC", platform: "Reddit",
    category: "community", region: "global", games: ["fc"],
    keywords: AFRICA_KEYWORDS },

  { url: "https://www.reddit.com/r/apexlegends/.rss",
    source: "r/apexlegends", platform: "Reddit",
    category: "community", region: "global", games: ["apex"],
    keywords: AFRICA_KEYWORDS },

  { url: "https://www.reddit.com/r/pcmasterrace/.rss",
    source: "r/pcmasterrace", platform: "Reddit",
    category: "community", region: "global", games: ["general"],
    // Must mention Africa AND something esports — "Nigeria" alone pulled in
    // any post from a Nigerian user.
    keywords: [AFRICA_KEYWORDS, ESPORTS_KEYWORDS] },

  // ─── YOUTUBE (native Atom feeds — no auth, works from Vercel) ──────────
  // URL pattern: https://www.youtube.com/feeds/videos.xml?channel_id=<UC...>
  // Resolved 2026-05-19 from each channel's @handle page.
  //
  // STRAGGLERS (handles in brief return 404 — need current handle from Danie):
  //   @DarknessRoshi  (2.1M+, SA GTA content)
  //   @LosSantosLeaks (1.8M+, SA GTA content)

  // Mixed-content personalities — filter via ESPORTS_KEYWORDS to drop
  // general gaming/vlog content while keeping tournament/competitive videos.
  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCjgzxIZmwSc-ksJRdGLIuMw",
    source: "Grant Hinds (YouTube)", platform: "YouTube",
    category: "video", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCpPpQ-TsXr3XTWmyr_mDo-w",
    source: "ArcadeZA (YouTube)", platform: "YouTube",
    category: "video", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCVlh1uuYKDvvHv6AgFZc-Bw",
    source: "Glitched (YouTube)", platform: "YouTube",
    category: "video", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCNleRx-SOy-qpTHohzsMS6Q",
    source: "NAG (YouTube)", platform: "YouTube",
    category: "video", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCTQJBEHfnRtTptn6CVs_dxw",
    source: "Esports Central (YouTube)", platform: "YouTube",
    category: "video", region: "sa", games: ["general"] },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCL3pNEgCMctHbqHHr2Ceq3A",
    source: "Spyro ZA (YouTube)", platform: "YouTube",
    category: "video", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCbyELsBEIp3BY5sIhD9chLg",
    source: "Chani ZA (YouTube)", platform: "YouTube",
    category: "video", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UC0zvD50_4-Jhgvad6kZoktA",
    source: "Luca Rakic (YouTube)", platform: "YouTube",
    category: "video", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCPZhHphk5dwumWfw2ehbOng",
    source: "ACGL (YouTube)", platform: "YouTube",
    category: "video", region: "africa", games: ["multiple"] },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCW583hog3QfQhVw_hhU-XIg",
    source: "Mettlestate (YouTube)", platform: "YouTube",
    category: "video", region: "sa", games: ["multiple"] },

  { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCgaDrFvLQXyo7Joqu_XLEZg",
    source: "Carry1st (YouTube)", platform: "YouTube",
    category: "video", region: "africa", games: ["multiple"] },

  // ─── TELEGRAM (via self-hosted RSSHub — works from Vercel) ─────────────
  { url: `${RSSHUB}/telegram/channel/vpesports`,
    source: "VPEsports (Telegram)", platform: "Telegram",
    category: "news", region: "global", games: ["multiple"],
    keywords: AFRICA_KEYWORDS,
    note: "International esports news; Africa-keyword filtered" },

  { url: `${RSSHUB}/telegram/channel/motorsportsouthafrica`,
    source: "Motorsport South Africa (Telegram)", platform: "Telegram",
    category: "announcement", region: "sa", games: ["motorsport"],
    keywords: ESPORTS_KEYWORDS,
    note: "Real motorsport — only sim-racing-adjacent posts pass" },
];

// Not in SOURCES. To bring these back, run the flare/ stack somewhere with a
// residential IP, set the FLARESOLVERR_* env vars on Vercel, and spread this
// array into SOURCES in place of the site: searches above.
const FLARESOLVERR_SOURCES = [
  // Cloudflare-blocked sites, fetched through FlareSolverr (see flare/).
  // Each request takes ~10–40s (Chromium boot + CF challenge solve). Per-source
  // timeout is 45s (api/_lib/aggregate.js), function maxDuration is 60s. If
  // these all fail with HTTP 530, the tunnel on the Unraid box is down.
  { url: "https://www.glitched.online/feed/",
    source: "Glitched Africa", platform: "Web",
    category: "news", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS,
    useFlareSolverr: true, note: "Cloudflare-protected; via FlareSolverr" },

  { url: "https://www.nag.co.za/feed/",
    source: "NAG (New Age Gaming)", platform: "Web",
    category: "news", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS,
    useFlareSolverr: true, note: "Cloudflare-protected; via FlareSolverr" },

  { url: "https://mybroadband.co.za/news/gaming/feed",
    source: "MyBroadband Gaming", platform: "Web",
    category: "news", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS,
    useFlareSolverr: true, note: "Cloudflare-protected; via FlareSolverr" },

  { url: "https://www.htxt.co.za/category/gaming/feed/",
    source: "Hypertext Gaming", platform: "Web",
    category: "news", region: "sa", games: ["general"],
    keywords: ESPORTS_KEYWORDS,
    useFlareSolverr: true, note: "Cloudflare-protected; via FlareSolverr" },

  { url: "https://www.hltv.org/rss/news",
    source: "HLTV", platform: "Web",
    category: "news", region: "global", games: ["cs2"],
    keywords: AFRICA_KEYWORDS,
    useFlareSolverr: true, note: "Cloudflare-protected; via FlareSolverr" },
];

module.exports = { FLARESOLVERR_SOURCES, SOURCES, AFRICA_KEYWORDS, ESPORTS_KEYWORDS, RSSHUB };
