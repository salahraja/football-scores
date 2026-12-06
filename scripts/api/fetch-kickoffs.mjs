// Kick-off times for games that have none yet (2026-12-05). openfootball fills in a matchday's times weeks after the league sets them,
// so today.json and matches.json had no time for most Serie A, La Liga, Bundesliga, Ligue 1 and Primeira Liga games, and the app and the
// pages could only say "Today". ESPN's scoreboard has the times as soon as they are set. This asks it only for the league days whose
// games have no time (a few requests a build), saves the answers in data/espn/kickoffs.json (git-ignored, kept in Netlify's build cache
// like the rest of data/espn), and build.mjs fills them in with `fillKickoffs`. A time from openfootball is never replaced.
//   node scripts/api/fetch-kickoffs.mjs [--days 10]
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { leagues as allLeagues } from "./config.mjs";
import { teamId } from "./teams.mjs";
import { kickoff } from "./time.mjs";

const SITE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const AGENT = "Mozilla/5.0 (site-check)";
const DAY = 86_400_000;

/** The league days to ask ESPN about: around each date (from yesterday, a day's games can still be ahead somewhere in the world, to
 *  `days` ahead) on which openfootball has a game with neither a time nor a score. openfootball often puts a whole matchday on one date
 *  (all nine Bundesliga games on Saturday 5 December 2026) while the games are spread from Friday to Monday, so the two days before and
 *  the three after are asked too. Each league day once, in date order. */
export function untimed({ dir, leagues = allLeagues(), now = new Date(), days = 10 }) {
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const from = iso(now.getTime() - DAY);
  const to = iso(now.getTime() + days * DAY);
  const seasons = existsSync(dir) ? readdirSync(dir).filter((s) => /^\d{4}-\d{2}$/.test(s)).sort() : [];
  const out = [];
  for (const l of leagues) {
    if (!l.espn || !l.openfootball) continue;
    const dates = new Set();
    for (const s of seasons) {
      const file = join(dir, s, `${l.openfootball}.json`);
      if (!existsSync(file)) continue;
      let matches = [];
      try { matches = JSON.parse(readFileSync(file, "utf8")).matches ?? []; } catch { continue; }
      for (const m of matches) {
        if (m.time || m.score || m.date < from || m.date > to) continue;
        const at = Date.parse(`${m.date}T00:00:00Z`);
        for (let k = -2; k <= 3; k++) dates.add(iso(at + k * DAY));
      }
    }
    for (const date of [...dates].sort()) out.push({ league: l.id, espn: l.espn, date });
  }
  return out;
}

/** Asks ESPN's scoreboard for each league day and writes { fetchedAt, days: { "<league> <date>": { at, league, games: [{ espn, kickoff,
 *  home, away }] } } } to `out` (nothing when there is nothing to ask). A day answered less than `fresh` ago (12 hours; builds run every
 *  two) is not asked again, and days asked before are kept for a week, so a build asks only what is new. A day that fails keeps its older
 *  answer, if any, and is named in `failed`. Never throws. */
export async function fetchKickoffs({ out, days, fetchFn = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = new Date(), fresh = 12 * 3_600_000 }) {
  const report = { asked: 0, games: 0, failed: [] };
  if (!days.length) return report;
  let kept = {};
  try { kept = JSON.parse(readFileSync(out, "utf8")).days ?? {}; } catch { /* first run, or an unreadable file: start again */ }
  const saved = Object.fromEntries(Object.entries(kept).filter(([, v]) => now.getTime() - Date.parse(v.at) < 7 * DAY));
  for (const d of days) {
    const key = `${d.league} ${d.date}`;
    if (saved[key] && now.getTime() - Date.parse(saved[key].at) < fresh) continue;
    if (report.asked) await wait(400);
    report.asked += 1;
    const games = [];
    try {
      const res = await fetchFn(`${SITE}/${d.espn}/scoreboard?dates=${d.date.replace(/-/g, "")}`, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      for (const e of (await res.json()).events ?? []) {
        const sides = e.competitions?.[0]?.competitors ?? [];
        const home = sides.find((c) => c.homeAway === "home")?.team?.displayName, away = sides.find((c) => c.homeAway === "away")?.team?.displayName;
        if (!e.date || !home || !away) continue;
        games.push({ espn: String(e.id), kickoff: e.date, home, away });
      }
      saved[key] = { at: now.toISOString(), league: d.league, games };
      report.games += games.length;
    } catch {
      report.failed.push(key);
    }
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(`${out}.tmp`, JSON.stringify({ fetchedAt: now.toISOString(), days: saved }, null, 1));
  renameSync(`${out}.tmp`, out);
  return report;
}

/** The local date and "HH:MM" of an instant in a time zone. */
function local(iso, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Our games without a time take ESPN's kick-off when ESPN has the same two clubs within three days (the nearest, if two): the local
 *  time, the ESPN day as the game's date (openfootball's date for a matchday it has not timed is often only the weekend's), and the
 *  kickoff with the league's offset, so `kickoff` always starts with `date` and `time`. The id stays. A game that has a time keeps it,
 *  and a game played or with a score is never touched. Returns new match objects; `espn` is one league's list from kickoffs.json. */
export function fillKickoffs(matches, espn = [], tz) {
  if (!espn.length) return matches;
  return matches.map((m) => {
    if (m.time || m.kickoff || m.score) return m;
    const day = Date.parse(`${m.date}T00:00:00Z`);
    const near = espn.filter((x) => teamId(x.home) === m.home && teamId(x.away) === m.away)
      .map((x) => ({ x, at: local(x.kickoff, tz), gap: 0 }))
      .map((c) => ({ ...c, gap: Math.abs(Date.parse(`${c.at.date}T00:00:00Z`) - day) }))
      .filter((c) => c.gap <= 3 * DAY)
      .sort((a, b) => a.gap - b.gap);
    if (!near.length) return m;
    const { date, time } = near[0].at;
    return { ...m, date, time, kickoff: kickoff(date, time, tz) };
  });
}

/** Every saved game of one league, or [] when there is none (no file yet, or an unreadable one). */
export function savedKickoffs(file, league) {
  try {
    return Object.values(JSON.parse(readFileSync(file, "utf8")).days ?? {}).filter((d) => d.league === league).flatMap((d) => d.games ?? []);
  } catch { return []; }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const i = process.argv.indexOf("--days");
  const days = untimed({ dir: join(root, "data/openfootball"), days: i > 0 ? Number(process.argv[i + 1]) : 10 });
  const report = await fetchKickoffs({ out: join(root, "data/espn/kickoffs.json"), days });
  console.log(`kickoffs: asked ${report.asked} league days, ${report.games} games${report.failed.length ? `; failed: ${report.failed.join(", ")}` : ""}`);
}
