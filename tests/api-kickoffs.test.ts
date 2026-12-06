// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bzzoiroLeagues, fetchKickoffs, fetchKickoffsBzzoiro, fillKickoffs, kickoffSource, savedKickoffs, untimed } from "../scripts/api/fetch-kickoffs.mjs";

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

// Bzzoiro (sports.bzzoiro.com, 2026-12-05): its licence allows showing the data in our own app and site, unlike ESPN's terms, so with a
// BZZOIRO_TOKEN in the build's environment the kick-offs come from it instead (one request per league for the whole window: its events
// list takes a date range). The token is sent as "Authorization: Token ..." and is never written anywhere. League ids are Bzzoiro's own,
// found by country and name at run time. Invented ids and clubs below.
describe("kick-offs from Bzzoiro", () => {
  const theirs = [
    { id: 7, name: "Serie A", country: "Italy", is_women: false },
    { id: 8, name: "Serie A Women", country: "Italy", is_women: true },
    { id: 9, name: "Coppa Italia", country: "Italy", is_women: false },
    { id: 11, name: "La Liga", country: "Spain", is_women: false },
    { id: 88, name: "Liga Portugal 2", country: "Portugal", is_women: false },
    { id: 12, name: "Liga Portugal Betclic", country: "Portugal", is_women: false },
    { id: 13, name: "Premier League", country: "England", is_women: false },
    { id: 14, name: "Premier League 2", country: "England", is_women: false },
    { id: 15, name: "EFL Championship", country: "England", is_women: false },
  ];
  const ours = [{ id: "it-1", name: "Serie A", country: "Italy" }, { id: "es-1", name: "LaLiga", country: "Spain" },
    { id: "pt-1", name: "Primeira Liga", country: "Portugal" }, { id: "en-1", name: "Premier League", country: "England" },
    { id: "en-2", name: "Championship", country: "England" }, { id: "nl-1", name: "Eredivisie", country: "Netherlands" }];

  it("finds each of our leagues among Bzzoiro's by country and name, men's only, the closest name first", () => {
    expect(bzzoiroLeagues(theirs, ours)).toEqual({ ids: { "it-1": 7, "es-1": 11, "pt-1": 12, "en-1": 13, "en-2": 15 }, unmatched: ["nl-1"] });
  });

  it("asks for the league list once, then each league's games over the whole window, following the pages, and saves them as ESPN's are", async () => {
    const out = join(fresh(), "kickoffs.json");
    const asked: { url: string; auth: string }[] = [];
    const fetchFn = async (url: string, init?: { headers?: Record<string, string> }) => {
      asked.push({ url, auth: init?.headers?.Authorization ?? "" });
      if (url.includes("/api/v2/leagues/")) return ok({ count: 1, next: null, results: theirs }) as never;
      if (url.includes("offset=2")) return ok({ count: 3, next: null, results: [
        { id: 503, league_id: 7, home_team: "Epsilon", away_team: "Zeta", event_date: "2026-12-07T19:45:00Z", status: "notstarted" }] }) as never;
      return ok({ count: 3, next: "https://sports.bzzoiro.com/api/v2/events/?league_id=7&offset=2", results: [
        { id: 501, league_id: 7, home_team: "Alpha FC", away_team: "Beta Calcio", event_date: "2026-12-06T17:00:00Z", status: "notstarted" },
        { id: 502, league_id: 7, home_team: "Gamma", away_team: "Delta", event_date: "2026-12-06T14:00:00Z", status: "notstarted" }] }) as never;
    };
    const days = [{ league: "it-1", espn: "ita.1", date: "2026-12-04" }, { league: "it-1", espn: "ita.1", date: "2026-12-10" }];
    const report = await fetchKickoffsBzzoiro({ out, days, token: "SECRET-TOKEN", leagues: ours, fetchFn, wait: async () => {}, now });
    expect(asked.map((a) => a.url)).toEqual([
      "https://sports.bzzoiro.com/api/v2/leagues/?limit=200",
      "https://sports.bzzoiro.com/api/v2/events/?league_id=7&date_from=2026-12-04&date_to=2026-12-10&limit=200",
      "https://sports.bzzoiro.com/api/v2/events/?league_id=7&offset=2"]);
    expect(asked.every((a) => a.auth === "Token SECRET-TOKEN")).toBe(true);
    expect(savedKickoffs(out, "it-1")).toEqual([
      { bzzoiro: "501", kickoff: "2026-12-06T17:00:00Z", home: "Alpha FC", away: "Beta Calcio" },
      { bzzoiro: "502", kickoff: "2026-12-06T14:00:00Z", home: "Gamma", away: "Delta" },
      { bzzoiro: "503", kickoff: "2026-12-07T19:45:00Z", home: "Epsilon", away: "Zeta" }]);
    expect(report).toEqual({ asked: 3, games: 3, failed: [], unmatched: [] });
    expect(readFileSync(out, "utf8")).not.toContain("SECRET-TOKEN");
    expect(JSON.stringify(report)).not.toContain("SECRET-TOKEN");
    // the build fills from these exactly as from ESPN's
    const [m] = fillKickoffs([{ id: "a", date: "2026-12-05", time: null, kickoff: null, home: "alpha", away: "beta", status: "scheduled" }],
      savedKickoffs(out, "it-1"), "Europe/Rome");
    expect(m).toMatchObject({ date: "2026-12-06", time: "18:00", kickoff: "2026-12-06T18:00:00+01:00" });
  });

  // the first live run (2026-12-06): every Primeira Liga game stayed untimed, because "Liga Portugal 2" (the second division) is a shorter
  // name containing "Liga Portugal" than the top flight's "Liga Portugal Betclic"
  it("never takes a league's second division for it", () => {
    expect(bzzoiroLeagues([{ id: 88, name: "Liga Portugal 2", country: "Portugal" }], ours).ids["pt-1"]).toBeUndefined();
    expect(bzzoiroLeagues([{ id: 20, name: "2. Bundesliga", country: "Germany" }], [{ id: "de-1", name: "Bundesliga", country: "Germany" }]).ids["de-1"]).toBeUndefined();
  });

  // the same run: Racing Santander v Deportivo stayed untimed. Checked against Bzzoiro's public league pages for all eight leagues on
  // 2026-12-06: 152 of 156 clubs reach our ids as they are; these four are spelt otherwise
  it("Bzzoiro's spellings of this season's clubs reach our ids", async () => {
    const { teamId } = await import("../scripts/api/teams.mjs");
    expect(teamId("Real Racing Club")).toBe("racing-santander");
    expect(teamId("Borussia M'gladbach")).toBe("borussia-monchengladbach");
    expect(teamId("CF Estrela Amadora")).toBe("estrela-da-amadora");
    expect(teamId("Wolverhampton")).toBe("wolverhampton-wanderers");
  });

  it("a league Bzzoiro does not have is named, and a refused token fails every league without throwing", async () => {
    const out = join(fresh(), "kickoffs.json");
    const report = await fetchKickoffsBzzoiro({ out, days: [{ league: "nl-1", espn: "ned.1", date: "2026-12-06" }], token: "T", leagues: ours,
      fetchFn: async (url: string) => (url.includes("/leagues/") ? ok({ next: null, results: theirs }) : ok({ next: null, results: [] })) as never,
      wait: async () => {}, now });
    expect(report.unmatched).toEqual(["nl-1"]);
    const refused = await fetchKickoffsBzzoiro({ out, days: [{ league: "it-1", espn: "ita.1", date: "2026-12-06" }], token: "T", leagues: ours,
      fetchFn: async () => ({ ok: false, status: 401, json: async () => ({ detail: "Invalid token." }) }) as never, wait: async () => {}, now });
    expect(refused.failed).toEqual(["leagues (HTTP 401)"]);
  });

  it("the build's fetch step uses Bzzoiro when a token is set, else ESPN", () => {
    expect(kickoffSource({ BZZOIRO_TOKEN: "x" })).toBe("bzzoiro");
    expect(kickoffSource({})).toBe("espn");
    expect(kickoffSource({ BZZOIRO_TOKEN: "" })).toBe("espn");
  });
});

// Wrong days on the site (2026-12-06): openfootball put the Premier League's Matchday 14 on Saturday 5 December at 15:00 (its placeholder),
// while Everton v Fulham and Newcastle v Sunderland were live on the 6th and Tottenham v Arsenal kicked off on the 6th at 16:30 UTC
// (Bzzoiro and SportScore agreed). The fill only gave a time to games without one, so these kept the wrong day. Bzzoiro's kick-off is now
// the one shown for any game not yet played, matched by the two clubs and the round; ESPN's still fills only a missing time.
describe("a game openfootball has on the wrong day", () => {
  const placeholder = { id: "en-1:2026-12-05:tottenham-hotspur-arsenal", round: "Matchday 14", date: "2026-12-05", time: "15:00", home: "tottenham-hotspur", away: "arsenal",
    kickoff: "2026-12-05T15:00:00+00:00", status: "scheduled", score: null };
  const bzz = [{ bzzoiro: "9", kickoff: "2026-12-06T16:30:00Z", home: "Tottenham Hotspur", away: "Arsenal", round: 14 }];

  it("takes Bzzoiro's day and time even where openfootball has a time; the id stays", () => {
    const [m] = fillKickoffs([placeholder], bzz, "Europe/London");
    expect(m).toMatchObject({ id: "en-1:2026-12-05:tottenham-hotspur-arsenal", date: "2026-12-06", time: "16:30", kickoff: "2026-12-06T16:30:00+00:00" });
  });

  it("finds a game moved further than three days by its round", () => {
    const moved = [{ ...bzz[0], kickoff: "2026-12-10T19:45:00Z" }];
    expect(fillKickoffs([placeholder], moved, "Europe/London")[0]).toMatchObject({ date: "2026-12-10", time: "19:45" });
    // another round's meeting of the same clubs is not this game
    const otherRound = [{ ...bzz[0], kickoff: "2027-03-14T16:30:00Z", round: 29 }];
    expect(fillKickoffs([placeholder], otherRound, "Europe/London")[0]).toMatchObject({ date: "2026-12-05", time: "15:00" });
  });

  it("never touches a played game, and ESPN's time never replaces openfootball's", () => {
    const played = { ...placeholder, status: "finished", score: { ft: [1, 1] } };
    expect(fillKickoffs([played], bzz, "Europe/London")[0]).toEqual(played);
    const espnOnly = [{ espn: "1", kickoff: "2026-12-06T16:30Z", home: "Tottenham Hotspur", away: "Arsenal" }];
    expect(fillKickoffs([placeholder], espnOnly, "Europe/London")[0]).toMatchObject({ date: "2026-12-05", time: "15:00" });
  });

  it("with Bzzoiro the days asked about include every game not yet played, timed or not", () => {
    const root = fresh();
    mkdirSync(join(root, "2026-27"), { recursive: true });
    writeFileSync(join(root, "2026-27", "en.1.json"), JSON.stringify({ matches: [{ date: "2026-12-05", time: "15:00", team1: "Tottenham Hotspur FC", team2: "Arsenal FC" }] }));
    expect(untimed({ dir: root, leagues, now, days: 10 })).toEqual([]);
    expect(untimed({ dir: root, leagues, now, days: 10, all: true }).map((d) => d.league)).toContain("en-1");
  });

  it("Bzzoiro's saved kick-offs keep the round", async () => {
    const out = join(fresh(), "kickoffs.json");
    const fetchFn = async (url: string) => (url.includes("/leagues/") ? ok({ next: null, results: [{ id: 1, name: "Premier League", country: "England" }] })
      : ok({ next: null, results: [{ id: 9, league_id: 1, home_team: "Tottenham Hotspur", away_team: "Arsenal", event_date: "2026-12-06T16:30:00Z", round_number: 14 }] })) as never;
    await fetchKickoffsBzzoiro({ out, days: [{ league: "en-1", espn: "eng.1", date: "2026-12-05" }], token: "T",
      leagues: [{ id: "en-1", name: "Premier League", country: "England" }], fetchFn, wait: async () => {}, now });
    expect(savedKickoffs(out, "en-1")).toEqual([{ bzzoiro: "9", kickoff: "2026-12-06T16:30:00Z", home: "Tottenham Hotspur", away: "Arsenal", round: 14 }]);
  });
});
