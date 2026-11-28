// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// The two goal-alert functions end to end, with Netlify's store, the push sender and SportScore faked: a phone subscribes through
// /api/push, the watcher sees a goal by its club between two looks and sends one notice; a phone the push service says is gone is
// deleted; with nobody subscribed the watcher asks SportScore nothing.
const blobs = new Map<string, unknown>();
vi.mock("@netlify/blobs", () => ({
  getStore: () => ({
    setJSON: async (k: string, v: unknown) => void blobs.set(k, JSON.parse(JSON.stringify(v))),
    get: async (k: string) => blobs.get(k) ?? null,
    delete: async (k: string) => void blobs.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({ blobs: [...blobs.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
  }),
}));
const sent: { endpoint: string; payload: string }[] = [];
let failWith: number | null = null;
vi.mock("web-push", () => ({ default: { setVapidDetails: () => {}, sendNotification: async (s: { endpoint: string }, payload: string) => {
  if (failWith) throw Object.assign(new Error("gone"), { statusCode: failWith });
  sent.push({ endpoint: s.endpoint, payload });
  return { statusCode: 201 };
} } }));
(globalThis as { Netlify?: unknown }).Netlify = { env: { get: (k: string) => ({ VAPID_PUBLIC_KEY: "BPublicKey", VAPID_PRIVATE_KEY: "private" } as Record<string, string>)[k] } };

let score: [number, number] = [0, 0];
const asked: string[] = [];
vi.stubGlobal("fetch", vi.fn(async (url: string) => {
  asked.push(url);
  const serieA = url.includes("competition=italian-serie-a");
  const matches = serieA ? [{ home: "Juventus", away: "Inter", home_score: score[0], away_score: score[1], status: "inprogress", status_text: "67'", time: "2026-11-28T14:00:00Z" }] : [];
  return { ok: true, json: async () => ({ matches }) };
}));
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-28T15:00:00Z"));

const { default: push } = await import("../netlify/functions/push.mts");
const { default: watch } = await import("../netlify/functions/goal-watch.mts");
const site = "https://football-scores-salah.netlify.app";
const post = (body: unknown, method = "POST", origin = site) => push(new Request(`${site}/api/push`, { method, headers: { origin }, body: JSON.stringify(body) }));
const phone = { subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/phone1", keys: { p256dh: "BNc", auth: "au" } }, clubs: ["juventus"] };

beforeEach(() => { blobs.clear(); sent.length = 0; asked.length = 0; failWith = null; score = [0, 0]; });

describe("/api/push", () => {
  it("gives the public key, keeps a subscription, and forgets it", async () => {
    expect(await (await push(new Request(`${site}/api/push`))).json()).toEqual({ key: "BPublicKey" });
    expect((await post(phone)).status).toBe(200);
    expect([...blobs.keys()].filter((k) => k.startsWith("sub/"))).toHaveLength(1);
    expect((await post({ endpoint: phone.subscription.endpoint }, "DELETE")).status).toBe(200);
    expect(blobs.size).toBe(0);
  });
  it("refuses another site's request and a subscription it cannot use", async () => {
    expect((await post(phone, "POST", "https://evil.example")).status).toBe(403);
    expect((await post({ ...phone, clubs: ["<b>"] })).status).toBe(400);
    expect(blobs.size).toBe(0);
  });
});

describe("the watcher", () => {
  it("asks SportScore nothing while nobody has subscribed", async () => {
    await watch();
    expect(asked).toEqual([]);
  });
  it("sends one notice for a goal by a followed club, between two looks", async () => {
    await post(phone);
    await watch();  // the first look notes 0–0
    expect(sent).toEqual([]);
    score = [1, 0];
    await watch();
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].payload)).toEqual({ title: "Goal for Juventus: Juventus 1–0 Inter", body: "67' · Serie A", url: "/leagues/it-1/", tag: "it-1 juventus inter" });
  });
  it("deletes a phone the push service says is gone", async () => {
    await post(phone);
    await watch();
    score = [1, 0]; failWith = 410;
    await watch();
    expect([...blobs.keys()].filter((k) => k.startsWith("sub/"))).toEqual([]);
  });
});
