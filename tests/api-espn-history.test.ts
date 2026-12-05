// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fetchMatches } from "../scripts/api/fetch-espn.mjs";

// The season's older games (Salah, 2026-11-28: "Do both", fetch history and goal alerts). Each build fetched only the last three days,
// so games before about 25 November had no game page. Until 2026-12-05, each build walked back one scoreboard a day, leagues only:
// about 125 requests per league-season, most of them for days without a game. Now each competition asks ESPN's core API once for
// every game between `history.from` and the day before the recent window (one list of ids), then fetches each game not saved yet,
// at most `history.max` a build. When all are saved, history.json marks it done and it asks nothing more.
const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "");
const between = (a: string, b: string) => {
  const out: string[] = [];
  for (let t = Date.parse(`${a.slice(0, 4)}-${a.slice(4, 6)}-${a.slice(6)}T00:00:00Z`); dayOf(t) <= b; t += 86_400_000) out.push(dayOf(t));
  return out;
};
// one finished game a day at 14:00, its id the day ("20261117"); `notPlayed` lists games that never finished (postponed)
const feed = (asked: string[], { down = false, notPlayed = [] as string[] } = {}) => async (url: string) => {
  asked.push(url);
  const range = url.match(/\/events\?dates=(\d{8})-(\d{8})/);
  if (range) {
    if (down) return { ok: false, status: 503, json: async () => ({}) } as never;
    const ids = between(range[1], range[2]);
    return ok({ count: ids.length, pageCount: 1, items: ids.map((id) => ({ $ref: `http://sports.core.api.espn.com/v2/sports/soccer/leagues/x/events/${id}?lang=en&region=us` })) }) as never;
  }
  const day = url.match(/dates=(\d{8})/)?.[1];
  if (url.includes("/scoreboard") && day) return ok({ events: [{ id: day, date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T14:00Z`, status: { type: { completed: true } } }] }) as never;
  if (url.includes("/summary")) {
    const id = url.match(/event=(\d+)/)![1];
    const comp = summary.header.competitions[0];
    const status = notPlayed.includes(id) ? { type: { state: "post", completed: false, detail: "Postponed" } } : comp.status;
    return ok({ ...summary, header: { ...summary.header, id, competitions: [{ ...comp, date: `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6)}T14:00Z`, status }] } }) as never;
  }
  if (url.includes("/plays")) return ok(plays[Number(url.match(/page=(\d)/)![1]) - 1]) as never;
  return { ok: false, status: 404, json: async () => ({}) } as never;
};
const now = new Date("2026-11-22T23:00:00Z");
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
const fresh = () => { const out = mkdtempSync(join(tmpdir(), "golboard-history-")); dirs.push(out); return out; };
type History = { saved: string[]; done: string[]; later: number };
const run = (out: string, asked: string[], history: object, ids = ["it-1"], opts = {}): Promise<{ saved: string[]; kept: string[]; history: History }> =>
  fetchMatches({ out, season: "2026-27", now, days: 1, ids, history, fetchFn: feed(asked, opts), wait: async () => {} } as never) as never;
const lists = (asked: string[]) => asked.filter((u) => /\/events\?dates=/.test(u)).map((u) => u.match(/dates=(\d{8}-\d{8})/)![1]);
const scoreboards = (asked: string[]) => asked.filter((u) => u.includes("/scoreboard")).map((u) => u.match(/dates=(\d{8})/)![1]);

describe("the season's older games", () => {
  it("are listed once, from the season's first day to the day before the recent window, and each is fetched", async () => {
    const out = fresh();
    const asked: string[] = [];
    const report = await run(out, asked, { from: "2026-11-17", days: 20, max: 100 });
    expect(lists(asked)).toEqual(["20261117-20261121"]);
    expect(asked.find((u) => u.includes("/events?dates="))).toContain("sports.core.api.espn.com/v2/sports/soccer/leagues/ita.1/events?dates=20261117-20261121&limit=1000");
    expect(report.history).toEqual({ saved: ["it-1/20261117", "it-1/20261118", "it-1/20261119", "it-1/20261120", "it-1/20261121"], done: ["it-1"], later: 0 });
    expect(existsSync(join(out, "2026-27", "it-1", "20261117.json"))).toBe(true);
    expect(JSON.parse(readFileSync(join(out, "history.json"), "utf8"))).toEqual({ "2026-27/it-1": "2026-11-17" });
  });

  it("ask nothing more once done: the recent days only", async () => {
    const out = fresh();
    await run(out, [], { from: "2026-11-17", days: 20, max: 100 });
    const again: string[] = [];
    const report = await run(out, again, { from: "2026-11-17", days: 20, max: 100 });
    expect(lists(again)).toEqual([]);
    expect(scoreboards(again)).toEqual(["20261122"]);
    expect(report.history.done).toEqual(["it-1"]);
  });

  it("save at most `max` older games a build, and carry on next build without asking for the saved ones again", async () => {
    const out = fresh();
    const first = await run(out, [], { from: "2026-11-17", days: 20, max: 2 });
    expect(first.history).toEqual({ saved: ["it-1/20261117", "it-1/20261118"], done: [], later: 3 });
    const asked: string[] = [];
    const second = await run(out, asked, { from: "2026-11-17", days: 20, max: 100 });
    expect(second.history.saved).toEqual(["it-1/20261119", "it-1/20261120", "it-1/20261121"]);
    expect(asked.filter((u) => /event=2026111[78]/.test(u))).toEqual([]);
    expect(second.history.done).toEqual(["it-1"]);
  });

  it("a list that failed is asked again next build, and nothing is marked done", async () => {
    const out = fresh();
    const report = await run(out, [], { from: "2026-11-17", days: 20, max: 100 }, ["it-1"], { down: true });
    expect(report.history).toEqual({ saved: [], done: [], later: 0 });
    expect(report.kept.some((k) => k.includes("it-1") && k.includes("older games"))).toBe(true);
    expect(existsSync(join(out, "history.json")) ? JSON.parse(readFileSync(join(out, "history.json"), "utf8")) : {}).toEqual({});
  });

  it("a game that was never played (postponed) is not saved and does not hold the competition back", async () => {
    const out = fresh();
    const asked: string[] = [];
    const report = await fetchMatches({ out, season: "2026-27", now, days: 1, ids: ["it-1"], history: { from: "2026-11-20", days: 20, max: 100 },
      fetchFn: feed(asked, { notPlayed: ["20261120"] }), wait: async () => {} } as never) as never as { history: History };
    expect(report.history).toEqual({ saved: ["it-1/20261121"], done: ["it-1"], later: 0 });
    expect(asked.filter((u) => u.includes("/plays") && u.includes("events/20261120/"))).toEqual([]);
  });

  it("are not asked for at all unless asked", async () => {
    const out = fresh();
    const asked: string[] = [];
    const report = await fetchMatches({ out, season: "2026-27", now, days: 1, ids: ["it-1"], fetchFn: feed(asked) as never, wait: async () => {} });
    expect(lists(asked)).toEqual([]);
    expect(existsSync(join(out, "history.json"))).toBe(false);
    expect((report as { history?: unknown }).history).toBeUndefined();
  });
});
