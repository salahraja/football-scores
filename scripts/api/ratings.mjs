// Player ratings (Salah, 2026-11-28: "Are we able to pull player scores?"). SofaScore's and FotMob's ratings are their own formulas on Opta
// data behind their apps' bot walls, so not theirs: ours, from what our game files hold (ESPN's goals, cards, substitutions, every shot
// with its xG, and touches). Every point is said in words on the page. It cannot see tackles, passes or duels, so it rates attackers and
// keepers better than defenders and midfielders, and the page says so.
import { minutesPlayed } from "./players.mjs";

const clock = (m) => { const [base, extra] = String(m ?? "").replace(/'/g, "").split("+"); return (Number(base) || 0) + (Number(extra) || 0); };
const START = 6, LOW = 3, HIGH = 10, LEAST = 15;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const r2 = (x) => Math.round(x * 100) / 100;

/** The rules, as the page shows them: [what, points]. */
export const RULES = [
  ["Everyone starts at", "6.0"],
  ["A goal", "+1 (a penalty +0.6)"],
  ["An assist", "+0.8"],
  ["Chances not scored", "+0.5 a unit of ESPN's xG"],
  ["A keeper's save", "+0.25"],
  ["A keeper's shots on target kept out, against their xG", "+0.3 a unit of xG (or less, if he let in more than the xG)"],
  ["A clean sheet, for a keeper or defender on for 60 minutes or more", "+0.6"],
  ["A goal conceded while on, for a keeper or defender", "-0.25"],
  ["The result", "+0.2 a win, -0.2 a loss"],
  ["Touches, for outfield players (a keeper's are mostly goal kicks)", "+0.01 each, at most +0.8"],
  ["A yellow card", "-0.3; a red card -1.5"],
  ["An own goal", "-1; a missed penalty -0.5"],
  ["Lowest and highest", "3.0 and 10.0; nobody on for under 15 minutes"],
];

const isBack = (pos) => /^(G|GK)$|^(CD|CB|SW|D)(-|$)|^(LB|RB|LWB|RWB)$/.test(String(pos ?? "").toUpperCase());
const isKeeper = (pos) => /^(G|GK)$/.test(String(pos ?? "").toUpperCase());
const goalsOf = (g) => g.events.filter((e) => e.kind === "goal" || e.kind === "penalty" || e.kind === "own-goal");

/** One player's rating in one game, { rating, parts: [[words, points]] }, or null for someone on for under 15 minutes. */
export function ratingFor(game, id) {
  const p = game.players.find((x) => x.id === id);
  const minutes = p ? minutesPlayed(game, id) : 0;
  if (!p || minutes < LEAST) return null;
  const other = p.side === "home" ? "away" : "home";
  const onAt = p.starter ? 0 : clock(game.events.find((e) => e.kind === "sub" && e.player === id)?.minute);
  const offAt = onAt + minutes;
  const whileOn = (m) => { const t = clock(m); return t >= onAt && t <= offAt; };
  const parts = [];
  const add = (words, points) => { if (points) parts.push([words, r2(points)]); };

  const scored = game.events.filter((e) => (e.kind === "goal" || e.kind === "penalty") && e.player === id);
  const pens = scored.filter((e) => e.kind === "penalty").length, open = scored.length - pens;
  add(plural(open, "goal"), open);
  add(plural(pens, "penalty", "penalties"), 0.6 * pens);
  const assists = game.events.filter((e) => e.kind === "goal" && e.other === id).length;
  add(plural(assists, "assist"), 0.8 * assists);
  const own = game.events.filter((e) => e.kind === "own-goal" && e.player === id).length;
  add(own === 1 ? "Own goal" : plural(own, "own goal"), -own);
  const missed = game.shots.filter((s) => s.player === id && s.penalty && s.outcome !== "goal").length;
  add(missed === 1 ? "Missed a penalty" : plural(missed, "missed penalty", "missed penalties"), -0.5 * missed);
  if (game.events.some((e) => e.kind === "yellow" && e.player === id)) add("Yellow card", -0.3);
  if (game.events.some((e) => e.kind === "red" && e.player === id)) add("Red card", -1.5);

  const conceded = goalsOf(game).filter((e) => e.side === other && whileOn(e.minute)).length;
  if (isKeeper(p.position)) {
    const faced = game.shots.filter((s) => s.side === other && (s.outcome === "saved" || s.outcome === "goal") && whileOn(s.minute));
    const saves = faced.filter((s) => s.outcome === "saved").length;
    add(plural(saves, "save"), 0.25 * saves);
    const rated = faced.filter((s) => s.xg !== null);
    const kept = rated.reduce((a, s) => a + s.xg, 0) - rated.filter((s) => s.outcome === "goal").length;
    if (rated.length) add(kept >= 0 ? `Kept out ${r2(kept)} xG on target` : `Let in ${r2(-kept)} more than the xG on target`, 0.3 * kept);
  }
  if (isBack(p.position)) {
    if (!conceded && minutes >= 60) add("Clean sheet", 0.6);
    add(`${conceded} conceded while on`, -0.25 * conceded);
  }

  const goals = goalsOf(game), mine = goals.filter((e) => e.side === p.side).length, theirs = goals.filter((e) => e.side === other).length;
  if (mine > theirs) add("Won", 0.2); else if (mine < theirs) add("Lost", -0.2);
  const missedXg = game.shots.filter((s) => s.player === id && s.outcome !== "goal" && s.xg !== null).reduce((a, s) => a + s.xg, 0);
  add(`Chances not scored (${r2(missedXg)} xG)`, 0.5 * missedXg);
  const touches = isKeeper(p.position) ? 0 : (game.touches[id] ?? []).reduce((a, b) => a + b, 0);
  add(plural(touches, "touch", "touches"), Math.min(0.8, 0.01 * touches));

  const total = START + parts.reduce((a, [, x]) => a + x, 0);
  return { rating: Math.round(Math.min(HIGH, Math.max(LOW, total)) * 10) / 10, parts };
}

/** Every rated player of a game, by ESPN id. */
export function ratingsOf(game) {
  const out = {};
  for (const p of game.players) { const r = ratingFor(game, p.id); if (r) out[p.id] = r; }
  return out;
}
