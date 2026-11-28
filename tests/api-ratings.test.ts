// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ratingFor, ratingsOf, RULES } from "../scripts/api/ratings.mjs";

// Player ratings (Salah, 2026-11-28: "Are we able to pull player scores?"). SofaScore's and FotMob's are their own, from Opta, behind bot
// walls, so not theirs: ours, from what ESPN gives per game, every point said in words. 6.0 to start, 3.0 to 10.0, one decimal.
const P = (id: string, side: "home" | "away", position: string, starter = true) => ({ id, name: `Player ${id}`, side, number: Number(id.replace(/\D/g, "")) || 1, position, starter });
const base = {
  players: [P("k", "home", "G"), P("d", "home", "CD-L"), P("f", "home", "F"), P("s", "home", "F", false), P("ak", "away", "G"), P("af", "away", "F")],
  events: [] as { minute: string; kind: string; side: string; player: string | null; other: string | null }[],
  shots: [] as { side: string; player: string; minute: string; x: number; y: number; xg: number | null; outcome: string; body: string | null; penalty: boolean }[],
  touches: {} as Record<string, number[]>,
};
const shot = (side: string, player: string, xg: number | null, outcome: string, minute = "30'", penalty = false) => ({ side, player, minute, x: 90, y: 34, xg, outcome, body: "right foot", penalty });
const goal = (side: string, player: string, minute: string, other: string | null = null, kind = "goal") => ({ minute, kind, side, player, other });

describe("a player's rating", () => {
  it("starts at 6.0 for a full game with nothing on the sheet, a 0–0 draw", () => {
    expect(ratingFor(base, "af")!.rating).toBe(6.0);
  });

  it("adds a point a goal, 0.8 an assist, the result and the chances, and says each part in words", () => {
    const g = { ...base, events: [goal("home", "f", "20'", "d"), goal("home", "f", "70'")], shots: [shot("home", "f", 0.4, "goal", "20'"), shot("home", "f", 0.3, "goal", "70'"), shot("home", "f", 0.2, "saved", "50'")] };
    const f = ratingFor(g, "f")!;
    // 6 + 2 goals + 0.2 win + 0.5 x 0.2 xG of the shot that did not go in
    expect(f.rating).toBe(8.3);
    expect(f.parts).toEqual([["2 goals", 2], ["Won", 0.2], ["Chances not scored (0.2 xG)", 0.1]]);
    expect(ratingFor(g, "d")!.parts).toContainEqual(["1 assist", 0.8]);
  });

  it("gives a keeper his saves, the goals he kept out against their xG, and a clean sheet", () => {
    const g = { ...base, shots: [shot("away", "af", 0.3, "saved"), shot("away", "af", 0.5, "saved", "60'"), shot("away", "af", 0.1, "off")] };
    const k = ratingFor(g, "k")!;
    // 6 + 2 saves x 0.25 + 0.3 x 0.8 xG on target kept out + 0.6 clean sheet
    expect(k.rating).toBe(7.3);
    expect(k.parts).toEqual([["2 saves", 0.5], ["Kept out 0.8 xG on target", 0.24], ["Clean sheet", 0.6]]);
  });

  it("costs a defender and a keeper 0.25 for each goal conceded while on, and a card or an own goal costs anyone", () => {
    const g = { ...base, events: [goal("away", "d", "10'", null, "own-goal"), goal("away", "af", "80'"), { minute: "40'", kind: "yellow", side: "home", player: "d", other: null }],
      shots: [shot("away", "af", 0.6, "goal", "80'")] };
    const d = ratingFor(g, "d")!;
    // 6 - 1 own goal - 0.3 yellow - 2 x 0.25 conceded - 0.2 lost
    expect(d.rating).toBe(4.0);
    expect(d.parts).toEqual([["Own goal", -1], ["Yellow card", -0.3], ["2 conceded while on", -0.5], ["Lost", -0.2]]);
  });

  it("counts touches a little, up to 0.8, and leaves out anyone on for under 15 minutes", () => {
    const g = { ...base, touches: { af: Array(30).fill(4) }, events: [{ minute: "80'", kind: "sub", side: "home", player: "s", other: "f" }] };
    expect(ratingFor(g, "af")!.parts).toContainEqual(["120 touches", 0.8]);
    expect(ratingFor(g, "s")).toBeNull();  // 10 minutes
  });

  it("never goes past 3.0 or 10.0", () => {
    const many = Array.from({ length: 6 }, (_, i) => goal("home", "f", `${10 + i}'`));
    expect(ratingFor({ ...base, events: many }, "f")!.rating).toBe(10.0);
    const awful = [goal("away", "d", "1'", null, "own-goal"), goal("away", "d", "2'", null, "own-goal"), goal("away", "d", "3'", null, "own-goal"), { minute: "20'", kind: "red", side: "home", player: "d", other: null }];
    expect(ratingFor({ ...base, events: awful }, "d")!.rating).toBe(3.0);
  });

  it("rates everyone who played a game, and writes its rules down once", () => {
    expect(Object.keys(ratingsOf(base)).sort()).toEqual(["af", "ak", "d", "f", "k"]);
    expect(RULES.length).toBeGreaterThan(5);
    for (const [what, points] of RULES) expect(typeof what === "string" && typeof points === "string").toBe(true);
  });
});

describe("a keeper's touches", () => {
  it("do not count: they are mostly goal kicks and back passes (real Serie A keepers averaged highest of all with them)", () => {
    expect(ratingFor({ ...base, touches: { k: Array(30).fill(2) } }, "k")!.parts.some(([w]) => /touch/.test(w))).toBe(false);
  });
});
