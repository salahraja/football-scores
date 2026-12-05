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
//     2026-12-05), walking back from just before
//     the recent days `history.days` days a run, at most `history.max` games a run, to `history.from` (the season's first day), how
//     far it got kept in <out>/history.json, so it carries on next build and asks nothing more once it is there;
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
// a game of Israel's team is never saved (tournaments.json `hide`; Salah: Israel is left out of golboard)
const HIDDEN = /\bisrael\b/i;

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
  max = 40, backfill = 30, history = null, catchUp = 30, light = false, fetchFn = fetch, wait = () => new Promise((r) => setTimeout(r, 700)) } = {}) {
  const report = { saved: [], kept: [], later: 0, backfilled: [] };
  const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
  const shift = (day, n) => dayOf(Date.parse(`${day}T00:00:00Z`) + n * DAY);
  const settled = (ev) => Date.parse(ev.date) + SETTLE <= now.getTime();
  /** Save one finished, settled game of a league not saved yet; true when saved, false when it failed (reported). */
  const save = async (league, ev, into) => {
    const target = join(out, league.season, league.id, `${ev.id}.json`);
    try {
      const summary = await get(`${SITE}/${league.espn}/summary?event=${ev.id}`, fetchFn, wait);
      if ((summary.header?.competitions?.[0]?.competitors ?? []).some((c) => HIDDEN.test(c.team?.displayName ?? ""))) return true;  // done, not kept
      const pages = [];
      if (!light) {  // light: the goals, cards and lineups are all in the summary; the plays only add shots and touches
        const base = `${CORE}/${league.espn}/events/${ev.id}/competitions/${ev.id}/plays?limit=1000`;
        const first = await get(`${base}&page=1`, fetchFn, wait);
        pages.push(first);
        for (let p = 2; p <= (first.pageCount ?? 1); p++) pages.push(await get(`${base}&page=${p}`, fetchFn, wait));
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
  const comps = [...leagues().map((l) => ({ ...l, season })), ...tournaments().map((t) => (past ? { ...t, season } : t)), ...espnOnly().map((c) => ({ ...c, season }))]
    .filter((l) => l.espn && ids.includes(l.id));
  if (!past) await recent(comps);
  if (history) await walkBack(comps);
  // games saved before the stats were kept: one summary each, at most `backfill` a run
  for (const league of comps) {
    const dir = join(out, league.season, league.id);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
      if (report.backfilled.length >= backfill) break;
      const path = join(dir, file);
      let game;
      try { game = JSON.parse(readFileSync(path, "utf8")); } catch { continue; }
      if ("stats" in game) continue;
      try {
        const summary = await get(`${SITE}/${league.espn}/summary?event=${file.slice(0, -5)}`, fetchFn, wait);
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
      const key = `${league.season}/${league.id}`;
      let start = through[key] ? shift(through[key], 1) : shift(today, -(days - 1));
      if (start > shift(today, -(days - 1))) start = shift(today, -(days - 1));
      if (start < shift(today, -(catchUp - 1))) start = shift(today, -(catchUp - 1));
      let cursor = through[key] && through[key] >= shift(start, -1) ? through[key] : shift(start, -1);
      let running = true;
      for (let day = start; day <= today; day = shift(day, 1)) {
        let events;
        try {
          events = (await get(`${SITE}/${league.espn}/scoreboard?dates=${day.replace(/-/g, "")}`, fetchFn, wait)).events ?? [];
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

  /** The older games of every competition: from the day before the oldest one walked (or before the recent days), back `history.days` days, to
   *  `history.from`. A league stops at a day it could not finish (a failed scoreboard or game, or the run's `history.max` reached), so
   *  that day is walked again next run; the cursor in history.json is the oldest day fully done. */
  async function walkBack(comps) {
    const file = join(out, "history.json");
    let done = {};
    try { done = JSON.parse(readFileSync(file, "utf8")); } catch { /* first run */ }
    report.history = { saved: [], done: [], later: 0 };
    for (const league of comps) {
      const key = `${league.season}/${league.id}`;
      // an earlier season starts from its last day (history.until); the current one from just before the recent days
      let oldest = done[key] ?? (history.until ? shift(history.until, 1) : dayOf(now.getTime() - (days - 1) * DAY));
      for (let n = 0; n < history.days && oldest > history.from; n++) {
        const day = dayOf(Date.parse(`${oldest}T00:00:00Z`) - 86_400_000);
        let events;
        try {
          events = (await get(`${SITE}/${league.espn}/scoreboard?dates=${day.replace(/-/g, "")}`, fetchFn, wait)).events ?? [];
        } catch (e) {
          report.kept.push(`${league.id} ${day} (${e?.reason ?? e?.name ?? "error"})`);
          break;
        }
        const todo = events.filter((ev) => ev.status?.type?.completed && settled(ev) && !existsSync(join(out, league.season, league.id, `${ev.id}.json`)));
        let finished = true;
        for (const ev of todo) {
          if (report.history.saved.length >= history.max) { report.history.later += 1; finished = false; continue; }
          if (!(await save(league, ev, report.history.saved))) finished = false;
        }
        if (!finished) break;
        oldest = day;
      }
      done[key] = oldest;
      if (oldest <= history.from) report.history.done.push(league.id);
    }
    mkdirSync(out, { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(done, null, 1));
    renameSync(`${file}.tmp`, file);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  // the walk back through the season: on for Netlify's build only (netlify.toml sets ESPN_HISTORY to the season's first day), whose
  // build cache keeps data/espn; about 20 days and 100 games a build at the same pace
  // An earlier season, once (the goals index back to 2021-22): --until its last day; --history-days and --history-max lift the per-run
  // limits; --light leaves out the plays (shots and touches), halving the requests, since the goals and cards are in the summary. E.g.
  //   node scripts/api/fetch-espn.mjs --season 2024-25 --history 2024-07-01 --until 2025-06-30 --history-days 366 --history-max 20000 --light
  // It is resumable: history.json keeps how far each competition got, so a stopped run carries on where it was.
  const from = arg("history", process.env.ESPN_HISTORY || "");
  const until = arg("until", "");
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const report = await fetchMatches({ out: arg("out", join(root, "data/espn")), season: arg("season", "2026-27"), days: Number(arg("days", "3")),
    light: process.argv.includes("--light"),
    history: day.test(from) ? { from, days: Number(arg("history-days", "20")), max: Number(arg("history-max", "100")), ...(day.test(until) ? { until } : {}) } : null });
  console.log(`espn: saved ${report.saved.length}${report.backfilled.length ? `, stats added to ${report.backfilled.length}` : ""}${report.later ? `, ${report.later} left for the next run` : ""}${report.history ? `; history: saved ${report.history.saved.length}${report.history.later ? `, ${report.history.later} left` : ""}, done ${report.history.done.length ? report.history.done.join(" ") : "none yet"}` : ""}${report.kept.length ? `; skipped ${report.kept.join(", ")}` : ""}`);
}
