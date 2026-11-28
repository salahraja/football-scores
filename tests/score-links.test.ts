// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { reduceMatch } from "../scripts/api/espn.mjs";
import { liveScript, pages } from "../scripts/api/pages.mjs";

// Salah, 2026-11-28: "You should be able to click a match score to get to the match info." On the league and club pages a score with a
// game page is itself the link; the league page's poster, which steps through games and moves to a live one, carries the link of the
// game it shows.
const made: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-score-")); made.push(d); return d; };
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

describe("a score with a game page", () => {
  const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
  const espn = tmp(), out = tmp();
  mkdirSync(join(espn, "2025-26", "it-1"), { recursive: true });
  writeFileSync(join(espn, "2025-26", "it-1", "9001.json"), JSON.stringify({ ...reduceMatch(summary, plays), kickoff: "2025-08-24T18:45Z",
    home: { name: "Juventus", score: 2, formation: "4-3-3" }, away: { name: "Parma Calcio 1913", score: 0, formation: "3-5-2" } }));
  build({ input: "tests/fixtures/openfootball", wikipedia: tmp(), espn, out, seasons: ["2025-26"], now: "2026-05-25T09:00:00Z" });
  pages({ api: join(out, "api/v1"), out });
  const club = readFileSync(join(out, "leagues/it-1/juventus/index.html"), "utf8");

  it("is the link to it, named for a screen reader", () => {
    expect(club).toContain('<a class="mid" href="/leagues/it-1/2025-08-24-juventus-parma/" aria-label="Juventus 2–0 Parma: lineups, stats and ratings">2–0</a>');
  });

  it("stays plain text when the game has no page", () => {
    expect(club).toMatch(/<span class="mid">\d+–\d+<\/span>/);
  });

  it("is not underlined like a text link", () => {
    expect(readFileSync(join(out, "leagues/site.css"), "utf8")).toMatch(/a\.mid \{[^}]*text-decoration: none/);
  });

  it("follows the poster: stepping or moving to a live game copies that game's own score element, link and all", () => {
    const script = liveScript();
    expect(script).toContain('feature.replaceChild(li.querySelector(".mid").cloneNode(true), feature.querySelector(".mid"))');
    expect(script).toContain('poster.replaceChild(on.querySelector(".mid").cloneNode(true), poster.querySelector(".mid"))');
  });
});
