// The live site stopped rebuilding on 2026-11-28 (the NETLIFY_BUILD_HOOK secret was gone, so every scheduled rebuild failed from
// 2026-11-17), and Serie A's Matchday 13 sat "scheduled" with no scores for days although Wikipedia had them all. check() only looks
// for late results, which a frozen site shows days later; built() says how old the published build itself is.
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
