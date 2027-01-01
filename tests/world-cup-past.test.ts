// @vitest-environment node
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { hiddenCountries, tournaments } from "../scripts/api/config.mjs";
import { reduceMatch } from "../scripts/api/espn.mjs";
import { pages } from "../scripts/api/pages.mjs";
import { worldCupMeetings } from "../scripts/api/world-cups.mjs";

// A nations' game says how the two met at World Cups before (data/api/world-cups.json, from openfootball/worldcup.json, public domain).
const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-wc-")); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
const file = JSON.parse(readFileSync("data/api/world-cups.json", "utf8"));

const page = (id: string, kickoff: string, home: [string, number], away: [string, number], path: string) => {
  const wiki = tmp(), espn = tmp(), out = tmp();
  mkdirSync(join(wiki, "2026-27"));
  for (const t of tournaments()) copyFileSync(`tests/fixtures/wikipedia/2026-27/${t.id}.json`, join(wiki, "2026-27", `${t.id}.json`));
  mkdirSync(join(espn, "2026-27", id), { recursive: true });
  writeFileSync(join(espn, "2026-27", id, "7001.json"), JSON.stringify({ ...reduceMatch(summary, plays), espn: "7001", kickoff,
    home: { name: home[0], score: home[1], formation: null }, away: { name: away[0], score: away[1], formation: null } }));
  build({ input: "tests/fixtures/openfootball", wikipedia: wiki, espn, out, seasons: ["2025-26"], now: "2026-11-14T03:00:00Z" });
  pages({ api: join(out, "api/v1"), out });
  const at = join(out, "leagues", id, path, "index.html");
  return existsSync(at) ? readFileSync(at, "utf8") : undefined;
};

describe("two nations' World Cup past", () => {
  it("gives every game between the two, newest first, whoever was at home", () => {
    const games = worldCupMeetings("france", "italy");
    expect(games.map((g) => g.year)).toEqual([2006, 1998, 1986, 1978, 1938]);
    expect(worldCupMeetings("italy", "france")).toEqual(games);
    expect(games.find((g) => g.year === 1998)).toMatchObject({ stage: "Quarter-final", home: "Italy", score: [0, 0], away: "France", end: "France won 4–3 on penalties" });
    expect(games.find((g) => g.year === 2006)).toMatchObject({ stage: "Final", score: [1, 1], end: "Italy won 5–3 on penalties" });
  });

  it("calls West Germany by its name then, and leaves East Germany and other lost countries out", () => {
    expect(worldCupMeetings("germany", "netherlands").find((g) => g.year === 1974)).toMatchObject({ stage: "Final", home: "Netherlands", score: [1, 2], away: "West Germany", end: "" });
    expect(JSON.stringify(file.games)).not.toMatch(/East Germany|Yugoslavia|Soviet|Czechoslovakia/);
  });

  it("gives the score after extra time and says so", () => {
    expect(worldCupMeetings("belgium", "france").find((g) => g.year === 1986)).toMatchObject({ stage: "Third-place game", score: [4, 2], end: "after extra time" });
  });

  it("knows nothing of two nations that never met there, nor of a hidden one", () => {
    expect(worldCupMeetings("andorra", "malta")).toEqual([]);
    const codes = new Set(file.games.flatMap((g: unknown[]) => [g[2], g[3]]));
    for (const hidden of hiddenCountries()) expect(codes.has(hidden)).toBe(false);
  });

  it("stands on a Nations League game's page, with its source", () => {
    const html = page("nations-league", "2026-09-25T18:45Z", ["Italy", 0], ["Belgium", 2], "2026-09-25-italy-belgium")!;
    expect(html).toContain("<h2>At the World Cup</h2>");
    expect(html).toMatch(/Italy<\/span><span class="mid">4–1<\/span><span class="away">Belgium<\/span><span class="when">1954 · Group game/);
    expect(html).toContain("openfootball/worldcup.json");
  });

  it("is not on the page of two nations without one, nor on a club cup's", () => {
    const html = page("nations-league", "2026-09-25T18:45Z", ["Turkey", 0], ["France", 1], "2026-09-25-turkey-france")!;
    expect(html).toBeDefined();
    expect(html).not.toContain("At the World Cup");
    expect(page("champions-league", "2026-11-04T20:00Z", ["Slavia Prague", 1], ["Arsenal", 2], "2026-11-04-slavia-prague-arsenal")).not.toContain("At the World Cup");
  });
});
