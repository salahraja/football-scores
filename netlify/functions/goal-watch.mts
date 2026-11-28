// Goal alerts: the watcher (netlify/lib/alerts.ts decides). Every two minutes it does nothing unless a phone has subscribed and a game
// is on: it reads each league's kick-off times from SportScore (the live feed the pages use) once every three hours, looks at a league's
// live scores only from five minutes before a kick-off to two and a half hours after, and tells each phone that follows a club of a new
// goal. A phone the push service says is gone (404, 410) is deleted.
/// <reference path="../lib/web-push.d.ts" />
import { getStore } from "@netlify/blobs";
import webpush from "web-push";
import leagues from "../../data/api/leagues.json";
import { COMPETITION } from "../../src/data/live";
import { goalsBetween, message, recipients, watchNow, type LiveGame, type Subscription } from "../lib/alerts";

declare const Netlify: { env: { get(key: string): string | undefined } };
const NAMES: Record<string, string> = { ...Object.fromEntries((leagues as { leagues: { id: string; name: string }[] }).leagues.map((l) => [l.id, l.name])), "nations-league": "Nations League", afcon: "Africa Cup of Nations" };
const AGENT = "Mozilla/5.0 (site-check)";
interface State { day: string; fetchedAt: number; kickoffs: Record<string, string[]>; seen: Record<string, [number, number]> }
interface Raw { home: string; away: string; home_score: string | number | null; away_score: string | number | null; status: string; status_text?: string; time: string }

async function fixtures(id: string, day: string): Promise<Raw[]> {
  const r = await fetch(`https://sportscore.com/api/v1/fixtures/?sport=football&date=${day}&competition=${COMPETITION[id]}`, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(8000) });
  return r.ok ? (((await r.json()) as { matches?: Raw[] }).matches ?? []) : [];
}
const live = (id: string, m: Raw): LiveGame => {
  const scored = m.status !== "upcoming" && m.home_score != null && m.away_score != null && m.home_score !== "" && m.away_score !== "";
  return { league: id, home: m.home, away: m.away, score: scored ? [Number(m.home_score), Number(m.away_score)] : null, status: m.status, minute: Number(/^(\d+)/.exec(m.status_text ?? "")?.[1]) || null };
};

export default async () => {
  const pub = Netlify.env.get("VAPID_PUBLIC_KEY"), priv = Netlify.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return;
  const store = getStore({ name: "push", consistency: "strong" });
  const { blobs } = await store.list({ prefix: "sub/" });
  if (!blobs.length) return;  // nobody has turned alerts on: not one request to SportScore
  const now = new Date(), day = now.toISOString().slice(0, 10);
  const was = ((await store.get("watch/state", { type: "json" })) as State | null) ?? { day, fetchedAt: 0, kickoffs: {}, seen: {} };
  const state: State = was.day === day ? was : { day, fetchedAt: 0, kickoffs: {}, seen: {} };
  const ids = Object.keys(COMPETITION);
  if (now.getTime() - state.fetchedAt > 3 * 3_600_000) {
    for (const id of ids) {
      try { state.kickoffs[id] = (await fixtures(id, day)).filter((m) => m.status !== "finished").map((m) => m.time); } catch { /* tried again next time */ }
    }
    state.fetchedAt = now.getTime();
  }
  const games: LiveGame[] = [];
  for (const id of watchNow(state.kickoffs, now)) {
    try { games.push(...(await fixtures(id, day)).map((m) => live(id, m))); } catch { /* the scores stay as they were */ }
  }
  const { goals, seen } = goalsBetween(state.seen, games);
  state.seen = seen;
  if (goals.length) {
    webpush.setVapidDetails("https://football-scores-salah.netlify.app", pub, priv);
    const subs = (await Promise.all(blobs.map(async (b) => ({ key: b.key, ...((await store.get(b.key, { type: "json" })) as Subscription) })))).filter((s) => s.endpoint);
    const gone = new Set<string>();
    for (const goal of goals) {
      const note = JSON.stringify(message(goal, NAMES[goal.league] ?? goal.league));
      for (const s of recipients(subs, goal)) {
        if (gone.has(s.key)) continue;
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, note, { TTL: 900, urgency: "high" });
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) { gone.add(s.key); await store.delete(s.key); }
        }
      }
    }
  }
  await store.setJSON("watch/state", state);
};

export const config = { schedule: "*/2 * * * *" };
