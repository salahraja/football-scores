// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { espnOnly, fetchMatches } from "../scripts/api/fetch-espn.mjs";

// Goal-by-goal data for golboard's questions ("when did Ronaldo last score?", Salah 2026-12-05). Three gaps in what fetch-espn saved:
// 1. A missed weekend stayed missed. Each build looked at a fixed 3 days; when GitHub skipped the builds that would have covered
//    28-29 Nov 2026, every league lost that weekend for good (9 Serie A games, Como-Juventus among them), because the history walk had
//    already gone past those days. Each competition now keeps the newest day fully saved (recent.json) and the next build starts from the day after it.
// 2. The cups were never walked back, so 202 of 247 finished Champions, Europa and Conference League games had no file.
// 3. The Saudi Pro League, Coppa Italia, the AFC Champions League and the internationals were not fetched at all. They are now, from
//    data/api/espn-only.json, a list read here only: they are not shown on the site. No game with Israel's team is saved (tournaments.json `hide`).
const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const named = (home: string, away: string) => ({
  ...summary.header,
  competitions: [{ ...summary.header.competitions[0], competitors: summary.header.competitions[0].competitors.map((c: { homeAway: string; team: object }) =>
    ({ ...c, team: { ...c.team, displayName: c.homeAway === "home" ? home : away } })) }],
});
// one finished game a day at 14:00 UTC, its id the day ("20261117"); `israel` lists days whose game is against Israel
const feed = (asked: string[], israel: string[] = []) => async (url: string) => {
  asked.push(url);
  const range = url.match(/\/events\?dates=(\d{8})-(\d{8})/);  // ESPN's core API: every game in a range, as links
  if (range) {
    const ids: string[] = [];
    for (let t = Date.parse(`${range[1].slice(0, 4)}-${range[1].slice(4, 6)}-${range[1].slice(6)}T00:00:00Z`); ; t += 86_400_000) {
      const d = new Date(t).toISOString().slice(0, 10).replace(/-/g, "");
      if (d > range[2]) break;
      ids.push(d);
    }
    return ok({ count: ids.length, pageCount: 1, items: ids.map((id) => ({ $ref: `http://sports.core.api.espn.com/v2/sports/soccer/leagues/x/events/${id}?lang=en` })) }) as never;
  }
  const day = url.match(/dates=(\d{8})/)?.[1];
  if (url.includes("/scoreboard") && day) return ok({ events: [{ id: day, date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T14:00Z`, status: { type: { completed: true } } }] }) as never;
  if (url.includes("/summary")) {
    const id = url.match(/event=(\d+)/)![1];
    const header = israel.includes(id) ? named("Israel", "Norway") : summary.header;
    const at = `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6)}T14:00Z`;
    return ok({ ...summary, header: { ...header, id, competitions: [{ ...header.competitions[0], date: at }] } }) as never;
  }
  if (url.includes("/plays")) return ok(plays[Number(url.match(/page=(\d)/)![1]) - 1]) as never;
  return { ok: false, status: 404, json: async () => ({}) } as never;
};
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
const fresh = () => { const out = mkdtempSync(join(tmpdir(), "golboard-coverage-")); dirs.push(out); return out; };
const lists = (asked: string[]) => asked.filter((u) => /\/events\?dates=/.test(u)).map((u) => u.match(/leagues\/([^/]+)\/events\?dates=(\d{8}-\d{8})/)!.slice(1).join(" "));
const scoreboards = (asked: string[]) => asked.filter((u) => u.includes("/scoreboard")).map((u) => u.match(/dates=(\d{8})/)![1]);
const run = (out: string, asked: string[], now: string, extra: object = {}) =>
  fetchMatches({ out, season: "2026-27", now: new Date(now), days: 1, ids: ["it-1"], fetchFn: feed(asked), wait: async () => {}, ...extra } as never) as never as Promise<{ saved: string[]; history?: { saved: string[] } }>;

describe("a missed build no longer loses a match day", () => {
  it("the next build starts from the day after the newest day fully saved, however long ago", async () => {
    const out = fresh();
    await run(out, [], "2026-11-22T23:00:00Z");
    const later: string[] = [];
    const report = await run(out, later, "2026-11-26T23:00:00Z");  // no build ran on the 23rd, 24th or 25th
    expect(scoreboards(later)).toEqual(["20261122", "20261123", "20261124", "20261125", "20261126"]);
    expect(report.saved).toEqual(["it-1/20261123", "it-1/20261124", "it-1/20261125", "it-1/20261126"]);
    expect(JSON.parse(readFileSync(join(out, "recent.json"), "utf8"))).toEqual({ "2026-27/it-1": "2026-11-25" });
  });

  it("a day is done only once its last game has settled, so today is asked again next build", async () => {
    const out = fresh();
    await run(out, [], "2026-11-22T15:00:00Z");  // the 14:00 game ended less than six hours ago
    const again: string[] = [];
    const report = await run(out, again, "2026-11-22T23:00:00Z");
    expect(scoreboards(again)).toEqual(["20261122"]);
    expect(report.saved).toEqual(["it-1/20261122"]);
  });

  it("goes back at most `catchUp` days, so a long outage costs a bounded number of requests", async () => {
    const out = fresh();
    await run(out, [], "2026-10-01T23:00:00Z");
    const asked: string[] = [];
    await run(out, asked, "2026-11-26T23:00:00Z", { catchUp: 5 });
    expect(scoreboards(asked)).toEqual(["20261122", "20261123", "20261124", "20261125", "20261126"]);
  });
});

describe("the cups walk back too", () => {
  it("a cup's older games are fetched like a league's", async () => {
    const out = fresh();
    const asked: string[] = [];
    await run(out, asked, "2026-11-22T23:00:00Z", { ids: ["champions-league"], history: { from: "2026-11-19", days: 5, max: 100 } });
    expect(lists(asked)).toEqual(["uefa.champions 20261119-20261121"]);
    expect(existsSync(join(out, "2026-27", "champions-league", "20261119.json"))).toBe(true);
  });
});

describe("the competitions fetched for the goals only (data/api/espn-only.json)", () => {
  it("lists the Saudi Pro League, Coppa Italia, the AFC Champions League and the internationals, none of them Israeli", () => {
    const codes = espnOnly().map((c: { espn: string }) => c.espn);
    for (const code of ["ksa.1", "ita.coppa_italia", "afc.champions", "fifa.friendly", "fifa.worldq.uefa", "fifa.world"]) expect(codes).toContain(code);
    expect(codes.some((c: string) => /isr/i.test(c))).toBe(false);
  });

  it("are fetched by default, under the run's season", async () => {
    const out = fresh();
    const asked: string[] = [];
    const report = await run(out, asked, "2026-11-22T23:00:00Z", { ids: undefined });
    expect(asked.some((u) => u.includes("/ksa.1/scoreboard"))).toBe(true);
    expect(report.saved).toContain("saudi-pro-league/20261122");
    expect(existsSync(join(out, "2026-27", "saudi-pro-league", "20261122.json"))).toBe(true);
  });

  it("never saves a game of Israel's team", async () => {
    const out = fresh();
    const asked: string[] = [];
    const report = await fetchMatches({ out, season: "2026-27", now: new Date("2026-11-22T23:00:00Z"), days: 1, ids: ["friendlies"],
      fetchFn: feed(asked, ["20261122"]), wait: async () => {} } as never) as never as { saved: string[] };
    expect(asked.filter((u) => u.includes("/fifa.friendly/summary"))).toHaveLength(1);  // it was asked, and refused
    expect(report.saved).toEqual([]);
    expect(existsSync(join(out, "2026-27", "friendlies", "20261122.json"))).toBe(false);
    expect(asked.filter((u) => u.includes("/plays"))).toEqual([]);  // known from the summary, before the plays are asked for
  });
});

describe("an earlier season (the one-time load back to 2021-22)", () => {
  it("lists the season once per competition to its last day, saves it under that season's name, and skips the recent days", async () => {
    const out = fresh();
    const asked: string[] = [];
    const report = await fetchMatches({ out, season: "2024-25", now: new Date("2026-12-05T12:00:00Z"), days: 3, ids: ["it-1", "champions-league"],
      history: { from: "2025-05-28", until: "2025-05-31", days: 10, max: 100 }, fetchFn: feed(asked), wait: async () => {} } as never) as never as { saved: string[]; history: { saved: string[]; done: string[] } };
    expect(scoreboards(asked)).toEqual([]);
    expect(lists(asked)).toEqual(["ita.1 20250528-20250531", "uefa.champions 20250528-20250531"]);
    expect(report.saved).toEqual([]);
    expect(report.history.saved).toHaveLength(8);
    expect(report.history.done).toEqual(["it-1", "champions-league"]);
    expect(existsSync(join(out, "2024-25", "champions-league", "20250531.json"))).toBe(true);
    expect(JSON.parse(readFileSync(join(out, "history.json"), "utf8"))).toEqual({ "2024-25/it-1": "2025-05-28", "2024-25/champions-league": "2025-05-28" });
  });

  it("with `light`, saves the goals and cards from the summary alone, without the plays (half the requests)", async () => {
    const out = fresh();
    const asked: string[] = [];
    await fetchMatches({ out, season: "2024-25", now: new Date("2026-12-05T12:00:00Z"), ids: ["it-1"], light: true,
      history: { from: "2025-05-31", until: "2025-05-31", days: 5, max: 100 }, fetchFn: feed(asked), wait: async () => {} } as never);
    expect(asked.filter((u) => u.includes("/plays"))).toEqual([]);
    const game = JSON.parse(readFileSync(join(out, "2024-25", "it-1", "20250531.json"), "utf8"));
    expect(game.events.length).toBeGreaterThan(0);
    expect(game.shots).toEqual([]);
  });
});

describe("a run that ESPN refuses stops (the overnight load is ~23,000 requests)", () => {
  // Until 2026-12-05 a failed game was reported and the run went on, so a block would have meant thousands of failing requests.
  // the lists answer; each game's summary is refused unless `answer(n)` for the n-th summary asked
  const refusing = (asked: string[], answer: (n: number) => boolean) => async (url: string) => {
    asked.push(url);
    if (url.includes("/summary") && !answer(asked.filter((u) => u.includes("/summary")).length)) return { ok: false, status: 403, json: async () => ({}) } as never;
    return feed([])(url);
  };
  const load = (asked: string[], answer: (n: number) => boolean) => fetchMatches({ out: fresh(), season: "2024-25", now: new Date("2026-12-05T12:00:00Z"),
    ids: ["it-1", "en-1", "es-1"], light: true, history: { from: "2025-01-01", until: "2025-03-31", max: 1000 }, fetchFn: refusing(asked, answer),
    wait: async () => {} } as never) as never as Promise<{ stopped?: string; kept: string[] }>;

  it("after 10 refusals in a row it asks nothing more and says why", async () => {
    const asked: string[] = [];
    const report = await load(asked, () => false);
    expect(asked.filter((u) => u.includes("/summary"))).toHaveLength(10);
    expect(asked.at(-1)).toContain("/summary");  // nothing at all after the tenth: no more lists either
    expect(report.stopped).toMatch(/10 requests in a row failed.*HTTP 403/);
  });

  it("a success in between starts the count again", async () => {
    const asked: string[] = [];
    const report = await load(asked, (n) => n % 9 === 0);  // eight failures, then one answer
    expect(report.stopped).toBeUndefined();
    expect(asked.length).toBeGreaterThan(100);
  });
});

describe("Israeli clubs (the European cups have no country list for past seasons)", () => {
  it("a game of an Israeli club is never saved, by the same words golboard's goals index uses", async () => {
    for (const club of ["Maccabi Tel-Aviv", "Hapoel Beer Sheva", "Beitar Jerusalem", "Bnei Sakhnin", "Ironi Kiryat Shmona", "FC Ashdod", "Sektzia Ness Ziona"]) {
      const out = fresh();
      const asked: string[] = [];
      const israeli = async (url: string) => {
        asked.push(url);
        if (url.includes("/summary")) {
          const id = url.match(/event=(\d+)/)![1];
          return ok({ ...summary, header: { ...named(club, "Juventus"), id } }) as never;
        }
        return feed([])(url);
      };
      const report = await fetchMatches({ out, season: "2026-27", now: new Date("2026-11-22T23:00:00Z"), days: 1, ids: ["europa-league"],
        fetchFn: israeli, wait: async () => {} } as never) as never as { saved: string[] };
      expect(report.saved, club).toEqual([]);
    }
  });
});
