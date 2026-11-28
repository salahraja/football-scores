// Turns goal alerts on (netlify/functions/push.mts, goal-watch.mts): makes the push key pair, stores it as two of the site's Netlify
// variables (VAPID_PUBLIC_KEY; VAPID_PRIVATE_KEY marked secret), and starts a build so the functions see them. Neither key is printed.
// Run once, by Salah, signed in to the Netlify CLI:   node scripts/setup-alerts.mjs
// To turn alerts off for everyone: delete the two variables in Netlify (Site configuration, Environment variables) and redeploy.
import { execFileSync } from "node:child_process";
import webpush from "web-push";

const SITE = "df19a54e-6369-4003-9390-61a899ec3eab";
const api = (method, data) => JSON.parse(execFileSync("netlify", ["api", method, "--data", JSON.stringify(data)], { stdio: ["ignore", "pipe", "ignore"] }).toString() || "null");
try {
  const account = api("getSite", { site_id: SITE }).account_id;
  const have = api("getEnvVars", { account_id: account, site_id: SITE }).map((v) => v.key);
  if (have.includes("VAPID_PUBLIC_KEY") || have.includes("VAPID_PRIVATE_KEY")) { console.log("alerts: keys already set, nothing changed"); process.exit(0); }
  const { publicKey, privateKey } = webpush.generateVAPIDKeys();
  api("createEnvVars", { account_id: account, site_id: SITE, body: [
    { key: "VAPID_PUBLIC_KEY", scopes: ["functions", "runtime"], values: [{ value: publicKey, context: "all" }] },
    { key: "VAPID_PRIVATE_KEY", scopes: ["functions", "runtime"], is_secret: true, values: [{ value: privateKey, context: "all" }] },
  ] });
  api("createSiteBuild", { site_id: SITE });
  console.log("alerts: keys set, build started; the switch shows on /following/ once it is live");
} catch (e) {
  console.log(`alerts: failed (${e?.status ?? e?.code ?? e?.name ?? "error"})`);
  process.exit(1);
}
