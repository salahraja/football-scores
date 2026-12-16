// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { fetchBzzoiroSeasons, seasonLabel, toSeason } from "../scripts/api/fetch-bzzoiro.mjs";
import { liveScript } from "../scripts/api/pages.mjs";
import { teamId } from "../scripts/api/teams.mjs";

// Three more leagues (Salah, 2026-12-05: "Add that and Chile"): Brazil's Série A, Turkey's Süper Lig and Chile's Liga de Primera.
// openfootball has no Chile, no Turkey 2026-27 and a Brazil months behind, so their games come from Bzzoiro (its licence lets us show its
// data in our own site and app): fetch-bzzoiro.mjs saves each league's season in openfootball's shape under data/bzzoiro (git-ignored),
// and build.mjs reads it like an openfootball file. Brazil and Chile play calendar-year seasons ("2026"), Turkey August to May ("2026-27").
// Invented games below; the club names are the real spellings, checked on 2026-12-06.
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
const fresh = () => { const d = mkdtempSync(join(tmpdir(), "golboard-bzzoiro-")); dirs.push(d); return d; };
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const brazil = { id: "br-1", bzzoiro: 9, tz: "America/Sao_Paulo", names: { "Vitória": "Vitória - BA" } };
const event = (id: number, home: string, away: string, date: string, extra: Record<string, unknown> = {}) =>
  ({ id, league_id: 9, home_team: home, away_team: away, event_date: date, status: "notstarted", stage: "regular-season", round_number: 37,
    home_score: null, away_score: null, home_score_ht: null, away_score_ht: null, replaced_by: null, ...extra });

describe("a Bzzoiro season in openfootball's shape", () => {
  it("names the round, gives the league's local date and time, and the score of a finished game", () => {
    const season = toSeason([
      event(1, "Flamengo", "Palmeiras", "2026-11-29T19:00:00Z", { status: "finished", home_score: 2, away_score: 1, home_score_ht: 1, away_score_ht: 0 }),
      event(2, "Santos", "Vitória", "2026-12-06T22:30:00Z"),
    ], brazil, "Brasileirão Serie A");
    expect(season).toEqual({ name: "Brasileirão Serie A", source: "bzzoiro", matches: [
      { round: "Matchday 37", date: "2026-11-29", time: "16:00", team1: "Flamengo", team2: "Palmeiras", score: { ft: [2, 1], ht: [1, 0] } },
      // 22:30 UTC is 19:30 the same day in São Paulo; a league's own name for a club that would collide with another league's is used
      { round: "Matchday 37", date: "2026-12-06", time: "19:30", team1: "Santos", team2: "Vitória - BA" },
    ] });
  });

  it("leaves out a cancelled game and one replayed under another id, and keeps a postponed one as not played", () => {
    const season = toSeason([
      event(1, "Bahia", "Remo", "2026-11-01T19:00:00Z", { status: "cancelled" }),
      event(2, "Bahia", "Remo", "2026-11-02T19:00:00Z", { status: "postponed", replaced_by: 3 }),
      event(4, "Cruzeiro", "Mirassol", "2026-11-03T19:00:00Z", { status: "postponed" }),
      event(5, "Grêmio", "Santos", "2026-11-04T19:00:00Z", { status: "aet", home_score: 1, away_score: 1, stage: "final", round_name: "Final", round_number: null }),
    ], brazil, "x");
    expect(season.matches).toEqual([
      { round: "Matchday 37", date: "2026-11-03", time: "16:00", team1: "Cruzeiro", team2: "Mirassol" },
      { round: "Final", date: "2026-11-04", time: "16:00", team1: "Grêmio", team2: "Santos", score: { ft: [1, 1] } },
    ]);
  });

  // 2026-12-16, on the live site: Flamengo v Mirassol stood in Brazil's fixtures on 25 February with no score, ten months on, and was
  // counted as a late result on every build. ESPN has that game as postponed; it was played on 2 September, and Bzzoiro lists the
  // replay as its own game without linking the two (`replaced_by` is empty). Two clubs meet once at each home in a league season,
  // so a game not played whose same home and away clubs played a later game IS that game.
  it("leaves out a game not played once the same home and away clubs have played a later one, linked or not", () => {
    const season = toSeason([
      event(1, "Flamengo", "Mirassol", "2026-02-25T23:00:00Z", { status: "postponed", round_number: 4 }),
      event(2, "Mirassol", "Flamengo", "2026-08-16T19:00:00Z", { status: "finished", home_score: 1, away_score: 5, round_number: 19 }),
      event(3, "Flamengo", "Mirassol", "2026-09-02T23:00:00Z", { status: "finished", home_score: 2, away_score: 0, round_number: 4 }),
      event(4, "Santos", "Bahia", "2026-03-01T19:00:00Z", { status: "postponed", round_number: 5 }),          // not played yet: stays
      event(5, "Bahia", "Santos", "2026-09-20T19:00:00Z", { status: "finished", home_score: 0, away_score: 0, round_number: 24 }),
      event(6, "Remo", "Grêmio", "2026-10-01T19:00:00Z", { status: "finished", home_score: 1, away_score: 0, round_number: 26 }),
      event(7, "Remo", "Grêmio", "2026-11-20T19:00:00Z", { round_number: 35 }),                                // a later game not played is not a replay
    ], brazil, "x");
    expect(season.matches.map((m) => `${m.date} ${m.team1}-${m.team2}${m.score ? ` ${m.score.ft.join("-")}` : ""}`)).toEqual([
      "2026-03-01 Santos-Bahia", "2026-08-16 Mirassol-Flamengo 1-5", "2026-09-02 Flamengo-Mirassol 2-0", "2026-09-20 Bahia-Santos 0-0",
      "2026-10-01 Remo-Grêmio 1-0", "2026-11-20 Remo-Grêmio",
    ]);
  });

  it("calls a season by its years: one year for Brazil and Chile, two for Turkey", () => {
    expect(seasonLabel({ name: "2026", start_date: "2026-01-28", end_date: "2026-12-06" })).toBe("2026");
    expect(seasonLabel({ name: "2026/2027", start_date: "2026-08-07", end_date: "2027-05-23" })).toBe("2026-27");
    expect(seasonLabel({ name: "25/26", start_date: null, end_date: null })).toBe("2025-26");
    expect(seasonLabel({ name: "Liga de Primera 2026", start_date: null, end_date: null })).toBe("2026");
  });
});

describe("fetching the seasons", () => {
  const leagues = [brazil, { id: "tr-1", bzzoiro: 11, tz: "Europe/Istanbul" }];
  const fetchFn = (asked: { url: string; auth: string }[]) => async (url: string, init?: { headers?: Record<string, string> }) => {
    asked.push({ url, auth: init?.headers?.Authorization ?? "" });
    if (url.endsWith("/leagues/9/")) return ok({ id: 9, name: "Brasileirão Serie A", current_season: { id: 90, name: "2026", start_date: "2026-01-28", end_date: "2026-12-06" } }) as never;
    if (url.endsWith("/leagues/11/")) return ok({ id: 11, name: "Trendyol Süper Lig", current_season: { id: 110, name: "2026/2027", start_date: "2026-08-07", end_date: "2027-05-23" } }) as never;
    if (url.includes("league_id=9") && !url.includes("offset")) return ok({ next: "https://sports.bzzoiro.com/api/v2/events/?league_id=9&season_id=90&limit=200&offset=200",
      results: [event(1, "Flamengo", "Palmeiras", "2026-11-29T19:00:00Z", { status: "finished", home_score: 2, away_score: 1 })] }) as never;
    if (url.includes("offset=200")) return ok({ next: null, results: [event(2, "Santos", "Vitória", "2026-12-06T22:30:00Z")] }) as never;
    return ok({ next: null, results: [event(9, "Galatasaray", "Fenerbahçe", "2026-12-07T16:00:00Z", { league_id: 11, round_number: 15 })] }) as never;
  };

  it("asks each league for its current season, then that season's games page by page, and saves each under its own season", async () => {
    const out = fresh();
    const asked: { url: string; auth: string }[] = [];
    const report = await fetchBzzoiroSeasons({ out, token: "SECRET-TOKEN", leagues, fetchFn: fetchFn(asked), wait: async () => {} });
    expect(asked.map((a) => a.url)).toEqual([
      "https://sports.bzzoiro.com/api/v2/leagues/9/",
      "https://sports.bzzoiro.com/api/v2/events/?league_id=9&season_id=90&limit=200",
      "https://sports.bzzoiro.com/api/v2/events/?league_id=9&season_id=90&limit=200&offset=200",
      "https://sports.bzzoiro.com/api/v2/leagues/9/standings/?season_id=90",
      "https://sports.bzzoiro.com/api/v2/leagues/9/top/scorers/?season_id=90&limit=20",
      "https://sports.bzzoiro.com/api/v2/leagues/11/",
      "https://sports.bzzoiro.com/api/v2/events/?league_id=11&season_id=110&limit=200",
      "https://sports.bzzoiro.com/api/v2/leagues/11/standings/?season_id=110",
      "https://sports.bzzoiro.com/api/v2/leagues/11/top/scorers/?season_id=110&limit=20"]);
    expect(asked.every((a) => a.auth === "Token SECRET-TOKEN")).toBe(true);
    expect(report).toEqual({ saved: ["br-1 2026 (2 games)", "tr-1 2026-27 (1 games)"], failed: [] });
    const br = JSON.parse(readFileSync(join(out, "2026", "br-1.json"), "utf8"));
    expect(br.matches.map((m: { team2: string }) => m.team2)).toEqual(["Palmeiras", "Vitória - BA"]);
    expect(existsSync(join(out, "2026-27", "tr-1.json"))).toBe(true);
    for (const f of [join(out, "2026", "br-1.json"), join(out, "2026-27", "tr-1.json")]) expect(readFileSync(f, "utf8")).not.toContain("SECRET-TOKEN");
  });

  it("without a token asks nothing; a league that fails keeps its saved season", async () => {
    const out = fresh();
    const none = await fetchBzzoiroSeasons({ out, token: "", leagues, fetchFn: async () => { throw new Error("asked"); }, wait: async () => {} });
    expect(none).toEqual({ saved: [], failed: [] });
    mkdirSync(join(out, "2026"), { recursive: true });
    writeFileSync(join(out, "2026", "br-1.json"), JSON.stringify({ name: "kept", matches: [] }));
    const down = await fetchBzzoiroSeasons({ out, token: "T", leagues: [brazil], fetchFn: async () => ({ ok: false, status: 503, json: async () => ({}) }) as never,
      wait: async () => {} });
    expect(down.failed).toEqual(["br-1 (HTTP 503)"]);
    expect(JSON.parse(readFileSync(join(out, "2026", "br-1.json"), "utf8")).name).toBe("kept");
  });
});

describe("the build", () => {
  function site() {
    const bzz = fresh(), out = fresh();
    mkdirSync(join(bzz, "2026"), { recursive: true });
    mkdirSync(join(bzz, "2026-27"), { recursive: true });
    writeFileSync(join(bzz, "2026", "br-1.json"), JSON.stringify(toSeason([
      event(1, "Flamengo", "Palmeiras", "2026-11-29T19:00:00Z", { status: "finished", home_score: 2, away_score: 1 }),
      event(2, "Santos", "Vitória", "2026-12-06T22:30:00Z"),
    ], brazil, "Brasileirão Serie A")));
    writeFileSync(join(bzz, "2026-27", "tr-1.json"), JSON.stringify(toSeason([
      event(9, "Galatasaray", "Fenerbahçe", "2026-12-07T16:00:00Z", { league_id: 11, round_number: 15 })], { id: "tr-1", tz: "Europe/Istanbul" }, "Trendyol Süper Lig")));
    build({ input: "tests/fixtures/openfootball", wikipedia: fresh(), espn: fresh(), bzzoiro: bzz, out, seasons: ["2025-26"], now: "2026-12-06T12:00:00Z" });
    return join(out, "api/v1");
  }
  const read = (api: string, path: string) => JSON.parse(readFileSync(join(api, path), "utf8"));

  it("lists the new leagues with their own seasons, one year or two, next to the openfootball ones", () => {
    const api = site();
    const comps = read(api, "competitions.json").competitions;
    expect(comps.find((c: { id: string }) => c.id === "br-1")).toMatchObject({ name: "Brasileirão Série A", country: "Brazil", seasons: ["2026"], current: "2026" });
    expect(comps.find((c: { id: string }) => c.id === "tr-1")).toMatchObject({ country: "Turkey", seasons: ["2026-27"], current: "2026-27" });
    expect(comps.find((c: { id: string }) => c.id === "it-1")).toMatchObject({ seasons: ["2025-26"] });
    expect(comps.some((c: { id: string }) => c.id === "cl-1")).toBe(false);  // no file saved for Chile here: not listed
  });

  it("writes matches, table and teams, says the results are Bzzoiro's, and puts the games in today.json with their kick-off", () => {
    const api = site();
    const matches = read(api, "br-1/2026/matches.json").matches;
    expect(matches[0]).toMatchObject({ home: "flamengo", away: "palmeiras", status: "finished", score: { ft: [2, 1] }, source: "bzzoiro" });
    expect(matches[1]).toMatchObject({ home: "santos", away: "vitoria-ba", time: "19:30", kickoff: "2026-12-06T19:30:00-03:00" });
    expect(read(api, "br-1/2026/table.json").table[0]).toMatchObject({ team: "flamengo", points: 3 });
    expect(read(api, "br-1/2026/teams.json").teams).toMatchObject({ "vitoria-ba": "Vitória - BA", palmeiras: "Palmeiras" });
    const today = read(api, "today.json").matches;
    expect(today.find((m: { league: string }) => m.league === "br-1")).toMatchObject({ home: "santos", kickoff: "2026-12-06T19:30:00-03:00" });
    expect(today.find((m: { league: string }) => m.league === "tr-1")).toMatchObject({ home: "galatasaray", away: "fenerbahce", kickoff: "2026-12-07T19:00:00+03:00" });
    expect(read(api, "meta.json").sources.map((s: { name: string }) => s.name)).toContain("Bzzoiro");
  });

  it("gives each new league its pages, crediting Bzzoiro, with no zones, Wikipedia or ESPN needed", async () => {
    const api = site();
    const { pages } = await import("../scripts/api/pages.mjs");
    const out = fresh();
    pages({ api, out });
    const page = readFileSync(join(out, "leagues/br-1/index.html"), "utf8");
    expect(page).toContain("Flamengo");
    expect(page).toContain('href="https://sports.bzzoiro.com/"');
    expect(page).toContain("Brasília time");
    expect(existsSync(join(out, "leagues/tr-1/index.html"))).toBe(true);
  });

  it("Home's live scores ask SportScore for the new leagues by the same names as the league pages", async () => {
    const { COMPETITION } = await import("../src/data/live");
    const leagues = JSON.parse(readFileSync("data/api/leagues.json", "utf8")).leagues as { id: string; sportscore?: string }[];
    for (const id of ["br-1", "tr-1", "cl-1"]) expect(COMPETITION[id], id).toBe(leagues.find((l) => l.id === id)!.sportscore);
  });
});

// Live scores come from SportScore, whose names differ again. Every club of the three leagues as SportScore spelt it on its match days of
// 29 November to 6 December 2026 (and Chile's of October and November) reaches the id the Bzzoiro name makes.
describe("SportScore's names for the new leagues' clubs", () => {
  const theirs: Record<string, string> = {
    "Athletico Paranaense - PR": "athletico", "Atlético Mineiro - MG": "atletico-mineiro", "Bahia - BA": "bahia", "Botafogo - RJ": "botafogo",
    "Chapecoense - SC": "chapecoense", "Corinthians - SP": "corinthians", "Coritiba SAF - PR": "coritiba", "Cruzeiro - MG": "cruzeiro",
    "Flamengo - RJ": "flamengo", "Fluminense - RJ": "fluminense", "Grêmio - RS": "gremio", "Internacional - RS": "internacional",
    "Mirassol - SP": "mirassol", "Red Bull Bragantino": "red-bull-bragantino", "Remo - PA": "remo", "Santos FC - SP": "santos",
    "São Paulo - SP": "sao-paulo", "Vasco da Gama Saf - RJ": "vasco-da-gama", "Vitória - BA": "vitoria-ba",
    "Besiktas JK": "besiktas", "Corum Belediyespor": "corum", "Gaziantep Futbol Kulübü": "gaziantep", "İstanbul Başakşehir FK": "basaksehir",
    "Genclerbirligi S.K.": "genclerbirligi", "Caykur Rizespor": "caykur-rizespor", "Fenerbahce": "fenerbahce",
    "Univ Catolica": "universidad-catolica", "Colo Colo": "colo-colo", "O.Higgins": "higgins", "Nublense": "nublense", "Union La Calera": "union-calera",
  };
  it("reach our ids, on the site's pages as in the build", () => {
    for (const [name, id] of Object.entries(theirs)) expect(teamId(name), name).toBe(id);
  });

  it("and Bzzoiro's do too", () => {
    const bzz: Record<string, string> = { Athletico: "athletico", "Atlético Mineiro": "atletico-mineiro", "Vasco da Gama": "vasco-da-gama", "Başakşehir FK": "basaksehir",
      "Çorum FK": "corum", "Gaziantep FK": "gaziantep", "Universidad Católica": "universidad-catolica", "Colo-Colo": "colo-colo", "O'Higgins": "higgins",
      "Everton de Viña del Mar": "everton-vina-mar", "Vitória - BA": "vitoria-ba" };
    for (const [name, id] of Object.entries(bzz)) expect(teamId(name), name).toBe(id);
  });

  // Chile's Everton is "Everton CD" on SportScore, which makes "everton": the Premier League's Everton. So that alias holds only on Chile's
  // pages (leagues.json `liveAliases`), never anywhere else.
  it("Chile's Everton is Everton de Viña del Mar on Chile's pages, and Everton stays Everton everywhere else", () => {
    const browser = (league: string | null) => {
      const win = { document: { querySelectorAll: () => [], querySelector: () => null, body: { dataset: league ? { sportscore: league } : {} } },
        setInterval: () => 0, addEventListener: () => {} } as never;
      return new Function("window", "document", "location", `${liveScript()}; return window.golboardLive;`)(win, (win as { document: unknown }).document,
        { pathname: "/leagues/cl-1/" }).teamId;
    };
    expect(browser("chi-liga-de-primera")("Everton CD")).toBe("everton-vina-mar");
    expect(browser("english-premier-league")("Everton")).toBe("everton");
    expect(browser(null)("Everton")).toBe("everton");
    expect(teamId("Everton CD")).toBe("everton");
  });
});

// Table zones and top scorers for the three (overnight queue, 2026-12-06), from Bzzoiro too: its standings carry the bands ("zones": key,
// label, type, from, to) as each competition publishes them, and /top/scorers/ the season's scorers. Saved with the season; the build uses
// them where data/api/zones.json and Wikipedia have nothing for the league.
describe("zones and top scorers from Bzzoiro", () => {
  const zones = [{ key: "lib", label: "Copa Libertadores", type: "qualification", from: 1, to: 4 }, { key: "rel", label: "Relegation", type: "relegation", from: 17, to: 20 }];
  const scorers = { stat: "scorers", leaders: [{ rank: 1, player_id: 7, player_name: "Pedro Guilherme", team_name: "Flamengo", value: 21, matches: 30 },
    { rank: 2, player_id: 8, player_name: "Kaio Jorge", team_name: "Cruzeiro", value: 18, matches: 31 }] };

  it("are fetched with the season, two requests a league, and saved in its file", async () => {
    const out = fresh();
    const asked: string[] = [];
    const fetchFn = async (url: string) => {
      asked.push(url);
      if (url.endsWith("/leagues/9/")) return ok({ id: 9, name: "Brasileirão Serie A", current_season: { id: 90, name: "2026", start_date: "2026-01-28", end_date: "2026-12-06" } }) as never;
      if (url.includes("/events/")) return ok({ next: null, results: [event(1, "Flamengo", "Palmeiras", "2026-11-29T19:00:00Z", { status: "finished", home_score: 2, away_score: 1 })] }) as never;
      if (url.includes("/standings/")) return ok({ league_id: 9, grouped: false, standings: [], zones }) as never;
      if (url.includes("/top/scorers/")) return ok(scorers) as never;
      return { ok: false, status: 404, json: async () => ({}) } as never;
    };
    await fetchBzzoiroSeasons({ out, token: "T", leagues: [brazil], fetchFn, wait: async () => {}, now: new Date("2026-12-06T06:00:00Z") } as never);
    expect(asked.slice(-2)).toEqual(["https://sports.bzzoiro.com/api/v2/leagues/9/standings/?season_id=90", "https://sports.bzzoiro.com/api/v2/leagues/9/top/scorers/?season_id=90&limit=20"]);
    const saved = JSON.parse(readFileSync(join(out, "2026", "br-1.json"), "utf8"));
    expect(saved.zones).toEqual(zones);
    expect(saved.leaders).toEqual({ asOf: "2026-12-06", rows: [{ rank: 1, player: "Pedro Guilherme", club: "Flamengo", value: 21 }, { rank: 2, player: "Kaio Jorge", club: "Cruzeiro", value: 18 }] });
  });

  it("the build gives the table its zones and the season its leaders.json, with our club ids", () => {
    const bzz = fresh(), out = fresh();
    mkdirSync(join(bzz, "2026"), { recursive: true });
    const season = toSeason([event(1, "Flamengo", "Cruzeiro", "2026-11-29T19:00:00Z", { status: "finished", home_score: 2, away_score: 1 })], brazil, "Brasileirão Serie A");
    writeFileSync(join(bzz, "2026", "br-1.json"), JSON.stringify({ ...season, zones,
      leaders: { asOf: "2026-12-06", rows: [{ rank: 1, player: "Pedro Guilherme", club: "Flamengo", value: 21 }, { rank: 2, player: "Somebody", club: "Nowhere FC", value: 3 }] } }));
    build({ input: "tests/fixtures/openfootball", wikipedia: fresh(), espn: fresh(), bzzoiro: bzz, out, seasons: ["2025-26"], now: "2026-12-06T12:00:00Z" });
    const api = join(out, "api/v1");
    const table = JSON.parse(readFileSync(join(api, "br-1/2026/table.json"), "utf8"));
    expect(table.zones.zones).toEqual([{ kind: "lib", label: "Copa Libertadores", from: 1, to: 4 }, { kind: "rel", label: "Relegation", from: 17, to: 20 }]);
    expect(table.zones.note).toMatch(/Bzzoiro/);
    const leaders = JSON.parse(readFileSync(join(api, "br-1/2026/leaders.json"), "utf8"));
    expect(leaders.source.name).toBe("Bzzoiro");
    expect(leaders.goals.rows).toEqual([{ rank: 1, player: "Pedro Guilherme", club: "Flamengo", team: "flamengo", value: 21 },
      { rank: 2, player: "Somebody", club: "Nowhere FC", team: null, value: 3 }]);
    expect(leaders.cleanSheets).toBeNull();
  });
});
