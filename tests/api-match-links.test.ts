// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { reduceMatch } from "../scripts/api/espn.mjs";
import { pages } from "../scripts/api/pages.mjs";

// Salah, 2026-11-28: "There's no way to click into the match info." The league and club pages did link each game, but the link still
// said "Shots and touches", from before the game pages had lineups, stats and ratings. It now says what is behind it.
const made: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-links-")); made.push(d); return d; };
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

describe("the link from a result to its game page", () => {
  const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
  const espn = tmp(), out = tmp();
  mkdirSync(join(espn, "2025-26", "it-1"), { recursive: true });
  writeFileSync(join(espn, "2025-26", "it-1", "9001.json"), JSON.stringify({ ...reduceMatch(summary, plays), kickoff: "2025-08-24T18:45Z",
    home: { name: "Juventus", score: 2, formation: "4-3-3" }, away: { name: "Parma Calcio 1913", score: 0, formation: "3-5-2" } }));
  build({ input: "tests/fixtures/openfootball", wikipedia: tmp(), espn, out, seasons: ["2025-26"], now: "2026-05-25T09:00:00Z" });
  pages({ api: join(out, "api/v1"), out });

  // the fixture's one game with detail is from August, so only the club's page lists it (the league page shows the latest games)
  it("says what is behind it, and names the game for a screen reader", () => {
    for (const page of ["leagues/it-1/juventus/index.html"]) {
      const html = readFileSync(join(out, page), "utf8");
      expect(html, page).toContain('<a class="more" href="/leagues/it-1/2025-08-24-juventus-parma/" aria-label="Juventus 2–0 Parma: lineups, stats and ratings">Lineups, stats and ratings</a>');
      expect(html, page).not.toContain(">Shots and touches<");
    }
  });

  it("is left out for a game with no page", () => {
    const html = readFileSync(join(out, "leagues/it-1/juventus/index.html"), "utf8");
    expect((html.match(/>Lineups, stats and ratings</g) ?? []).length).toBe(1);
    expect((html.match(/<li data-game=/g) ?? []).length).toBeGreaterThan(1);
  });
});
