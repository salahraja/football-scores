// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fetchKickoffs, fillKickoffs, savedKickoffs, untimed } from "../scripts/api/fetch-kickoffs.mjs";

// Kick-off times (Salah's app, 2026-12-05: today.json had no time for Serie A, La Liga, Bundesliga, Ligue 1 and Primeira Liga games,
// so the app could only say "Today"). openfootball adds a matchday's times weeks late; ESPN's scoreboard has them as soon as the league
// sets them. fetch-kickoffs.mjs asks ESPN only for the league days whose games have no time, and build.mjs fills them in.
// Invented clubs and ids; no real feed data is kept in the repo.
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
const fresh = () => { const d = mkdtempSync(join(tmpdir(), "golboard-kickoffs-")); dirs.push(d); return d; };
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const leagues = [{ id: "it-1", espn: "ita.1", openfootball: "it.1", tz: "Europe/Rome" }, { id: "en-1", espn: "eng.1", openfootball: "en.1", tz: "Europe/London" }];
const now = new Date("2026-12-05T09:00:00Z");

function openfootball(root: string) {
  const dir = join(root, "2026-27");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "it.1.json"), JSON.stringify({ name: "Serie A", matches: [
    { round: "Matchday 14", date: "2026-12-06", team1: "Alpha FC", team2: "Beta Calcio" },                    // no time: asked
    { round: "Matchday 14", date: "2026-12-06", team1: "Gamma", team2: "Delta", time: "15:00" },               // has a time
    { round: "Matchday 14", date: "2026-12-07", team1: "Epsilon", team2: "Zeta" },                            // no time: asked
    { round: "Matchday 13", date: "2026-11-30", team1: "Alpha FC", team2: "Gamma", score: { ft: [1, 0] } },   // the past: not asked
    { round: "Matchday 20", date: "2027-01-20", team1: "Beta Calcio", team2: "Alpha FC" },                    // too far ahead: not asked
  ] }));
  writeFileSync(join(dir, "en.1.json"), JSON.stringify({ name: "Premier League", matches: [
    { round: "Matchday 14", date: "2026-12-06", team1: "Eta FC", team2: "Theta FC", time: "15:00" },
  ] }));
  return root;
}

describe("which league days to ask about", () => {
  it("around each date, from yesterday on and within the window, that has a game without a time; each day once", () => {
    const days = untimed({ dir: openfootball(fresh()), leagues, now, days: 10 });
    // untimed games on 6 and 7 December: asked from two days before the first to three after the last
    expect(days.map((d) => d.date)).toEqual(["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]);
    expect(days.every((d) => d.league === "it-1" && d.espn === "ita.1")).toBe(true);
  });

  it("a game from last night without a time is still asked about (the UTC date has moved on)", () => {
    const root = fresh();
    mkdirSync(join(root, "2026-27"), { recursive: true });
    writeFileSync(join(root, "2026-27", "it.1.json"), JSON.stringify({ matches: [{ date: "2026-12-05", team1: "Alpha FC", team2: "Beta Calcio" }] }));
    const late = new Date("2026-12-06T03:00:00Z");
    expect(untimed({ dir: root, leagues, now: late, days: 10 }).map((d) => d.date)).toContain("2026-12-05");
  });
});

describe("fetching the kick-offs", () => {
  it("asks ESPN's scoreboard once per league day and keeps each game's kick-off and clubs", async () => {
    const out = join(fresh(), "kickoffs.json");
    const asked: string[] = [];
    const fetchFn = async (url: string) => {
      asked.push(url);
      const day = url.match(/dates=(\d{8})/)![1];
      const events = day === "20261206"
        ? [{ id: "1", date: "2026-12-06T17:00Z", competitions: [{ competitors: [
            { homeAway: "home", team: { displayName: "Alpha FC" } }, { homeAway: "away", team: { displayName: "Beta Calcio" } }] }] }]
        : [];
      return ok({ events }) as never;
    };
    const report = await fetchKickoffs({ out, days: [{ league: "it-1", espn: "ita.1", date: "2026-12-06" }, { league: "it-1", espn: "ita.1", date: "2026-12-07" }],
      fetchFn, wait: async () => {}, now });
    expect(asked).toEqual([
      "https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard?dates=20261206",
      "https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard?dates=20261207"]);
    expect(JSON.parse(readFileSync(out, "utf8"))).toEqual({ fetchedAt: now.toISOString(), days: {
      "it-1 2026-12-06": { at: now.toISOString(), league: "it-1", games: [{ espn: "1", kickoff: "2026-12-06T17:00Z", home: "Alpha FC", away: "Beta Calcio" }] },
      "it-1 2026-12-07": { at: now.toISOString(), league: "it-1", games: [] } } });
    expect(savedKickoffs(out, "it-1")).toEqual([{ espn: "1", kickoff: "2026-12-06T17:00Z", home: "Alpha FC", away: "Beta Calcio" }]);
    expect(report).toEqual({ asked: 2, games: 1, failed: [] });

    // two hours later (the next build): nothing is asked again; 13 hours later both days are
    const again: string[] = [];
    const count = (asked: string[]) => async (url: string) => { asked.push(url); return ok({ events: [] }) as never; };
    const days = [{ league: "it-1", espn: "ita.1", date: "2026-12-06" }, { league: "it-1", espn: "ita.1", date: "2026-12-07" }];
    await fetchKickoffs({ out, days, fetchFn: count(again), wait: async () => {}, now: new Date(now.getTime() + 2 * 3_600_000) });
    expect(again).toEqual([]);
    expect(savedKickoffs(out, "it-1")).toHaveLength(1);
    await fetchKickoffs({ out, days, fetchFn: count(again), wait: async () => {}, now: new Date(now.getTime() + 13 * 3_600_000) });
    expect(again).toHaveLength(2);
  });

  it("a day ESPN fails on is named and the rest still saved; nothing at all to ask writes nothing", async () => {
    const out = join(fresh(), "kickoffs.json");
    const report = await fetchKickoffs({ out, days: [{ league: "it-1", espn: "ita.1", date: "2026-12-06" }],
      fetchFn: async () => ({ ok: false, status: 503, json: async () => ({}) }) as never, wait: async () => {}, now });
    expect(report.failed).toEqual(["it-1 2026-12-06"]);
    const none = join(fresh(), "kickoffs.json");
    await fetchKickoffs({ out: none, days: [], fetchFn: async () => { throw new Error("asked"); }, wait: async () => {}, now });
    expect(existsSync(none)).toBe(false);
  });
});

describe("filling them in", () => {
  const match = (id: string, date: string, home: string, away: string, time: string | null = null) =>
    ({ id, date, time, home, away, kickoff: time ? `${date}T${time}:00+01:00` : null, status: "scheduled" });
  const espn = [{ espn: "1", kickoff: "2026-12-06T17:00Z", home: "Alpha FC", away: "Beta Calcio" }];

  it("a game without a time takes ESPN's kick-off, in the league's own clock with its offset", () => {
    const [m] = fillKickoffs([match("a", "2026-12-06", "alpha", "beta")], espn, "Europe/Rome");
    expect(m.time).toBe("18:00");
    expect(m.kickoff).toBe("2026-12-06T18:00:00+01:00");
  });

  it("a game with a known time keeps it, whatever ESPN says", () => {
    const [m] = fillKickoffs([match("a", "2026-12-06", "alpha", "beta", "20:45")], espn, "Europe/Rome");
    expect(m.time).toBe("20:45");
    expect(m.kickoff).toBe("2026-12-06T20:45:00+01:00");
  });

  it("a game openfootball put on the weekend's date takes ESPN's real day, and kickoff starts with date and time", () => {
    const [m] = fillKickoffs([match("a", "2026-12-05", "alpha", "beta")], espn, "Europe/Rome");
    expect(m).toMatchObject({ id: "a", date: "2026-12-06", time: "18:00", kickoff: "2026-12-06T18:00:00+01:00" });
  });

  it("the nearest of two meetings is taken, and one more than three days away, or with other clubs, is not", () => {
    const two = [...espn, { espn: "2", kickoff: "2026-12-09T19:45Z", home: "Alpha FC", away: "Beta Calcio" }];
    expect(fillKickoffs([match("a", "2026-12-08", "alpha", "beta")], two, "Europe/Rome")[0].kickoff).toBe("2026-12-09T20:45:00+01:00");
    const [far, other] = fillKickoffs([match("a", "2026-12-10", "alpha", "beta"), match("b", "2026-12-06", "alpha", "gamma")], espn, "Europe/Rome");
    expect(far.kickoff).toBeNull();
    expect(other.kickoff).toBeNull();
  });
});

describe("the build", () => {
  it("puts ESPN's kick-off into matches.json and today.json for a game openfootball has no time for", async () => {
    const { build } = await import("../scripts/api/build.mjs");
    const espn = fresh(), out = fresh();
    writeFileSync(join(espn, "kickoffs.json"), JSON.stringify({ fetchedAt: "2025-08-22T00:00:00Z", days: { "it-1 2025-08-23": { at: "2025-08-22T00:00:00Z",
      league: "it-1", games: [{ espn: "1", kickoff: "2025-08-23T16:30Z", home: "Genoa", away: "Lecce" }] } } }));
    build({ input: "tests/fixtures/openfootball", wikipedia: fresh(), espn, out, seasons: ["2025-26"], now: "2025-08-23T08:00:00Z",
      mutate: (parsed: { matches: { id: string }[] }) => {
        // the fixture's season is played; make this one game not played yet and without a time
        for (const m of parsed.matches) if (m.id === "it-1:2025-08-23:genoa-lecce") Object.assign(m, { time: null, score: null, status: "scheduled" });
      } });
    const games = JSON.parse(readFileSync(join(out, "api/v1/it-1/2025-26/matches.json"), "utf8")).matches;
    expect(games.find((m: { id: string }) => m.id === "it-1:2025-08-23:genoa-lecce")).toMatchObject({ time: "18:30", kickoff: "2025-08-23T18:30:00+02:00" });
    const today = JSON.parse(readFileSync(join(out, "api/v1/today.json"), "utf8")).matches;
    expect(today.find((m: { id: string }) => m.id === "it-1:2025-08-23:genoa-lecce")?.kickoff).toBe("2025-08-23T18:30:00+02:00");
  });

  it("without ESPN's list the same game has no time (the case above is really filled in)", async () => {
    const { build } = await import("../scripts/api/build.mjs");
    const out = fresh();
    build({ input: "tests/fixtures/openfootball", wikipedia: fresh(), espn: fresh(), out, seasons: ["2025-26"], now: "2025-08-23T08:00:00Z",
      mutate: (parsed: { matches: { id: string }[] }) => {
        // the fixture's season is played; make this one game not played yet and without a time
        for (const m of parsed.matches) if (m.id === "it-1:2025-08-23:genoa-lecce") Object.assign(m, { time: null, score: null, status: "scheduled" });
      } });
    const games = JSON.parse(readFileSync(join(out, "api/v1/it-1/2025-26/matches.json"), "utf8")).matches;
    expect(games.find((m: { id: string }) => m.id === "it-1:2025-08-23:genoa-lecce")).toMatchObject({ time: null, kickoff: null });
  });
});
