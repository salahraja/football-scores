// Download each league's, cup's and international's finished games from ESPN's football feeds and save our own summary of each
// (espn.mjs) into data/espn/<season>/<league or tournament>/<espn id>.json for scripts/api/build.mjs. Salah's decision, 25 November
// 2026: use the feeds while golboard has no customers (ESPN's terms allow personal use only; docs/api.md). So we ask as little as we
// can, from the build only, never from a visitor's browser:
//   - one scoreboard per competition per day, from the day after the newest day fully saved (recent.json) to today: at least the last
//     `days` days, at most `catchUp` (a fixed window lost the 28-29 Nov 2026 weekend everywhere when GitHub skipped builds);
//   - for a game not saved yet, its summary and its plays (two pages), once, at least six hours after kick-off (the plays are still
//     corrected for about two hours after the final whistle);
//   - at most `max` games a run, one request at a time with a pause between;
//   - when `history` is given (the build does: Salah, 2026-11-28, "Do both"), every competition's older games too (the cups since
//     2026-12-05): one list of the games from `history.from` (the season's first day) to just before the recent days (ESPN's core API),
//     then each game not saved yet, at most `history.max` a run; a competition all saved is marked done in <out>/history.json and
//     asked nothing more;
//   - and, for a game saved before its team stats were kept (2026-11-28), its summary once more (one page), at most `backfill` a run,
//     the stats written in (null when ESPN has none, so it is never asked again).
//   - the competitions kept for the goals index only (data/api/espn-only.json: Saudi Pro League, Coppa Italia, AFC Champions League,
//     internationals), not shown on the site; and an earlier season once (`history.until`, `light`: see the command line below).
// No game of Israel's team is saved. A failed download is reported and skipped; it never throws, so a build never stops for it. Node only, no dependencies.
//   node scripts/api/fetch-espn.mjs [--out data/espn] [--season 2026-27] [--days 3] [--history 2026-08-01]
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { leagues, tournaments } from "./config.mjs";
import { reduceMatch, teamStats } from "./espn.mjs";

const SITE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const CORE = "https://sports.core.api.espn.com/v2/sports/soccer/leagues";
const AGENT = "Mozilla/5.0 (site-check)";
const SETTLE = 6 * 3_600_000;
const DAY = 86_400_000;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// a game of Israel's team or of an Israeli club is never saved (tournaments.json `hide`; Salah: Israel is left out of golboard). The
// European cups list Israeli clubs, and past seasons have no country list, so clubs are known by these words in the team's name, the
// same as the goals index's HIDDEN_TEAM (scripts/api/goals.mjs, #115); one shared constant once both are merged.
export const HIDDEN = /(israel|maccabi|hapoel|beitar|bnei|ironi|ashdod|kiryat|sektzia)/i;

/** The competitions saved for the goals index only, not shown on the site (data/api/espn-only.json): Saudi Pro League, Coppa Italia,
 *  AFC Champions League, the internationals. Each takes the run's season. */
export const espnOnly = () => JSON.parse(readFileSync(join(ROOT, "data/api/espn-only.json"), "utf8")).competitions;

async function get(url, fetchFn, wait) {
  await wait();
  const res = await fetchFn(url, { headers: { "User-Agent": AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { reason: `HTTP ${res.status}` });
  return res.json();
}

export async function fetchMatches({ out, season = "2026-27", now = new Date(), days = 3, ids = [...leagues(), ...tournaments(), ...espnOnly()].map((l) => l.id),
  max = 40, backfill = 30, history = null, catchUp = 30, light = false, goalsOnly = true, stopAfter = 10, fetchFn = fetch, wait = () => new Promise((r) => setTimeout(r, 700)) } = {}) {
  const report = { saved: [], kept: [], later: 0, backfilled: [] };
  // `stopAfter` failed requests in a row stop the whole run: a refusal from ESPN must not become thousands of failing requests (the
  // one-time load back to 2021-22 is ~23,000). report.stopped says why; a success starts the count again.
  let streak = 0;
  const ask = async (url) => {
    if (report.stopped) throw Object.assign(new Error("stopped"), { reason: "stopped" });
    try {
      const body = await get(url, fetchFn, wait);
      streak = 0;
      return body;
    } catch (e) {
      if (++streak >= stopAfter) report.stopped = `${stopAfter} requests in a row failed, the last with ${e?.reason ?? e?.name ?? "an error"}; stopped there`;
      throw e;
    }
  };
  const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
  const shift = (day, n) => dayOf(Date.parse(`${day}T00:00:00Z`) + n * DAY);
  const settled = (ev) => Date.parse(ev.date) + SETTLE <= now.getTime();
  /** Save one finished, settled game of a league not saved yet; true when saved, false when it failed (reported). */
  const save = async (league, ev, into) => {
    const target = join(out, league.season, league.id, `${ev.id}.json`);
    try {
      const summary = await ask(`${SITE}/${league.espn}/summary?event=${ev.id}`);
      const comp = summary.header?.competitions?.[0];
      if ((comp?.competitors ?? []).some((c) => HIDDEN.test(c.team?.displayName ?? ""))) return true;  // done, not kept
      // a game from the core API's list comes without its status: one never played (postponed, cancelled) is done, not kept
      if (comp?.status?.type?.completed === false) return true;
      const pages = [];
      // light, and every goals-only competition: the goals, cards and lineups are all in the summary; the plays only add the
      // shots and touches a game page shows, and a goals-only competition has no game page
      if (!light && !league.goalsOnly) {
        const base = `${CORE}/${league.espn}/events/${ev.id}/competitions/${ev.id}/plays?limit=1000`;
        const first = await ask(`${base}&page=1`);
        pages.push(first);
        for (let p = 2; p <= (first.pageCount ?? 1); p++) pages.push(await ask(`${base}&page=${p}`));
      }
      const match = reduceMatch(summary, pages);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(`${target}.tmp`, JSON.stringify(match));
      renameSync(`${target}.tmp`, target);
      into.push(`${league.id}/${ev.id}`);
      return true;
    } catch (e) {
      report.kept.push(`${league.id}/${ev.id} (${e?.reason ?? e?.name ?? "error"})`);
      return false;
    }
  };
  // the leagues in `season`; each cup and international in its own (tournaments.json); the goals-only ones (espn-only.json) in `season`.
  // An earlier season (history.until) puts every competition in `season` and asks only for its older games.
  const past = Boolean(history?.until);
  const comps = [...leagues().map((l) => ({ ...l, season })), ...tournaments().map((t) => (past ? { ...t, season } : t)), ...(goalsOnly ? espnOnly().map((c) => ({ ...c, season, goalsOnly: true })) : [])]
    .filter((l) => l.espn && ids.includes(l.id));
  if (!past) await recent(comps);
  if (history) await walkBack(comps);
  // games saved before the stats were kept: one summary each, at most `backfill` a run
  for (const league of comps) {
    if (report.stopped) break;
    const dir = join(out, league.season, league.id);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
      if (report.backfilled.length >= backfill) break;
      const path = join(dir, file);
      let game;
      try { game = JSON.parse(readFileSync(path, "utf8")); } catch { continue; }
      if ("stats" in game) continue;
      try {
        const summary = await ask(`${SITE}/${league.espn}/summary?event=${file.slice(0, -5)}`);
        writeFileSync(`${path}.tmp`, JSON.stringify({ ...game, stats: teamStats(summary) }));
        renameSync(`${path}.tmp`, path);
        report.backfilled.push(`${league.id}/${file.slice(0, -5)}`);
      } catch (e) {
        report.kept.push(`${league.id}/${file.slice(0, -5)} stats (${e?.reason ?? e?.name ?? "error"})`);
      }
    }
  }
  return report;

  /** The recent days, from the day after the newest one fully saved (recent.json) to today, at most `catchUp` days back and never fewer
   *  than `days`. A fixed window lost the 28-29 Nov 2026 weekend in every league when GitHub skipped the builds that would have covered
   *  it. A day is fully saved when it ended over six hours ago and every finished game of it is saved; the cursor stops at the first that is not. */
  async function recent(list) {
    const file = join(out, "recent.json");
    let through = {};
    try { through = JSON.parse(readFileSync(file, "utf8")); } catch { /* first run */ }
    const today = dayOf(now.getTime());
    for (const league of list) {
      if (report.stopped) break;
      const key = `${league.season}/${league.id}`;
      let start = through[key] ? shift(through[key], 1) : shift(today, -(days - 1));
      if (start > shift(today, -(days - 1))) start = shift(today, -(days - 1));
      if (start < shift(today, -(catchUp - 1))) start = shift(today, -(catchUp - 1));
      let cursor = through[key] && through[key] >= shift(start, -1) ? through[key] : shift(start, -1);
      let running = true;
      for (let day = start; day <= today && !report.stopped; day = shift(day, 1)) {
        let events;
        try {
          events = (await ask(`${SITE}/${league.espn}/scoreboard?dates=${day.replace(/-/g, "")}`)).events ?? [];
        } catch (e) {
          report.kept.push(`${league.id} ${day} (${e?.reason ?? e?.name ?? "error"})`);
          running = false;
          continue;
        }
        let whole = Date.parse(`${shift(day, 1)}T00:00:00Z`) + SETTLE <= now.getTime();
        for (const ev of events) {
          if (!ev.status?.type?.completed) continue;  // postponed or not played: nothing to save that day
          if (!settled(ev)) { whole = false; continue; }
          if (existsSync(join(out, league.season, league.id, `${ev.id}.json`))) continue;
          if (report.saved.length >= max) { report.later += 1; whole = false; continue; }
          if (!(await save(league, ev, report.saved))) whole = false;
        }
        if (running && whole && day > cursor) cursor = day;
        else if (!whole) running = false;
      }
      through[key] = cursor;
    }
    mkdirSync(out, { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(through, null, 1));
    renameSync(`${file}.tmp`, file);
  }

  /** The older games of every competition, from `history.from` to the day before the recent window (or to `history.until`, an earlier
   *  season's last day): ESPN's core API lists every game in that range in one request, and each one not saved yet is fetched, at most
   *  `history.max` a run. Until 2026-12-05 this walked back one scoreboard a day, leagues only: ~125 requests per league-season, most for
   *  days without a game. A competition whose games are all saved is marked done in history.json (its first day) and asked nothing more. */
  async function walkBack(list) {
    const file = join(out, "history.json");
    let done = {};
    try { done = JSON.parse(readFileSync(file, "utf8")); } catch { /* first run */ }
    report.history = { saved: [], done: [], later: 0 };
    const end = history.until ?? shift(dayOf(now.getTime()), -days);
    for (const league of list) {
      if (report.stopped) break;
      const key = `${league.season}/${league.id}`;
      if (done[key] && done[key] <= history.from) { report.history.done.push(league.id); continue; }
      if (end < history.from) continue;
      let ids = [];
      try {
        const base = `${CORE}/${league.espn}/events?dates=${history.from.replace(/-/g, "")}-${end.replace(/-/g, "")}&limit=1000`;
        const first = await ask(base);
        const pages = [first];
        for (let p = 2; p <= (first.pageCount ?? 1); p++) pages.push(await ask(`${base}&page=${p}`));
        ids = pages.flatMap((page) => page.items ?? []).map((item) => item.$ref?.match(/\/events\/(\d+)/)?.[1]).filter(Boolean);
      } catch (e) {
        report.kept.push(`${league.id} older games (${e?.reason ?? e?.name ?? "error"})`);
        continue;
      }
      let whole = true;
      for (const id of ids) {
        if (report.stopped) { whole = false; break; }
        if (existsSync(join(out, league.season, league.id, `${id}.json`))) continue;
        if (report.history.saved.length >= history.max) { report.history.later += 1; whole = false; continue; }
        if (!(await save(league, { id }, report.history.saved))) whole = false;
      }
      if (whole) { done[key] = history.from; report.history.done.push(league.id); }
    }
    mkdirSync(out, { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(done, null, 1));
    renameSync(`${file}.tmp`, file);
  }
}

/** What one run asks for, from the command line, then the environment (2026-12-16). Which build sets what:
 *  - ESPN_HISTORY (the season's first day): the older games too, at most ESPN_HISTORY_MAX a run (100). Both builds: Netlify's
 *    (netlify.toml), for the site's game pages, and the Pages build (api-pages.yml), whose copy the app reads.
 *  - ESPN_GOALS_ONLY=off: nothing about the competitions kept for the goals index only (espn-only.json). Netlify's build sets it:
 *    the site shows none of them, and its build minutes are counted (300 a month on the free plan; walking them back took 5 of one
 *    build's 8 minutes, with 631 games left). The Pages build, whose minutes are free, fetches them. */
export function options(argv = [], env = {}) {
  const arg = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = arg("history", env.ESPN_HISTORY || ""), until = arg("until", "");
  const max = Number(arg("history-max", env.ESPN_HISTORY_MAX || "100"));
  return { season: arg("season", "2026-27"), days: Number(arg("days", "3")), light: argv.includes("--light"),
    goalsOnly: env.ESPN_GOALS_ONLY !== "off",
    history: day.test(from) ? { from, max: Number.isInteger(max) && max > 0 ? max : 100, ...(day.test(until) ? { until } : {}) } : null };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  // An earlier season, once (the goals index back to 2021-22): --until its last day; --history-max lifts the per-run limit; --light
  // leaves out the plays (shots and touches), halving the requests, since the goals, cards and lineups are in the summary. E.g.
  //   node scripts/api/fetch-espn.mjs --season 2024-25 --history 2024-07-01 --until 2025-06-30 --history-max 20000 --light
  // About 4,300 games a season at ~0.8 s a request: ~1 h light, ~2 h with the plays. Resumable: saved games are skipped.
  const set = options(process.argv.slice(2), process.env);
  const report = await fetchMatches({ out: arg("out", join(root, "data/espn")), ...set });
  console.log(`espn: saved ${report.saved.length}${report.backfilled.length ? `, stats added to ${report.backfilled.length}` : ""}${report.later ? `, ${report.later} left for the next run` : ""}${report.history ? `; history: saved ${report.history.saved.length}${report.history.later ? `, ${report.history.later} left` : ""}, done ${report.history.done.length ? report.history.done.join(" ") : "none yet"}` : ""}${report.kept.length ? `; skipped ${report.kept.join(", ")}` : ""}`);
  // the one-time load (--until) exits 3 when stopped, so its loop over seasons stops too; a build never fails for ESPN (api:fetch is a && chain)
  if (report.stopped) { console.error(`espn: ${report.stopped}`); if (set.history?.until) process.exitCode = 3; }
}
