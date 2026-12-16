// The live site stopped rebuilding on 2026-11-28 (the NETLIFY_BUILD_HOOK secret was gone, so every scheduled rebuild failed from
// 2026-11-17), and Serie A's Matchday 13 sat "scheduled" with no scores for days although Wikipedia had them all. check() only looks
// for late results, which a frozen site shows days later; built() says how old the published build itself is.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { built } from "../scripts/api/check-fresh.mjs";

const now = new Date("2026-12-02T16:00:00Z");

describe("built: how old the published build is", () => {
  it("is quiet for a build inside the window", () => {
    expect(built({ generatedAt: "2026-12-02T08:00:00Z" }, now, 12)).toEqual([]);
  });

  it("names a build older than the window, in hours", () => {
    expect(built({ generatedAt: "2026-11-28T18:17:51.405Z" }, now, 12))
      .toEqual(["the site was last built 2026-11-28T18:17:51.405Z, 93 hours ago (expected within 12)"]);
  });

  it("treats a missing or broken date as stale, not fresh", () => {
    expect(built({}, now, 12)).toEqual(["the site has no build time (generatedAt)"]);
    expect(built({ generatedAt: "not a date" }, now, 12)).toEqual(["the site has no build time (generatedAt)"]);
  });
});

// 2026-12-16, the first scheduled run after the check was added: the hook worked and Netlify built the site, yet the run was marked
// failed, because three leagues each had one game dated over three days ago with no score (two postponed games and one left behind by
// a postponement). GitHub mails every failed scheduled run. The check also read the build age seconds after asking for a build, so it
// measured the build before: with one or two rebuilds starting a day, "older than 12 hours" was true on most runs. What this workflow
// can get wrong is the hook, and that step fails by itself; the age and the late results are said as a warning.
describe("the rebuild workflow's check", () => {
  const y = readFileSync(".github/workflows/rebuild.yml", "utf8");
  const step = y.split("\n      - ").filter((s) => s.includes("node scripts/api/check-fresh.mjs")).at(-1) ?? "";

  it("says what it found as a warning and never fails a rebuild that worked", () => {
    expect(step).toMatch(/check-fresh\.mjs \S+meta\.json --built-within \d+[^\n]*\\?\n?\s*\|\| echo "::warning::/);
  });

  it("calls the site old only after a day without a build, the gap GitHub's own schedule leaves", () => {
    expect(Number(step.match(/--built-within (\d+)/)?.[1])).toBeGreaterThanOrEqual(24);
  });
});
