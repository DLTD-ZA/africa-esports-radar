// Vercel serverless function: aggregates every source in api/sources.js and
// returns JSON. Edge-cached for 1 hour with stale-while-revalidate.
// The fetching, filtering and dedup logic lives in api/_lib/aggregate.js.

const { aggregate } = require("./_lib/aggregate");

module.exports = async (req, res) => {
  const debug = (req.query && req.query.debug) === "1";
  const payload = await aggregate(undefined, { debug });
  res.setHeader(
    "Cache-Control",
    "public, s-maxage=3600, stale-while-revalidate=86400"
  );
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(200).send(JSON.stringify(payload));
};
