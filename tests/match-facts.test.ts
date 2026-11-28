// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { gameBody } from "../scripts/api/gamepage.mjs";

// Every match fact on a game page's timeline (Salah, 2026-11-28: "We should put all match facts, including substitutions"): the
// substitutions were there already; now each goal says the score it made, and the timeline marks half time and full time with their scores.
const P = (id: string, side: "home" | "away") => ({ id, name: `Player ${id}`, side, number: Number(id), position: "F", starter: true });
const game = {
  home: { formation: null }, away: { formation: null }, players: [P("1", "home"), P("2", "home"), P("3", "away"), P("4", "away")],
  events: [
    { minute: "23'", kind: "goal", side: "home", player: "1", other: "2" },
    { minute: "45'+2'", kind: "yellow", side: "away", player: "3", other: null },
    { minute: "51'", kind: "own-goal", side: "away", player: "2", other: null },
    { minute: "60'", kind: "sub", side: "home", player: "2", other: "1" },
    { minute: "88'", kind: "penalty", side: "away", player: "4", other: null },
  ],
  shots: [], touches: {}, positions: false, stats: null,
};
const html = (gameBody as unknown as (g: unknown, n: { home: string; away: string }) => string)(game, { home: "Alpha", away: "Beta" });
const timeline = html.slice(html.indexOf("<h2>Timeline</h2>"), html.indexOf("</ol>", html.indexOf("<h2>Timeline</h2>")));
const lines = [...timeline.matchAll(/<li class="ev[^"]*">(.*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/&#39;/g, "'").trim());

describe("a game page's timeline", () => {
  it("gives each goal the score it made, an own goal to the side it counts for", () => {
    expect(lines[0]).toContain("Goal · Player 1 (assist Player 2) · Alpha 1–0");
    expect(lines.find((l) => l.includes("Own goal"))).toContain("1–1");
    expect(lines.find((l) => l.includes("Penalty"))).toContain("1–2");
  });
  it("marks half time after the first half's added time, and full time at the end, with their scores", () => {
    expect(lines.indexOf("HT Half time · 1–0")).toBe(2);  // after 23' and 45'+2', before 51'
    expect(lines.at(-1)).toBe("FT Full time · 1–2");
  });
  it("keeps the substitutions, who came on and who went off", () => {
    expect(lines).toContain("60' Substitution · Player 2 on, Player 1 off · Alpha");
  });
});
