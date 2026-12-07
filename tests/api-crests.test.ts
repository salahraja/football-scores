// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Ajv from "ajv/dist/2020";
import { afterAll, describe, expect, it } from "vitest";
import { build, crestIds } from "../scripts/api/build.mjs";
import { teamId } from "../scripts/api/teams.mjs";

// Salah, 2026-12-06: real crests. Bzzoiro's licence (s.6) lets an app show its team images "to identify teams within your application",
// and the app hotlinks them (https://sports.bzzoiro.com/img/team/<id>/), so the API publishes only which Bzzoiro id is which of our
// clubs and leagues: api/v1/crests.json. Ids only, no raw data (s.2, s.4). The ids come from the games fetch-bzzoiro-goals.mjs lists.
const game = (home: string, homeId: number, away: string, awayId: number) =>
  ({ id: homeId * 1000 + awayId, event_date: "2026-12-06T17:00:00+00:00", home_team: home, home_team_id: homeId, away_team: away, away_team_id: awayId,
    home_score: 1, away_score: 0, status: "finished" });

describe("crestIds", () => {
  const brazil = { id: "br-1", bzzoiro: 9, names: { "Vitória": "Vitória - BA" } };
  const italy = { id: "it-1", bzzoiro: 4 };
  const lists = {
    "it-1": { at: "x", season: "2026-27", games: [game("Juventus", 73, "Udinese", 75), game("Nobody FC", 999, "Juventus", 73)] },
    "br-1": { at: "x", season: "2026", games: [game("Vitória", 1984, "Flamengo", 5981)] },
  };
  const teams = new Map<string, Record<string, string>>([
    ["it-1", { juventus: "Juventus", udinese: "Udinese" }],
    ["br-1", { [teamId("Vitória - BA")]: "Vitória", flamengo: "Flamengo" }],
  ]);
  const crests = crestIds(lists, [italy, brazil, { id: "xx-1" }], teams);

  it("names both sides of a game by our ids", () => {
    expect(crests.teams).toMatchObject({ juventus: 73, udinese: 75, flamengo: 5981 });
  });

  it("reads a renamed club by the league's name for it", () => {
    expect(crests.teams[teamId("Vitória - BA")]).toBe(1984);
    expect(crests.teams[teamId("Vitória")]).toBeUndefined();
  });

  it("leaves out a club we cannot name", () => {
    expect(Object.values(crests.teams)).not.toContain(999);
    expect(Object.keys(crests.teams).sort()).toEqual(["flamengo", "juventus", "udinese", teamId("Vitória - BA")].sort());
  });

  it("gives each league its Bzzoiro id, and none to a league without one", () => {
    expect(crests.leagues).toEqual({ "it-1": 4, "br-1": 9 });
  });
});

describe("api/v1/crests.json", () => {
  const dirs: string[] = [];
  const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-crests-")); dirs.push(d); return d; };
  afterAll(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
  const goals = tmp(), out = tmp();
  writeFileSync(join(goals, "lists.json"), JSON.stringify({ "it-1": { at: "2025-09-14T09:00:00Z", season: "2025-26",
    games: [game("Juventus", 73, "Parma", 80), game("Nobody FC", 999, "Inter", 76)] } }));
  build({ input: "tests/fixtures/openfootball", espn: tmp(), bzzoiro: tmp(), bzzoiroGoals: goals, out, seasons: ["2025-26"], now: "2025-09-14T09:00:00Z" });
  const read = (path: string) => JSON.parse(readFileSync(join(out, path), "utf8"));

  it("is published with Bzzoiro credited, the ids only, and listed in meta", () => {
    const crests = read("api/v1/crests.json");
    expect(crests.source).toEqual({ name: "Bzzoiro", url: "https://sports.bzzoiro.com/", licence: "Bzzoiro API Data Licence v4.0" });
    expect(crests.teams).toEqual({ juventus: 73, parma: 80, inter: 76 });
    expect(crests.leagues["it-1"]).toBe(4);
    expect(Object.keys(read("api/v1/meta.json").files)).toContain("api/v1/crests.json");
  });

  it("matches its shape in the schema", () => {
    const schema = JSON.parse(readFileSync("data/api/schema.json", "utf8"));
    const ajv = new Ajv({ allErrors: true, strict: true, strictRequired: false });
    ajv.addSchema(schema);
    expect(ajv.validate(`${schema.$id}#/$defs/crests`, read("api/v1/crests.json")), JSON.stringify(ajv.errors)).toBe(true);
  });
});
