// Vercel serverless function: health check for uptime monitoring.
//
// Returns 200 when the feed is healthy and 503 when it isn't, so a plain
// HTTP monitor (UptimeRobot, Better Stack, …) can alert on it. Unhealthy means
// any of:
//   - fewer than MIN_OK_RATIO of sources answered
//   - no item newer than MAX_SILENCE_HOURS across all sources
//   - a "critical" source group (e.g. FlareSolverr) is entirely down
//
// Cached for 15 minutes at the edge so monitors don't hammer every source.

const { aggregate } = require("./_lib/aggregate");
const { SOURCES } = require("./sources");

const MIN_OK_RATIO = 0.8;
const MAX_SILENCE_HOURS = 48;

module.exports = async (req, res) => {
  const data = await aggregate();
  const problems = [];

  const ratio = data.sources_total ? data.sources_ok / data.sources_total : 0;
  if (ratio < MIN_OK_RATIO) {
    problems.push(
      `only ${data.sources_ok}/${data.sources_total} sources working (need ${Math.round(
        MIN_OK_RATIO * 100
      )}%)`
    );
  }

  const newest = data.items.find((it) => it.published);
  const silenceHours = newest
    ? (Date.now() - new Date(newest.published)) / 3600000
    : Infinity;
  if (silenceHours > MAX_SILENCE_HOURS) {
    problems.push(`no new item in ${MAX_SILENCE_HOURS}h`);
  }

  const flareSources = new Set(
    SOURCES.filter((s) => s.useFlareSolverr).map((s) => s.source)
  );
  const flareStatus = data.source_status.filter((s) => flareSources.has(s.source));
  if (flareStatus.length && flareStatus.every((s) => !s.ok)) {
    problems.push(`FlareSolverr down: ${flareStatus[0].error}`);
  }

  const failing = data.source_status
    .filter((s) => !s.ok)
    .map((s) => ({ source: s.source, error: s.error }));
  const empty = data.source_status
    .filter((s) => s.ok && s.fetched === 0)
    .map((s) => s.source);

  const healthy = problems.length === 0;
  res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=300");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(healthy ? 200 : 503).send(
    JSON.stringify({
      status: healthy ? "ok" : "degraded",
      problems,
      version: data.version,
      generated_at: data.generated_at,
      sources_ok: data.sources_ok,
      sources_total: data.sources_total,
      newest_item: newest ? newest.published : null,
      failing,
      empty_feeds: empty,
    })
  );
};
