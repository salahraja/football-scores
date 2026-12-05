// Every goal of a season in one file (the goal, Salah 2026-12-05): the app answers "when's the last time Ronaldo scored?" from data it
// keeps on the phone, so one small file per season has to hold who scored, when, for whom and against whom. Built from the game files we
// already publish (ESPN's detail), so it covers the games ESPN has detail for and names the ones whose goals do not add up to the score.

const SCORING = new Set(["goal", "penalty", "own-goal"]);
const clock = (m) => { const [base, extra] = String(m ?? "").replace(/'/g, "").split("+"); return (Number(base) || 0) + (Number(extra) || 0); };

/** The goals in the given games ({ name: game } as gameFiles makes them), newest first: the latest game first and the latest minute first
 *  within it. Each is { date, game, minute, kind (goal | penalty | own-goal), team, against, player, name, assist, assistName }: `team` is
 *  the side the goal counted for (so an own goal's `player` plays for `against`), `player` and `assist` are ESPN's ids, and a scorer the
 *  feed did not name is null, never guessed. A penalty shootout's kicks arrive as penalties after the game: each side's penalties past its
 *  score are dropped from the end. `short` names the games whose goals still do not add up to the score, so a reader can say so. */
export function goalsIndex(files, matches) {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const goals = [], short = [];
  for (const [game, g] of [...files].sort((a, b) => a[0].localeCompare(b[0]))) {
    const m = byId.get(g.match);
    if (!m?.score?.ft) continue;
    const names = new Map(g.players.map((p) => [p.id, p.name]));
    const rows = { home: [], away: [] };
    for (const e of g.events) if (SCORING.has(e.kind) && rows[e.side]) rows[e.side].push(e);
    for (const [side, score] of [["home", m.score.ft[0]], ["away", m.score.ft[1]]]) {
      while (rows[side].length > score && rows[side].at(-1).kind === "penalty") rows[side].pop();  // the shootout
    }
    if (rows.home.length !== m.score.ft[0] || rows.away.length !== m.score.ft[1]) short.push(game);
    for (const side of ["home", "away"]) {
      for (const e of rows[side]) {
        const assist = e.kind === "goal" ? e.other ?? null : null;
        goals.push({ date: m.date, game, minute: e.minute, kind: e.kind, team: side === "home" ? m.home : m.away, against: side === "home" ? m.away : m.home,
          player: e.player ?? null, name: names.get(e.player) ?? null, assist, assistName: assist ? names.get(assist) ?? null : null });
      }
    }
  }
  goals.sort((a, b) => b.date.localeCompare(a.date) || b.game.localeCompare(a.game) || clock(b.minute) - clock(a.minute));
  return { goals, short };
}
