// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fetchMatches } from "../scripts/api/fetch-espn.mjs";

// The season's older games (Salah, 2026-11-28: "Do both", fetch history and goal alerts): each build fetched only the last three days,
// so games before about 25 November had no game page. Each build now also walks back through the season a few days at a time, gently
// (one request at a time, the same pause), the leagues only, remembering how far it got in history.json beside the games, until the
// season's first day; after that it asks nothing more.
const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
// one finished game a day, its id the day ("20261117")
const feed = (asked: string[], down: string[] = []) => async (url: string) => {
  asked.push(url);
  const day = url.match(/dates=(\d{8})/)?.[1];
  if (day && down.includes(day)) return { ok: false, status: 503, json: async () => ({}) } as never;
  if (url.includes("/scoreboard") && day) return ok({ events: [{ id: day, date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T14:00Z`, status: { type: { completed: true } } }] }) as never;
  if (url.includes("/summary")) return ok({ ...summary, header: { ...summary.header, id: url.match(/event=(\d+)/)![1] } }) as never;
  if (url.includes("/plays")) return ok(plays[Number(url.match(/page=(\d)/)![1]) - 1]) as never;
  return { ok: false, status: 404, json: async () => ({}) } as never;
};
const now = new Date("2026-11-22T23:00:00Z");
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
type History = { saved: string[]; done: string[]; later: number };
const run = (out: string, asked: string[], history: object, ids = ["it-1"], down: string[] = []): Promise<{ saved: string[]; history: History }> =>
  fetchMatches({ out, season: "2026-27", now, days: 1, ids, history, fetchFn: feed(asked, down), wait: async () => {} } as never) as never;
const cursor = (out: string) => JSON.parse(readFileSync(join(out, "history.json"), "utf8"));
const scoreboards = (asked: string[]) => asked.filter((u) => u.includes("/scoreboard")).map((u) => u.match(/dates=(\d{8})/)![1]);

describe("the season's older games", () => {
  it("walk back a few days a build from just before the recent window, and remember how far they got", async () => {
    const out = mkdtempSync(join(tmpdir(), "golboard-history-")); dirs.push(out);
    const asked: string[] = [];
    const report = await run(out, asked, { from: "2026-11-10", days: 5, max: 100 });
    expect(scoreboards(asked)).toEqual(["20261122", "20261121", "20261120", "20261119", "20261118", "20261117"]);
    expect(report.history).toEqual({ saved: ["it-1/20261121", "it-1/20261120", "it-1/20261119", "it-1/20261118", "it-1/20261117"], done: [], later: 0 });
    expect(existsSync(join(out, "2026-27", "it-1", "20261117.json"))).toBe(true);
    expect(cursor(out)).toEqual({ "2026-27/it-1": "2026-11-17" });
  });

  it("carry on from there next build, stop at the season's first day, and then ask nothing more", async () => {
    const out = mkdtempSync(join(tmpdir(), "golboard-history-")); dirs.push(out);
    await run(out, [], { from: "2026-11-10", days: 5, max: 100 });
    const second: string[] = [];
    await run(out, second, { from: "2026-11-10", days: 5, max: 100 });
    expect(scoreboards(second).slice(1)).toEqual(["20261116", "20261115", "20261114", "20261113", "20261112"]);
    const third: string[] = [];
    const report = await run(out, third, { from: "2026-11-10", days: 5, max: 100 });
    expect(scoreboards(third).slice(1)).toEqual(["20261111", "20261110"]);
    expect(report.history.done).toEqual(["it-1"]);
    const fourth: string[] = [];
    await run(out, fourth, { from: "2026-11-10", days: 5, max: 100 });
    expect(scoreboards(fourth)).toEqual(["20261122"]);  // the recent day only
  });

  it("save at most `max` older games a build, and never move past a day not finished", async () => {
    const out = mkdtempSync(join(tmpdir(), "golboard-history-")); dirs.push(out);
    const report = await run(out, [], { from: "2026-11-01", days: 5, max: 2 });
    expect(report.history.saved).toHaveLength(2);
    expect(report.history.later).toBe(1);
    expect(cursor(out)).toEqual({ "2026-27/it-1": "2026-11-20" });
  });

  it("stop a league's walk at a day whose scoreboard failed, to try it again next build", async () => {
    const out = mkdtempSync(join(tmpdir(), "golboard-history-")); dirs.push(out);
    const report = await run(out, [], { from: "2026-11-01", days: 5, max: 100 }, ["it-1"], ["20261119"]);
    expect(report.history.saved).toEqual(["it-1/20261121", "it-1/20261120"]);
    expect(cursor(out)).toEqual({ "2026-27/it-1": "2026-11-20" });
  });

  it("are for the leagues only: the cups and internationals keep to the recent days", async () => {
    const out = mkdtempSync(join(tmpdir(), "golboard-history-")); dirs.push(out);
    const asked: string[] = [];
    await run(out, asked, { from: "2026-11-10", days: 5, max: 100 }, ["champions-league"]);
    expect(scoreboards(asked)).toEqual(["20261122"]);
  });

  it("are not walked at all unless asked", async () => {
    const out = mkdtempSync(join(tmpdir(), "golboard-history-")); dirs.push(out);
    const asked: string[] = [];
    const report = await fetchMatches({ out, season: "2026-27", now, days: 1, ids: ["it-1"], fetchFn: feed(asked) as never, wait: async () => {} });
    expect(scoreboards(asked)).toEqual(["20261122"]);
    expect(existsSync(join(out, "history.json"))).toBe(false);
    expect((report as { history?: unknown }).history).toBeUndefined();
  });
});
