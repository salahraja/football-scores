// This season's goals from Bzzoiro (overnight queue, Salah, 2026-12-06): the app's Ask box reads api/v1/goals/<season>.json (PR #115's
// shape) to answer "when did X last score?", and for this season it had nothing. Bzzoiro gives each finished game's incidents (the goals:
// regular, penalty or own goal, the side they counted for, the scorer's short name) and its lineups (the full names). Each game is fetched
// once, newest first, at most `max` a build (two requests each; Bzzoiro's 7,500 a day are shared with the archiver and the race), saved
// reduced in data/bzzoiro/goals/<season>/<event>.json (git-ignored: its licence does not let us re-serve the raw data), and build.mjs makes
// the goals index from them (goalsFromBzzoiro). The 394 games of the archive's sample all had goals that add up to the score.
// Needs BZZOIRO_TOKEN; without it nothing is asked.   node scripts/api/fetch-bzzoiro-goals.mjs [--max 150]
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { leagues as allLeagues } from "./config.mjs";
import { HIDDEN_TEAM } from "./goals.mjs";
import { seasonLabel } from "./fetch-bzzoiro.mjs";
import { teamId } from "./teams.mjs";

const API = "https://sports.bzzoiro.com/api/v2";
const KIND = { regular: "goal", penalty: "penalty", ownGoal: "own-goal" };
const LIST_FRESH = 6 * 3_600_000;

const minute = (i) => `${i.minute}'${i.added_time ? `+${i.added_time}'` : ""}`;

/** One finished game reduced to what the goals index needs: its goals in the order they came, each with the minute ("90'+4'"), the kind
 *  (goal | penalty | own-goal), the side it counted for (Bzzoiro's is_home), the scorer's Bzzoiro id and full name (the lineups' name for
 *  the incident's player id; the short name when there are no lineups) and the assist's full name. */
export function reduceGame(e, incidents, lineups, league) {
  // the starters and the substitutes: a fifth of the archive's scorers came off the bench
  const players = ["home", "away"].flatMap((s) => [...(lineups?.lineups?.[s]?.players ?? []), ...(lineups?.lineups?.[s]?.substitutes ?? [])]);
  const byId = new Map(players.map((p) => [p.id, p.name])), byShort = new Map(players.map((p) => [p.short_name, p.name]));
  const goals = (incidents?.incidents ?? [])
    .filter((i) => i.type === "goal" && KIND[i.goal_type ?? "regular"] && typeof i.is_home === "boolean")
    .sort((a, b) => a.minute - b.minute || (a.added_time ?? 0) - (b.added_time ?? 0))
    .map((i) => {
      const kind = KIND[i.goal_type ?? "regular"];
      return { minute: minute(i), kind, side: i.is_home ? "home" : "away", player: i.player_id != null ? String(i.player_id) : null,
        name: byId.get(i.player_id) ?? i.player ?? null, assistName: kind === "goal" && i.assist ? byShort.get(i.assist) ?? i.assist : null };
    });
  // the score as the incidents' full-time line has it: a list read while the game was still on can be a goal short (Celta Vigo-Osasuna,
  // 1-2 in an archived list, 1-3 at full time after a goal in the 98th minute)
  const ft = (incidents?.incidents ?? []).find((i) => i.type === "period" && i.text === "FT" && Number.isInteger(i.home_score));
  return { event: e.id, league: league.id, season: league.season, kickoff: e.event_date, home: e.home_team, away: e.away_team,
    score: ft ? [ft.home_score, ft.away_score] : [e.home_score, e.away_score], goals };
}

/** For each league with a Bzzoiro id: its current season and finished games (asked again after six hours), then each game not saved yet,
 *  newest first, at most `max` in all: its incidents and lineups, saved reduced. A game of a hidden team is never asked about. A game that
 *  fails is asked again next build. Never throws. */
export async function fetchBzzoiroGoals({ out, token, leagues = allLeagues(), max = 150, fetchFn = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = new Date() }) {
  const report = { fetched: 0, left: 0, failed: [] };
  if (!token) return report;
  const headers = { Authorization: `Token ${token}`, Accept: "application/json" };
  let asked = 0;
  const get = async (url) => {
    if (asked++) await wait(400);
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  const listFile = join(out, "lists.json");
  let lists = {};
  try { lists = JSON.parse(readFileSync(listFile, "utf8")); } catch { /* first run */ }
  const pending = [];
  for (const league of leagues.filter((l) => l.bzzoiro)) {
    let entry = lists[league.id];
    if (!entry || now.getTime() - Date.parse(entry.at) >= LIST_FRESH) {
      try {
        const s = (await get(`${API}/leagues/${league.bzzoiro}/`)).current_season;
        const season = seasonLabel(s);
        if (!s?.id || !season) throw new Error("no current season");
        const games = [];
        let url = `${API}/events/?league_id=${league.bzzoiro}&season_id=${s.id}&status=finished&limit=200`;
        for (let pages = 0; url && pages < 20; pages++) {
          const page = await get(url);
          games.push(...(page.results ?? []).filter((e) => Number.isInteger(e.home_score) && Number.isInteger(e.away_score)));
          url = page.next ?? null;
        }
        entry = lists[league.id] = { at: now.toISOString(), season, games };
      } catch (e) {
        report.failed.push(`${league.id} (${e.message})`);
        if (!entry) continue;
      }
    }
    for (const e of entry.games) {
      if (HIDDEN_TEAM.test(e.home_team ?? "") || HIDDEN_TEAM.test(e.away_team ?? "")) continue;
      if (!existsSync(join(out, entry.season, `${e.id}.json`))) pending.push({ e, league: { ...league, season: entry.season } });
    }
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(`${listFile}.tmp`, JSON.stringify(lists));
  renameSync(`${listFile}.tmp`, listFile);
  pending.sort((a, b) => b.e.event_date.localeCompare(a.e.event_date));
  for (const { e, league } of pending.slice(0, max)) {
    try {
      const incidents = await get(`${API}/events/${e.id}/incidents/`);
      let lineups = null;
      try { lineups = await get(`${API}/events/${e.id}/lineups/`); } catch { /* the short names will do */ }
      const target = join(out, league.season, `${e.id}.json`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(`${target}.tmp`, JSON.stringify(reduceGame(e, incidents, lineups, league)));
      renameSync(`${target}.tmp`, target);
      report.fetched += 1;
    } catch (err) {
      report.failed.push(`${e.id} (${err.message})`);
    }
  }
  report.left = Math.max(0, pending.length - max);
  return report;
}

/** The local date of an instant in a time zone. */
const localDate = (iso, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

/** The saved games as goals in PR #115's shape, by season and competition: { date, game, minute, kind, team, against, player, name, assist,
 *  assistName }, newest first. The date is the kick-off's in the league's clock, the teams our ids for Bzzoiro's names (with the league's
 *  `names`, as fetch-bzzoiro.mjs uses them). Map season -> Map competition -> { games (read, goals or not), goals }. */
export function goalsFromBzzoiro(dir, leagues = allLeagues()) {
  const byId = new Map(leagues.map((l) => [l.id, l]));
  const out = new Map();
  if (!existsSync(dir)) return out;
  for (const season of readdirSync(dir).filter((s) => /^\d{4}(-\d{2})?$/.test(s)).sort()) {
    for (const f of readdirSync(join(dir, season)).filter((x) => x.endsWith(".json"))) {
      let g;
      try { g = JSON.parse(readFileSync(join(dir, season, f), "utf8")); } catch { continue; }
      const league = byId.get(g.league);
      if (!league || !Array.isArray(g.goals)) continue;
      const rename = (n) => league.names?.[n] ?? n;
      const home = teamId(rename(g.home)), away = teamId(rename(g.away));
      const date = localDate(g.kickoff, league.tz ?? "UTC"), game = `${date}-${home}-${away}`;
      const rows = g.goals.map((x) => ({ date, game, minute: x.minute, kind: x.kind, team: x.side === "home" ? home : away,
        against: x.side === "home" ? away : home, player: x.player, name: x.name, assist: null, assistName: x.assistName }));
      if (!out.has(season)) out.set(season, new Map());
      const comp = out.get(season);
      const one = comp.get(g.league) ?? { games: 0, goals: [] };
      comp.set(g.league, { games: one.games + 1, goals: [...one.goals, ...rows] });
    }
  }
  const clock = (m) => { const [b, x] = String(m).replace(/'/g, "").split("+"); return (Number(b) || 0) + (Number(x) || 0); };
  for (const comp of out.values()) for (const one of comp.values()) one.goals.sort((a, b) => b.date.localeCompare(a.date) || b.game.localeCompare(a.game) || clock(b.minute) - clock(a.minute));
  return out;
}

/** Each league's season and how many of its games are finished, as fetchBzzoiroGoals listed them (lists.json), hidden teams' games
 *  left out as the fetch leaves them out: Map league -> { season, finished }. Empty when there is no list (a first build, the tests). */
export function bzzoiroFinished(dir) {
  const out = new Map();
  let lists = {};
  try { lists = JSON.parse(readFileSync(join(dir, "lists.json"), "utf8")); } catch { return out; }
  for (const [league, entry] of Object.entries(lists)) {
    if (!entry?.season || !Array.isArray(entry.games)) continue;
    const finished = entry.games.filter((e) => !HIDDEN_TEAM.test(e.home_team ?? "") && !HIDDEN_TEAM.test(e.away_team ?? "")).length;
    out.set(league, { season: entry.season, finished });
  }
  return out;
}

/** A season's top 20 assist-makers from its goals (each goal's assistName; Bzzoiro names an assist on open-play goals only), most first,
 *  ties sharing a rank and listed by name, with the club the goal counted for (`names`: our id -> the club's name). Null with none. */
export function assistsLeaders(goals, names = {}) {
  const by = new Map();
  for (const g of goals) {
    if (g.kind !== "goal" || !g.assistName) continue;
    const key = `${g.assistName}|${g.team}`;
    by.set(key, { player: g.assistName, team: g.team, value: (by.get(key)?.value ?? 0) + 1 });
  }
  if (!by.size) return null;
  const sorted = [...by.values()].sort((a, b) => b.value - a.value || a.player.localeCompare(b.player));
  const rows = [];
  for (const [i, r] of sorted.entries()) {
    if (i >= 20) break;
    const rank = i > 0 && sorted[i - 1].value === r.value ? rows[i - 1].rank : i + 1;
    rows.push({ rank, player: r.player, club: names[r.team] ?? r.team, team: r.team, value: r.value });
  }
  return { asOf: goals.reduce((d, g) => (g.date > d ? g.date : d), "") || null, rows };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const i = process.argv.indexOf("--max");
  if (!process.env.BZZOIRO_TOKEN) console.log("bzzoiro goals: no BZZOIRO_TOKEN, nothing asked");
  else {
    const report = await fetchBzzoiroGoals({ out: join(root, "data/bzzoiro/goals"), token: process.env.BZZOIRO_TOKEN,
      max: i > 0 ? Number(process.argv[i + 1]) : Number(process.env.BZZOIRO_GOALS_MAX ?? 150) });
    console.log(`bzzoiro goals: ${report.fetched} games fetched, ${report.left} left for later builds${report.failed.length ? `; failed: ${report.failed.join(", ")}` : ""}`);
  }
}
