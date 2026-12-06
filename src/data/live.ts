// Today's games from SportScore's free API, the same feed the league pages use (docs/api.md). Its terms ask for a visible link, and the homepage shows one.
// Primeira Liga is not covered, so it keeps its last round. A failed read is an empty list: the page falls back on what the build wrote.
export const COMPETITION: Record<string, string> = {
  "it-1": "italian-serie-a", "en-1": "english-premier-league", "es-1": "spanish-la-liga", "de-1": "bundesliga",
  "fr-1": "french-ligue-1", "nl-1": "netherlands-eredivisie", "en-2": "english-football-league-championship",
  // Brazil, Turkey and Chile (2026-12-05; data/api/leagues.json `sportscore`, each checked on its match days)
  "br-1": "brazilian-serie-a", "tr-1": "turkish-super-league", "cl-1": "chi-liga-de-primera",
  // the internationals the homepage opens on in a break (internationals.ts)
  "nations-league": "uefa-nations-league", afcon: "caf-africa-cup-of-nations",
};
// No game of a hidden nation or its clubs is ever shown (data/api/tournaments.json `hide`; Salah: Israel is left out of golboard).
const HIDDEN = /\bisrael/i;

export interface TodayGame { home: string; away: string; score: [number, number] | null; status: "live" | "finished" | "upcoming"; text: string; time: string; slug?: string | null }  // slug: SportScore's, for the live match page; cups from our own API have none
interface Raw { home: string; away: string; home_score: string | number | null; away_score: string | number | null; status: string; status_text?: string; time: string; url?: string }

function kickoff(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function game(m: Raw): TodayGame {
  const status = m.status === "finished" ? "finished" : m.status === "upcoming" ? "upcoming" : "live";
  const scored = status !== "upcoming" && m.home_score != null && m.away_score != null && m.home_score !== "" && m.away_score !== "";
  const text = status === "finished" ? "Full time" : status === "upcoming" ? `Today ${kickoff(m.time)}` : `Live · ${m.status_text ?? ""}`.trim();
  return { home: m.home, away: m.away, score: scored ? [Number(m.home_score), Number(m.away_score)] : null, status, text, time: m.time, slug: slugOf(m.url) };
}

// Live first, then what has just finished, then what is still to come, earliest first.
function ordered(games: TodayGame[]) {
  const rank = { live: 0, finished: 1, upcoming: 2 };
  return [...games].sort((a, b) => rank[a.status] - rank[b.status] || (a.status === "finished" ? b.time.localeCompare(a.time) : a.time.localeCompare(b.time)));
}

export function covered(id: string) {
  return id in COMPETITION;
}

// The match's slug in SportScore's detail call, from its page address (/football/match/<teams>/<id>/), as the league pages' live.js reads it.
function slugOf(url = "") {
  const p = url.split("/").filter(Boolean);
  return p.length >= 4 ? `${p[2]}-${p[3]}` : null;
}

// The minute of a live game, from SportScore's match detail (the league pages show it too); null when it cannot be read.
async function liveMinute(m: Raw): Promise<number | null> {
  const slug = slugOf(m.url);
  if (!slug) return null;
  try {
    const reply = await fetch(`https://sportscore.com/api/v1/match/?sport=football&slug=${encodeURIComponent(slug)}`);
    if (!reply.ok) return null;
    const minute = ((await reply.json()) as { match?: { live_minute?: number | string | null } }).match?.live_minute;
    return minute ? Number(minute) || null : null;
  } catch {
    return null;
  }
}

export async function today(id: string, date = new Date().toISOString().slice(0, 10)): Promise<TodayGame[]> {
  if (!covered(id)) return [];
  try {
    const reply = await fetch(`https://sportscore.com/api/v1/fixtures/?sport=football&date=${date}&competition=${COMPETITION[id]}`);
    if (!reply.ok) return [];
    const all = ((await reply.json()) as { matches?: Raw[] }).matches ?? [];
    const shown = all.filter((m) => !HIDDEN.test(m.home) && !HIDDEN.test(m.away));
    // live games say their minute ("Live · 67'"), one detail call each; the half ("Live · 2nd half") when the detail is not there
    const games = await Promise.all(shown.map(async (m) => {
      const g = game(m);
      if (g.status !== "live") return g;
      const minute = await liveMinute(m);
      return minute ? { ...g, text: `Live · ${minute}'` } : g;
    }));
    return ordered(games);
  } catch {
    return [];
  }
}

// The live match page (/live/; Salah, 2026-11-28: "It shows goal scored but I can't click the score to get the match info"). A game on
// today has no game page until ESPN's detail is in, about six hours after full time; SportScore's match detail has the score, the
// minute, both lineups, the goals and cards and a few stats now. Its odds are never read (no betting on golboard).
// every match fact (Salah, 2026-11-28: "We should put all match facts, including substitutions"): a substitution's player is who came on,
// `other` who went off; a goal carries the score it made
export interface LiveEvent { minute: number; kind: "goal" | "penalty" | "own-goal" | "yellow" | "red" | "sub"; side: "home" | "away"; player: string; other: string | null; score: [number, number] | null; text: string }
export interface LivePlayer { name: string; number: number | null; position: string | null }
export interface LiveSide { formation: string | null; xi: LivePlayer[]; subs: LivePlayer[] }
export interface LiveDetail {
  home: string; away: string; score: [number, number] | null; ht: [number, number] | null; status: TodayGame["status"]; statusText: string; minute: string | null;
  time: string; round: string | null; venue: string | null; referee: string | null; competition: string | null;
  events: LiveEvent[]; stats: { label: string; home: string; away: string; share: number }[]; lineups: { home: LiveSide; away: LiveSide } | null;
}
interface RawPlayer { name?: string; number?: number | string | null; position?: string | null }
interface RawDetail extends Raw {
  live_minute?: string | number | null; round?: string; venue?: string; referee?: string; competition?: string; home_ht_score?: number | string | null; away_ht_score?: number | string | null;
  incidents?: { time?: number; type?: string; side?: string; player?: string; is_goal?: boolean; is_card?: boolean; is_sub?: boolean; player_in?: string; player_out?: string; home_score?: number | string | null; away_score?: number | string | null }[];
  stats?: { label?: string; home?: number | string; away?: number | string; home_pct?: number; suffix?: string }[];
  lineups?: { home_formation?: string | null; away_formation?: string | null; home_xi?: RawPlayer[]; home_subs?: RawPlayer[]; away_xi?: RawPlayer[]; away_subs?: RawPlayer[] };
}
const pair = (a: unknown, b: unknown): [number, number] | null => (a == null || b == null || a === "" || b === "" ? null : [Number(a), Number(b)]);
function kind(type = "", goal = false, sub = false): LiveEvent["kind"] | null {
  const t = type.toLowerCase();
  if (sub || /substitut/.test(t)) return "sub";
  if (/own/.test(t)) return "own-goal";
  if (/pen/.test(t) && (goal || /goal|scored/.test(t) || t === "penalty")) return "penalty";
  if (/red|second yellow/.test(t)) return "red";
  if (/yellow/.test(t)) return "yellow";
  return goal || /goal/.test(t) ? "goal" : null;  // anything else the feed does not name stays off the timeline
}
const player = (p: RawPlayer): LivePlayer => ({ name: String(p.name ?? ""), number: p.number == null || p.number === "" ? null : Number(p.number), position: p.position ?? null });

/** One game's live detail from SportScore, or null when it cannot be read or belongs to a hidden nation. */
export async function liveMatch(slug: string): Promise<LiveDetail | null> {
  try {
    const reply = await fetch(`https://sportscore.com/api/v1/match/?sport=football&slug=${encodeURIComponent(slug)}`);
    if (!reply.ok) return null;
    const m = ((await reply.json()) as { match?: RawDetail }).match;
    if (!m?.home || !m.away || HIDDEN.test(m.home) || HIDDEN.test(m.away)) return null;
    const g = game(m);
    const l = m.lineups;
    const side = (s: "home" | "away"): LiveSide => ({ formation: l?.[`${s}_formation`] ?? null, xi: (l?.[`${s}_xi`] ?? []).map(player), subs: (l?.[`${s}_subs`] ?? []).map(player) });
    return {
      home: m.home, away: m.away, score: g.score, ht: pair(m.home_ht_score, m.away_ht_score), status: g.status, statusText: m.status_text ?? "", minute: m.live_minute == null || m.live_minute === "" ? null : String(m.live_minute),
      time: m.time, round: m.round ?? null, venue: m.venue ?? null, referee: m.referee ?? null, competition: m.competition ?? null,
      events: (m.incidents ?? []).flatMap((e) => {
        const k = kind(e.type, !!e.is_goal, !!e.is_sub);
        if (!k || (e.side !== "home" && e.side !== "away")) return [];
        const sub = k === "sub";
        return [{ minute: Number(e.time) || 0, kind: k, side: e.side, player: (sub ? e.player_in || e.player : e.player) ?? "", other: sub ? e.player_out ?? null : null,
          score: k === "goal" || k === "penalty" || k === "own-goal" ? pair(e.home_score, e.away_score) : null, text: e.type ?? "" }];
      }),
      stats: (m.stats ?? []).filter((x) => x.label).map((x) => ({ label: String(x.label), home: `${x.home ?? ""}${x.suffix ?? ""}`, away: `${x.away ?? ""}${x.suffix ?? ""}`, share: Number(x.home_pct) || 50 })),
      lineups: l && (l.home_xi?.length || l.away_xi?.length) ? { home: side("home"), away: side("away") } : null,
    };
  } catch {
    return null;
  }
}

/** The lineups in the shape the pitch drawing takes (scripts/api/lineup.mjs), or null without them. SportScore says only G, D, M or
 *  F, so within a line players go by shirt number: our reading, and the page says so. */
export function liveLineupGame(d: LiveDetail) {
  if (!d.lineups) return null;
  const players = (["home", "away"] as const).flatMap((s) => [
    ...d.lineups![s].xi.map((p, i) => ({ id: `${s}-${i}`, name: p.name, side: s, number: p.number, position: p.position, starter: true })),
    ...d.lineups![s].subs.map((p, i) => ({ id: `${s}-s${i}`, name: p.name, side: s, number: p.number, position: p.position, starter: false })),
  ]);
  return { home: { formation: d.lineups.home.formation }, away: { formation: d.lineups.away.formation }, players };
}
