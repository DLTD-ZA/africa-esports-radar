const test = require("node:test");
const assert = require("node:assert/strict");
const {
  matchesKeywords,
  safeLink,
  unwrapBrowserXml,
  googleNewsPublisher,
  stripPublisherSuffix,
  mergeDuplicateStories,
  makeHostLimiter,
  toItem,
  MAX_AGE_DAYS,
} = require("../api/_lib/aggregate");
const { AFRICA_KEYWORDS, ESPORTS_KEYWORDS } = require("../api/sources");

test("keywords match at a word start, not inside other words", () => {
  assert.ok(matchesKeywords({ title: "ATK win the final" }, ["atk"]));
  assert.ok(!matchesKeywords({ title: "Batkid returns" }, ["atk"]));
  assert.ok(matchesKeywords({ title: "SA esports grows" }, ["esport"]));
});

test("keywords only look at the title and start of the summary", () => {
  const footer = "x ".repeat(1000) + "esports";
  assert.ok(!matchesKeywords({ title: "New phone", contentSnippet: footer }, ESPORTS_KEYWORDS));
});

test("keyword groups need a match from every group", () => {
  const groups = [AFRICA_KEYWORDS, ESPORTS_KEYWORDS];
  assert.ok(!matchesKeywords({ title: "My new build from Nigeria" }, groups));
  assert.ok(matchesKeywords({ title: "Nigeria qualifies for the esports world cup" }, groups));
});

test("the bare football phrase 'africa cup' is not an Africa keyword", () => {
  assert.ok(!AFRICA_KEYWORDS.includes("africa cup"));
});

test("safeLink only allows http and https", () => {
  assert.equal(safeLink("javascript:alert(1)"), "");
  assert.equal(safeLink("not a url"), "");
  assert.equal(safeLink("https://example.com/a"), "https://example.com/a");
});

test("unwrapBrowserXml pulls XML out of Chromium's <pre> wrapper", () => {
  const html = '<html><body><pre>&lt;rss&gt;&lt;channel&gt;&lt;/channel&gt;&lt;/rss&gt;</pre></body></html>';
  assert.equal(unwrapBrowserXml(html), "<rss><channel></channel></rss>");
  assert.equal(unwrapBrowserXml("<?xml version='1.0'?><rss/>"), "<?xml version='1.0'?><rss/>");
});

test("Google News items are credited to the publisher", () => {
  const raw = { title: "Mettlestate announces 2027 season - MyBroadband", gnSource: { _: "MyBroadband", $: { url: "https://mybroadband.co.za" } } };
  assert.equal(googleNewsPublisher(raw), "MyBroadband");
  assert.equal(stripPublisherSuffix(raw.title, "MyBroadband"), "Mettlestate announces 2027 season");
  const item = toItem({ source: "Google News: Mettlestate", googleNews: true, category: "news", region: "sa" }, { ...raw, link: "https://news.google.com/x", isoDate: new Date().toISOString() }, new Date());
  assert.equal(item.source, "MyBroadband");
  assert.equal(item.via, "Google News: Mettlestate");
  assert.equal(item.title, "Mettlestate announces 2027 season");
});

test("items older than the cut-off are flagged", () => {
  const old = new Date(Date.now() - (MAX_AGE_DAYS + 1) * 86400000).toISOString();
  const item = toItem({ source: "X", category: "news", region: "sa" }, { title: "t", link: "https://a.b", isoDate: old }, new Date());
  assert.equal(item._tooOld, true);
});

test("same story from two outlets within 12h is merged", () => {
  const t = "Mettlestate confirms R1 million prize pool for 2027 season";
  const items = [
    { title: t, platform: "Web", source: "A", published: "2026-12-20T08:00:00Z" },
    { title: t, platform: "Web", source: "B", published: "2026-12-20T10:00:00Z" },
  ];
  const out = mergeDuplicateStories(items);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].sources, ["A", "B"]);
});

test("host limiter caps concurrent requests per host", async () => {
  const run = makeHostLimiter(2);
  let active = 0;
  let peak = 0;
  const job = () => run("h", async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 10));
    active--;
  });
  await Promise.all([job(), job(), job(), job(), job()]);
  assert.equal(peak, 2);
});

test("prediction-market spam from search feeds is blocked", () => {
  const { isBlocked } = require("../api/_lib/aggregate");
  assert.ok(isBlocked({ source: "Robinhood", title: "South Africa vs. Greece Esports Prediction Market" }));
  assert.ok(!isBlocked({ source: "ITWeb", title: "rAge Nation highlights growth of SA's eSports industry" }));
});

test("host limiter honours per-host caps", async () => {
  const run = makeHostLimiter(3, { slow: 1 });
  let active = 0;
  let peak = 0;
  const job = () => run("slow", async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
  });
  await Promise.all([job(), job(), job()]);
  assert.equal(peak, 1);
});

test("YouTube channel ids map to the uploads playlist and API items convert", () => {
  const { youtubeChannelId, youtubeItemsToRaw } = require("../api/_lib/aggregate");
  const src = { platform: "YouTube", url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCgaDrFvLQXyo7Joqu_XLEZg" };
  assert.equal(youtubeChannelId(src), "UCgaDrFvLQXyo7Joqu_XLEZg");
  assert.equal(youtubeChannelId({ platform: "Web", url: src.url }), null);
  const raw = youtubeItemsToRaw([
    { snippet: { title: "Final", description: "d", publishedAt: "2026-12-20T10:00:00Z", resourceId: { videoId: "abc" } }, contentDetails: { videoPublishedAt: "2026-12-20T09:00:00Z" } },
    { snippet: { title: "Deleted video" } },
  ]);
  assert.equal(raw.length, 1);
  assert.equal(raw[0].link, "https://www.youtube.com/watch?v=abc");
  assert.equal(raw[0].isoDate, "2026-12-20T09:00:00Z");
});
