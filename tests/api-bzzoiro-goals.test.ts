// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { assistsLeaders, fetchBzzoiroGoals, goalsFromBzzoiro, reduceGame } from "../scripts/api/fetch-bzzoiro-goals.mjs";

// This season's goals from Bzzoiro (overnight queue, 2026-12-06): the app's Ask box reads api/v1/goals/<season>.json (PR #115's shape) and
// said "This season's goals aren't on golboard yet". Bzzoiro gives each finished game's incidents: goal_type regular | penalty | ownGoal,
// is_home the side the goal counted for, the scorer's short name ("W. Geubbels"); the game's lineups give the full names. On the 394 games
// of the archive (~/golboard-archive, 2026-12-06) the goals added up to the final score every time. Invented games and players below, in
// Bzzoiro's real shapes.
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
const fresh = () => { const d = mkdtempSync(join(tmpdir(), "golboard-bzzgoals-")); dirs.push(d); return d; };
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

const incidents = { event_id: 501, incidents: [
  { text: "FT", type: "period", minute: 90, home_score: 2, away_score: 2 },
  { type: "goal", goal_type: "penalty", minute: 90, added_time: 4, is_home: false, player: "B. Bravo", player_id: 22, home_score: 2, away_score: 2 },
  { type: "penalty_missed", minute: 80, is_home: true, player: "A. Alpha", player_id: 11 },
  { type: "goal", goal_type: "ownGoal", minute: 61, added_time: null, is_home: true, player: "C. Charlie", player_id: 33, home_score: 2, away_score: 1 },
  { type: "card", minute: 50, is_home: false, player: "C. Charlie" },
  { type: "goal", goal_type: "regular", minute: 30, added_time: null, is_home: false, player: "B. Bravo", player_id: 22, assist: "C. Charlie", home_score: 1, away_score: 1 },
  { type: "goal", goal_type: "regular", minute: 12, added_time: null, is_home: true, player: "A. Alpha", player_id: 11, assist: "D. Delta", home_score: 1, away_score: 0 },
] };
const lineups = { event_id: 501, lineups: {
  home: { team_name: "Alpha FC", players: [{ id: 11, name: "Anna Alpha", short_name: "A. Alpha" }, { id: 44, name: "Dora Delta", short_name: "D. Delta" }] },
  away: { team_name: "Beta Calcio", players: [{ id: 22, name: "Bea Bravo", short_name: "B. Bravo" }],
    substitutes: [{ id: 33, name: "Cleo Charlie", short_name: "C. Charlie" }] } } };
const event = (id: number, home: string, away: string, date: string, score = [2, 2]) =>
  ({ id, league_id: 4, home_team: home, away_team: away, event_date: date, status: "finished", home_score: score[0], away_score: score[1] });

describe("one game's goals", () => {
  it("in the order they came: the minute with its added time, the kind, the side it counted for, the scorer's full name", () => {
    const g = reduceGame(event(501, "Alpha FC", "Beta Calcio", "2026-11-29T19:45:00Z"), incidents, lineups, { id: "it-1", season: "2026-27" });
    expect(g).toEqual({ event: 501, league: "it-1", season: "2026-27", kickoff: "2026-11-29T19:45:00Z", home: "Alpha FC", away: "Beta Calcio", score: [2, 2],
      goals: [
        { minute: "12'", kind: "goal", side: "home", player: "11", name: "Anna Alpha", assistName: "Dora Delta" },
        { minute: "30'", kind: "goal", side: "away", player: "22", name: "Bea Bravo", assistName: "Cleo Charlie" },
        // an own goal counts for the side Bzzoiro marks (is_home), scored by a player of the other
        { minute: "61'", kind: "own-goal", side: "home", player: "33", name: "Cleo Charlie", assistName: null },
        { minute: "90'+4'", kind: "penalty", side: "away", player: "22", name: "Bea Bravo", assistName: null },
      ] });
  });

  it("takes the score from the full-time line, not from a list read before the last goal", () => {
    const g = reduceGame(event(501, "Alpha FC", "Beta Calcio", "2026-11-29T19:45:00Z", [2, 1]), incidents, lineups, { id: "it-1", season: "2026-27" });
    expect(g.score).toEqual([2, 2]);
  });

  it("keeps the short name when the lineups are missing", () => {
    const g = reduceGame(event(501, "Alpha FC", "Beta Calcio", "2026-11-29T19:45:00Z"), incidents, null, { id: "it-1", season: "2026-27" });
    expect(g.goals[0]).toMatchObject({ name: "A. Alpha", assistName: "D. Delta" });
  });
});

describe("fetching the goals", () => {
  const leagues = [{ id: "it-1", bzzoiro: 4, tz: "Europe/Rome" }];
  const now = new Date("2026-12-06T06:00:00Z");
  const feed = (asked: string[], { games = [event(501, "Alpha FC", "Beta Calcio", "2026-11-29T19:45:00Z"), event(502, "Gamma", "Delta", "2026-11-30T19:45:00Z", [0, 0]),
    event(503, "Maccabi Nowhere", "Gamma", "2026-11-28T19:45:00Z", [1, 0])] } = {}) => async (url: string) => {
    asked.push(url);
    if (url.endsWith("/leagues/4/")) return ok({ id: 4, current_season: { id: 40, name: "2026/2027", start_date: "2026-08-22", end_date: "2027-05-30" } }) as never;
    if (url.includes("/events/?")) return ok({ next: null, results: games }) as never;
    if (url.endsWith("/incidents/")) return ok(url.includes("/501/") ? incidents : { event_id: 502, incidents: [{ text: "FT", type: "period", home_score: 0, away_score: 0 }] }) as never;
    if (url.endsWith("/lineups/")) return ok(url.includes("/501/") ? lineups : { lineups: null }) as never;
    return { ok: false, status: 404, json: async () => ({}) } as never;
  };

  it("lists each league's finished games once, then fetches the new ones newest first, two requests each, and saves each game once", async () => {
    const out = fresh();
    const asked: string[] = [];
    const report = await fetchBzzoiroGoals({ out, token: "SECRET-TOKEN", leagues, fetchFn: feed(asked), wait: async () => {}, now });
    expect(asked).toEqual([
      "https://sports.bzzoiro.com/api/v2/leagues/4/",
      "https://sports.bzzoiro.com/api/v2/events/?league_id=4&season_id=40&status=finished&limit=200",
      "https://sports.bzzoiro.com/api/v2/events/502/incidents/", "https://sports.bzzoiro.com/api/v2/events/502/lineups/",
      "https://sports.bzzoiro.com/api/v2/events/501/incidents/", "https://sports.bzzoiro.com/api/v2/events/501/lineups/"]);
    expect(report).toEqual({ fetched: 2, left: 0, failed: [] });
    expect(readdirSync(join(out, "2026-27")).sort()).toEqual(["501.json", "502.json"]);  // the Israeli club's game is never asked about
    for (const f of readdirSync(join(out, "2026-27"))) expect(readFileSync(join(out, "2026-27", f), "utf8")).not.toContain("SECRET-TOKEN");

    // the next build: the list is fresh (six hours), the games are saved, nothing is asked
    const again: string[] = [];
    await fetchBzzoiroGoals({ out, token: "T", leagues, fetchFn: feed(again), wait: async () => {}, now: new Date(now.getTime() + 2 * 3_600_000) });
    expect(again).toEqual([]);
  });

  it("asks for at most `max` games a build, newest first, and says how many are left", async () => {
    const out = fresh();
    const asked: string[] = [];
    const report = await fetchBzzoiroGoals({ out, token: "T", leagues, max: 1, fetchFn: feed(asked), wait: async () => {}, now });
    expect(report).toEqual({ fetched: 1, left: 1, failed: [] });
    expect(existsSync(join(out, "2026-27", "502.json"))).toBe(true);
  });

  it("without a token asks nothing; a game that fails is asked again next build", async () => {
    const out = fresh();
    expect(await fetchBzzoiroGoals({ out, token: "", leagues, fetchFn: async () => { throw new Error("asked"); }, wait: async () => {}, now }))
      .toEqual({ fetched: 0, left: 0, failed: [] });
    const flaky = async (url: string) => (url.includes("/incidents/") ? { ok: false, status: 503, json: async () => ({}) } : await feed([])(url)) as never;
    const report = await fetchBzzoiroGoals({ out, token: "T", leagues, fetchFn: flaky, wait: async () => {}, now });
    expect(report.failed).toEqual(["502 (HTTP 503)", "501 (HTTP 503)"]);
    expect(existsSync(join(out, "2026-27"))).toBe(false);
  });
});

function saved() {
  const dir = fresh();
  mkdirSync(join(dir, "2026-27"), { recursive: true });
  const g = reduceGame(event(501, "Alpha FC", "Beta Calcio", "2026-11-29T23:30:00Z"), incidents, lineups, { id: "it-1", season: "2026-27" });
  writeFileSync(join(dir, "2026-27", "501.json"), JSON.stringify(g));
  return dir;
}

describe("the goals index from Bzzoiro", () => {

  it("in PR #115's shape, newest first, with the date in the league's clock and our club ids", () => {
    const index = goalsFromBzzoiro(saved(), [{ id: "it-1", tz: "Europe/Rome" }]);
    const { games, goals } = index.get("2026-27")!.get("it-1")!;
    expect(games).toBe(1);
    // 23:30 UTC on 29 November is 00:30 on the 30th in Rome
    expect(goals[0]).toEqual({ date: "2026-11-30", game: "2026-11-30-alpha-beta", minute: "90'+4'", kind: "penalty", team: "beta", against: "alpha",
      player: "22", name: "Bea Bravo", assist: null, assistName: null });
    expect(goals.map((g: { minute: string }) => g.minute)).toEqual(["90'+4'", "61'", "30'", "12'"]);
    expect(goals[1]).toMatchObject({ kind: "own-goal", team: "alpha", against: "beta", name: "Cleo Charlie" });
  });

  it("the build writes api/v1/goals/<season>.json from it, in place of ESPN's for that competition and season", () => {
    const out = fresh(), espn = fresh();
    build({ input: "tests/fixtures/openfootball", wikipedia: fresh(), espn, bzzoiro: fresh(), bzzoiroGoals: saved(), out, seasons: ["2025-26"], now: "2026-12-06T06:00:00Z" });
    const file = JSON.parse(readFileSync(join(out, "api/v1/goals/2026-27.json"), "utf8"));
    expect(file.season).toBe("2026-27");
    expect(file.goals).toHaveLength(4);
    expect(file.goals[0]).toMatchObject({ competition: "it-1", date: "2026-11-30", minute: "90'+4'", name: "Bea Bravo" });
    expect(JSON.parse(readFileSync(join(out, "api/v1/it-1/2026-27/goals.json"), "utf8"))).toMatchObject({ competition: "it-1", season: "2026-27", source: "bzzoiro" });
  });
});

// Assists (overnight queue, 2026-12-06): the goals from Bzzoiro carry the assist's full name, so leaders.json gets a top-20 assists list
// beside the scorers and clean sheets, for every league whose season's goals come from Bzzoiro.
describe("the assists list", () => {
  const goal = (assistName: string | null, team: string, kind = "goal", date = "2026-11-30") =>
    ({ date, game: `${date}-${team}-x`, minute: "10'", kind, team, against: "x", player: "1", name: "Someone", assist: null, assistName });

  it("counts each player's assists, best first, ties sharing a rank, at most 20, and names the club", () => {
    const goals = [goal("Dora Delta", "alpha"), goal("Dora Delta", "alpha"), goal("Cleo Charlie", "beta"), goal("Ed Echo", "beta"),
      goal(null, "alpha"), goal("Dora Delta", "alpha", "penalty")];
    const list = assistsLeaders(goals, { alpha: "Alpha FC", beta: "Beta Calcio" });
    expect(list).toEqual({ asOf: "2026-11-30", rows: [
      { rank: 1, player: "Dora Delta", club: "Alpha FC", team: "alpha", value: 2 },
      { rank: 2, player: "Cleo Charlie", club: "Beta Calcio", team: "beta", value: 1 },
      { rank: 2, player: "Ed Echo", club: "Beta Calcio", team: "beta", value: 1 }] });
    const many = Array.from({ length: 30 }, (_, i) => goal(`Player ${i}`, "alpha"));
    expect(assistsLeaders(many, { alpha: "Alpha FC" })!.rows).toHaveLength(20);
    expect(assistsLeaders([goal(null, "alpha")], {})).toBeNull();
  });

  // 2026-12-06, Salah comparing with FotMob: our assists were a third of theirs. Each build reads 150 games, newest first, so the
  // season fills in over several builds; until every finished game is read the list is short, and a short list is worse than none.
  it("is left out, saying how far the reading has got, until every finished game of the season is read", () => {
    const dir = saved();
    writeFileSync(join(dir, "lists.json"), JSON.stringify({ "it-1": { at: "2026-12-06T06:00:00Z", season: "2026-27",
      games: [{ id: 1, home_team: "Alpha", away_team: "Beta" }, { id: 2, home_team: "Alpha", away_team: "Beta" }, { id: 3, home_team: "Beta", away_team: "Alpha" }] } }));
    const out = fresh();
    build({ input: "tests/fixtures/openfootball", wikipedia: fresh(), espn: fresh(), bzzoiro: fresh(), bzzoiroGoals: dir, out, seasons: ["2025-26"], now: "2026-12-06T06:00:00Z" });
    const leaders = JSON.parse(readFileSync(join(out, "api/v1/it-1/2026-27/leaders.json"), "utf8"));
    expect(leaders.assists).toMatchObject({ incomplete: true, games: 1, of: 3, rows: [] });
  });

  it("the build puts it in leaders.json beside the other lists, and makes the file when there was none", () => {
    const out = fresh();
    build({ input: "tests/fixtures/openfootball", wikipedia: fresh(), espn: fresh(), bzzoiro: fresh(), bzzoiroGoals: saved(), out, seasons: ["2025-26"], now: "2026-12-06T06:00:00Z" });
    const leaders = JSON.parse(readFileSync(join(out, "api/v1/it-1/2026-27/leaders.json"), "utf8"));
    // one assist each: both first, in name order
    expect(leaders.assists.rows).toEqual([{ rank: 1, player: "Cleo Charlie", club: "beta", team: "beta", value: 1 },
      { rank: 1, player: "Dora Delta", club: "alpha", team: "alpha", value: 1 }]);
    expect(leaders.assists.source.name).toBe("Bzzoiro");
  });
});
