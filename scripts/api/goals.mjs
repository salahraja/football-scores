// Every goal of a season in one file (the goal, Salah 2026-12-05): the app answers "when's the last time Ronaldo scored?" from data it
// keeps on the phone, so one small file per season has to hold who scored, when, for whom and against whom. Built from the game files we
// already publish (ESPN's detail), so it covers the games ESPN has detail for and names the ones whose goals do not add up to the score.

import { teamId } from "./teams.mjs";

/** A team name golboard never carries (Salah: no Israel team and no Israeli club, no game of theirs, on any competition). ESPN's games
 *  have no country, so its clubs can only be known by name: the words their names are built from. Tested on team names only. */
export const HIDDEN_TEAM = /\b(israel|maccabi|hapoel|beitar|bnei|ironi|ashdod|kiryat|sektzia)\b/i;

const SCORING = new Set(["goal", "penalty", "own-goal"]);
const clock = (m) => { const [base, extra] = String(m ?? "").replace(/'/g, "").split("+"); return (Number(base) || 0) + (Number(extra) || 0); };
const newestFirst = (a, b) => b.date.localeCompare(a.date) || b.game.localeCompare(a.game) || clock(b.minute) - clock(a.minute);

/** One game's goals in the order they came, and whether they add up to the score ([home, away]). A penalty shootout's kicks arrive as
 *  penalties after the game: each side's penalties past its score are dropped from the end. */
function goalsOf(g, { date, game, home, away, score }) {
  const names = new Map(g.players.map((p) => [p.id, p.name]));
  const rows = { home: [], away: [] }, seen = new Set();
  for (const e of g.events) {
    if (!SCORING.has(e.kind) || !rows[e.side]) continue;
    // ESPN lists every goal of some games twice (Wrexham-Norwich 2025-26): the same minute, player, side and kind is one goal.
    // Dropped before the shootout, which would otherwise take a real penalty for a shootout kick.
    const key = e.player ? `${e.minute}|${e.player}|${e.side}|${e.kind}` : null;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    rows[e.side].push(e);
  }
  for (const [side, n] of [["home", score[0]], ["away", score[1]]]) {
    while (rows[side].length > n && rows[side].at(-1).kind === "penalty") rows[side].pop();  // the shootout
  }
  const goals = ["home", "away"].flatMap((side) => rows[side].map((e) => {
    const assist = e.kind === "goal" ? e.other ?? null : null;
    return { date, game, minute: e.minute, kind: e.kind, team: side === "home" ? home : away, against: side === "home" ? away : home,
      player: e.player ?? null, name: names.get(e.player) ?? null, assist, assistName: assist ? names.get(assist) ?? null : null };
  }));
  return { goals, short: rows.home.length < score[0] || rows.away.length < score[1], over: rows.home.length > score[0] || rows.away.length > score[1] };
}

/** The goals in the given games ({ name: game } as gameFiles makes them), newest first: the latest game first and the latest minute first
 *  within it. Each is { date, game, minute, kind (goal | penalty | own-goal), team, against, player, name, assist, assistName }: `team` is
 *  the side the goal counted for (so an own goal's `player` plays for `against`), `player` and `assist` are ESPN's ids, and a scorer the
 *  feed did not name is null, never guessed. `short` names the games whose goals do not add up to the score, so a reader can say so. */
export function goalsIndex(files, matches) {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const goals = [], short = [], over = [];
  for (const [game, g] of [...files].sort((a, b) => a[0].localeCompare(b[0]))) {
    const m = byId.get(g.match);
    if (!m?.score?.ft) continue;
    const one = goalsOf(g, { date: m.date, game, home: m.home, away: m.away, score: m.score.ft });
    goals.push(...one.goals);
    if (one.short) short.push(game);
    if (one.over) over.push(game);
  }
  return { goals: goals.sort(newestFirst), short, over };
}

/** The same for games we have no matches of our own for (a competition the site does not carry, or a season before our data starts),
 *  straight from the games fetch-espn.mjs saved: the date is the kick-off's (UTC), the teams are our ids for ESPN's names, the score is
 *  ESPN's. A game with a team in `hidden` (our ids) is left out without a word, as is one with no final score; a game saved twice counts
 *  once. `games` is how many were read. */
export function goalsFromSaved(saved, hidden = new Set()) {
  const goals = [], short = [], over = [], seen = new Set();
  for (const g of saved) {
    const score = [g.home?.score, g.away?.score];
    if (!score.every(Number.isInteger) || !g.kickoff) continue;
    if (HIDDEN_TEAM.test(g.home.name ?? "") || HIDDEN_TEAM.test(g.away.name ?? "")) continue;
    const home = teamId(g.home.name), away = teamId(g.away.name);
    if (hidden.has(home) || hidden.has(away)) continue;
    const date = g.kickoff.slice(0, 10), game = `${date}-${home}-${away}`;
    if (seen.has(game)) continue;
    seen.add(game);
    const one = goalsOf(g, { date, game, home, away, score });
    goals.push(...one.goals);
    if (one.short) short.push(game);
    if (one.over) over.push(game);
  }
  return { goals: goals.sort(newestFirst), short: short.sort(), over: over.sort(), games: seen.size };
}
