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
export function untimed({ dir, leagues = allLeagues(), now = new Date(), days = 10, all = false }) {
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
        // `all` (Bzzoiro, one request a league whatever the days): every game not yet played, as openfootball's time can be a
        // placeholder on the wrong day (2026-12-06); ESPN, a request a day: only the games with no time
        if ((m.time && !all) || m.score || m.date < from || m.date > to) continue;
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

// ---- Bzzoiro (sports.bzzoiro.com) ----
// Its API Data Licence (v4.0, 2026-10-01) allows displaying the data in our own applications and websites, which ESPN's terms do not, so
// with a BZZOIRO_TOKEN in the build's environment the kick-offs come from Bzzoiro and ESPN is not asked. Its events list takes a date range,
// so one request per league (and page) covers the whole window. The token goes only into the Authorization header: it is never written to
// a file, a report or the log. Only the events list is used: no odds or predictions (golboard has no betting).
const BZZOIRO = "https://sports.bzzoiro.com/api/v2";

/** Which source the build's fetch step uses: Bzzoiro when a token is set, else ESPN. */
export const kickoffSource = (env = process.env) => (env.BZZOIRO_TOKEN ? "bzzoiro" : "espn");

const plain = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
// other names a league goes by, where Bzzoiro's could differ from ours by more than spacing ("Liga Portugal Betclic")
const ALSO = { "pt-1": ["Liga Portugal Betclic", "Liga Portugal"], "en-2": ["EFL Championship"], "es-1": ["La Liga", "LaLiga EA Sports"], "de-1": ["1. Bundesliga"] };
// a number in a league's name that ours lacks is another division ("Liga Portugal 2", "2. Bundesliga"): never a match by containment
const digits = (t) => new Set(String(t).match(/\d/g) ?? []);

/** Bzzoiro's id for each of our leagues: same country, men's, and the name equal to ours (or another it goes by), else the shortest
 *  name that contains it ("EFL Championship" for Championship), never one with a division number ours lacks ("Premier League 2",
 *  "Liga Portugal 2": the first live run, 2026-12-06, took the latter for Primeira Liga). Leagues not found are listed. */
export function bzzoiroLeagues(theirs, ours = allLeagues()) {
  const ids = {}, unmatched = [];
  for (const l of ours) {
    const names = [l.name, ...(ALSO[l.id] ?? [])].map(plain);
    const pool = theirs.filter((t) => !t.is_women && plain(t.country) === plain(l.country));
    const exact = pool.find((t) => names.includes(plain(t.name)));
    const own = digits(l.name);
    const within = pool.filter((t) => [...digits(t.name)].every((d) => own.has(d)))
      .filter((t) => names.some((n) => plain(t.name).includes(n))).sort((a, b) => plain(a.name).length - plain(b.name).length)[0];
    const hit = exact ?? within;
    if (hit) ids[l.id] = hit.id; else unmatched.push(l.id);
  }
  return { ids, unmatched };
}

/** Like fetchKickoffs, from Bzzoiro: the league list once, then each league's games from the first to the last of its asked days, page by
 *  page. Saved in the same file, one entry per league ("<league> bzzoiro"), kept `fresh` long. Never throws. */
export async function fetchKickoffsBzzoiro({ out, days, token, leagues = allLeagues(), fetchFn = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = new Date(), fresh = 12 * 3_600_000 }) {
  const report = { asked: 0, games: 0, failed: [], unmatched: [] };
  if (!days.length || !token) return report;
  const headers = { Authorization: `Token ${token}`, Accept: "application/json" };
  let kept = {};
  try { kept = JSON.parse(readFileSync(out, "utf8")).days ?? {}; } catch { /* first run */ }
  const saved = Object.fromEntries(Object.entries(kept).filter(([, v]) => now.getTime() - Date.parse(v.at) < 7 * DAY));
  const windows = {};
  for (const d of days) {
    const w = (windows[d.league] ??= { from: d.date, to: d.date });
    if (d.date < w.from) w.from = d.date;
    if (d.date > w.to) w.to = d.date;
  }
  const due = Object.keys(windows).filter((id) => !(saved[`${id} bzzoiro`] && now.getTime() - Date.parse(saved[`${id} bzzoiro`].at) < fresh));
  if (!due.length) return report;
  const get = async (url) => {
    if (report.asked) await wait(400);
    report.asked += 1;
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  let ids;
  try {
    const list = await get(`${BZZOIRO}/leagues/?limit=200`);
    const found = bzzoiroLeagues(list.results ?? [], leagues.filter((l) => windows[l.id]));
    ids = found.ids;
    report.unmatched = found.unmatched;
  } catch (e) {
    report.failed.push(`leagues (${e.message})`);
    return report;
  }
  for (const league of due) {
    if (!ids[league]) continue;
    const w = windows[league];
    const games = [];
    try {
      let url = `${BZZOIRO}/events/?league_id=${ids[league]}&date_from=${w.from}&date_to=${w.to}&limit=200`;
      for (let pages = 0; url && pages < 10; pages++) {
        const page = await get(url);
        for (const e of page.results ?? []) {
          if (!e.event_date || !e.home_team || !e.away_team) continue;
          games.push({ bzzoiro: String(e.id), kickoff: e.event_date, home: e.home_team, away: e.away_team, ...(Number.isInteger(e.round_number) ? { round: e.round_number } : {}) });
        }
        url = page.next ?? null;
      }
      saved[`${league} bzzoiro`] = { at: now.toISOString(), league, games };
      report.games += games.length;
    } catch (e) {
      report.failed.push(`${league} (${e.message})`);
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

/** The kick-off of our games not yet played, from the fetched list (`espn`: one league's list from kickoffs.json):
 *  - Bzzoiro's (entries with a `bzzoiro` id) is the one shown for any game not yet played, even where openfootball has a time: openfootball's
 *    time can be a placeholder on the wrong day (the Premier League's Matchday 14 on Saturday 15:00 while three of its games were on Sunday,
 *    2026-12-06). It is matched by the two clubs and the round when Bzzoiro gives one, else by the two clubs within three days.
 *  - ESPN's only fills a game with no time, by the two clubs within three days (the nearest, if two).
 *  The game takes the local time, the day as its date, and the kickoff with the league's offset, so `kickoff` always starts with `date`
 *  and `time`. The id stays. A game played or with a score is never touched. Returns new match objects. */
export function fillKickoffs(matches, espn = [], tz) {
  if (!espn.length) return matches;
  const roundOf = (m) => Number((m.round ?? "").match(/^Matchday (\d+)$/i)?.[1] ?? NaN);
  return matches.map((m) => {
    if (m.score || m.status === "finished") return m;
    const day = Date.parse(`${m.date}T00:00:00Z`);
    const same = espn.filter((x) => teamId(x.home) === m.home && teamId(x.away) === m.away && (x.bzzoiro || !(m.time || m.kickoff)));
    const byRound = same.filter((x) => x.bzzoiro && Number.isInteger(x.round) && x.round === roundOf(m));
    const near = (byRound.length ? byRound : same.filter((x) => !Number.isInteger(x.round) || !Number.isInteger(roundOf(m)) || x.round === roundOf(m)))
      .map((x) => ({ x, at: local(x.kickoff, tz) }))
      .map((c) => ({ ...c, gap: Math.abs(Date.parse(`${c.at.date}T00:00:00Z`) - day) }))
      .filter((c) => byRound.length || c.gap <= 3 * DAY)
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
  const days = untimed({ dir: join(root, "data/openfootball"), days: i > 0 ? Number(process.argv[i + 1]) : 10, all: kickoffSource() === "bzzoiro" });
  const out = join(root, "data/espn/kickoffs.json");
  if (kickoffSource() === "bzzoiro") {
    const report = await fetchKickoffsBzzoiro({ out, days, token: process.env.BZZOIRO_TOKEN });
    console.log(`kickoffs (Bzzoiro): ${report.asked} requests, ${report.games} games${report.unmatched.length ? `; no Bzzoiro league for: ${report.unmatched.join(", ")}` : ""}${report.failed.length ? `; failed: ${report.failed.join(", ")}` : ""}`);
  } else {
    const report = await fetchKickoffs({ out, days });
    console.log(`kickoffs (ESPN): asked ${report.asked} league days, ${report.games} games${report.failed.length ? `; failed: ${report.failed.join(", ")}` : ""}`);
  }
}
