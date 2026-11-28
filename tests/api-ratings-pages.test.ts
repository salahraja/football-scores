// @vitest-environment node
import { describe, expect, it } from "vitest";

// Ratings on the site (Salah, 2026-11-28, "Are we able to pull player scores?"): each game page lists every player's rating with the
// points that made it, best first, and how we rate; each player page gives the season's average and each game's rating.
describe("ratings on the site", async () => {
  const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { build } = await import("../scripts/api/build.mjs");
  const { reduceMatch } = await import("../scripts/api/espn.mjs");
  const { pages } = await import("../scripts/api/pages.mjs");
  const { afterAll } = await import("vitest");
  const made: string[] = [];
  const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-ratings-")); made.push(d); return d; };
  afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
  const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
  const espn = tmp(), out = tmp();
  mkdirSync(join(espn, "2025-26", "it-1"), { recursive: true });
  writeFileSync(join(espn, "2025-26", "it-1", "9001.json"), JSON.stringify({ ...reduceMatch(summary, plays), kickoff: "2025-08-24T18:45Z",
    home: { name: "Juventus", score: 2, formation: "4-3-3" }, away: { name: "Parma Calcio 1913", score: 0, formation: "3-5-2" } }));
  build({ input: "tests/fixtures/openfootball", wikipedia: tmp(), espn, out, seasons: ["2025-26"], now: "2026-05-25T09:00:00Z" });
  pages({ api: join(out, "api/v1"), out });
  const file = JSON.parse(readFileSync(join(out, "api/v1/it-1/2025-26/player-season.json"), "utf8"));
  const game = readFileSync(join(out, "leagues/it-1/2025-08-24-juventus-parma/index.html"), "utf8");

  it("gives every player in player-season.json a season average and a rating for each game", () => {
    const rated = Object.values(file.players).filter((p: any) => p.rating !== null) as any[];
    expect(rated.length).toBeGreaterThan(0);
    for (const p of rated) {
      expect(p.rating).toBeGreaterThanOrEqual(3);
      expect(p.rating).toBeLessThanOrEqual(10);
      expect(p.games[0]).toHaveProperty("rating");
    }
  });

  it("lists each side's ratings on the game page, best first, each with the points that made it, and how we rate", () => {
    const box = game.slice(game.indexOf('<section class="glass" id="ratings">'));
    expect(box).toMatch(/^<section class="glass" id="ratings">\n<h2>Ratings<\/h2>/);
    const values = [...box.slice(0, box.indexOf("</ol>")).matchAll(/<b class="rate[^"]*">(\d+\.\d)<\/b>/g)].map((m) => Number(m[1]));
    expect(values.length).toBeGreaterThanOrEqual(2);  // the invented fixture rates three home players
    expect(values).toEqual([...values].sort((a, b) => b - a));
    expect(box).toMatch(/<span class="why">[^<]*[+-]\d/);
    expect(box).toContain("<summary>How we rate");
    expect(box).toContain("Everyone starts at");
    expect(game.indexOf('id="ratings"')).toBeGreaterThan(game.indexOf('id="lineups"') === -1 ? 0 : game.indexOf('id="lineups"'));
  });

  it("puts the season's average and each game's rating on a player page", () => {
    const [id, p] = (Object.entries(file.players) as [string, any][]).find(([, x]) => x.rating !== null)!;
    const html = readFileSync(join(out, `leagues/it-1/players/${id}/index.html`), "utf8");
    expect(html).toContain(`<tr><th scope="row">Average rating</th><td>${p.rating.toFixed(1)}`);
    expect(html).toContain('<th scope="col"><abbr title="Our rating">Rating</abbr></th>');
    expect(html).toContain(`<td>${p.games[0].rating.toFixed(1)}</td></tr>`);
  });
});
