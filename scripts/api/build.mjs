// golboard's API: a folder of static JSON built from saved source files (no server, and no key in any app).
//   node scripts/api/build.mjs [--input data/openfootball] [--wikipedia data/wikipedia] [--espn data/espn] [--out public] [--seasons 2025-26,2026-27]
// writes <out>/api/v1/competitions.json, <out>/api/v1/<league>/<season>/{matches,table,teams}.json and <out>/api/v1/meta.json;
// and for each tournament with a saved <wikipedia>/<season>/<id>.json, <out>/api/v1/tournaments.json and <out>/api/v1/<id>/<season>/{matches,groups,teams}.json.
// Every season is checked before anything is written; one failure and nothing is written, so the last good API stays up.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SITE, hiddenCountries, leagues, nationNames, tournaments, loadAdjustments, loadCorrections, loadPostponed, loadZones, zoneNames } from "./config.mjs";
import { kickoff, local } from "./time.mjs";
import { fillKickoffs, savedKickoffs } from "./fetch-kickoffs.mjs";
import { applyCorrections, parseSeason } from "./openfootball.mjs";
import { computeTable } from "./table.mjs";
import { teamId } from "./teams.mjs";
import { teamCalendars } from "./calendar.mjs";
import { goalsFromSaved, goalsIndex } from "./goals.mjs";
import { assistsLeaders, bzzoiroFinished, goalsFromBzzoiro } from "./fetch-bzzoiro-goals.mjs";
import { seasonByPlayer } from "./players.mjs";
import { applyResults, parseNames, parseResults } from "./wikipedia.mjs";
import { parseLeaders } from "./leaders.mjs";
import { groupTables, nation, pageGames } from "./tournament.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OPENFOOTBALL = { name: "openfootball", url: "https://github.com/openfootball/football.json", licence: "CC0-1.0" };
// Brazil, Turkey and Chile (2026-12-05): openfootball does not keep them; fetch-bzzoiro.mjs saves their seasons from Bzzoiro, whose licence
// (v4.0) allows showing the data in our own site and app
const BZZOIRO = { name: "Bzzoiro", url: "https://sports.bzzoiro.com/", licence: "Bzzoiro API Data Licence v4.0" };

/** A league's seasons on file, oldest first: openfootball's from `seasons`, or, for a league with a Bzzoiro id, every season fetch-bzzoiro
 *  saved for it ("2026", "2026-27"), whichever way the league names its seasons. */
function seasonFiles(league, { input, bzzoiro, seasons }) {
  if (league.bzzoiro && !league.openfootball) {
    if (!existsSync(bzzoiro)) return [];
    return readdirSync(bzzoiro).filter((s) => /^\d{4}(-\d{2})?$/.test(s) && existsSync(join(bzzoiro, s, `${league.id}.json`))).sort()
      .map((season) => ({ season, path: join(bzzoiro, season, `${league.id}.json`), source: "bzzoiro" }));
  }
  return seasons.map((season) => ({ season, path: join(input, season, `${league.openfootball}.json`), source: "openfootball" })).filter((f) => existsSync(f.path));
}
const WIKIPEDIA = { name: "Wikipedia", url: "https://en.wikipedia.org/", licence: "CC-BY-SA-4.0" };
const goal = (n) => Number.isInteger(n) && n >= 0 && n < 50;

/** Problems with one league season, in plain words; empty when it is fine. */
export function validate(season, teams) {
  const problems = [];
  const ids = new Set();
  for (const m of season.matches) {
    if (ids.has(m.id)) problems.push(`duplicate id ${m.id}`);
    ids.add(m.id);
    if (m.home === m.away) problems.push(`${m.id}: a team plays itself`);
    if (!teams[m.home] || !teams[m.away]) problems.push(`${m.id}: a team with no name`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date ?? "")) problems.push(`${m.id}: no date`);
    if (m.status === "finished" && !(m.score && m.score.ft.every(goal) && (m.score.ht === null || m.score.ht.every(goal))))
      problems.push(`${m.id}: impossible score ${JSON.stringify(m.score)}`);
    if (m.status === "scheduled" && m.score) problems.push(`${m.id}: a score on a game not played`);
  }
  return problems;
}

/** The season page's top scorers and clean sheets (leaders.mjs) with our team ids, or null. Never throws: these lists come from tables
 *  editors reshape, so a bad one is left out and the scores and tables still publish. A club with no team this season gets team null. */
export function leadersFile(stats, teams) {
  if (!stats?.text) return null;
  let lists;
  try { lists = parseLeaders(stats.text); } catch { return null; }
  if (!lists.goals && !lists.cleanSheets) return null;
  const ids = (list) => list && { asOf: list.asOf,
    rows: list.rows.map((r) => ({ rank: r.rank, player: r.player, club: r.club, team: teams[teamId(r.club)] ? teamId(r.club) : null, value: r.value })) };
  return { source: { ...WIKIPEDIA, url: `https://en.wikipedia.org/?oldid=${stats.revid}` }, goals: ids(lists.goals), cleanSheets: ids(lists.cleanSheets) };
}

/** The season's top scorers as fetch-bzzoiro.mjs saved them from Bzzoiro, in leadersFile's shape (no clean sheets: Bzzoiro ranks none), or
 *  null. A club with no team this season gets team null. */
function bzzoiroLeaders(saved, teams) {
  if (!saved?.rows?.length) return null;
  return { source: BZZOIRO, goals: { asOf: saved.asOf ?? null,
    rows: saved.rows.map((r) => ({ rank: r.rank, player: r.player, club: r.club, team: teams[teamId(r.club)] ? teamId(r.club) : null, value: r.value })) },
    cleanSheets: null };
}

/** Team names never to index from the competitions fetched from ESPN alone (data/api/espn-only.json `hideTeams`, when that file exists):
 *  clubs of a hidden country, which tournaments.json's country codes cannot name because ESPN's games carry no country. */
function espnOnlyHidden() {
  const path = join(ROOT, "data/api/espn-only.json");
  if (!existsSync(path)) return [];
  try { return JSON.parse(readFileSync(path, "utf8")).hideTeams ?? []; } catch { return []; }
}

/** The games fetch-espn.mjs saved for one league season, in file-name order; [] when there are none. */
function savedGames(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().flatMap((f) => {
    try { return [JSON.parse(readFileSync(join(dir, f), "utf8"))]; } catch { return []; }
  });
}

/** A score Wikipedia's grid filled in that ESPN's saved game for the same two teams (within three days) contradicts is taken back: the
 *  game goes back to how openfootball has it (not played yet) until openfootball scores it. One mistyped cell (Juventus 0-10 Venezia on
 *  23 November 2026, a 4-0) must not reach the table. Returns the matches and the ids taken back. */
export function witness(merged, unmerged, dir) {
  const saved = savedGames(dir);
  const before = new Map(unmerged.map((m) => [m.id, m]));
  const overruled = [];
  const matches = merged.map((m) => {
    if (m.source !== "wikipedia" || !m.score) return m;
    const day = Date.parse(`${m.date}T00:00:00Z`);
    const g = saved.find((x) => teamId(x.home.name) === m.home && teamId(x.away.name) === m.away
      && Math.abs(Date.parse(`${x.kickoff.slice(0, 10)}T00:00:00Z`) - day) <= 3 * 86_400_000);
    if (!g || (g.home.score === m.score.ft[0] && g.away.score === m.score.ft[1])) return m;
    overruled.push(m.id);
    return before.get(m.id) ?? m;
  });
  return { matches, overruled };
}

/** Bzzoiro's finished games of one league season, as [{ id, kickoff, home, away, ft }] with the clubs as Bzzoiro names them (renamed by
 *  the league's `names`, as fetch-bzzoiro.mjs does): the lists fetch-bzzoiro-goals.mjs keeps in <dir>/lists.json, refreshed every six
 *  hours. [] when there is no list for this league and season. */
export function bzzoiroResults(dir, league, season) {
  let lists = {};
  try { lists = JSON.parse(readFileSync(join(dir, "lists.json"), "utf8")); } catch { return []; }
  const entry = lists[league.id];
  if (!entry || entry.season !== season || !Array.isArray(entry.games)) return [];
  const rename = (n) => league.names?.[n] ?? n;
  return entry.games.filter((e) => e.home_team && e.away_team && e.event_date)
    .map((e) => ({ id: e.id, kickoff: e.event_date, home: rename(e.home_team), away: rename(e.away_team), ft: [e.home_score, e.away_score] }));
}

/** Which Bzzoiro id is which of our clubs and leagues, for api/v1/crests.json (Salah, 2026-12-06: real crests). The app shows each
 *  club's crest from Bzzoiro's image address, which its licence (s.6) allows "to identify teams within your application"; we publish the
 *  ids only (s.2, s.4). The club ids come from both sides of the games in `lists` (fetch-bzzoiro-goals.mjs's lists.json), named as
 *  bzzoiroResults names them (the league's `names` first); a club not in `teams` (league id -> our team names) is left out. */
export function crestIds(lists, leagues, teams) {
  const out = { teams: {}, leagues: {} };
  for (const league of leagues) {
    if (league.bzzoiro) out.leagues[league.id] = league.bzzoiro;
    const ours = teams.get(league.id) ?? {}, games = lists?.[league.id]?.games;
    if (!Array.isArray(games)) continue;
    const rename = (n) => league.names?.[n] ?? n;
    for (const e of games) {
      for (const [name, bz] of [[e.home_team, e.home_team_id], [e.away_team, e.away_team_id]]) {
        if (!name || !Number.isInteger(bz)) continue;
        const id = teamId(rename(name));
        if (ours[id] && !(id in out.teams)) out.teams[id] = bz;
      }
    }
  }
  out.teams = Object.fromEntries(Object.entries(out.teams).sort((a, b) => a[0].localeCompare(b[0])));
  return out;
}

/** A league game we have not scored whose two clubs ESPN has saved as a played game on another day than our fixture's: it was brought
 *  forward or put back, and played. It takes the day and time ESPN has, in the league's clock (`tz`), with the fixture's day in
 *  `movedFrom`; its score still comes from our own sources. Without this the copy built with no Bzzoiro token never scored such a game:
 *  Wikipedia's grid is not read for a game dated today or later (wikipedia.mjs), so LaLiga's two round-23 games played on 2 December
 *  2026 stayed unplayed there, and four clubs were a game short in its table, until 7 February came. Only two clubs' single meeting at
 *  that home is moved (the same rule as fillFromBzzoiro). */
export function movedGames(matches, dir, tz) {
  const saved = savedGames(dir).filter((g) => g.kickoff && Number.isInteger(g.home?.score) && Number.isInteger(g.away?.score));
  if (!saved.length) return matches;
  const pairs = new Map();
  for (const m of matches) if (m.stage === "league") pairs.set(`${m.home}|${m.away}`, (pairs.get(`${m.home}|${m.away}`) ?? 0) + 1);
  return matches.map((m) => {
    if (m.stage !== "league" || m.status !== "scheduled" || m.score || pairs.get(`${m.home}|${m.away}`) !== 1) return m;
    const g = saved.find((x) => teamId(x.home.name) === m.home && teamId(x.away.name) === m.away);
    if (!g) return m;
    const at = local(g.kickoff, tz);
    return at.date === m.date ? m : { ...m, date: at.date, time: at.time, movedFrom: m.date };
  });
}

/** The league games no source has scored yet take Bzzoiro's final score (Salah, 2026-12-06: "Our table standings are not accurate
 *  either": openfootball had nothing after 20 September and Wikipedia's grid is filled hours or days late, so five tables were a round
 *  or two behind). Bzzoiro's licence allows showing its data publicly; ESPN's terms do not. A score openfootball or a correction has is
 *  never changed; a Wikipedia score Bzzoiro contradicts takes Bzzoiro's (one mistyped cell must not reach the table) and is named in
 *  `overruled`. A club Bzzoiro names that we cannot is left out.
 *  A game Bzzoiro has finished on another day than our fixture's takes the day and time it was played, in the league's clock (`tz`), and
 *  keeps the fixture's day in `movedFrom` (2026-12-16: the two round-23 games below were results dated seven weeks ahead, on the live
 *  site). Its id stays the fixture's, so whatever a reader holds still points at the game. */
export function fillFromBzzoiro(matches, results, tz) {
  const played = (m, r) => {
    const at = local(r.kickoff, tz);
    return at.date === m.date ? {} : { date: at.date, time: at.time, movedFrom: m.movedFrom ?? m.date };
  };
  let filled = 0;
  const overruled = [];
  const goal = (n) => Number.isInteger(n) && n >= 0;
  // two clubs meet once at each home in a league season, so a pair that appears once is that game whatever its date (LaLiga played
  // two round-23 games on 2 December 2026, dated 7 February in our fixtures); a pair met more than once is paired within three days
  const pairs = new Map();
  for (const m of matches) if (m.stage === "league") pairs.set(`${m.home}|${m.away}`, (pairs.get(`${m.home}|${m.away}`) ?? 0) + 1);
  const out = matches.map((m) => {
    const open = m.status === "scheduled" && !m.score, wiki = m.source === "wikipedia" && m.score;
    if (m.stage !== "league" || !(open || wiki)) return m;
    const day = Date.parse(`${m.date}T00:00:00Z`);
    const once = pairs.get(`${m.home}|${m.away}`) === 1;
    const r = results.find((x) => teamId(x.home) === m.home && teamId(x.away) === m.away && x.ft.every(goal)
      && (once || Math.abs(Date.parse(`${x.kickoff.slice(0, 10)}T00:00:00Z`) - day) <= 3 * 86_400_000));
    if (!r) return m;
    if (wiki) {
      if (r.ft[0] === m.score.ft[0] && r.ft[1] === m.score.ft[1]) return { ...m, ...played(m, r) };  // Wikipedia's grid has no days
      overruled.push(m.id);
    } else filled++;
    const { sourceUrl, ...rest } = m;
    return { ...rest, status: "finished", score: { ft: r.ft, ht: null }, source: "bzzoiro", ...played(m, r) };
  });
  return { matches: out, filled, overruled };
}

/** Our games' detail from ESPN's feeds (fetch-espn.mjs saves one reduced file per game in `dir`): each paired with our own finished
 *  game by its two teams within three days (sources can be a day apart), with our team ids. A game whose score is not ours is left out
 *  and named in `disagree`; a team we cannot name is left out and named in `unknown`. Never throws. Null when `dir` has no games. */
export function gameFiles(dir, matches, teams, overruled = [], hidden = new Set()) {
  const saved = savedGames(dir);
  if (!saved.length) return null;
  const files = new Map(), report = { games: 0, unknown: [], disagree: [], overruled };
  for (const g of saved) {
    const home = teamId(g.home.name), away = teamId(g.away.name);
    if (hidden.has(home) || hidden.has(away)) continue;  // a hidden team's game is left out without a word (tournaments.json hide)
    const missing = [[home, g.home.name], [away, g.away.name]].filter(([id]) => !teams[id]).map(([, n]) => n);
    if (missing.length) { for (const n of missing) if (!report.unknown.includes(n)) report.unknown.push(n); continue; }
    const day = Date.parse(`${g.kickoff.slice(0, 10)}T00:00:00Z`);
    const ours = matches.find((m) => m.home === home && m.away === away && Math.abs(Date.parse(`${m.date}T00:00:00Z`) - day) <= 3 * 86_400_000);
    if (!ours || ours.status !== "finished") continue;  // not played yet in our data: paired once our result is in
    if (ours.score.ft[0] !== g.home.score || ours.score.ft[1] !== g.away.score) { report.disagree.push(g.espn); continue; }
    const { espn, kickoff, players, events, shots, positions, touches } = g;
    const stats = g.stats ?? null;  // ESPN's team stats; null for a game saved before they were kept, until the backfill reaches it
    files.set(`${ours.date}-${home}-${away}`, { match: ours.id, source: { name: "ESPN", url: `https://www.espn.com/soccer/match/_/gameId/${espn}` },
      kickoff, home: { team: home, formation: g.home.formation }, away: { team: away, formation: g.away.formation }, players, events, shots, positions, touches, stats });
    report.games += 1;
  }
  return { files, report };
}

/** A league season's players (fetch-squads.mjs saves one squad per club in `dir`) with our team ids, ordered by club then shirt number;
 *  a club we cannot name is left out. Null when `dir` has no squads. Never throws. */
export function playersFile(dir, teams) {
  if (!existsSync(dir)) return null;
  const seen = new Set(), players = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".json") && !n.startsWith("_")).sort()) {
    let squad;
    try { squad = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
    const team = teamId(squad.team?.name ?? "");
    if (!teams[team]) continue;
    for (const p of squad.players ?? []) {
      if (!p.id || !p.name || seen.has(p.id)) continue;
      seen.add(p.id);
      players.push({ id: p.id, name: p.name, team, number: Number.isInteger(p.number) ? p.number : null, position: p.position ?? null });
    }
  }
  if (!players.length) return null;
  players.sort((a, b) => a.team.localeCompare(b.team) || (a.number ?? 999) - (b.number ?? 999) || a.name.localeCompare(b.name));
  return { source: { name: "ESPN", url: "https://www.espn.com/soccer/" }, players };
}

/** Every player's latest game with detail in one league season (from gameFiles' files): the game's page name, date and score line, and
 *  the player's touches, shots and goals in it. A player counts as having played after starting or coming on. */
export function latestByPlayer(files, matches, teams) {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const out = {};
  for (const [name, g] of [...files].sort((a, b) => a[0].localeCompare(b[0]))) {  // by date, so a later game overwrites
    const m = byId.get(g.match);
    if (!m?.score) continue;
    const title = `${teams[m.home]} ${m.score.ft[0]}–${m.score.ft[1]} ${teams[m.away]}`;
    const cameOn = new Set(g.events.filter((e) => e.kind === "sub" && e.player).map((e) => e.player));
    for (const p of g.players) {
      if (!p.starter && !cameOn.has(p.id)) continue;
      out[p.id] = { game: name, date: m.date, title, touches: (g.touches[p.id] ?? []).reduce((a, b) => a + b, 0),
        shots: g.shots.filter((s) => s.player === p.id).length, goals: g.events.filter((e) => (e.kind === "goal" || e.kind === "penalty") && e.player === p.id).length };
    }
  }
  return out;
}

/** Build everything in memory, check it, then write it all at once. Throws (writing nothing) when any season fails validation. */
export function build({ input = "data/openfootball", wikipedia = join(ROOT, "data/wikipedia"), espn = join(ROOT, "data/espn"), bzzoiro = join(ROOT, "data/bzzoiro"), bzzoiroGoals = join(ROOT, "data/bzzoiro/goals"), out = "public", seasons = ["2025-26", "2026-27"], now = new Date().toISOString(), mutate, zones = loadZones, goalsOnly = true } = {}) {
  const files = new Map();
  const meta = { version: 1, generatedAt: now, sources: [OPENFOOTBALL], leagues: {} };
  // a game more than three days before the build with no result: its source has stalled (see api:check)
  const lateBefore = new Date(Date.parse(now) - 3 * 86_400_000).toISOString().slice(0, 10);
  const competitions = [];
  const problems = [];
  const current = new Map();  // league id -> its latest season's matches and team names, for today.json
  const goalsBySeason = new Map();  // season -> every competition's goals, for api/v1/goals/<season>.json (goals.mjs)
  const ours = new Set();  // "<season>/<competition>" we have matches of our own for; ESPN's games for the rest are indexed as saved
  const names = zoneNames();
  let usedWikipedia = false;
  for (const league of leagues()) {
    const have = [];
    for (const { season, path, source } of seasonFiles(league, { input, bzzoiro, seasons })) {
      ours.add(`${season}/${league.id}`);
      const raw = JSON.parse(readFileSync(path, "utf8"));
      const parsed = parseSeason(raw, league.id, source);
      if (source === "bzzoiro" && !meta.sources.includes(BZZOIRO)) meta.sources.push(BZZOIRO);
      parsed.matches = applyCorrections(parsed.matches, loadCorrections(season, league.id));
      // a game played on another day than its fixture's takes that day before any score is looked for (movedGames)
      parsed.matches = movedGames(parsed.matches, join(espn, season, league.id), league.tz);
      // Wikipedia's grid scores the games openfootball has not got to yet; it never overwrites a score openfootball has (wikipedia.mjs).
      const page = join(wikipedia, season, `${league.id}.json`);
      let wiki = null, stats = null, overruled = [];
      if (existsSync(page)) {
        const saved = JSON.parse(readFileSync(page, "utf8"));
        const merged = applyResults(parsed.matches, parseResults(saved.wikitext), parsed.teams, `https://en.wikipedia.org/?oldid=${saved.revid}`, now.slice(0, 10));
        const checked = witness(merged.matches, parsed.matches, join(espn, season, league.id));
        parsed.matches = checked.matches;
        overruled = checked.overruled;
        merged.filled -= overruled.length;
        wiki = { revision: saved.revid, filled: merged.filled, disagreements: merged.disagreements };
        // the short names fans use, where the grid has them (openfootball's "Espanyol Barcelona" reads like two teams)
        for (const { name, short } of parseNames(saved.wikitext)) if (parsed.teams[teamId(name)]) parsed.teams[teamId(name)] = short;
        stats = saved.stats ?? null;
        usedWikipedia = true;
      }
      // what openfootball and Wikipedia have not scored yet, from Bzzoiro's finished games (fillFromBzzoiro)
      const fromBzzoiro = source === "bzzoiro" ? { filled: 0, overruled: [] } : fillFromBzzoiro(parsed.matches, bzzoiroResults(bzzoiroGoals, league, season), league.tz);
      if (fromBzzoiro.matches) parsed.matches = fromBzzoiro.matches;
      if ((fromBzzoiro.filled || fromBzzoiro.overruled.length) && !meta.sources.includes(BZZOIRO)) meta.sources.push(BZZOIRO);
      mutate?.(parsed);
      problems.push(...validate(parsed, parsed.teams).map((p) => `${league.id} ${season}: ${p}`));
      const adjustments = loadAdjustments(season, league.id);
      const table = computeTable(parsed.matches, league, adjustments);
      for (const m of parsed.matches) m.kickoff = kickoff(m.date, m.time, league.tz);
      // games openfootball has no time for yet take ESPN's (fetch-kickoffs.mjs); a time we have is kept
      parsed.matches = fillKickoffs(parsed.matches, savedKickoffs(join(espn, "kickoffs.json"), league.id), league.tz);
      // ours (data/api/zones.json) first; else the bands Bzzoiro publishes for the competition (fetch-bzzoiro.mjs; Brazil, Turkey, Chile)
      const zoning = zones(season, league.id) ?? (raw.zones?.length
        ? { zones: raw.zones.map((z) => ({ kind: z.key, label: z.label, from: z.from, to: z.to })), note: "The places as Bzzoiro publishes them for this competition." } : null);
      current.set(league.id, { matches: parsed.matches, teams: parsed.teams });
      const finished = parsed.matches.filter((m) => m.status === "finished");
      const postponed = loadPostponed(season, league.id);
      const base = `api/v1/${league.id}/${season}`;
      files.set(`${base}/matches.json`, { competition: league.id, season, matches: parsed.matches });
      files.set(`${base}/table.json`, { competition: league.id, season, table, adjustments,
        zones: zoning ? { zones: zoning.zones.map((z) => ({ kind: z.kind, label: names[z.kind] ?? z.label, from: z.from, to: z.to })), note: zoning.note } : null });
      files.set(`${base}/teams.json`, { competition: league.id, season, teams: parsed.teams });
      const leaders = leadersFile(stats, parsed.teams) ?? bzzoiroLeaders(raw.leaders, parsed.teams);
      if (leaders) files.set(`${base}/leaders.json`, { competition: league.id, season, ...leaders });
      const squads = playersFile(join(espn, season, league.id, "squads"), parsed.teams);
      if (squads) files.set(`${base}/players.json`, { competition: league.id, season, ...squads });
      const games = gameFiles(join(espn, season, league.id), parsed.matches, parsed.teams, overruled);
      for (const [name, body] of games?.files ?? []) files.set(`${base}/games/${name}.json`, { competition: league.id, season, ...body });
      // the season's game pages by name, so Home can link a result to its page (Salah, 2026-11-28)
      if (games?.files.size) files.set(`${base}/games.json`, { competition: league.id, season, games: [...games.files.keys()].sort() });
      if (games?.files.size) files.set(`${base}/player-latest.json`, { competition: league.id, season, players: latestByPlayer(games.files, parsed.matches, parsed.teams) });
      // each player's season from the same games (players.mjs; the goal, 2026-11-28): the player pages and the assist and xG leaders
      if (games?.files.size) files.set(`${base}/player-season.json`, { competition: league.id, season, games: games.files.size,
        players: seasonByPlayer(games.files, parsed.matches, parsed.teams) });
      // every goal of the season in one file, newest first (goals.mjs; the goal, 2026-12-05): the app's "when did X last score?"
      if (games?.files.size) {
        const index = goalsIndex(games.files, parsed.matches);
        files.set(`${base}/goals.json`, { competition: league.id, season, games: games.files.size, ...index });
        goalsBySeason.set(season, [...(goalsBySeason.get(season) ?? []), ...index.goals.map((g) => ({ competition: league.id, ...g }))]);
      }
      // How far the source has got: the app says "results up to <date>" rather than pretending a stale table is live.
      meta.leagues[league.id] ??= {};
      meta.leagues[league.id][season] = { finished: finished.length, scheduled: parsed.matches.length - finished.length,
        lastResult: finished.reduce((d, m) => (m.date > d ? m.date : d), "") || null,
        corrections: parsed.matches.filter((m) => m.source === "correction").length,
        overdue: parsed.matches.filter((m) => m.status === "scheduled" && m.date < lateBefore && !postponed.has(m.id)).length, ...(wiki ? { wikipedia: wiki } : {}),
        ...(games ? { espn: games.report } : {}),
        ...(fromBzzoiro.filled || fromBzzoiro.overruled.length ? { bzzoiro: { filled: fromBzzoiro.filled, overruled: fromBzzoiro.overruled } } : {}) };
      have.push(season);
    }
    if (have.length) competitions.push({ id: league.id, name: league.name, country: league.country, seasons: have, current: have.at(-1) });
  }
  // Tournaments (cups and international): separate from competitions.json, whose readers expect one league table per competition.
  const served = [];
  const hide = hiddenCountries();
  meta.tournaments = {};
  for (const t of tournaments()) {
    ours.add(`${t.season}/${t.id}`);
    const path = join(wikipedia, t.season, `${t.id}.json`);
    if (!existsSync(path)) continue;
    const saved = JSON.parse(readFileSync(path, "utf8"));
    const games = [], names = {}, countries = {};
    for (const page of t.pages) {
      if (!saved.pages?.[page.title]) { problems.push(`${t.id} ${t.season}: no saved page "${page.title}"`); continue; }
      const read = pageGames(saved.pages[page.title].wikitext, page, t, now.slice(0, 10));
      games.push(...read.games);
      Object.assign(names, read.names);
      Object.assign(countries, read.countries);
    }
    // Hidden teams (tournaments.json `hide`): no row and no game of theirs, but the tables are worked out from every game first.
    const hidden = new Set(Object.keys(countries).filter((id) => hide.has(countries[id])));
    const shown = (m) => !hidden.has(m.home) && !hidden.has(m.away);
    const tables = groupTables(t, games).map(({ group, name, division, table }) => ({ group, name, division, table: table.filter((r) => !hidden.has(r.team)) }));
    const matches = games.filter(shown).map(({ name, division, ...m }) => m)
      .sort((a, b) => ((a.kickoff ? new Date(a.kickoff).toISOString() : a.date) + a.id).localeCompare((b.kickoff ? new Date(b.kickoff).toISOString() : b.date) + b.id));
    const teams = Object.fromEntries(Object.entries(names).filter(([id]) => !hidden.has(id)).sort((x, y) => x[0].localeCompare(y[0])));
    problems.push(...validate({ matches }, teams).map((p) => `${t.id} ${t.season}: ${p}`));
    const base = `api/v1/${t.id}/${t.season}`;
    files.set(`${base}/matches.json`, { tournament: t.id, season: t.season, matches });
    files.set(`${base}/groups.json`, { tournament: t.id, season: t.season,
      zones: (t.zones ?? []).map((z) => ({ kind: z.kind, label: z.label, from: z.from, to: z.to, division: z.division ?? null })),
      hosts: (t.hosts ?? []).map((c) => nation(c).id), groups: tables });
    files.set(`${base}/teams.json`, { tournament: t.id, season: t.season, teams });
    const detail = gameFiles(join(espn, t.season, t.id), matches, teams, [], hidden);
    for (const [name, body] of detail?.files ?? []) files.set(`${base}/games/${name}.json`, { competition: t.id, season: t.season, ...body });
    if (detail?.files.size) files.set(`${base}/games.json`, { competition: t.id, season: t.season, games: [...detail.files.keys()].sort() });
    if (detail?.files.size) {
      const index = goalsIndex(detail.files, matches);
      files.set(`${base}/goals.json`, { competition: t.id, season: t.season, games: detail.files.size, ...index });
      goalsBySeason.set(t.season, [...(goalsBySeason.get(t.season) ?? []), ...index.goals.map((g) => ({ competition: t.id, ...g }))]);
    }
    current.set(t.id, { matches, teams });  // today.json carries the cups' and internationals' games too, under the tournament's id
    const finished = matches.filter((m) => m.status === "finished");
    meta.tournaments[t.id] = { [t.season]: { finished: finished.length, scheduled: matches.length - finished.length,
      lastResult: finished.reduce((d, m) => (m.date > d ? m.date : d), "") || null,
      overdue: matches.filter((m) => m.status === "scheduled" && m.date < lateBefore).length,
      wikipedia: Object.fromEntries(t.pages.filter((p) => saved.pages?.[p.title]).map((p) => [p.title, saved.pages[p.title].revid])),
      ...(detail ? { espn: detail.report } : {}) } };
    served.push({ id: t.id, name: t.name, full: t.full, region: t.region, teams: t.teams, season: t.season, finals: t.finals });
    usedWikipedia = true;
  }
  files.set("api/v1/tournaments.json", { tournaments: served });
  if (usedWikipedia) meta.sources.push(WIKIPEDIA);
  if (problems.length) throw new Error(`validation failed, nothing written:\n${problems.slice(0, 20).join("\n")}`);
  // Goals of the games we have no matches of our own for (Session C's finding, 2026-12-05: gameFiles keeps a game only when it pairs with
  // one of ours, so the Saudi league, the Coppa Italia, internationals and the seasons before 2025-26 would never be indexed): every other
  // <season>/<competition> folder fetch-espn.mjs saved is indexed as it is. Only goals.json is written for these: the site shows none of them.
  const hiddenTeams = new Set([...[...hide].map((code) => nationNames()[code]).filter(Boolean), ...espnOnlyHidden()].map(teamId));
  // A build that fetches none of them (`goalsOnly` false: Netlify's, ESPN_GOALS_ONLY=off) indexes none of them either: the few old
  // games its cache still holds would answer "when did he last score?" with a goal from weeks ago.
  for (const season of goalsOnly && existsSync(espn) ? readdirSync(espn).sort() : []) {
    if (!statSync(join(espn, season)).isDirectory()) continue;
    for (const comp of readdirSync(join(espn, season)).sort()) {
      if (ours.has(`${season}/${comp}`) || !statSync(join(espn, season, comp)).isDirectory()) continue;
      const index = goalsFromSaved(savedGames(join(espn, season, comp)), hiddenTeams);
      if (!index.games) continue;
      files.set(`api/v1/${comp}/${season}/goals.json`, { competition: comp, season, games: index.games, goals: index.goals, short: index.short, over: index.over });
      goalsBySeason.set(season, [...(goalsBySeason.get(season) ?? []), ...index.goals.map((g) => ({ competition: comp, ...g }))]);
    }
  }
  // Bzzoiro's goals (fetch-bzzoiro-goals.mjs; 2026-12-06) take the place of ESPN's for each competition and season they cover: ESPN's terms
  // do not allow public display, Bzzoiro's licence does, and its goals add up to the score
  const finished = bzzoiroFinished(bzzoiroGoals);
  for (const [season, comps] of goalsFromBzzoiro(bzzoiroGoals)) {
    for (const [comp, { games, goals }] of comps) {
      files.set(`api/v1/${comp}/${season}/goals.json`, { competition: comp, season, source: "bzzoiro", games, goals });
      // the season's assists beside its scorers and clean sheets (2026-12-06), from the same goals
      const names = files.get(`api/v1/${comp}/${season}/teams.json`)?.teams ?? {};
      // only when every finished game of the season is read (2026-12-06: a build reads 150 games, newest first, so a season fills in
      // over several builds, and a part-read season's list was a third of FotMob's); until then, how far the reading has got
      const all = finished.get(comp);
      const short = all && all.season === season && games < all.finished;
      const assists = short ? null : assistsLeaders(goals, names);
      if (assists || short) {
        const path = `api/v1/${comp}/${season}/leaders.json`;
        const had = files.get(path) ?? { competition: comp, season, source: BZZOIRO, goals: null, cleanSheets: null };
        files.set(path, { ...had, assists: short ? { source: BZZOIRO, incomplete: true, games, of: all.finished, rows: [] }
          : { source: BZZOIRO, ...assists } });
      }
      goalsBySeason.set(season, [...(goalsBySeason.get(season) ?? []).filter((g) => g.competition !== comp), ...goals.map((g) => ({ competition: comp, ...g }))]);
    }
  }
  // one file per season with every competition's goals, newest first: a phone keeps a few of these and answers with no network
  for (const [season, goals] of goalsBySeason) {
    files.set(`api/v1/goals/${season}.json`, { season, goals: goals.sort((x, y) => y.date.localeCompare(x.date) || y.game.localeCompare(x.game)) });
  }
  files.set("api/v1/competitions.json", { competitions });
  // each club's and league's Bzzoiro id, for the app's crests (crestIds); the ids only
  let lists = {};
  try { lists = JSON.parse(readFileSync(join(bzzoiroGoals, "lists.json"), "utf8")); } catch { /* no lists yet: leagues only */ }
  const crests = crestIds(lists, leagues(), new Map([...current].map(([id, { teams }]) => [id, teams])));
  files.set("api/v1/crests.json", { source: BZZOIRO, ...crests });
  // today.json: every league's and tournament's games from yesterday to three days ahead, with names, so a widget reads one small file
  const day0 = Date.parse(`${now.slice(0, 10)}T00:00:00Z`);
  const from = new Date(day0 - 86_400_000).toISOString().slice(0, 10), to = new Date(day0 + 3 * 86_400_000).toISOString().slice(0, 10);
  const around = [...current].flatMap(([league, { matches, teams }]) => matches.filter((m) => m.date >= from && m.date <= to)
    .map((m) => ({ league, ...m, homeName: teams[m.home], awayName: teams[m.away] })));
  // by the moment of kick-off: a tournament's kickoff carries the ground's UTC offset, so the strings alone would not sort
  const at = (m) => (m.kickoff ? new Date(m.kickoff).toISOString() : m.date);
  around.sort((a, b) => (at(a) + a.id).localeCompare(at(b) + b.id));
  files.set("api/v1/today.json", { generatedAt: now, from, to, matches: around });
  // The contract travels with the data, so a reader can check what it got against the shapes it was promised (tests/api-schema.test.ts).
  files.set("api/v1/schema.json", JSON.parse(readFileSync(join(ROOT, "data/api/schema.json"), "utf8")));
  // Every file's bytes and their sha256 in meta.json: a reader that finds a mismatch has a half-published or stale copy.
  const bytes = new Map([...files].map(([path, body]) => [path, JSON.stringify(body)]));
  // A calendar per team (calendar.mjs), from the same games as today.json: each league's latest season and each tournament.
  const titles = Object.fromEntries([...competitions.map((c) => [c.id, c.name]), ...served.map((t) => [t.id, t.name])]);
  for (const [path, text] of teamCalendars({ current, names: titles, now, site: SITE })) bytes.set(path, text);
  meta.files = Object.fromEntries([...bytes].map(([path, text]) => [path, createHash("sha256").update(text).digest("hex")]));
  bytes.set("api/v1/meta.json", JSON.stringify(meta));
  // Write beside the old API, then swap, so a reader never sees half of one build and half of another.
  const fresh = join(out, "api.next"), live = join(out, "api"), old = join(out, "api.old");
  rmSync(fresh, { recursive: true, force: true });
  for (const [path, text] of bytes) {
    const target = join(fresh, path.replace(/^api\//, ""));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  rmSync(old, { recursive: true, force: true });
  if (existsSync(live)) renameSync(live, old);
  renameSync(fresh, live);
  rmSync(old, { recursive: true, force: true });
  return { files: bytes.size, competitions: competitions.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const done = build({ input: arg("input", join(root, "data/openfootball")), wikipedia: arg("wikipedia", join(root, "data/wikipedia")), espn: arg("espn", join(root, "data/espn")), out: arg("out", join(root, "public")),
    seasons: arg("seasons", "2025-26,2026-27").split(","), goalsOnly: process.env.ESPN_GOALS_ONLY !== "off" });
  console.log(`api: ${done.files} files for ${done.competitions} competitions`);
}
