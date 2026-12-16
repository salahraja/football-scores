// The leagues openfootball does not keep (Salah, 2026-12-05: "Add that and Chile"): Brazil's Série A, Turkey's Süper Lig and Chile's
// Liga de Primera, from Bzzoiro (sports.bzzoiro.com). Its API Data Licence (v4.0) lets us show its data in our own site and app, not
// re-serve it raw, so the saved files are git-ignored (data/bzzoiro, kept in Netlify's build cache) and only our own build output is
// published. Each league's current season is saved in openfootball's shape, { name, source, matches: [{ round, date, time, team1, team2,
// score }] }, under data/bzzoiro/<season>/<league>.json, so build.mjs reads it like an openfootball file. A season is named by its years:
// "2026" for a calendar-year league (Brazil, Chile), "2026-27" for one that runs August to May (Turkey).
// Needs BZZOIRO_TOKEN (Netlify's environment, never the repo); without it nothing is asked and the saved seasons stay as they are.
//   node scripts/api/fetch-bzzoiro.mjs
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { leagues as allLeagues } from "./config.mjs";
import { local } from "./time.mjs";

const API = "https://sports.bzzoiro.com/api/v2";
const PLAYED = new Set(["finished", "aet", "penalties", "ap", "ft"]);
const DROPPED = new Set(["cancelled", "canceled", "abandoned"]);

/** "2026" for a season inside one year, "2026-27" for one across two: from its dates, else from its name ("2026/2027", "25/26", "… 2026"). */
export function seasonLabel(s) {
  const two = (a, b) => `${a}-${String(b).slice(-2)}`;
  const from = Number(s?.start_date?.slice(0, 4)), to = Number(s?.end_date?.slice(0, 4));
  if (from && to) return from === to ? String(from) : two(from, to);
  const name = String(s?.name ?? "");
  const pair = name.match(/(\d{2,4})\s*[/-]\s*(\d{2,4})/);
  if (pair) { const a = pair[1].length === 2 ? 2000 + Number(pair[1]) : Number(pair[1]); return two(a, pair[2]); }
  const year = name.match(/\b(\d{4})\b/);
  return year ? year[1] : null;
}

/** One league's Bzzoiro events as an openfootball season file. A cancelled game, and one replayed under another id, are left out; a
 *  postponed one stays, not played, until the same home and away clubs have played a later game: two clubs meet once at each home in
 *  a league season, so that later game is the replay, whether or not Bzzoiro linked the two (2026-12-16: Flamengo v Mirassol stood
 *  on 25 February, unplayed, ten months after it was played on 2 September). A league's `names` give a club another name where Bzzoiro's would collide with a club elsewhere
 *  (Brazil's "Vitória" makes Portugal's Vitória de Guimarães's id). Regular-season rounds are "Matchday N", as the table counts them. */
export function toSeason(events, league, name) {
  const rename = (n) => league.names?.[n] ?? n;
  const played = (e) => PLAYED.has(e.status) && Number.isInteger(e.home_score) && Number.isInteger(e.away_score);
  const kept = events.filter((e) => e.event_date && e.home_team && e.away_team && !DROPPED.has(e.status) && !e.replaced_by);
  const lastPlayed = new Map();  // home|away -> when the two last played there
  for (const e of kept.filter(played)) {
    const pair = `${e.home_team}|${e.away_team}`;
    if (!(lastPlayed.get(pair) >= e.event_date)) lastPlayed.set(pair, e.event_date);
  }
  const matches = kept
    .filter((e) => played(e) || !(lastPlayed.get(`${e.home_team}|${e.away_team}`) > e.event_date))
    .sort((a, b) => a.event_date.localeCompare(b.event_date) || a.id - b.id)
    .map((e) => {
      const at = local(e.event_date, league.tz);
      const regular = ["regular-season", "league-phase", "group-stage"].includes(e.stage ?? "regular-season") && e.round_number != null;
      const m = { round: regular ? `Matchday ${e.round_number}` : (e.round_name || e.stage_name || "Playoffs"), date: at.date, time: at.time,
        team1: rename(e.home_team), team2: rename(e.away_team) };
      if (played(e)) {
        m.score = { ft: [e.home_score, e.away_score] };
        if (Number.isInteger(e.home_score_ht) && Number.isInteger(e.away_score_ht)) m.score.ht = [e.home_score_ht, e.away_score_ht];
      }
      return m;
    });
  return { name, source: "bzzoiro", matches };
}

/** Each league with a `bzzoiro` id: its current season, then that season's games, page by page; saved per season. A league that fails keeps
 *  its saved season and is named in `failed`. The token goes only into the Authorization header. Never throws. */
export async function fetchBzzoiroSeasons({ out, token, leagues = allLeagues(), fetchFn = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = new Date() }) {
  const report = { saved: [], failed: [] };
  if (!token) return report;
  const headers = { Authorization: `Token ${token}`, Accept: "application/json" };
  let asked = 0;
  const get = async (url) => {
    if (asked++) await wait(400);
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  for (const league of leagues.filter((l) => l.bzzoiro && !l.openfootball)) {  // the others' games come from openfootball
    try {
      const info = await get(`${API}/leagues/${league.bzzoiro}/`);
      const s = info.current_season;
      const label = seasonLabel(s);
      if (!s?.id || !label) throw new Error("no current season");
      const events = [];
      let url = `${API}/events/?league_id=${league.bzzoiro}&season_id=${s.id}&limit=200`;
      for (let pages = 0; url && pages < 20; pages++) {
        const page = await get(url);
        events.push(...(page.results ?? []));
        url = page.next ?? null;
      }
      const season = toSeason(events, league, info.name ?? league.name);
      // the table's bands as the competition publishes them, and the season's top scorers (2026-12-06): a league with no Wikipedia page
      // read and no zones of ours still gets both. Either can fail without losing the games.
      try {
        const table = await get(`${API}/leagues/${league.bzzoiro}/standings/?season_id=${s.id}`);
        if (!table.grouped && Array.isArray(table.zones) && table.zones.length) season.zones = table.zones.map(({ key, label, type, from, to }) => ({ key, label, type, from, to }));
      } catch { /* no zones this time */ }
      try {
        const top = await get(`${API}/leagues/${league.bzzoiro}/top/scorers/?season_id=${s.id}&limit=20`);
        if (top.leaders?.length) season.leaders = { asOf: now.toISOString().slice(0, 10),
          rows: top.leaders.map((r) => ({ rank: r.rank, player: r.player_name, club: r.team_name, value: r.value })) };
      } catch { /* no scorers this time */ }
      const target = join(out, label, `${league.id}.json`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(`${target}.tmp`, JSON.stringify(season, null, 1));
      renameSync(`${target}.tmp`, target);
      report.saved.push(`${league.id} ${label} (${season.matches.length} games)`);
    } catch (e) {
      report.failed.push(`${league.id} (${e.message})`);
    }
  }
  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  if (!process.env.BZZOIRO_TOKEN) console.log("bzzoiro: no BZZOIRO_TOKEN, the saved seasons stay as they are");
  else {
    const report = await fetchBzzoiroSeasons({ out: join(root, "data/bzzoiro"), token: process.env.BZZOIRO_TOKEN });
    console.log(`bzzoiro: saved ${report.saved.join(", ") || "nothing"}${report.failed.length ? `; failed: ${report.failed.join(", ")}` : ""}`);
  }
}
