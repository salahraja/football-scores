// The stale-data alarm: is the data people SEE fresh? It reads the published meta.json (when the API was built) and today.json (is there
// a game today), on both places the site's data is published, so it fires however the build failed. Nothing here depends on a build
// running: on 2026-11-28 the data stopped for six days (Pages switched off, the build hook secret missing) and check-fresh.mjs, which
// runs only inside a build, never ran. GitHub also skips most scheduled runs on this repo (12 Pages runs a day asked for, 1 to 3 run),
// so this runs from two clocks: an hourly workflow (.github/workflows/stale-data.yml) and /api/fresh for an outside monitor.
//   node scripts/api/freshness.mjs            # exit 1 and a report when either site is stale
import { pathToFileURL } from "node:url";

// One limit for every day, for now (Salah, 2026-12-23). A game day should be 8 hours, but GitHub starts one or two refreshes a day here: in the
// 14 days to 2026-12-23 a published copy was over 8 hours old about a third of the time, so 8 would have cried wolf on most game days. Put
// matchDay back to 8 once the refreshes run on time.
export const LIMIT_HOURS = { matchDay: 26, otherDay: 26 };
export const SITES = { netlify: "https://football-scores-salah.netlify.app", pages: "https://salahraja.github.io/football-scores" };
const AGENT = "Mozilla/5.0 (site-check)";

/** A game today or yesterday (UTC) in the site's own day list. A list that cannot be read counts as a game day: the stricter limit. */
export function isMatchDay(today, now) {
  const games = today?.matches;
  if (!Array.isArray(games)) return true;
  const day = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  return games.some((m) => typeof m?.date === "string" && (m.date === day || m.date === yesterday));
}

/** {ok, ageHours, limitHours, matchDay, generatedAt, reason} for one site's meta.json and today.json. */
export function verdict(meta, today, now) {
  const matchDay = isMatchDay(today, now);
  const limitHours = matchDay ? LIMIT_HOURS.matchDay : LIMIT_HOURS.otherDay;
  const generatedAt = typeof meta?.generatedAt === "string" ? meta.generatedAt : null;
  const at = generatedAt ? Date.parse(generatedAt) : NaN;
  if (!Number.isFinite(at)) return { ok: false, ageHours: null, limitHours, matchDay, generatedAt, reason: "meta.json has no readable generatedAt" };
  const ageHours = Math.round(((now.getTime() - at) / 3_600_000) * 10) / 10;
  if (ageHours < -0.25) return { ok: false, ageHours, limitHours, matchDay, generatedAt, reason: `generatedAt is in the future (${generatedAt})` };
  const ok = ageHours <= limitHours;
  return { ok, ageHours, limitHours, matchDay, generatedAt, reason: `${Math.round(ageHours)} hours old (limit ${limitHours}${matchDay ? ", a game day" : ""})` };
}

async function readJSON(url, get) {
  const r = await get(url, { headers: { "User-Agent": AGENT, "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.json();
}

/** One site's verdict, read live. A site that cannot be read is not fresh. */
export async function checkSite(site, base, now = new Date(), get = fetch) {
  let meta;
  try {
    meta = await readJSON(`${base}/api/v1/meta.json`, get);
  } catch (e) {
    return { site, ok: false, ageHours: null, limitHours: LIMIT_HOURS.matchDay, matchDay: true, generatedAt: null, reason: `could not read meta.json: ${String(e?.message ?? e).slice(0, 160)}` };
  }
  const today = await readJSON(`${base}/api/v1/today.json`, get).catch(() => null);
  return { site, ...verdict(meta, today, now) };
}

export const checkAll = (now = new Date(), get = fetch) => Promise.all(Object.entries(SITES).map(([site, base]) => checkSite(site, base, now, get)));

/** The text for the workflow log and the GitHub issue. */
export function report(results) {
  const lines = results.map((r) => `- ${r.site}: ${r.ok ? "fresh" : "STALE"}, ${r.reason}${r.generatedAt ? ` (generatedAt ${r.generatedAt})` : ""}`);
  if (results.every((r) => r.ok)) return lines.join("\n");
  return [...lines, "",
    "What to look at:",
    "- netlify stale: the 'Rebuild the site' workflow runs and its NETLIFY_BUILD_HOOK secret; the latest deploy in Netlify.",
    "- pages stale: the 'Football API on Pages' workflow runs; Settings > Pages > Source must be GitHub Actions.",
    "- both stale: a source outage keeps the old copy on purpose; check the build logs for a failed fetch.",
    "GitHub often skips scheduled runs here; running the workflow by hand (Actions > Run workflow) refreshes the data."].join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const results = await checkAll();
  console.log(report(results));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
