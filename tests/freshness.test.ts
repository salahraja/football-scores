// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { checkSite, isMatchDay, LIMIT_HOURS, report, SITES, verdict } from "../scripts/api/freshness.mjs";

// The stale-data alarm. The live data sat at Nov 28 for six days (Pages off, the build hook secret missing) and nothing fired, because
// check-fresh.mjs runs only inside a build. This reads what is PUBLISHED, so it fires however the build failed: older than
// 26 hours, on any day until the refreshes run on time.
const NOW = new Date("2026-12-05T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const gameToday = { matches: [{ date: "2026-12-05", home: "a", away: "b" }] };
const noGames = { matches: [{ date: "2026-12-07", home: "a", away: "b" }] };

describe("verdict", () => {
  it("allows 26 hours on every day for now: GitHub starts one or two refreshes a day, so 8 hours on a game day fired on most of them", () => {
    expect(LIMIT_HOURS).toEqual({ matchDay: 26, otherDay: 26 });
    expect(verdict({ generatedAt: hoursAgo(25) }, gameToday, NOW).ok).toBe(true);
    expect(verdict({ generatedAt: hoursAgo(27) }, gameToday, NOW)).toMatchObject({ ok: false, matchDay: true, limitHours: 26 });
    expect(verdict({ generatedAt: hoursAgo(25) }, noGames, NOW).ok).toBe(true);
    expect(verdict({ generatedAt: hoursAgo(27) }, noGames, NOW)).toMatchObject({ ok: false, matchDay: false, limitHours: 26 });
  });

  it("is stale when the date is missing, unreadable or in the future", () => {
    for (const meta of [{}, { generatedAt: "soon" }, { generatedAt: 5 }, null, { generatedAt: hoursAgo(-2) }]) {
      expect(verdict(meta, noGames, NOW).ok).toBe(false);
    }
  });

  it("treats an unreadable day list as a day with games (the stricter limit)", () => {
    expect(isMatchDay(null, NOW)).toBe(true);
    expect(isMatchDay({ matches: "x" }, NOW)).toBe(true);
    expect(isMatchDay(noGames, NOW)).toBe(false);
    expect(isMatchDay(gameToday, NOW)).toBe(true);
  });

  it("the Nov 28 case: six days old is stale on any day", () => {
    const v = verdict({ generatedAt: "2026-11-28T09:00:00Z" }, noGames, new Date("2026-12-04T15:00:00Z"));
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/150 hours old/);
  });
});

describe("checkSite", () => {
  it("reads the published meta.json and today.json of a site", async () => {
    const asked: string[] = [];
    const get = vi.fn(async (url: string) => {
      asked.push(url);
      return { ok: true, status: 200, json: async () => (url.endsWith("meta.json") ? { generatedAt: hoursAgo(1) } : gameToday) };
    });
    const v = await checkSite("pages", SITES.pages, NOW, get as unknown as typeof fetch);
    expect(asked).toEqual([`${SITES.pages}/api/v1/meta.json`, `${SITES.pages}/api/v1/today.json`]);
    expect(v).toMatchObject({ site: "pages", ok: true, matchDay: true });
  });

  it("a site that does not answer, or answers with an error, is not fresh", async () => {
    const down = vi.fn(async () => { throw new Error("network down"); });
    expect(await checkSite("netlify", SITES.netlify, NOW, down as unknown as typeof fetch)).toMatchObject({ ok: false, reason: expect.stringMatching(/could not read/) });
    const missing = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }));
    expect(await checkSite("netlify", SITES.netlify, NOW, missing as unknown as typeof fetch)).toMatchObject({ ok: false, reason: expect.stringMatching(/404/) });
  });

  it("checks both places the data is published", () => {
    expect(SITES).toEqual({ netlify: "https://football-scores-salah.netlify.app", pages: "https://salahraja.github.io/football-scores" });
  });
});

describe("report", () => {
  it("names each site with its age, and what to look at when one is stale", () => {
    const text = report([
      { site: "netlify", ok: false, ageHours: 30.2, limitHours: 26, matchDay: false, generatedAt: hoursAgo(30.2), reason: "30 hours old (limit 26)" },
      { site: "pages", ok: true, ageHours: 1, limitHours: 26, matchDay: true, generatedAt: hoursAgo(1), reason: "1 hours old (limit 26)" },
    ]);
    expect(text).toMatch(/netlify: STALE/);
    expect(text).toMatch(/pages: fresh/);
    expect(text).toMatch(/NETLIFY_BUILD_HOOK/);
  });
});

describe("the /api/fresh function", () => {
  it("answers 503 when either site is stale, 200 when both are fresh, and is never cached by a browser", async () => {
    let age = 1;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (url.endsWith("meta.json") ? { generatedAt: hoursAgo(url.includes("netlify") ? age : 1) } : noGames) })));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const { default: fresh, config } = await import("../netlify/functions/fresh.mts");
    expect(config.path).toBe("/api/fresh");
    let r = await fresh(new Request("https://football-scores-salah.netlify.app/api/fresh"));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.text()).toMatch(/^FRESH/);
    age = 40;
    r = await fresh(new Request("https://football-scores-salah.netlify.app/api/fresh"));
    expect(r.status).toBe(503);
    expect(await r.text()).toMatch(/^STALE/);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
