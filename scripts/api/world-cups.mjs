// How two nations met at World Cups (1930 on): data/api/world-cups.json, made once from openfootball/worldcup.json (public domain, CC0).
// After a World Cup, make it again from a folder of its files, one per year (1930.json ... 2026.json, each that year's worldcup.json):
//   node scripts/api/world-cups.mjs <folder> <commit>
// Node only, no dependencies. Only nations in nations.json are kept, so a country that is gone (Yugoslavia, East Germany) has no games here;
// West Germany is Germany, as FIFA counts it, under its name of then.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { hiddenCountries, nationNames } from "./config.mjs";
import { slug } from "./teams.mjs";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "api", "world-cups.json");
// openfootball's spellings that are not ours
const NAMES = { "West Germany": "Germany", "Bosnia & Herzegovina": "Bosnia and Herzegovina", "Bosnia-Herzegovina": "Bosnia and Herzegovina", "Côte d'Ivoire": "Ivory Coast", Ireland: "Republic of Ireland" };

/** A round as a fan says it: "Matchday 6" and the groups' "First round" are group games. */
export function stage(round, group) {
  if (/play-?off/i.test(round) && /^group/i.test(round)) return "Group play-off";
  if (/third/i.test(round)) return "Third-place game";
  if (/^matchday/i.test(round) || (/^first round/i.test(round) && group)) return "Group game";
  const replay = /replay/i.test(round) ? " replay" : "";
  if (/^quarter/i.test(round)) return `Quarter-final${replay}`;
  if (/^semi/i.test(round)) return `Semi-final${replay}`;
  if (/^final round/i.test(round)) return "Final round";
  return `${round.replace(/,.*$/, "")}${replay}`;
}

/** [year, stage, home code, away code, [home, away], how it ended, old name of home, old name of away], the last ones only when needed. */
export function reduce(year, matches, codes) {
  const out = [];
  for (const m of matches) {
    const code = (name) => codes.get(NAMES[name] ?? name);
    const [home, away] = [code(m.team1), code(m.team2)];
    if (!m.score || !home || !away) continue;
    const s = Array.isArray(m.score) ? { ft: m.score } : m.score;
    const end = s.p ? `p${s.p[0]}-${s.p[1]}` : s.et ? "et" : "";
    const then = [m.team1, m.team2].map((n) => (n === "West Germany" ? n : ""));
    const row = [year, stage(m.round, m.group), home, away, s.et ?? s.ft, end, ...then];
    while (row.at(-1) === "") row.pop();
    out.push(row);
  }
  return out;
}

let index;
function pairs() {
  if (index) return index;
  index = new Map();
  const names = nationNames();
  for (const [year, at, home, away, score, end = "", homeThen, awayThen] of JSON.parse(readFileSync(FILE, "utf8")).games) {
    const [h, a] = [homeThen || names[home], awayThen || names[away]];
    const pens = end.match(/^p(\d+)-(\d+)$/)?.slice(1).map(Number);
    const how = pens ? `${pens[0] > pens[1] ? h : a} won ${Math.max(...pens)}–${Math.min(...pens)} on penalties` : end === "et" ? "after extra time" : "";
    const key = [slug(names[home]), slug(names[away])].sort().join("|");
    index.set(key, [{ year, stage: at, home: h, away: a, score, end: how }, ...(index.get(key) ?? [])]);
  }
  return index;
}

/** The World Cup games between two nations (our ids, "italy"), newest first; none for clubs or for nations that never met there. */
export const worldCupMeetings = (one, other) => pairs().get([one, other].sort().join("|")) ?? [];

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [folder, commit] = process.argv.slice(2);
  const hidden = hiddenCountries();
  const codes = new Map(Object.entries(nationNames()).filter(([c]) => !hidden.has(c)).map(([c, name]) => [name, c]));
  const games = readdirSync(folder).filter((f) => /^\d{4}\.json$/.test(f)).sort()
    .flatMap((f) => reduce(Number(f.slice(0, 4)), JSON.parse(readFileSync(join(folder, f), "utf8")).matches, codes));
  writeFileSync(FILE, `{\n"_about": "World Cup games between two nations of nations.json, oldest first: year, stage, home, away (FIFA codes), score after any extra time, then \\"et\\" (after extra time) or \\"p4-3\\" (penalties), then the two names of that time where they differ. Made by scripts/api/world-cups.mjs.",\n"source": "https://github.com/openfootball/worldcup.json/tree/${commit} (CC0)",\n"games": [\n${games.map((g) => JSON.stringify(g)).join(",\n")}\n]\n}\n`);
  console.log(`${games.length} games`);
}
