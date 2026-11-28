// Goal alerts: a phone's subscription (netlify/lib/alerts.ts says what is kept and why). GET gives the public key a phone subscribes
// with; POST keeps or updates a subscription and its clubs; DELETE forgets it. Same-site requests only.
import { getStore } from "@netlify/blobs";
import { checkSubscription, storeKey } from "../lib/alerts";

declare const Netlify: { env: { get(key: string): string | undefined } };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export default async (req: Request) => {
  const key = Netlify.env.get("VAPID_PUBLIC_KEY");
  if (!key) return json(503, { error: "alerts are not set up" });
  if (req.method === "GET") return json(200, { key });
  // a request from another site is refused: only golboard's own pages subscribe
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return json(403, { error: "not from golboard" });
  const text = await req.text();
  if (text.length > 4096) return json(413, { error: "too long" });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return json(400, { error: "not JSON" }); }
  const store = getStore({ name: "push", consistency: "strong" });
  if (req.method === "DELETE") {
    const endpoint = (body as { endpoint?: unknown })?.endpoint;
    if (typeof endpoint !== "string") return json(400, { error: "no push address" });
    await store.delete(storeKey(endpoint));
    return json(200, { ok: true });
  }
  if (req.method !== "POST") return json(405, { error: "GET, POST or DELETE" });
  const checked = checkSubscription(body);
  if (!checked.ok) return json(400, { error: checked.why });
  await store.setJSON(storeKey(checked.value.endpoint), { ...checked.value, at: new Date().toISOString() });
  return json(200, { ok: true, clubs: checked.value.clubs.length });
};

export const config = { path: "/api/push" };
