// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Ajv from "ajv/dist/2020";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";

// Found on the live site, 2026-12-16: LaLiga's round 23 has Real Sociedad v Real Madrid (0-4) and Barcelona v Atlético Madrid (2-1)
// as finished games dated 7 February 2027. Both were brought forward and played on 2 December 2026 (ESPN's scoreboard for that day has
// them at full time with those scores, and its 7 February has the round's other eight games only). The score was filled from Bzzoiro
// whatever the date (api-table-fill.test.ts), so the table was right, but the game kept its fixture's day: a result seven weeks in
// the future, and the four clubs' real last games in the wrong order. A game takes the day it was played, and says where it moved from.
describe("a game played on another day than its fixture", () => {
  const dirs: string[] = [];
  const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-moved-")); dirs.push(d); return d; };
  afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

  type Game = [date: string, home: string, away: string, h: number, a: number];
  /** Serie A 2025-26 with Juventus v Parma (fixture: 24 August, 20:45) not yet scored by openfootball; `wiki` is a results grid. */
  const setUp = ({ games = [] as Game[], wiki = "", now = "2025-12-11T09:00:00Z", espnGames = [] as Record<string, unknown>[] } = {}) => {
    const input = tmp(), wikipedia = tmp(), goals = tmp(), out = tmp(), espn = tmp();
    mkdirSync(join(espn, "2025-26", "it-1"), { recursive: true });
    espnGames.forEach((g, i) => writeFileSync(join(espn, "2025-26", "it-1", `${700 + i}.json`), JSON.stringify(g)));
    const season = JSON.parse(readFileSync("tests/fixtures/openfootball/2025-26/it.1.json", "utf8"));
    for (const m of season.matches) if ((m.team1 === "Juventus FC" && m.team2 === "Parma Calcio 1913") || m.date > now.slice(0, 10)) delete m.score;
    mkdirSync(join(input, "2025-26"), { recursive: true });
    writeFileSync(join(input, "2025-26", "it.1.json"), JSON.stringify(season));
    if (wiki) {
      mkdirSync(join(wikipedia, "2025-26"), { recursive: true });
      writeFileSync(join(wikipedia, "2025-26", "it-1.json"), JSON.stringify({ title: "t", revid: 7, timestamp: "x", wikitext: wiki }));
    }
    writeFileSync(join(goals, "lists.json"), JSON.stringify({ "it-1": { at: now, season: "2025-26", games: games.map(([date, home, away, h, a], i) =>
      ({ id: 9000 + i, event_date: date, home_team: home, away_team: away, home_score: h, away_score: a, status: "finished" })) } }));
    build({ input, wikipedia, espn, bzzoiro: tmp(), bzzoiroGoals: goals, out, seasons: ["2025-26"], now });
    const file = JSON.parse(readFileSync(join(out, "api/v1/it-1/2025-26/matches.json"), "utf8"));
    const row = JSON.parse(readFileSync(join(out, "api/v1/it-1/2025-26/table.json"), "utf8")).table.find((r: { team: string }) => r.team === "juventus");
    return { file, row, parma: file.matches.find((m: { id: string }) => m.id === "it-1:2025-08-24:juventus-parma"),
      meta: JSON.parse(readFileSync(join(out, "api/v1/meta.json"), "utf8")).leagues["it-1"]["2025-26"] };
  };

  it("takes the day and the time it was played, in the league's own clock, and says where it moved from", () => {
    const { parma } = setUp({ games: [["2025-12-10T19:45:00Z", "Juventus", "Parma", 1, 0]] });
    expect(parma.score.ft).toEqual([1, 0]);
    expect(parma.date).toBe("2025-12-10");
    expect(parma.time).toBe("20:45");                       // 19:45 UTC is 20:45 in Rome in December
    expect(parma.kickoff).toBe("2025-12-10T20:45:00+01:00");
    expect(parma.movedFrom).toBe("2025-08-24");
    expect(parma.id).toBe("it-1:2025-08-24:juventus-parma"); // the id is the fixture's: what a reader already holds still points at it
  });

  it("the day is the league's local day, not the day in UTC", () => {
    const { parma } = setUp({ games: [["2025-12-10T23:30:00Z", "Juventus", "Parma", 1, 0]] });
    expect(parma.date).toBe("2025-12-11");                  // half past midnight in Rome
    expect(parma.time).toBe("00:30");
  });

  it("a game played on its own day keeps the fixture's time and has nothing to say about moving", () => {
    const { parma } = setUp({ games: [["2025-08-24T16:30:00Z", "Juventus", "Parma", 2, 0]] });
    expect(parma.score.ft).toEqual([2, 0]);
    expect(parma.date).toBe("2025-08-24");
    expect(parma.time).toBe("20:45");                       // openfootball's time is never replaced on the same day
    expect("movedFrom" in parma).toBe(false);
  });

  it("a score Wikipedia already gave keeps its source and still takes the day Bzzoiro says it was played", () => {
    const wiki = "{{#invoke:Sports table|main\n|name_JUV=[[Juventus FC|Juventus]]\n|name_PAR=[[Parma Calcio 1913|Parma]]\n|match_JUV_PAR=1-0\n}}";
    const { parma } = setUp({ wiki, games: [["2025-12-10T19:45:00Z", "Juventus", "Parma", 1, 0]] });
    expect(parma.source).toBe("wikipedia");
    expect(parma.date).toBe("2025-12-10");
    expect(parma.movedFrom).toBe("2025-08-24");
  });

  it("a fixture still weeks ahead that was played early is a result on its own day, so no result is dated after today", () => {
    // the live case: the fixture list says February, the game was on a December Wednesday
    const season = JSON.parse(readFileSync("tests/fixtures/openfootball/2025-26/it.1.json", "utf8"));
    const ahead = season.matches.find((m: { team1: string; date: string }) => m.team1 === "Juventus FC" && m.date > "2026-02-01");
    const away = ahead.team2.replace(/^(AC|AS|FC|SS|SSC|US|ACF) | (FC|Calcio|BC|1913|1909)$/g, "").replace(/ (Calcio|1913|1909)$/g, "");
    const { file, meta } = setUp({ games: [["2025-12-10T19:45:00Z", "Juventus", away, 3, 1]] });
    const game = file.matches.find((m: { movedFrom?: string }) => m.movedFrom === ahead.date);
    expect(game, `no game moved from ${ahead.date} (Bzzoiro's "${away}" for "${ahead.team2}")`).toBeTruthy();
    expect(game).toMatchObject({ date: "2025-12-10", status: "finished", score: { ft: [3, 1], ht: null }, source: "bzzoiro" });
    expect(meta.lastResult <= "2025-12-11").toBe(true);
    expect(file.matches.filter((m: { status: string; date: string }) => m.status === "finished" && m.date > "2025-12-11")).toEqual([]);
  });

  it("the file still matches the published contract", () => {
    const { file } = setUp({ games: [["2025-12-10T19:45:00Z", "Juventus", "Parma", 1, 0]] });
    const schema = JSON.parse(readFileSync("data/api/schema.json", "utf8"));
    const ajv = new Ajv({ allErrors: true, strict: true, strictRequired: false });
    ajv.addSchema(schema);
    expect(ajv.validate(`${schema.$id}#/$defs/matches`, file) ? [] : ajv.errors!.map((e) => `${e.instancePath} ${e.message}`)).toEqual([]);
  });

  // The copy on GitHub Pages is built with no Bzzoiro token (the phone app reads that copy first). There the score can only come from
  // Wikipedia's grid, which is never read for a game dated today or later: so the two games stayed unplayed. ESPN's saved game says
  // which day it was played; the score is still Wikipedia's.
  describe("with no Bzzoiro, ESPN's saved game says which day it was played", () => {
    const season = JSON.parse(readFileSync("tests/fixtures/openfootball/2025-26/it.1.json", "utf8"));
    const ahead = season.matches.find((m: { team1: string; date: string }) => m.team1 === "Juventus FC" && m.date > "2026-02-01");
    const wiki = `{{#invoke:Sports table|main\n|name_JUV=[[Juventus FC|Juventus FC]]\n|name_OTH=[[${ahead.team2}|${ahead.team2}]]\n|match_JUV_OTH=3-1\n}}`;
    const saved = { espn: "700", kickoff: "2025-12-10T19:45Z", home: { name: "Juventus", score: 3, formation: null },
      away: { name: ahead.team2, score: 1, formation: null }, players: [], events: [], shots: [], positions: {}, touches: {} };
    const moved = (file: { matches: { movedFrom?: string }[] }) => file.matches.find((m) => m.movedFrom === ahead.date) as Record<string, unknown> | undefined;

    it("without ESPN's game the fixture is still weeks ahead, so Wikipedia's score is not taken", () => {
      const { file } = setUp({ wiki });
      expect(moved(file)).toBeUndefined();
      expect(file.matches.find((m: { date: string; home: string }) => m.date === ahead.date && m.home === "juventus").status).toBe("scheduled");
    });

    it("with it the game is on the day it was played, Wikipedia's score is taken, and the table counts it", () => {
      const before = setUp({ wiki });
      const { file, row } = setUp({ wiki, espnGames: [saved] });
      expect(moved(file)).toMatchObject({ date: "2025-12-10", time: "20:45", status: "finished", score: { ft: [3, 1], ht: null }, source: "wikipedia" });
      expect(row.played).toBe(before.row.played + 1);
      expect(row.points).toBe(before.row.points + 3);
    });

    it("ESPN gives the day only: with no score from our own sources the game waits, on its real day", () => {
      const { file } = setUp({ espnGames: [saved] });
      expect(moved(file)).toMatchObject({ date: "2025-12-10", status: "scheduled", score: null });
    });

    it("a game ESPN has on the fixture's own day is left as it is", () => {
      const { file } = setUp({ espnGames: [{ ...saved, kickoff: `${ahead.date}T19:45Z` }] });
      expect(moved(file)).toBeUndefined();
    });
  });
});
