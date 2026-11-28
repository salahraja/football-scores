// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lineupPitch } from "../scripts/api/lineup.mjs";

// Salah's look at the live site, 2026-11-28: on Brest v Paris FC (both 4-2-3-1) "Doumbia", "Ajorque" and "Sinayoko" ran into each other
// near halfway. The fixture is that game's real starters, saved from the live API.
const game = JSON.parse(readFileSync("tests/fixtures/lineup-brest-paris-2026-11-27.json", "utf8"));

/** Every surname's box on the pitch, in metres, widened by half the clear GAP each side: the name is 2.25 px type, at most 0.67 of that wide
 *  per letter (measured on the live page, 2026-11-28: Doumbia, Ajorque and Sinayoko sat 0.9 m and 2 m apart and read as one run). */
const GAP = 2.5;
function labels(svg: string) {
  return [...svg.matchAll(/<g class="man (?:home|away)" transform="translate\(([\d.]+) ([\d.]+)\)">.*?<text class="nm"(?: x="(-?[\d.]+)")? y="(-?[\d.]+)">([^<]*)<\/text><\/g>/g)]
    .map(([, x, y, dx, dy, name]) => { const w = name.length * 2.25 * 0.67 + GAP, cx = Number(x) + Number(dx ?? 0), cy = Number(y) + Number(dy) - 0.8;
      return { name, x0: cx - w / 2, x1: cx + w / 2, y0: cy - 1.1, y1: cy + 1.1 }; });
}

describe("lineup names", () => {
  it("keep a clear gap between any two, on a real game where both sides play 4-2-3-1", () => {
    const boxes = labels(lineupPitch(game, { home: "Brest", away: "Paris FC" }));
    expect(boxes).toHaveLength(22);
    const clashes = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).map((b) => `${a.name}/${b.name}`));
    expect(clashes).toEqual([]);
  });

  it("never sit on another player's shirt (Lees-Melou was half under Simon's 27)", () => {
    const svg = lineupPitch(game, { home: "Brest", away: "Paris FC" });
    const shirts = [...svg.matchAll(/translate\(([\d.]+) ([\d.]+)\)"><title>[^<]*<\/title>.*?<text class="nm"(?: x="-?[\d.]+")? y="-?[\d.]+">([^<]*)</g)].map(([, x, y, name]) => ({ name, x: Number(x), y: Number(y) }));
    const ink = labels(svg).map((b) => ({ ...b, x0: b.x0 + GAP / 2, x1: b.x1 - GAP / 2 }));  // the letters themselves
    const under = ink.flatMap((b) => shirts.filter((c) => c.name !== b.name && c.x + 2.7 > b.x0 && c.x - 2.7 < b.x1 && c.y + 2.7 > b.y0 && c.y - 2.7 < b.y1).map((c) => `${b.name} on ${c.name}`));
    expect(under).toEqual([]);
  });
});

describe("a stat both sides have none of", () => {
  it("draws an empty bar, not one split down the middle", async () => {
    const { gameBody: typed } = await import("../scripts/api/gamepage.mjs");
    const gameBody = typed as unknown as (g: unknown, n: { home: string; away: string }) => string;
    const side = { possession: 50, shots: 5, onTarget: 2, corners: 3, fouls: 9, offsides: 1, saves: 2, passes: 300, accuratePasses: 250, tackles: 10, yellow: 1, red: 0 };
    const html = gameBody({ ...game, players: game.players, events: [], shots: [], touches: {}, positions: false, stats: { home: side, away: side } }, { home: "A", away: "B" });
    const red = html.slice(html.indexOf(">Red cards<"));
    const bar = red.slice(red.indexOf('<tr class="bar"'), red.indexOf("</tr>", red.indexOf('<tr class="bar"')));
    expect(bar).toContain('style="width: 0%"');
    expect(bar).not.toContain("width: 50%");
  });
});
