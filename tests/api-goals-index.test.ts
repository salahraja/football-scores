// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Ajv from "ajv/dist/2020";
import { afterAll, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { reduceMatch } from "../scripts/api/espn.mjs";
import { HIDDEN_TEAM, goalsFromSaved, goalsIndex } from "../scripts/api/goals.mjs";

// The goal (Salah, 2026-12-05): the app answers "when's the last time Ronaldo scored?" from data, with no network. The game files hold
// every goal, but one file per game: a question would open a thousand files. goals.json is every goal of a season in one small file,
// newest first, with the names written out.
const P = (id: string, side: "home" | "away", name: string) => ({ id, name, side, number: 9, position: "F", starter: true });
const g1 = { match: "it-1:2026-08-24:juventus-parma", players: [P("1", "home", "Dušan Vlahović"), P("2", "home", "Kenan Yıldız"), P("3", "away", "Ange-Yoan Bonny")],
  events: [{ minute: "23'", kind: "goal", side: "home", player: "1", other: "2" }, { minute: "40'", kind: "yellow", side: "away", player: "3", other: null },
    { minute: "61'", kind: "sub", side: "home", player: "2", other: "1" }, { minute: "88'", kind: "penalty", side: "home", player: "2", other: null }] };
const g2 = { match: "it-1:2026-08-31:inter-juventus", players: [P("1", "away", "Dušan Vlahović"), P("2", "away", "Kenan Yıldız"), P("7", "home", "Lautaro Martínez")],
  events: [{ minute: "45'+2'", kind: "goal", side: "home", player: "7", other: null }, { minute: "45'", kind: "own-goal", side: "home", player: "2", other: null },
    { minute: "90'+4'", kind: "goal", side: "away", player: "1", other: null }] };
const matches = [{ id: g1.match, date: "2026-08-24", home: "juventus", away: "parma", status: "finished", score: { ft: [2, 0] } },
  { id: g2.match, date: "2026-08-31", home: "inter", away: "juventus", status: "finished", score: { ft: [2, 1] } }];
const files = new Map<string, unknown>([["2026-08-24-juventus-parma", g1], ["2026-08-31-inter-juventus", g2]]);

describe("the goals of a season", () => {
  const { goals, short } = goalsIndex(files, matches);

  it("lists every goal newest first: the latest game first, and the latest minute first within a game (added time counts)", () => {
    expect(goals.map((g) => [g.date, g.minute, g.name])).toEqual([
      ["2026-08-31", "90'+4'", "Dušan Vlahović"], ["2026-08-31", "45'+2'", "Lautaro Martínez"], ["2026-08-31", "45'", "Kenan Yıldız"],
      ["2026-08-24", "88'", "Kenan Yıldız"], ["2026-08-24", "23'", "Dušan Vlahović"]]);
  });

  it("says who scored, for which team, against whom, in which game, and who assisted", () => {
    expect(goals[4]).toEqual({ date: "2026-08-24", game: "2026-08-24-juventus-parma", minute: "23'", kind: "goal", team: "juventus", against: "parma",
      player: "1", name: "Dušan Vlahović", assist: "2", assistName: "Kenan Yıldız" });
    expect(goals[3]).toMatchObject({ kind: "penalty", team: "juventus", player: "2", assist: null, assistName: null });
  });

  it("gives an own goal to the team it counted for, and still names the player who scored it", () => {
    expect(goals[2]).toMatchObject({ kind: "own-goal", team: "inter", against: "juventus", player: "2", name: "Kenan Yıldız" });
  });

  it("leaves out cards and substitutions", () => {
    expect(goals.every((g) => ["goal", "penalty", "own-goal"].includes(g.kind))).toBe(true);
    expect(goals).toHaveLength(5);
  });

  it("names no game as short when the goals add up to the score", () => {
    expect(short).toEqual([]);
  });

  it("drops a penalty shootout: the kicks past the score are not goals", () => {
    const cup = { match: "cup:final", players: [P("1", "home", "A"), P("3", "away", "B")], events: [
      { minute: "10'", kind: "goal", side: "home", player: "1", other: null }, { minute: "80'", kind: "penalty", side: "away", player: "3", other: null },
      { minute: "120'", kind: "penalty", side: "home", player: "1", other: null }, { minute: "120'", kind: "penalty", side: "away", player: "3", other: null },
      { minute: "120'", kind: "penalty", side: "home", player: "1", other: null }] };
    const out = goalsIndex(new Map([["2026-05-30-a-b", cup]]), [{ id: "cup:final", date: "2026-05-30", home: "a", away: "b", status: "finished", score: { ft: [1, 1] } }]);
    expect(out.goals.map((g) => [g.minute, g.kind, g.team])).toEqual([["80'", "penalty", "b"], ["10'", "goal", "a"]]);
    expect(out.short).toEqual([]);
  });

  it("names a game whose goals do not add up to the score, and keeps the goals it has", () => {
    const thin = { ...g1, events: [g1.events[0]] };  // the feed named one of two goals (a friendly, say)
    const out = goalsIndex(new Map([["2026-08-24-juventus-parma", thin]]), matches);
    expect(out.goals).toHaveLength(1);
    expect(out.short).toEqual(["2026-08-24-juventus-parma"]);
  });

  // Session C, 2026-12-05, on all of 2025-26: ESPN lists every goal of some games twice (Wrexham-Norwich), and keeps a disallowed goal
  // in a few others, so their goals add up to more than the score.
  it("counts a goal ESPN lists twice once: same minute, same player, same side, same kind", () => {
    const twice = { ...g1, events: [g1.events[0], g1.events[0], g1.events[3], g1.events[3]] };
    const out = goalsIndex(new Map([["2026-08-24-juventus-parma", twice]]), matches);
    expect(out.goals.map((g) => g.minute)).toEqual(["88'", "23'"]);
    expect(out.short).toEqual([]);
    expect(out.over).toEqual([]);
  });

  it("names a game whose goals still add up to more than the score, and keeps them all (which one was disallowed is unknown)", () => {
    const extra = { ...g1, events: [...g1.events, { minute: "90'", kind: "goal", side: "home", player: "1", other: null }] };
    const out = goalsIndex(new Map([["2026-08-24-juventus-parma", extra]]), matches);
    expect(out.goals).toHaveLength(3);
    expect(out.over).toEqual(["2026-08-24-juventus-parma"]);
    expect(out.short).toEqual([]);
  });

  it("keeps a goal whose scorer the feed did not name, with a null name, and never invents one", () => {
    const anon = { ...g1, events: [{ minute: "5'", kind: "goal", side: "home", player: null, other: null }, g1.events[3]] };
    const out = goalsIndex(new Map([["2026-08-24-juventus-parma", anon]]), matches);
    expect(out.goals[1]).toMatchObject({ player: null, name: null });
  });
});

// Session C, 2026-12-05: the build keeps an ESPN game only when it pairs with one of OUR matches. The Saudi league, the Coppa Italia,
// internationals and the seasons before 2025-26 have no matches of ours, so their goals come straight from the games fetch-espn.mjs saved.
describe("the goals of games we have no matches for", () => {
  const saved = (over: object = {}) => ({ espn: "700", kickoff: "2026-12-04T17:00Z", home: { name: "Al Nassr", score: 2, formation: "4-2-3-1" },
    away: { name: "Al Qadsiah", score: 1, formation: "4-4-2" }, players: [P("9", "home", "Cristiano Ronaldo"), P("10", "home", "Sadio Mané"), P("4", "away", "Nacho")],
    events: [{ minute: "30'", kind: "goal", side: "away", player: "4", other: null }, { minute: "61'", kind: "goal", side: "home", player: "9", other: "10" },
      { minute: "75'", kind: "own-goal", side: "home", player: "4", other: null }], ...over });

  it("come from the saved game itself: the date from its kick-off, the teams by our ids, the score ESPN gave", () => {
    const { goals, short, games } = goalsFromSaved([saved()]);
    expect(games).toBe(1);
    expect(short).toEqual([]);
    expect(goals[1]).toEqual({ date: "2026-12-04", game: "2026-12-04-al-nassr-al-qadsiah", minute: "61'", kind: "goal", team: "al-nassr", against: "al-qadsiah",
      player: "9", name: "Cristiano Ronaldo", assist: "10", assistName: "Sadio Mané" });
    expect(goals.map((g) => g.minute)).toEqual(["75'", "61'", "30'"]);
  });

  it("leave out a hidden team's game without a word", () => {
    expect(goalsFromSaved([saved()], new Set(["al-qadsiah"]))).toEqual({ goals: [], short: [], over: [], games: 0 });
  });

  // ESPN's games carry no country, so a club of a hidden country can only be known by its name. Salah: no Israeli club, no game of theirs.
  it("leave out an Israeli club's game by its name, home or away, and keep a club that only sounds alike", () => {
    const game = (home: string, away: string, id: string) => saved({ espn: id, home: { name: home, score: 2 }, away: { name: away, score: 1 } });
    for (const club of ["Maccabi Tel Aviv", "Maccabi Haifa", "Hapoel Be'er Sheva", "Beitar Jerusalem", "Bnei Sakhnin", "Ironi Kiryat Shmona", "FC Ashdod", "Israel U21"]) {
      expect(goalsFromSaved([game(club, "Ajax", "1")]).games, club).toBe(0);
      expect(goalsFromSaved([game("Ajax", club, "2")]).games, club).toBe(0);
    }
    expect(goalsFromSaved([game("Ajax", "PSV Eindhoven", "3")]).games).toBe(1);
    expect(HIDDEN_TEAM.test("Israel Reyes")).toBe(true);  // a team name is what is tested, never a player's
    expect(goalsFromSaved([saved({ players: [P("9", "home", "Israel Reyes")], events: [{ minute: "5'", kind: "goal", side: "home", player: "9", other: null },
      { minute: "9'", kind: "goal", side: "home", player: "9", other: null }, { minute: "30'", kind: "goal", side: "away", player: null, other: null }] })]).goals).toHaveLength(3);
  });

  it("leave out a game with no final score yet", () => {
    expect(goalsFromSaved([saved({ home: { name: "Al Nassr", score: null }, away: { name: "Al Qadsiah", score: null } })]).games).toBe(0);
  });

  it("drop a shootout and name a game that is short, as for our own matches", () => {
    const shootout = saved({ events: [...saved().events, { minute: "120'", kind: "penalty", side: "home", player: "9", other: null }] });
    expect(goalsFromSaved([shootout]).goals).toHaveLength(3);
    expect(goalsFromSaved([saved({ events: [] })]).short).toEqual(["2026-12-04-al-nassr-al-qadsiah"]);
  });

  it("count a game saved twice once", () => {
    expect(goalsFromSaved([saved(), saved()]).goals).toHaveLength(3);
  });
});

const made: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-goals-")); made.push(d); return d; };
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

describe("goals.json in the build", () => {
  const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
  const espn = tmp(), out = tmp();
  mkdirSync(join(espn, "2025-26", "it-1"), { recursive: true });
  writeFileSync(join(espn, "2025-26", "it-1", "9001.json"), JSON.stringify({ ...reduceMatch(summary, plays), kickoff: "2025-08-24T18:45Z",
    home: { name: "Juventus", score: 2, formation: "4-3-3" }, away: { name: "Parma Calcio 1913", score: 0, formation: "3-5-2" } }));
  build({ input: "tests/fixtures/openfootball", wikipedia: tmp(), espn, out, seasons: ["2025-26"], now: "2026-05-25T09:00:00Z" });
  const read = (p: string) => JSON.parse(readFileSync(join(out, p), "utf8"));
  const league = read("api/v1/it-1/2025-26/goals.json");

  it("is written for a league season that has game files", () => {
    expect(league).toMatchObject({ competition: "it-1", season: "2025-26", games: 1 });
    expect(league.goals[0]).toMatchObject({ date: "2025-08-24", game: "2025-08-24-juventus-parma", team: "juventus", against: "parma" });
  });

  it("is also written once for the whole season, every competition together, each goal with its competition", () => {
    const all = read("api/v1/goals/2025-26.json");
    expect(all.season).toBe("2025-26");
    expect(all.goals.length).toBe(league.goals.length);
    expect(all.goals.every((g: { competition: string }) => g.competition === "it-1")).toBe(true);
  });

  it("is written for a competition and season the site has no matches for, from the saved games alone", () => {
    const espn2 = tmp(), out2 = tmp();
    mkdirSync(join(espn2, "2023-24", "ksa-1"), { recursive: true });
    writeFileSync(join(espn2, "2023-24", "ksa-1", "700.json"), JSON.stringify({ espn: "700", kickoff: "2023-12-01T17:00Z",
      home: { name: "Al Nassr", score: 1, formation: null }, away: { name: "Al Hilal", score: 0, formation: null },
      players: [{ id: "9", name: "Cristiano Ronaldo", side: "home", number: 7, position: "F", starter: true }],
      events: [{ minute: "61'", kind: "goal", side: "home", player: "9", other: null }], shots: [], positions: false, touches: {} }));
    build({ input: "tests/fixtures/openfootball", wikipedia: tmp(), espn: espn2, out: out2, seasons: ["2025-26"], now: "2026-05-25T09:00:00Z" });
    const ksa = JSON.parse(readFileSync(join(out2, "api/v1/ksa-1/2023-24/goals.json"), "utf8"));
    expect(ksa).toMatchObject({ competition: "ksa-1", season: "2023-24", games: 1, short: [] });
    expect(ksa.goals[0]).toMatchObject({ date: "2023-12-01", name: "Cristiano Ronaldo", team: "al-nassr", against: "al-hilal" });
    const all = JSON.parse(readFileSync(join(out2, "api/v1/goals/2023-24.json"), "utf8"));
    expect(all.goals[0]).toMatchObject({ competition: "ksa-1", name: "Cristiano Ronaldo" });
  });

  it("leaves a hidden country's national team out of those too (tournaments.json hide)", () => {
    const espn3 = tmp(), out3 = tmp();
    mkdirSync(join(espn3, "2025-26", "friendlies"), { recursive: true });
    const game = (id: string, home: string, away: string) => writeFileSync(join(espn3, "2025-26", "friendlies", `${id}.json`), JSON.stringify({ espn: id,
      kickoff: "2025-10-10T18:00Z", home: { name: home, score: 1, formation: null }, away: { name: away, score: 0, formation: null },
      players: [{ id: "1", name: "A Player", side: "home", number: 9, position: "F", starter: true }],
      events: [{ minute: "5'", kind: "goal", side: "home", player: "1", other: null }], shots: [], positions: false, touches: {} }));
    game("1", "Israel", "Norway"); game("2", "Portugal", "Israel"); game("3", "Portugal", "Norway");
    build({ input: "tests/fixtures/openfootball", wikipedia: tmp(), espn: espn3, out: out3, seasons: ["2025-26"], now: "2026-05-25T09:00:00Z" });
    const index = JSON.parse(readFileSync(join(out3, "api/v1/friendlies/2025-26/goals.json"), "utf8"));
    expect(index.games).toBe(1);
    expect(index.goals.map((g: { game: string }) => g.game)).toEqual(["2025-10-10-portugal-norway"]);
  });

  it("matches its shape in the schema", () => {
    const schema = JSON.parse(readFileSync("data/api/schema.json", "utf8"));
    const ajv = new Ajv({ allErrors: true, strict: true, strictRequired: false }); ajv.addSchema(schema);
    expect(ajv.validate(`${schema.$id}#/$defs/goalIndex`, league), JSON.stringify(ajv.errors)).toBe(true);
    expect(ajv.validate(`${schema.$id}#/$defs/goalsSeason`, read("api/v1/goals/2025-26.json")), JSON.stringify(ajv.errors)).toBe(true);
  });
});
