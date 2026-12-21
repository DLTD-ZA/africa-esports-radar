const test = require("node:test");
const assert = require("node:assert/strict");
const { SOURCES } = require("../api/sources");

const CATEGORIES = new Set(["news", "results", "community", "video", "announcement", "tournament", "team-update"]);
const REGIONS = new Set(["sa", "africa", "global"]);

test("every source has the required fields", () => {
  for (const s of SOURCES) {
    assert.ok(s.source, `missing name: ${s.url}`);
    assert.doesNotThrow(() => new URL(s.url), `bad url: ${s.source}`);
    assert.ok(new URL(s.url).protocol === "https:", `not https: ${s.source}`);
    assert.ok(CATEGORIES.has(s.category), `bad category on ${s.source}: ${s.category}`);
    assert.ok(REGIONS.has(s.region), `bad region on ${s.source}: ${s.region}`);
    assert.ok(Array.isArray(s.games) && s.games.length, `no games on ${s.source}`);
  }
});

test("source names and urls are unique", () => {
  const names = SOURCES.map((s) => s.source);
  const urls = SOURCES.map((s) => s.url);
  assert.equal(new Set(names).size, names.length, "duplicate source name");
  assert.equal(new Set(urls).size, urls.length, "duplicate source url");
});

test("keyword lists are non-empty strings or lists of them", () => {
  for (const s of SOURCES) {
    if (!s.keywords) continue;
    const groups = Array.isArray(s.keywords[0]) ? s.keywords : [s.keywords];
    for (const g of groups) {
      assert.ok(g.length > 0, `empty keyword group on ${s.source}`);
      for (const kw of g) assert.equal(typeof kw, "string", `non-string keyword on ${s.source}`);
    }
  }
});
