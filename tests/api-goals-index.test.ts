// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Ajv from "ajv/dist/2020";
import { afterAll, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { reduceMatch } from "../scripts/api/espn.mjs";
import { goalsIndex } from "../scripts/api/goals.mjs";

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

  it("keeps a goal whose scorer the feed did not name, with a null name, and never invents one", () => {
    const anon = { ...g1, events: [{ minute: "5'", kind: "goal", side: "home", player: null, other: null }, g1.events[3]] };
    const out = goalsIndex(new Map([["2026-08-24-juventus-parma", anon]]), matches);
    expect(out.goals[1]).toMatchObject({ player: null, name: null });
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

  it("matches its shape in the schema", () => {
    const schema = JSON.parse(readFileSync("data/api/schema.json", "utf8"));
    const ajv = new Ajv({ allErrors: true, strict: true, strictRequired: false }); ajv.addSchema(schema);
    expect(ajv.validate(`${schema.$id}#/$defs/goalIndex`, league), JSON.stringify(ajv.errors)).toBe(true);
    expect(ajv.validate(`${schema.$id}#/$defs/goalsSeason`, read("api/v1/goals/2025-26.json")), JSON.stringify(ajv.errors)).toBe(true);
  });
});
