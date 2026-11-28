// Goal alerts, the part that decides (Salah, 2026-11-28: "Do both"; FotMob and OneFootball tell you of each goal of your clubs). The two
// functions in netlify/functions only read and write: push.mts keeps a phone's subscription, goal-watch.mts looks at the live scores on a
// schedule and sends. A phone gives its push address, its two keys and the ids of the clubs it follows, nothing else; it is kept under a
// hash of the address, and a phone that turns alerts off, or whose address the push service says is gone, is deleted.
import { createHash } from "node:crypto";
import { teamId } from "../../src/data/clubid";

// the push services browsers subscribe with: Google's (Chrome, Edge on Android), Mozilla's, Apple's (Safari, iPhone Home Screen apps),
// Microsoft's
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /\.notify\.windows\.com$/];
const CLUB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MOST = 60;
const HIDDEN = /\bisrael/i;  // no game of a hidden nation or its clubs (data/api/tournaments.json `hide`)

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string }; clubs: string[] }
type Checked = { ok: true; value: Subscription } | { ok: false; why: string };

/** What a phone sent, cut down to what is kept, or why it is refused. */
export function checkSubscription(body: unknown): Checked {
  const b = body as { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; clubs?: unknown } | null;
  const s = b?.subscription;
  if (!s || typeof s.endpoint !== "string" || s.endpoint.length > 1000) return { ok: false, why: "no push address" };
  let url: URL;
  try { url = new URL(s.endpoint); } catch { return { ok: false, why: "not an address" }; }
  if (url.protocol !== "https:" || !PUSH_HOSTS.some((h) => h.test(url.hostname))) return { ok: false, why: "not a push service" };
  const { p256dh, auth } = s.keys ?? {};
  if (typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length > 200 || auth.length > 100 || !/^[\w-]+=*$/.test(p256dh) || !/^[\w-]+=*$/.test(auth)) return { ok: false, why: "no keys" };
  const clubs = b?.clubs;
  if (!Array.isArray(clubs) || clubs.length > MOST || !clubs.every((c) => typeof c === "string" && c.length <= 60 && CLUB.test(c))) return { ok: false, why: "not our club ids" };
  return { ok: true, value: { endpoint: s.endpoint, keys: { p256dh, auth }, clubs: [...new Set(clubs as string[])] } };
}

/** Where a subscription is kept: a hash of its address, so the store's keys give no address away. */
export const storeKey = (endpoint: string) => `sub/${createHash("sha256").update(endpoint).digest("hex")}`;

export interface LiveGame { league: string; home: string; away: string; score: [number, number] | null; status: string; minute: number | null }
export interface Goal { league: string; home: string; away: string; homeId: string; awayId: string; score: [number, number]; side: "home" | "away"; minute: number | null }

/** The goals since the last look: a score that went up, one goal each for the side that scored. A game seen for the first time is only
 *  noted (the watcher starts five minutes before kick-off, so it is 0–0 then; a cold start must not send old goals), and a goal taken
 *  off only lowers the noted score. */
export function goalsBetween(seen: Record<string, [number, number]>, games: LiveGame[]) {
  const next: Record<string, [number, number]> = { ...seen };
  const goals: Goal[] = [];
  for (const m of games) {
    if (!m.score || HIDDEN.test(m.home) || HIDDEN.test(m.away)) continue;
    const homeId = teamId(m.home), awayId = teamId(m.away), key = `${m.league} ${homeId} ${awayId}`;
    const before = seen[key];
    next[key] = m.score;
    if (!before) continue;
    for (const [i, side] of [[0, "home"], [1, "away"]] as const)
      for (let n = before[i]; n < m.score[i]; n++) goals.push({ league: m.league, home: m.home, away: m.away, homeId, awayId, score: m.score, side, minute: m.minute });
  }
  return { goals, seen: next };
}

/** The phones that follow either club of a goal. */
export const recipients = <T extends { clubs: string[] }>(subs: T[], goal: Goal) => subs.filter((s) => s.clubs.includes(goal.homeId) || s.clubs.includes(goal.awayId));

/** The notice: who scored, the score, the minute and the league; a tap opens the league's page. One per game (`tag`): a newer goal
 *  replaces the last notice of the same game. */
export function message(goal: Goal, leagueName: string) {
  const scorer = goal.side === "home" ? goal.home : goal.away;
  return { title: `Goal for ${scorer}: ${goal.home} ${goal.score[0]}–${goal.score[1]} ${goal.away}`, body: `${goal.minute ? `${goal.minute}' · ` : ""}${leagueName}`,
    url: `/leagues/${goal.league}/`, tag: `${goal.league} ${goal.homeId} ${goal.awayId}` };
}

/** The leagues worth a look now: a kick-off from five minutes ahead to two and a half hours ago. */
export function watchNow(kickoffs: Record<string, string[]>, now: Date) {
  const t = now.getTime();
  return Object.entries(kickoffs).filter(([, times]) => times.some((k) => { const d = Date.parse(k); return d - 5 * 60_000 <= t && t <= d + 150 * 60_000; })).map(([id]) => id);
}
