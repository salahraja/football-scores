// /api/fresh: 200 "FRESH" when the published data on both sites is fresh, 503 "STALE" when either is old (scripts/api/freshness.mjs
// decides). It is for an outside monitor (UptimeRobot), a clock that does not depend on GitHub's skipped schedules or on a build running.
// Netlify's CDN keeps an answer for a minute, so calling it often costs at most four small reads a minute.
import { checkAll } from "../../scripts/api/freshness.mjs";

export default async function fresh(_req: Request): Promise<Response> {
  const results = await checkAll(new Date());
  const ok = results.every((r) => r.ok);
  const body = `${ok ? "FRESH" : "STALE"}\n${results.map((r) => `${r.site}: ${r.ok ? "fresh" : "STALE"}, ${r.reason}`).join("\n")}\n`;
  return new Response(body, {
    status: ok ? 200 : 503,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Netlify-CDN-Cache-Control": "public, max-age=60" },
  });
}

export const config = { path: "/api/fresh" };
