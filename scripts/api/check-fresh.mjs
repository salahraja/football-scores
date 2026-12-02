// Fails when a source has stalled: any current league or tournament season with games more than three days past and no result (meta.json `overdue`).
// With --built-within <hours> it also fails when the build itself is older than that: a site that stops rebuilding shows no late
// results for days (2026-11-28 to 12-02: the rebuild hook's secret was gone and Serie A's Matchday 13 stayed unscored).
// Not part of the site build (a failed api build publishes no league pages at all); run it from a schedule or a monitor.
//   node scripts/api/check-fresh.mjs [public/api/v1/meta.json | https://.../api/v1/meta.json] [--built-within 12]
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** One line per current league season with late results; empty when every league is up to date. */
export function check(meta) {
  const problems = [];
  for (const [league, seasons] of [...Object.entries(meta.leagues), ...Object.entries(meta.tournaments ?? {})]) {
    const current = Object.keys(seasons).sort().at(-1);
    const s = seasons[current];
    if (s.overdue > 0) problems.push(`${league} ${current}: ${s.overdue} results more than 3 days late (newest result ${s.lastResult})`);
  }
  return problems;
}

/** One line when the build is older than `hours` (or has no usable time); empty when it is recent. */
export function built(meta, now = new Date(), hours = 12) {
  const at = Date.parse(meta.generatedAt ?? "");
  if (Number.isNaN(at)) return ["the site has no build time (generatedAt)"];
  const age = Math.floor((now.getTime() - at) / 3_600_000);
  return age > hours ? [`the site was last built ${meta.generatedAt}, ${age} hours ago (expected within ${hours})`] : [];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const w = args.indexOf("--built-within");
  const hours = w >= 0 ? Number(args.splice(w, 2)[1]) : null;
  const from = args[0] ?? "public/api/v1/meta.json";
  const meta = /^https:\/\//.test(from)
    ? await (await fetch(from, { signal: AbortSignal.timeout(20_000) })).json()
    : JSON.parse(readFileSync(from, "utf8"));
  const problems = [...(hours === null ? [] : built(meta, new Date(), hours)), ...check(meta)];
  for (const p of problems) console.error(p);
  console.log(problems.length ? `api:check: ${problems.length} problem(s)` : "api:check: every league is up to date");
  process.exit(problems.length ? 1 : 0);
}
