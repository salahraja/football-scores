// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { fetchMatches, options } from "../scripts/api/fetch-espn.mjs";

// Which build asks ESPN for what (2026-12-16). The site is built on Netlify's free plan: 300 build minutes a month, and builds stop when
// they run out (284 used in November). The phone app reads the copy built on GitHub Pages, where minutes are free. Until today it was the
// wrong way round: Netlify's build walked back the season's older games AND the competitions kept for the goals index only (the Saudi
// league, the Coppa Italia, the internationals), which nothing on the site shows: its log for one build read "history: saved 100, 631
// left" and the build took 8 minutes, not 3. The Pages build, whose copy the app's "when did X last score?" reads, walked back nothing,
// so its copy also dated 37 games on the fixture's day, not the day played (the saved game is what gives that day).
const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
// one finished game a day at 14:00 UTC, its id the day
const feed = (asked: string[]) => async (url: string) => {
  asked.push(url);
  const range = url.match(/\/events\?dates=(\d{8})-(\d{8})/);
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
    const at = `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6)}T14:00Z`;
    return ok({ ...summary, header: { ...summary.header, id, competitions: [{ ...summary.header.competitions[0], date: at }] } }) as never;
  }
  if (url.includes("/plays")) return ok(plays[Number(url.match(/page=(\d)/)![1]) - 1]) as never;
  return { ok: false, status: 404, json: async () => ({}) } as never;
};
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
const fresh = (name = "golboard-where-") => { const out = mkdtempSync(join(tmpdir(), name)); dirs.push(out); return out; };
const about = (asked: string[], league: string) => asked.filter((u) => u.includes(`/${league}/`));
const run = (asked: string[], extra: object) =>
  fetchMatches({ out: fresh(), season: "2026-27", now: new Date("2026-11-20T23:00:00Z"), days: 1, ids: ["it-1", "saudi-pro-league"],
    history: { from: "2026-11-15", max: 100 }, fetchFn: feed(asked), wait: async () => {}, ...extra } as never);

describe("the competitions kept for the goals index only", () => {
  it("are asked for by default, the summary alone: a goal, a card and a lineup are all in it", async () => {
    const asked: string[] = [];
    await run(asked, {});
    expect(about(asked, "ksa.1").filter((u) => u.includes("/summary")).length).toBeGreaterThan(3);
    expect(about(asked, "ksa.1").filter((u) => u.includes("/plays"))).toEqual([]);
    expect(about(asked, "ita.1").filter((u) => u.includes("/plays")).length).toBeGreaterThan(3);   // a league's game page still has its shots
  });

  it("are not asked for at all by a build told to leave them out", async () => {
    const asked: string[] = [];
    await run(asked, { goalsOnly: false });
    expect(about(asked, "ksa.1")).toEqual([]);
    expect(about(asked, "ita.1").length).toBeGreaterThan(3);
  });
});

describe("the fetch's settings come from the command line, then the environment", () => {
  it("no history unless a first day is given", () => {
    expect(options([], {}).history).toBeNull();
    expect(options([], { ESPN_HISTORY: "2026-08-01" }).history).toEqual({ from: "2026-08-01", max: 100 });
  });
  it("the free build may save more older games a run", () => {
    expect(options([], { ESPN_HISTORY: "2026-08-01", ESPN_HISTORY_MAX: "300" }).history).toEqual({ from: "2026-08-01", max: 300 });
    expect(options(["--history-max", "50"], { ESPN_HISTORY: "2026-08-01", ESPN_HISTORY_MAX: "300" }).history?.max).toBe(50);
    expect(options([], { ESPN_HISTORY: "2026-08-01", ESPN_HISTORY_MAX: "plenty" }).history?.max).toBe(100);
  });
  it("the goals-only competitions are on unless ESPN_GOALS_ONLY says off", () => {
    expect(options([], {}).goalsOnly).toBe(true);
    expect(options([], { ESPN_GOALS_ONLY: "off" }).goalsOnly).toBe(false);
  });
});

describe("where each setting is switched", () => {
  it("Netlify's build, whose minutes are counted, leaves the goals-only competitions out", () => {
    expect(readFileSync("netlify.toml", "utf8")).toMatch(/^\s*ESPN_GOALS_ONLY = "off"$/m);
  });
  it("the Pages build, whose minutes are free and whose copy the app reads, walks the season back", () => {
    const y = readFileSync(".github/workflows/api-pages.yml", "utf8");
    const step = y.slice(y.indexOf("- run: npm run api"));
    expect(step.slice(0, step.indexOf("\n      - ", 5))).toMatch(/env:\n\s+ESPN_HISTORY: "2026-08-01"\n\s+ESPN_HISTORY_MAX: "\d+"/);
    expect(y).not.toMatch(/ESPN_GOALS_ONLY/);
  });
});

describe("the goals index of a build that leaves them out", () => {
  it("has none of their goals, so a copy with a few old games of theirs never answers for them", () => {
    const espn = fresh("golboard-where-espn-"), out = fresh("golboard-where-out-"), wikipedia = fresh("golboard-where-wiki-");
    const dir = join(espn, "2026-27", "saudi-pro-league");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "700.json"), JSON.stringify({ espn: "700", kickoff: "2026-11-01T17:00Z",
      home: { name: "Al Nassr", score: 1, formation: null }, away: { name: "Al Hilal", score: 0, formation: null },
      players: [{ id: "9", name: "Cristiano Ronaldo", side: "home", number: 7, position: "F", starter: true }],
      events: [{ minute: "61'", kind: "goal", side: "home", player: "9", other: null }], shots: [], positions: false, touches: {} }));
    const from = { input: "tests/fixtures/openfootball", wikipedia, espn, seasons: ["2025-26"], now: "2026-12-16T12:00:00Z" };
    const has = (root: string) => { try { readFileSync(join(out, root, "api/v1/saudi-pro-league/2026-27/goals.json")); return true; } catch { return false; } };
    build({ ...from, out: join(out, "all") });
    build({ ...from, out: join(out, "site"), goalsOnly: false });
    expect(has("all")).toBe(true);
    expect(has("site")).toBe(false);
    const season = (root: string) => { try { return JSON.parse(readFileSync(join(out, root, "api/v1/goals/2026-27.json"), "utf8")).goals.length; } catch { return 0; } };
    expect(season("all")).toBe(1);
    expect(season("site")).toBe(0);
  });
});
