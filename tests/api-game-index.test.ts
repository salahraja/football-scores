// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Ajv from "ajv/dist/2020";
import { afterAll, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { reduceMatch } from "../scripts/api/espn.mjs";

// Salah, 2026-11-28: "The new match info isn't live yet is it?" It was, on the game pages, but Home linked none of them. Each league
// season now lists its game pages (games.json), so Home can link a result to its page.
const made: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-index-")); made.push(d); return d; };
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

describe("games.json", () => {
  const { summary, plays } = JSON.parse(readFileSync("tests/fixtures/espn/invented-match.json", "utf8"));
  const espn = tmp(), out = tmp();
  mkdirSync(join(espn, "2025-26", "it-1"), { recursive: true });
  writeFileSync(join(espn, "2025-26", "it-1", "9001.json"), JSON.stringify({ ...reduceMatch(summary, plays), kickoff: "2025-08-24T18:45Z",
    home: { name: "Juventus", score: 2, formation: "4-3-3" }, away: { name: "Parma Calcio 1913", score: 0, formation: "3-5-2" } }));
  build({ input: "tests/fixtures/openfootball", wikipedia: tmp(), espn, out, seasons: ["2025-26"], now: "2026-05-25T09:00:00Z" });
  const index = JSON.parse(readFileSync(join(out, "api/v1/it-1/2025-26/games.json"), "utf8"));

  it("lists every game page of a league season by its name", () => {
    expect(index).toEqual({ competition: "it-1", season: "2025-26", games: ["2025-08-24-juventus-parma"] });
  });

  it("matches its shape in the schema", () => {
    const schema = JSON.parse(readFileSync("data/api/schema.json", "utf8"));
    const ajv = new Ajv({ allErrors: true, strict: true, strictRequired: false }); ajv.addSchema(schema);
    expect(ajv.validate(`${schema.$id}#/$defs/gameIndex`, index), JSON.stringify(ajv.errors)).toBe(true);
  });
});
