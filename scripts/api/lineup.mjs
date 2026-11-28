// Both lineups on one pitch in their formations (the goal, Salah 2026-11-28: FotMob, SofaScore and OneFootball all draw them). ESPN gives
// each starter a position ("CD-L", "LB", "AM-R", "F") and each side a formation ("4-3-3"): the rows come from the formation, the order
// from how deep each position plays, and left to right from the position's L or R. It is our reading of ESPN's labels, said on the page.
import { lines } from "./gamepage.mjs";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const L = 105, W = 68;

/** How deep a position plays: 0 the goalkeeper, then defence, defensive midfield, midfield, attacking midfield, wide forwards, forwards. */
function depth(pos) {
  const p = String(pos ?? "").toUpperCase();
  if (p === "G" || p === "GK") return 0;
  if (/^(CD|CB|SW|D)(-|$)|^(LB|RB)$/.test(p)) return 1;
  if (/^(LWB|RWB)$/.test(p)) return 2.5;
  if (/^DM/.test(p)) return 2;
  if (/^(CM|LM|RM|M)(-|$)/.test(p)) return 3;
  if (/^AM/.test(p)) return 4;
  if (/^(LW|RW)$/.test(p)) return 4.5;
  return 5;  // F, CF, CF-L, LF, RF, ST and anything unknown: up front
}
/** Across the pitch from the team's own left: 0 a wide left player (LB, LWB, LM, LW, LF), 1 left of centre ("-L"), 2 central, 3 right of
 *  centre ("-R"), 4 wide right. */
const side = (pos) => { const p = String(pos ?? "").toUpperCase();
  return /^L(B|WB|M|W|F)$/.test(p) ? 0 : /-L$/.test(p) ? 1 : /-R$/.test(p) ? 3 : /^R(B|WB|M|W|F)$/.test(p) ? 4 : 2; };

/** A side's starters in rows: [goalkeeper], then one row per number of the formation from the back, each left to right. Null when the
 *  formation is missing or its numbers do not add up to the outfield starters. */
export function lineupRows(starters, formation) {
  const counts = String(formation ?? "").split("-").map(Number).filter((n) => n > 0);
  const keeper = starters.filter((p) => depth(p.position) === 0);
  const outfield = starters.filter((p) => depth(p.position) > 0).sort((a, b) => depth(a.position) - depth(b.position) || side(a.position) - side(b.position) || (a.number ?? 99) - (b.number ?? 99));
  if (!counts.length || keeper.length !== 1 || counts.reduce((a, b) => a + b, 0) !== outfield.length) return null;
  const rows = [keeper];
  let at = 0;
  for (const n of counts) { rows.push(outfield.slice(at, at + n).sort((a, b) => side(a.position) - side(b.position) || (a.number ?? 99) - (b.number ?? 99))); at += n; }
  return rows;
}

// A name is 2.25 px type, at most 0.67 of that wide a letter (measured on the live page, 2026-11-28), and keeps GAP metres clear of
// any other name: Salah's look at the live site found Doumbia, Ajorque and Sinayoko 0.9 m and 2 m apart, reading as one run.
const LETTER = 2.25 * 0.67, GAP = 2.5, UNDER = 5.6, OVER = -3.5;
/** Where a name goes: under its shirt if that keeps clear of every shirt and the names already placed, else over it, else a line further
 *  out, else nudged 3 m sideways; when nothing is clear, the spot it overlaps least. Returns [x offset, y offset]. */
function placeName(placed, x, y, name) {
  const half = (name.length * LETTER + GAP) / 2;
  const box = ([dx, dy]) => ({ x0: x + dx - half, x1: x + dx + half, y0: y + dy - 1.9, y1: y + dy + 0.3 });
  const overlap = (b) => placed.reduce((sum, o) => sum + Math.max(0, Math.min(b.x1, o.x1) - Math.max(b.x0, o.x0)) * Math.max(0, Math.min(b.y1, o.y1) - Math.max(b.y0, o.y0)), 0);
  const tries = [[0, UNDER], [0, OVER], [0, UNDER + 2.4], [0, OVER - 2.4], [-3, UNDER], [3, UNDER], [-3, OVER], [3, OVER]];
  const best = tries.find((t) => overlap(box(t)) < 1e-6) ?? tries.reduce((a, t) => (overlap(box(t)) < overlap(box(a)) ? t : a));
  placed.push(box(best));
  return best;
}

/** Both starting elevens on one pitch: home on the left half attacking right, away on the right half attacking left. Empty when either
 *  side cannot be drawn. */
export function lineupPitch(game, names) {
  const sides = ["home", "away"].map((s) => lineupRows(game.players.filter((p) => p.side === s && p.starter), game[s]?.formation));
  if (sides.some((r) => !r)) return "";
  // every shirt's spot first, so a name can keep clear of all of them, not only of the shirts drawn before it
  const spots = sides.flatMap((rows, k) => {
    const s = k ? "away" : "home";
    return rows.flatMap((row, r) => row.map((p, i) => {
      // the keeper on the line, the outfield from 17 m to 44 m: the two front lines stay 17 m apart across halfway
      const depthX = r === 0 ? 3.5 : 17 + ((r - 1) * 27) / Math.max(1, rows.length - 2);
      const along = ((i + 1) * W) / (row.length + 1);  // the team's left first: the top for home (attacking right), the bottom for away
      return { s, p, x: Number((s === "home" ? depthX : L - depthX).toFixed(1)), y: Number((s === "home" ? along : W - along).toFixed(1)) };
    }));
  });
  const placed = spots.map(({ x, y }) => ({ x0: x - 2.7, x1: x + 2.7, y0: y - 2.7, y1: y + 2.7 }));  // the shirts, which no name may cover
  const men = spots.map(({ s, p, x, y }) => {
    const surname = p.name.split(/\s+/).slice(-1)[0];
    const [nameX, nameY] = placeName(placed, x, y, surname);
    return `<g class="man ${s}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><title>${esc(`${p.name}${p.number !== null ? `, ${p.number}` : ""}${p.position ? `, ${p.position}` : ""}`)}</title>`
      + `<circle r="2.7"/><text class="num" y="1">${p.number ?? ""}</text><text class="nm"${nameX ? ` x="${nameX}"` : ""} y="${nameY}">${esc(surname)}</text></g>`;
  });
  const said = `${names.home} ${game.home.formation} against ${names.away} ${game.away.formation}`;
  return `<svg class="pitch lineup" viewBox="-7 -2 ${L + 14} ${W + 4}" role="img" aria-labelledby="lineup-t"><title id="lineup-t">${esc(said)}</title>${lines()}${men.join("")}</svg>`;
}
