// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { loadAdjustments } from "../scripts/api/config.mjs";

// Salah, 2026-12-06: "Our table standings are not accurate either." Compared with Bzzoiro's standings that day, five leagues' tables
// were one or two rounds behind (Serie A, LaLiga, Eredivisie, Primeira Liga, Championship): openfootball had no result after 20
// September, Wikipedia's grid is filled hours or days after a game, and a game dated today is never taken from it. Bzzoiro's finished
// games, which fetch-bzzoiro-goals.mjs already lists for every league (data/bzzoiro/goals/lists.json), fill what no other source has
// scored; its licence allows public display (ESPN's terms do not). A score openfootball has is never changed.
describe("Bzzoiro's finished games fill the games no other source has scored", () => {
  const dirs: string[] = [];
  const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-results-")); dirs.push(d); return d; };
  afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

  type Game = [date: string, home: string, away: string, h: number, a: number];
  /** Serie A 2025-26 with Juventus v Parma (24 August) and Juventus v Inter (13 September) not yet scored by openfootball. */
  const setUp = ({ games = [] as Game[], wiki = "", listSeason = "2025-26", now = "2025-09-14T09:00:00Z" } = {}) => {
    const input = tmp(), wikipedia = tmp(), goals = tmp(), out = tmp();
    const season = JSON.parse(readFileSync("tests/fixtures/openfootball/2025-26/it.1.json", "utf8"));
    for (const m of season.matches) if (m.team1 === "Juventus FC" && ["Parma Calcio 1913", "FC Internazionale Milano"].includes(m.team2)) delete m.score;
    mkdirSync(join(input, "2025-26"), { recursive: true });
    writeFileSync(join(input, "2025-26", "it.1.json"), JSON.stringify(season));
    if (wiki) {
      mkdirSync(join(wikipedia, "2025-26"), { recursive: true });
      writeFileSync(join(wikipedia, "2025-26", "it-1.json"), JSON.stringify({ title: "t", revid: 7, timestamp: "x", wikitext: wiki }));
    }
    writeFileSync(join(goals, "lists.json"), JSON.stringify({ "it-1": { at: now, season: listSeason, games: games.map(([date, home, away, h, a], i) =>
      ({ id: 9000 + i, event_date: date, home_team: home, away_team: away, home_score: h, away_score: a, status: "finished" })) } }));
    build({ input, wikipedia, espn: tmp(), bzzoiro: tmp(), bzzoiroGoals: goals, out, seasons: ["2025-26"], now });
    const read = (path: string) => JSON.parse(readFileSync(join(out, path), "utf8"));
    const matches = read("api/v1/it-1/2025-26/matches.json").matches;
    return {
      parma: matches.find((m: { id: string }) => m.id === "it-1:2025-08-24:juventus-parma"),
      inter: matches.find((m: { id: string }) => m.id === "it-1:2025-09-13:juventus-inter"),
      juve: read("api/v1/it-1/2025-26/table.json").table.find((r: { team: string }) => r.team === "juventus"),
      meta: read("api/v1/meta.json"),
    };
  };

  it("a game Bzzoiro has finished takes its score, the table counts it, and Bzzoiro is credited", () => {
    const without = setUp();
    expect(without.parma.status).toBe("scheduled");
    const { parma, juve, meta } = setUp({ games: [["2025-08-24T18:45:00Z", "Juventus", "Parma", 2, 0]] });
    expect(parma.status).toBe("finished");
    expect(parma.score).toEqual({ ft: [2, 0], ht: null });
    expect(parma.source).toBe("bzzoiro");
    expect(juve.played).toBe(without.juve.played + 1);
    expect(juve.points).toBe(without.juve.points + 3);
    expect(meta.leagues["it-1"]["2025-26"].bzzoiro).toEqual({ filled: 1, overruled: [] });
    expect(meta.sources.map((s: { name: string }) => s.name)).toContain("Bzzoiro");
  });

  it("a game finished today is taken (Wikipedia's grid is never read for today's games)", () => {
    const { inter } = setUp({ now: "2025-09-13T22:30:00Z", games: [["2025-09-13T16:00:00Z", "Juventus", "Inter", 4, 3]] });
    expect(inter.status).toBe("finished");
    expect(inter.score.ft).toEqual([4, 3]);
  });

  it("a game moved months from its date (LaLiga's round 23 played on 2 December) is still found: two clubs meet once at each home", () => {
    const { parma } = setUp({ now: "2025-12-11T09:00:00Z", games: [["2025-12-10T19:45:00Z", "Juventus", "Parma", 1, 0]] });
    expect(parma.score.ft).toEqual([1, 0]);
  });

  it("a Wikipedia score Bzzoiro contradicts takes Bzzoiro's, and the build says so", () => {
    const wiki = "{{#invoke:Sports table|main\n|name_JUV=[[Juventus FC|Juventus]]\n|name_PAR=[[Parma Calcio 1913|Parma]]\n|match_JUV_PAR=0-10\n}}";
    expect(setUp({ wiki }).parma.score.ft).toEqual([0, 10]);
    const { parma, meta } = setUp({ wiki, games: [["2025-08-24T18:45:00Z", "Juventus", "Parma", 2, 0]] });
    expect(parma.score.ft).toEqual([2, 0]);
    expect(parma.source).toBe("bzzoiro");
    expect(meta.leagues["it-1"]["2025-26"].bzzoiro.overruled).toEqual(["it-1:2025-08-24:juventus-parma"]);
  });

  it("never changes an openfootball score, leaves a club it cannot name, and reads only the list of the same season", () => {
    const { juve: before } = setUp();
    const { juve, meta } = setUp({ games: [["2026-05-03T16:00:00Z", "Juventus", "Hellas Verona", 0, 5], ["2025-09-13T16:00:00Z", "Juventus", "Nobody FC", 0, 9]] });
    expect(juve.played).toBe(before.played);
    expect(meta.leagues["it-1"]["2025-26"].bzzoiro).toBeUndefined();
    expect(setUp({ listSeason: "2026-27", games: [["2025-08-24T18:45:00Z", "Juventus", "Parma", 2, 0]] }).parma.status).toBe("scheduled");
  });
});

// The same comparison: Southampton were four points above Bzzoiro's Championship table, with the same games. The EFL took four points
// for 2026-27 (19 May 2026, the filming of other clubs' training); Wikipedia's season page has it, our adjustments did not.
describe("points taken outside the results, 2026-27", () => {
  it("Southampton start the Championship four points down", () => {
    expect(loadAdjustments("2026-27", "en-2")).toContainEqual(expect.objectContaining({ team: "southampton", points: -4 }));
  });
});
