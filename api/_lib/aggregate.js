// Shared aggregation logic for /api/feeds and /api/health.
// Files under api/_lib are not deployed as functions (leading underscore).
//
// v0.8.0
//   - per-host concurrency limit + retry with backoff on 429/5xx/timeouts,
//     so YouTube and Reddit stop rate-limiting us when 38 requests land at once
//   - keyword filters match on title + summary only (not full article HTML),
//     with a word boundary at the start of each keyword
//   - keyword "groups": a source can require one match from EACH group
//   - age cut-off (MAX_AGE_DAYS) so years-old posts stop crowding the page
//   - per-source fetched vs kept counts, newest item date, attempts
//   - Google News search feeds: publisher name pulled from <source>

const Parser = require("rss-parser");
const { SOURCES } = require("../sources");

const VERSION = "0.8.0";

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36";

const FETCH_TIMEOUT_MS = 8000;
// FlareSolverr boots Chromium and may solve a Cloudflare challenge; Glitched
// and HLTV can need >30s. Function maxDuration is 60s in vercel.json.
const FLARESOLVERR_TIMEOUT_MS = 45000;

// Retries: only for transient failures, and only while there is time left.
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [1500, 4000];
const RETRY_BUDGET_MS = 35000; // no new attempt starts after this much wall time

// At most this many requests in flight to the same host at once. YouTube and
// Reddit rate-limit cloud IPs hard, so they get fewer.
const PER_HOST_CONCURRENCY = 3;
const HOST_CONCURRENCY = {
  "www.youtube.com": 2,
  "www.reddit.com": 1,
};

// Junk that search feeds (Google News) pick up. Matched case-insensitively.
const BLOCKED_PUBLISHERS = ["robinhood", "kalshi", "polymarket"];
const BLOCKED_TITLE_PATTERNS = [/prediction market/i, /\bbetting odds\b/i, /\bbetting tips\b/i];

const MAX_AGE_DAYS = 60;
// Matching window: title + this many characters of the summary.
const MATCH_TEXT_CHARS = 600;

const parser = new Parser({
  customFields: { item: [["source", "gnSource"]] },
});

// ─── helpers ─────────────────────────────────────────────────────────────

function cleanText(html) {
  if (!html) return "";
  return String(html)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#8217;/g, "\u2019")
    .replace(/&#8216;/g, "\u2018")
    .replace(/&#8211;/g, "\u2013")
    .replace(/&hellip;/g, "\u2026")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const keywordRegexCache = new Map();
// Word boundary at the START only, so "esport" still matches "esports" but
// "atk" no longer matches inside "Batkid".
function keywordRegex(kw) {
  const key = kw.toLowerCase();
  if (!keywordRegexCache.has(key)) {
    keywordRegexCache.set(key, new RegExp(`(^|[^a-z0-9])${escapeRegex(key)}`));
  }
  return keywordRegexCache.get(key);
}

function matchText(item) {
  const summary = cleanText(
    item.contentSnippet || item.summary || item.content || ""
  ).slice(0, MATCH_TEXT_CHARS);
  return `${cleanText(item.title || "")} ${summary}`.toLowerCase();
}

// `keywords` is either a flat list (any one must match) or a list of lists
// (one match required from EVERY inner list).
function matchesKeywords(item, keywords) {
  if (!keywords || keywords.length === 0) return true;
  const text = matchText(item);
  const groups = Array.isArray(keywords[0]) ? keywords : [keywords];
  return groups.every((group) => group.some((kw) => keywordRegex(kw).test(text)));
}

function safeLink(link) {
  if (!link) return "";
  try {
    const u = new URL(link);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

// Google News titles end in " - Publisher"; the publisher is also in <source>.
function googleNewsPublisher(item) {
  const s = item.gnSource;
  if (s && typeof s === "object" && s._) return String(s._).trim();
  if (typeof s === "string" && s.trim()) return s.trim();
  const m = (item.title || "").match(/\s[-\u2013]\s([^-\u2013]+)$/);
  return m ? m[1].trim() : null;
}

function stripPublisherSuffix(title, publisher) {
  if (!publisher) return title;
  const suffix = new RegExp(`\\s[-\\u2013]\\s${escapeRegex(publisher)}\\s*$`);
  return title.replace(suffix, "");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ─── per-host concurrency ────────────────────────────────────────────────

function makeHostLimiter(limit, perHost = {}) {
  const active = new Map();
  const queues = new Map();
  return async function run(host, fn) {
    const cap = perHost[host] || limit;
    if ((active.get(host) || 0) >= cap) {
      await new Promise((resolve) => {
        if (!queues.has(host)) queues.set(host, []);
        queues.get(host).push(resolve);
      });
    }
    active.set(host, (active.get(host) || 0) + 1);
    try {
      return await fn();
    } finally {
      active.set(host, active.get(host) - 1);
      const q = queues.get(host);
      if (q && q.length) q.shift()();
    }
  };
}

// ─── fetching ────────────────────────────────────────────────────────────

class HttpError extends Error {
  constructor(status, statusText, prefix = "HTTP") {
    super(`${prefix} ${status} ${statusText || ""}`.trim());
    this.status = status;
  }
}

async function fetchXml(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": BROWSER_UA,
        Accept:
          "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.6",
        "Accept-Language": "en-ZA,en;q=0.9",
      },
    });
    if (!res.ok) throw new HttpError(res.status, res.statusText);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// Cloudflare-blocked sites go through self-hosted FlareSolverr, published
// through a Cloudflare Tunnel and gated by a Cloudflare Access service token
// (FLARESOLVERR_CLIENT_ID / FLARESOLVERR_CLIENT_SECRET). See flare/README.md.
async function fetchXmlViaFlareSolverr(url, timeoutMs = FLARESOLVERR_TIMEOUT_MS) {
  const { FLARESOLVERR_URL, FLARESOLVERR_CLIENT_ID, FLARESOLVERR_CLIENT_SECRET } =
    process.env;
  if (!FLARESOLVERR_URL || !FLARESOLVERR_CLIENT_ID || !FLARESOLVERR_CLIENT_SECRET) {
    throw new Error("FlareSolverr env vars not configured");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(FLARESOLVERR_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "CF-Access-Client-Id": FLARESOLVERR_CLIENT_ID,
        "CF-Access-Client-Secret": FLARESOLVERR_CLIENT_SECRET,
      },
      body: JSON.stringify({
        cmd: "request.get",
        url,
        maxTimeout: Math.max(15000, timeoutMs - 2000),
      }),
    });
    if (!res.ok) {
      const hint = res.status === 530 ? " (tunnel down: restart aer-flare on Unraid)" : "";
      throw new Error(`FlareSolverr HTTP ${res.status}${hint}`);
    }
    const body = await res.json();
    if (body.status !== "ok") {
      throw new Error(`FlareSolverr ${body.status}: ${body.message || "no detail"}`);
    }
    const sol = body.solution || {};
    if (sol.status !== 200) {
      throw new Error(`upstream HTTP ${sol.status} via FlareSolverr`);
    }
    return unwrapBrowserXml(sol.response || "");
  } finally {
    clearTimeout(timer);
  }
}

// FlareSolverr returns the page as Chromium rendered it. For XML feeds the
// browser wraps the content in <pre>…</pre> with HTML entities; unwrap it.
function unwrapBrowserXml(html) {
  const trimmed = html.trim();
  if (trimmed.startsWith("<?xml") || trimmed.startsWith("<rss") || trimmed.startsWith("<feed")) {
    return trimmed;
  }
  const m = trimmed.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
  if (!m) return trimmed;
  return m[1]
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

// ─── YouTube Data API ───────────────────────────────────────────────────
// YouTube's public RSS feeds throttle cloud servers (503). When
// YOUTUBE_API_KEY is set, read each channel's uploads playlist through the
// Data API instead: 1 quota unit per channel per run (~300/day of 10,000).

function youtubeChannelId(src) {
  if (src.platform !== "YouTube") return null;
  const m = String(src.url).match(/channel_id=(UC[\w-]{22})/);
  return m ? m[1] : null;
}

async function fetchYouTubeUploads(channelId, apiKey, timeoutMs = FETCH_TIMEOUT_MS) {
  const params = new URLSearchParams({
    part: "snippet,contentDetails",
    maxResults: "15",
    playlistId: "UU" + channelId.slice(2),
    key: apiKey,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?${params}`,
      { signal: controller.signal, headers: { Accept: "application/json" } }
    );
    if (!res.ok) {
      // Never include the URL: it carries the key.
      let reason = "";
      try {
        const body = await res.json();
        reason = body.error && body.error.errors && body.error.errors[0]
          ? body.error.errors[0].reason
          : "";
      } catch {}
      throw new HttpError(res.status, `YouTube API${reason ? " " + reason : ""}`);
    }
    const body = await res.json();
    return youtubeItemsToRaw(body.items || []);
  } finally {
    clearTimeout(timer);
  }
}

function youtubeItemsToRaw(items) {
  return items
    .filter((it) => it.snippet && it.snippet.resourceId && it.snippet.resourceId.videoId)
    .map((it) => ({
      title: it.snippet.title,
      link: `https://www.youtube.com/watch?v=${it.snippet.resourceId.videoId}`,
      guid: `yt:video:${it.snippet.resourceId.videoId}`,
      isoDate:
        (it.contentDetails && it.contentDetails.videoPublishedAt) || it.snippet.publishedAt,
      contentSnippet: it.snippet.description || "",
    }));
}

function isBlocked(item) {
  const pub = (item.source || "").toLowerCase();
  if (BLOCKED_PUBLISHERS.some((b) => pub.includes(b))) return true;
  return BLOCKED_TITLE_PATTERNS.some((re) => re.test(item.title || ""));
}

function isRetryable(err) {
  if (err.name === "AbortError") return true;
  if (err.status && RETRY_STATUSES.has(err.status)) return true;
  return /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(String(err.message));
}

function toItem(src, raw, now) {
  const publishedRaw = raw.isoDate || raw.pubDate || raw.published || raw.updated;
  const publishedDate = publishedRaw ? new Date(publishedRaw) : null;
  const published =
    publishedDate && !isNaN(publishedDate) ? publishedDate.toISOString() : null;

  let title = cleanText(raw.title || "Untitled");
  let source = src.source;
  let via;
  if (src.googleNews) {
    const publisher = googleNewsPublisher(raw);
    title = stripPublisherSuffix(title, publisher);
    source = publisher || src.source;
    via = src.source;
  }

  const item = {
    id: raw.guid || raw.link || `${source}-${title}`,
    title,
    link: safeLink(raw.link),
    description: src.googleNews
      ? ""
      : cleanText(raw.contentSnippet || raw.summary || raw.content || "").slice(0, 280),
    published,
    source,
    platform: src.platform || "Web",
    category: src.category,
    region: src.region,
    games: src.games || [],
  };
  if (via) item.via = via;
  if (published && now - new Date(published) > MAX_AGE_DAYS * 86400000) {
    item._tooOld = true;
  }
  return item;
}

async function fetchSource(src, { limiter, startedAt, now, debug }) {
  const host = src.useFlareSolverr ? "flaresolverr" : new URL(src.url).host;
  let attempts = 0;
  for (;;) {
    attempts++;
    try {
      let rawItems;
      const ytChannel = youtubeChannelId(src);
      if (ytChannel && process.env.YOUTUBE_API_KEY) {
        rawItems = await limiter("www.googleapis.com", () =>
          fetchYouTubeUploads(ytChannel, process.env.YOUTUBE_API_KEY)
        );
      } else {
        const xml = await limiter(host, () =>
          src.useFlareSolverr ? fetchXmlViaFlareSolverr(src.url) : fetchXml(src.url)
        );
        const feed = await parser.parseString(xml);
        rawItems = feed.items || [];
      }
      const all = rawItems.map((raw) => ({ raw, item: toItem(src, raw, now) }));
      const fresh = all.filter(({ item }) => !item._tooOld);
      const passed = fresh.filter(({ raw }) => matchesKeywords(raw, src.keywords));
      const kept = passed.map(({ item }) => item).filter((item) => !isBlocked(item));
      const rejected = debug
        ? fresh.filter((x) => !passed.includes(x)).slice(0, 8).map(({ item }) => item.title)
        : undefined;
      const newest = all
        .map(({ item }) => item.published)
        .filter(Boolean)
        .sort()
        .pop() || null;
      return {
        ok: true,
        source: src.source,
        platform: src.platform,
        fetched: rawItems.length,
        too_old: all.length - fresh.length,
        items: kept,
        newest_in_feed: newest,
        attempts,
        rejected,
      };
    } catch (err) {
      const elapsed = Date.now() - startedAt;
      const delay = RETRY_DELAYS_MS[attempts - 1];
      if (
        !src.useFlareSolverr &&
        delay !== undefined &&
        isRetryable(err) &&
        elapsed + delay < RETRY_BUDGET_MS
      ) {
        await sleep(delay + Math.floor(Math.random() * 400));
        continue;
      }
      let msg = String(err.message || err);
      if (err.name === "AbortError") {
        const t = src.useFlareSolverr ? FLARESOLVERR_TIMEOUT_MS : FETCH_TIMEOUT_MS;
        msg = `Timed out after ${t}ms`;
      }
      return {
        ok: false,
        source: src.source,
        platform: src.platform,
        url: src.url,
        note: src.note || null,
        error: msg.slice(0, 200),
        fetched: 0,
        too_old: 0,
        items: [],
        newest_in_feed: null,
        attempts,
      };
    }
  }
}

// ─── dedup ───────────────────────────────────────────────────────────────
// Group near-identical headlines from different Web sources published within
// 12 hours of each other into one item carrying `sources: []`.

const STORY_KEY_LEN = 60;
const MERGE_WINDOW_MS = 12 * 60 * 60 * 1000;
const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "but", "of", "in", "on", "at", "to", "for",
  "with", "is", "are", "was", "were", "be", "been", "by", "as", "from", "this",
  "that", "it", "its", "his", "her", "their", "our", "your",
]);

function storyKey(title) {
  if (!title) return "";
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP_WORDS.has(w))
    .join(" ")
    .slice(0, STORY_KEY_LEN);
}

function mergeDuplicateStories(items) {
  const groups = new Map();
  const out = [];
  for (const item of items) {
    const key = item.platform === "Web" ? storyKey(item.title) : "";
    if (!key || key.length < 20) {
      out.push(item);
      continue;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  for (const group of groups.values()) {
    if (group.length === 1) {
      out.push(group[0]);
      continue;
    }
    const dated = group
      .filter((it) => it.published)
      .sort((a, b) => new Date(a.published) - new Date(b.published));
    if (dated.length === 0) {
      out.push(...group);
      continue;
    }
    const earliest = dated[0];
    const inWindow = dated.filter(
      (it) => new Date(it.published) - new Date(earliest.published) <= MERGE_WINDOW_MS
    );
    const distinct = new Set(inWindow.map((it) => it.source));
    if (distinct.size < 2) {
      out.push(...group);
      continue;
    }
    out.push({
      ...earliest,
      sources: Array.from(distinct),
      merge_count: inWindow.length,
    });
    for (const it of group) if (!inWindow.includes(it)) out.push(it);
  }
  return out;
}

// ─── main ────────────────────────────────────────────────────────────────

// debug: include up to 8 filtered-out titles per source (`?debug=1`).
async function aggregate(sources = SOURCES, { debug = false } = {}) {
  const startedAt = Date.now();
  const now = new Date();
  const limiter = makeHostLimiter(PER_HOST_CONCURRENCY, HOST_CONCURRENCY);

  const settled = await Promise.all(
    sources.map((src) => fetchSource(src, { limiter, startedAt, now, debug }))
  );

  const seen = new Set();
  const deduped = [];
  for (const item of settled.flatMap((r) => r.items)) {
    delete item._tooOld;
    const key = (item.link || item.title || "").toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }

  const merged = mergeDuplicateStories(deduped);
  merged.sort((a, b) => {
    if (!a.published && !b.published) return 0;
    if (!a.published) return 1;
    if (!b.published) return -1;
    return new Date(b.published) - new Date(a.published);
  });

  const sourceStatus = settled.map((r) => ({
    source: r.source,
    platform: r.platform || null,
    ok: r.ok,
    fetched: r.fetched,
    too_old: r.too_old,
    count: r.items.length,
    newest_in_feed: r.newest_in_feed,
    attempts: r.attempts,
    ...(r.rejected ? { rejected_sample: r.rejected } : {}),
    error: r.error || null,
    note: r.note || null,
  }));

  const platformHealth = {};
  for (const s of sourceStatus) {
    const p = s.platform || "Web";
    if (!platformHealth[p]) platformHealth[p] = { ok: 0, fail: 0, total: 0 };
    platformHealth[p].total++;
    s.ok ? platformHealth[p].ok++ : platformHealth[p].fail++;
  }

  return {
    version: VERSION,
    generated_at: now.toISOString(),
    duration_ms: Date.now() - startedAt,
    max_age_days: MAX_AGE_DAYS,
    sources_total: sourceStatus.length,
    sources_ok: sourceStatus.filter((s) => s.ok).length,
    sources_empty: sourceStatus.filter((s) => s.ok && s.fetched === 0).length,
    items_total: merged.length,
    items_pre_merge: deduped.length,
    stories_merged: merged.filter((it) => it.sources).length,
    platform_health: platformHealth,
    source_status: sourceStatus,
    items: merged,
  };
}

module.exports = {
  aggregate,
  VERSION,
  MAX_AGE_DAYS,
  // exported for tests
  matchesKeywords,
  safeLink,
  cleanText,
  unwrapBrowserXml,
  googleNewsPublisher,
  stripPublisherSuffix,
  storyKey,
  mergeDuplicateStories,
  makeHostLimiter,
  toItem,
  isBlocked,
  youtubeChannelId,
  youtubeItemsToRaw,
};
