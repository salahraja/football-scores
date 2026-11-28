// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkSubscription, goalsBetween, message, recipients, storeKey, watchNow } from "../netlify/lib/alerts";

// Goal alerts (Salah, 2026-11-28: "Do both"): FotMob and OneFootball send a notification for each goal of the clubs you follow. Ours: a
// phone that turns alerts on gives its push address and the ids of the clubs it follows, nothing else; a scheduled function watches the
// live scores (SportScore, the feed the pages use) while games are on, and tells each phone of a goal by one of its clubs.
const sub = (clubs: unknown = ["juventus"], endpoint = "https://fcm.googleapis.com/fcm/send/abc123") => ({ subscription: { endpoint, keys: { p256dh: "BNc-key", auth: "auth-key" } }, clubs });

describe("a phone's subscription", () => {
  it("keeps only the push address, its two keys and the club ids", () => {
    expect(checkSubscription({ ...sub(["juventus", "inter"]), name: "someone", email: "x@y.z" })).toEqual({ ok: true, value: { endpoint: "https://fcm.googleapis.com/fcm/send/abc123", keys: { p256dh: "BNc-key", auth: "auth-key" }, clubs: ["juventus", "inter"] } });
  });
  it("takes the push services browsers use: Google's, Mozilla's, Apple's and Microsoft's", () => {
    for (const host of ["https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/QX", "https://wns2-db5p.notify.windows.com/w/?token=x"])
      expect(checkSubscription(sub(["juventus"], host)).ok).toBe(true);
  });
  it("refuses any other address, a plain http one, a club id that is not ours, or too many clubs", () => {
    expect(checkSubscription(sub(["juventus"], "https://evil.example/push")).ok).toBe(false);
    expect(checkSubscription(sub(["juventus"], "http://fcm.googleapis.com/fcm/send/abc")).ok).toBe(false);
    expect(checkSubscription(sub(["<script>"])).ok).toBe(false);
    expect(checkSubscription(sub(Array.from({ length: 61 }, (_, i) => `club-${i}`))).ok).toBe(false);
    expect(checkSubscription(null).ok).toBe(false);
  });
  it("is stored under a hash of its address, never the address itself", () => {
    const key = storeKey("https://fcm.googleapis.com/fcm/send/abc123");
    expect(key).toMatch(/^sub\/[0-9a-f]{64}$/);
    expect(key).not.toContain("abc123");
  });
});

const g = (home: string, away: string, score: [number, number] | null, status = "live", minute: number | null = 50) => ({ league: "it-1", home, away, score, status, minute });

describe("goals", () => {
  it("are a score that went up since the last look, for the side that scored, under our club ids", () => {
    const first = goalsBetween({}, [g("Juventus", "Inter", [0, 0])]);
    expect(first.goals).toEqual([]);
    const second = goalsBetween(first.seen, [g("Juventus", "Inter", [1, 0], "live", 23)]);
    expect(second.goals).toEqual([{ league: "it-1", home: "Juventus", away: "Inter", homeId: "juventus", awayId: "inter", score: [1, 0], side: "home", minute: 23 }]);
    const third = goalsBetween(second.seen, [g("Juventus", "Inter", [1, 2], "finished", null)]);
    expect(third.goals.map((x) => [x.side, x.score])).toEqual([["away", [1, 2]], ["away", [1, 2]]]);
  });
  it("are not sent for a game seen for the first time already scored (a cold start), or a goal taken off", () => {
    expect(goalsBetween({}, [g("Juventus", "Inter", [2, 1])]).goals).toEqual([]);
    const seen = goalsBetween({}, [g("Juventus", "Inter", [2, 1])]).seen;
    expect(goalsBetween(seen, [g("Juventus", "Inter", [1, 1])]).goals).toEqual([]);
  });
  it("leave out a hidden nation's games (Israel is left out of golboard)", () => {
    const seen = goalsBetween({}, [g("Israel", "Norway", [0, 0])]).seen;
    expect(goalsBetween(seen, [g("Israel", "Norway", [1, 0])]).goals).toEqual([]);
  });
});

describe("who is told, and what", () => {
  const goal = { league: "it-1", home: "Juventus", away: "Inter", homeId: "juventus", awayId: "inter", score: [2, 1] as [number, number], side: "home" as const, minute: 67 };
  it("every phone that follows either club", () => {
    const subs = [{ key: "a", clubs: ["juventus"] }, { key: "b", clubs: ["inter", "milan"] }, { key: "c", clubs: ["napoli"] }];
    expect(recipients(subs, goal).map((s) => s.key)).toEqual(["a", "b"]);
  });
  it("a short notice: who scored, the score, the minute and the league, opening the league's page", () => {
    expect(message(goal, "Serie A")).toEqual({ title: "Goal for Juventus: Juventus 2–1 Inter", body: "67' · Serie A", url: "/leagues/it-1/", tag: "it-1 juventus inter" });
  });
});

describe("when to look", () => {
  const now = new Date("2026-11-28T15:00:00Z");
  it("only from five minutes before a kick-off to two and a half hours after it", () => {
    expect(watchNow({ "it-1": ["2026-11-28T14:00:00Z"] }, now)).toEqual(["it-1"]);
    expect(watchNow({ "it-1": ["2026-11-28T15:04:00Z"] }, now)).toEqual(["it-1"]);
    expect(watchNow({ "it-1": ["2026-11-28T15:10:00Z"], "en-1": ["2026-11-28T12:00:00Z"] }, now)).toEqual([]);
  });
});
