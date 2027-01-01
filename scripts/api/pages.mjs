// Plain HTML pages made from the published API: /leagues/, /leagues/<league>/, /news/ and /following/, in the site's Stadio look (Salah, 2026-10-30: a slate
// poster with the league in brick-red condensed capitals over the game of the moment, then glass boxes). No framework; the one script is
// the optional live scores. Each page says how far its results go and credits the sources it used.
//   node scripts/api/pages.mjs [--api public/api/v1] [--out public]
// Node only, no dependencies.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SITE, hiddenCountries, leagues, loadZones, nationNames, pickemData, tournaments, zoneNames } from "./config.mjs";
import { pickemScript } from "./pickem.mjs";
import { CLUB_WORDS, aliasMap, slug } from "./teams.mjs";
import { kickoff } from "./time.mjs";
import { addDays } from "./dates.mjs";
import { GAME_CSS, gameBody, zoneMap } from "./gamepage.mjs";
import { formOf, meetings } from "./form.mjs";
import { worldCupMeetings } from "./world-cups.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FONTS = ["barlow-condensed-800-latin.woff2", "instrument-sans-latin.woff2"];  // both SIL Open Font License, from the facelift branch
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const short = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** A JSON-LD block. "<" is written as \u003c so a name can never close the script. */
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const SOURCES = {
  openfootball: '<a href="https://github.com/openfootball/football.json">openfootball</a> (public domain)',
  wikipedia: '<a href="https://en.wikipedia.org/">Wikipedia</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>)',
  bzzoiro: '<a href="https://sports.bzzoiro.com/">Bzzoiro</a>',
};

const CSS = `@font-face { font-family: "Barlow Condensed"; font-weight: 800; font-display: swap; src: url("/leagues/fonts/barlow-condensed-800-latin.woff2") format("woff2"); }
@font-face { font-family: "Instrument Sans"; font-weight: 400 700; font-display: swap; src: url("/leagues/fonts/instrument-sans-latin.woff2") format("woff2"); }
/* Stadio: slate to paper, brick red condensed capitals, near-black; boxes are glass (the facelift's tokens) */
:root {
  --bg: #eeeeec; --card: #f7f7f5; --slate: #6f7e98; --slate-2: #a9b3c3; --fg: #1b1c20; --muted: #5b5f68; --accent: #c4302a;
  --line: rgb(27 28 32 / 12%); --glass: rgb(250 250 252 / 58%); --glass-solid: #f7f7f5; --rim: rgb(255 255 255 / 70%);
  --display: "Barlow Condensed", "Arial Narrow", sans-serif; --sans: "Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif;
}
@media (prefers-color-scheme: dark) { :root {
  --bg: #17191d; --card: #23262c; --slate: #2c3442; --slate-2: #3b4556; --fg: #eef0f3; --muted: #a3a9b4; --accent: #c4302a;
  --line: rgb(255 255 255 / 12%); --glass: rgb(40 43 50 / 70%); --glass-solid: #23262c; --rim: rgb(255 255 255 / 22%); color-scheme: dark; } }
*, *::before, *::after { box-sizing: border-box; }
html { background: var(--bg); overflow-x: clip; }
body { margin: 0; font: 16px/1.45 var(--sans); color: var(--fg); background: var(--bg); overflow-x: clip; }
/* Safari 26 colours the strip under the status bar with the body's background (WebKit bug 301756). Every page here opens with the slate
   poster, so the body is the slate and the strip runs into it (Salah, 2026-11-18, as on Home); the foot of the page stays off-white. */
html:has(.poster), html:has(.poster) body { background-color: var(--slate); }
html:has(.poster) body { background-image: linear-gradient(var(--slate) 0 120px, var(--bg) 120px); }  /* the poster always covers the top 120px */
a { color: inherit; }
a:focus-visible { outline: 3px solid var(--accent); outline-offset: 4px; }
.nav { position: sticky; top: calc(10px + env(safe-area-inset-top, 0px)); z-index: 10; display: flex; gap: 2px; width: fit-content;
  max-width: calc(100% - 20px); margin: 12px auto 0; padding: 6px; border-radius: 999px; }
.nav::before { content: ""; position: absolute; inset: 0; z-index: -1; border-radius: inherit; pointer-events: none; background: var(--glass);
  -webkit-backdrop-filter: saturate(180%) blur(28px); backdrop-filter: saturate(180%) blur(28px);
  box-shadow: inset 0 1px 0 var(--rim), 0 10px 30px -12px rgb(27 28 32 / 35%); }
.nav a { padding: 8px 14px; border-radius: 999px; text-decoration: none; font-weight: 700; font-size: 0.875rem; white-space: nowrap; }
/* the current page is pressed into the bar, its name in the signature red (Salah, 2026-11-15) */
.nav a[aria-current="page"] { background: rgb(255 255 255 / 62%); color: #c4302a; box-shadow: inset 0 3px 6px rgb(0 0 0 / 28%), inset 0 1px 2px rgb(0 0 0 / 22%), inset 0 -1px 1px rgb(255 255 255 / 60%); }
@media (prefers-color-scheme: dark) { .nav a[aria-current="page"] { background: rgb(0 0 0 / 35%); color: #c4302a; box-shadow: inset 0 3px 7px rgb(0 0 0 / 65%), inset 0 1px 2px rgb(0 0 0 / 55%), inset 0 -1px 1px rgb(255 255 255 / 8%); } }
/* the same four links on every page (Home, Leagues, News, Following); anything too wide for a phone scrolls */
.nav { overflow-x: auto; scrollbar-width: none; } .nav a { flex: none; }
@media (max-width: 480px) { .nav a { padding: 8px 12px; } }
.poster { margin-top: -60px; padding: 84px max(16px, env(safe-area-inset-right, 0px)) 2.5rem max(16px, env(safe-area-inset-left, 0px));
  background: linear-gradient(180deg, var(--slate), var(--slate-2) 60%, var(--bg)); text-align: center; }
/* the league's name as big as its longest word allows between the arrows (Barlow Condensed capitals run about 0.52 em a letter) */
.poster h1 { font: 800 min(22vw, calc((100vw - 150px) / (var(--n, 8) * 0.52)), 17rem)/0.82 var(--display); color: var(--accent);
  text-transform: uppercase; margin: 0; letter-spacing: -0.01em; overflow-wrap: normal; }
.titlebar { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 4px; max-width: 72rem; margin: 0 auto; }
/* Home's arrows (src/styles/base.css; Salah, 2026-11-28: "Why are the arrows for switching games this style on other pages?"): red,
   drawn, no pill; chevrons beside the league's name, long arrows to step through games; the tap area stays 44px */
.arrow { display: inline-grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 0; cursor: pointer; text-decoration: none; background: none; color: var(--accent); }
.arrow svg { width: 42px; height: 42px; fill: none; stroke: currentColor; stroke-width: 4.4; stroke-linecap: butt; stroke-linejoin: miter; }
.titlebar .arrow { width: 52px; height: 60px; } .titlebar .arrow svg { width: 44px; height: 44px; }
.feature .arrow { width: 78px; height: 44px; } .feature .arrow svg { width: 78px; height: 39px; stroke-width: 3.6; }
@media (min-width: 900px) { .titlebar .arrow { width: 104px; height: 104px; } .titlebar .arrow svg { width: 96px; height: 96px; } .feature .arrow { width: 96px; height: 52px; } .feature .arrow svg { width: 96px; height: 48px; } }
.arrow:active { transform: scale(0.94); }
.arrow[hidden] { display: none; }
.feature .arrow[hidden] { display: inline-grid; visibility: hidden; }  /* keeps the score centred before the script shows them */
.feature { display: grid; grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr) auto; align-items: center; gap: 6px clamp(8px, 2vw, 22px);
  max-width: 64rem; margin: 0.75rem auto 0;
  grid-template-areas: "prev home mid away next" ". state state state ." ". events events events ." ". when when when ."; }
.feature .prev { grid-area: prev; } .feature .next { grid-area: next; } .feature .home { grid-area: home; } .feature .mid { grid-area: mid; }
.feature .away { grid-area: away; } .feature .state { grid-area: state; } .feature .events { grid-area: events; } .feature .when { grid-area: when; }
/* each team's column is what is left of the poster after the arrows and the score, halved; the names' longest word (--w, set by the
   page and again by the script when the game changes) must fit it, at about 0.55 em a letter; a word that still does not fit wraps */
.feature .home, .feature .away { text-transform: uppercase; overflow-wrap: break-word; min-width: 0;
  font: 800 min(clamp(1.25rem, 6.4vw, 5.5rem), calc((min(100vw, 64rem) - 160px - 1.7 * min(12vw, 9.5rem)) / 2 / (var(--w, 8) * 0.55)))/0.92 var(--display); }
/* a phone: the poster stacks (home, score, away, each the full width, so a long name stays big) and the game arrows go beside the date */
@media (max-width: 560px) {
  .feature { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); row-gap: 2px;
    grid-template-areas: "home home home" "mid mid mid" "away away away" "state state state" "events events events" "prev when next"; }
  .poster .feature .home, .poster .feature .away { text-align: center; font-size: min(9vw, calc((100vw - 40px) / (var(--w, 8) * 0.55))); }
  .feature .prev { justify-self: end; } .feature .next { justify-self: start; }
  .feature .arrow { width: 64px; } .feature .arrow svg { width: 64px; height: 32px; }
}
.feature .home { text-align: right; } .feature .away { text-align: left; }
.feature .mid { font: 800 clamp(3rem, 12vw, 9.5rem)/0.85 var(--display); color: var(--accent); white-space: nowrap; }
.feature .when { opacity: 0.8; font-size: 0.9375rem; }
.feature .state { color: var(--accent); font-weight: 700; }
.board { max-width: 72rem; margin: 0 auto; padding-block: 0.5rem 3rem;
  padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px));
  display: grid; gap: 1.5rem; grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); align-items: start; }
.side { display: grid; gap: 1.5rem; align-content: start; min-width: 0; }
@media (max-width: 860px) { .board { grid-template-columns: minmax(0, 1fr); } }
.glass { position: relative; isolation: isolate; padding: 1.5rem; border-radius: 32px; background: var(--glass); min-width: 0;
  -webkit-backdrop-filter: saturate(180%) blur(28px); backdrop-filter: saturate(180%) blur(28px);
  box-shadow: inset 0 1px 0 var(--rim), 0 18px 40px -16px rgb(27 28 32 / 35%), 0 2px 6px rgb(27 28 32 / 8%); }
.glass::before { content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 1px; pointer-events: none;
  background: linear-gradient(135deg, rgb(255 255 255 / 90%), rgb(255 255 255 / 16%) 35%, rgb(255 255 255 / 10%) 65%, rgb(255 255 255 / 55%));
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }
@media (prefers-color-scheme: dark) { .glass::before { opacity: 0.35; } }
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) { .glass, .nav::before { background: var(--glass-solid); } }
@media (prefers-reduced-transparency: reduce) { .glass, .nav::before { -webkit-backdrop-filter: none; backdrop-filter: none; background: var(--glass-solid); } }
h2 { font: 800 1.9rem/1 var(--display); text-transform: uppercase; margin: 0 0 0.75rem; }
.note { color: var(--muted); margin: 0 0 0.75rem; font-size: 0.875rem; }
.scroll { overflow-x: auto; }
.standings { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; text-align: right; }
.standings caption { text-align: left; caption-side: bottom; color: var(--muted); font-size: 0.8125rem; padding-top: 0.75rem; }
.standings thead th { color: var(--muted); font-size: 0.8125rem; font-weight: 600; padding: 6px; border-bottom: 1px solid var(--line); }
.standings td, .standings tbody th { padding: 9px 6px; border-bottom: 1px solid var(--line); font-weight: 400; }
.standings .left { text-align: left; } .standings .pts { font-weight: 700; }
.standings td.pos { font: 800 1.15rem var(--display); opacity: 0.6; text-align: left; }
.leaders .club { display: block; color: var(--muted); font-size: 0.8125rem; } .leaders tbody th { overflow-wrap: anywhere; }
/* zones: a bar on the position (decorative: the legend and a hidden label say the same in words) */
[data-zone] { --zone: #8a94a6; }  /* a band named by its competition (Bzzoiro's, e.g. a Copa Libertadores place) that has no colour of ours */
[data-zone="cl"] { --zone: #2563c9; } [data-zone="clq"] { --zone: #7aa2e3; } [data-zone="el"] { --zone: #d9771f; }
[data-zone="elq"] { --zone: #eaa765; } [data-zone="eclq"] { --zone: #2e9a5f; } [data-zone="ecl_po"] { --zone: #7cc49b; }
[data-zone="promo"] { --zone: #2e9a5f; } [data-zone="promo_po"] { --zone: #7cc49b; } [data-zone="rel_po"] { --zone: #e0a526; }
[data-zone="rel"] { --zone: #c8372d; }
[data-zone="qualify"] { --zone: #2e9a5f; } [data-zone="host"] { --zone: #7cc49b; }
[data-zone="r16"] { --zone: #2563c9; } [data-zone="playoff"] { --zone: #7aa2e3; } [data-zone="qf"] { --zone: #2563c9; }
.groups { display: grid; gap: 1.25rem; grid-template-columns: repeat(auto-fill, minmax(min(100%, 24rem), 1fr)); }
.groups h3 { margin: 0 0 0.25rem; }
.groups .standings { table-layout: fixed; width: 100%; }
.groups .standings th:first-child { width: 2.2rem; } .groups .standings thead th:not(:first-child):not(:nth-child(2)) { width: 2.6rem; }
.groups .standings thead th:last-child { width: 2.9rem; }
.titlebar.solo h1 { font-size: min(22vw, calc((100vw - 40px) / (var(--n, 8) * 0.52)), 17rem); }
@media (min-width: 861px) { .board > .wide { grid-column: 1 / -1; order: 3; } .board:has(> .wide) > footer { order: 4; } }
.standings tr[data-zone] td.pos { opacity: 1; box-shadow: inset 4px 0 var(--zone); padding-left: 12px; }
.zones { list-style: none; margin: 0.75rem 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.35rem 1rem; font-size: 0.8125rem; }
.zones li { display: flex; align-items: center; gap: 0.4rem; }
.zones + .note { margin-top: 0.6rem; }
.zones li::before { content: ""; width: 4px; height: 1em; border-radius: 2px; background: var(--zone); }
.standings tbody th a { text-decoration: none; } .standings tbody th a:hover { text-decoration: underline; }
.form { list-style: none; margin: 0; padding: 0; display: flex; gap: 6px; }
/* pressed into the card (Salah, 2026-11-14): shadow inside from the top, a light lip below, the letter set in */
.form li { width: 2.25rem; height: 2.25rem; border-radius: 15px; display: grid; place-items: center; font: 800 1.15rem/1 var(--display); color: #fff;
  padding-top: 3px; box-sizing: border-box; text-shadow: 0 -1px 0 rgb(0 0 0 / 35%);
  box-shadow: inset 0 4px 7px rgb(0 0 0 / 55%), inset 0 1px 2px rgb(0 0 0 / 45%), inset 0 -2px 2px rgb(255 255 255 / 14%), 0 1px 0 rgb(255 255 255 / 90%); }
@media (prefers-color-scheme: dark) { .form li { box-shadow: inset 0 4px 7px rgb(0 0 0 / 65%), inset 0 1px 2px rgb(0 0 0 / 55%), inset 0 -2px 2px rgb(255 255 255 / 10%), 0 1px 0 rgb(255 255 255 / 10%); } }
.form .f-w { background: #23804d; } .form .f-d { background: #6b7280; } .form .f-l { background: #b3261e; }
.stand { font-size: 1.05rem; margin: 0 0 0.35rem; } .stand b { font-weight: 700; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.games { list-style: none; margin: 0; padding: 0; }
.games > li { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 0.5rem; align-items: center; padding: 10px 0;
  border-bottom: 1px solid var(--line); font-variant-numeric: tabular-nums; }
.games > li:last-child { border-bottom: 0; }
.games .home { text-align: right; } .games .home, .games .away { overflow-wrap: break-word; hyphens: auto; min-width: 0; }
a.mid { text-decoration: none; } a.mid:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; } .games a.mid:hover { filter: brightness(0.94); }
.games .mid { font: 800 1.35rem/1 var(--display); padding: 5px 10px; border-radius: 12px; min-width: 3.4rem; text-align: center;
  background: rgb(255 255 255 / 80%); color: #1b1c20; box-shadow: 0 1px 2px rgb(27 28 32 / 12%); }
.games .state { grid-column: 1 / -1; text-align: center; color: var(--accent); font-weight: 700; font-size: 0.8125rem; }
.events { grid-column: 1 / -1; list-style: none; margin: 2px 0 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; column-gap: 1.25rem;
  font-size: 0.8125rem; color: var(--muted); }
.events .ev-home { grid-column: 1; text-align: right; } .events .ev-away { grid-column: 2; text-align: left; }
.feature .events { font-size: 0.9375rem; color: inherit; opacity: 0.85; max-width: 40rem; margin: 0.5rem auto 0; width: 100%; }
.games .when { grid-column: 1 / -1; text-align: center; color: var(--muted); font-size: 0.8125rem; }
.list { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.75rem; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); }
.list a { display: block; text-decoration: none; }
.list b { display: block; font: 800 2rem/1 var(--display); text-transform: uppercase; color: var(--accent); }
.list span { color: var(--muted); }
footer { grid-column: 1 / -1; color: var(--muted); font-size: 0.8125rem; }
@media (max-width: 460px) { .standings .wdl { display: none; } }
/* the table's Form column: five small chips, newest first. It answers to the table box's own width (the box sits beside a side column on a
   wide screen): a tight box drops W, D and L first, as FotMob's does, and only a phone-narrow one drops Form (the club page shows it) */
.scroll { container-type: inline-size; }
.formcol { white-space: nowrap; } td.formcol span[aria-hidden] { display: inline-block; width: 1.05rem; height: 1.05rem; line-height: 1.1rem; margin-left: 1px;
  border-radius: 5px; text-align: center; font: 800 0.72rem var(--display); color: #fff; }
td.formcol .f-w span[aria-hidden] { background: #23804d; } td.formcol .f-d span[aria-hidden] { background: #6b7280; } td.formcol .f-l span[aria-hidden] { background: #b3261e; }
@container (max-width: 560px) { .standings .wdl { display: none; } }
@container (max-width: 340px) { .standings .formcol { display: none; } }  /* every phone: the club name keeps its room (look audit 2026-11-18) */
.star { border: 0; background: none; padding: 0 6px 0 0; font: inherit; font-size: 1rem; line-height: 1; color: var(--accent); cursor: pointer; }
.follow { margin-top: 0.5rem; padding: 8px 16px; border: 0; border-radius: 999px; font: 700 0.875rem var(--sans); cursor: pointer; color: var(--fg); background: var(--glass);
  box-shadow: inset 0 1px 0 var(--rim), 0 8px 20px -10px rgb(27 28 32 / 40%); }
.follow[aria-pressed="true"] { background: var(--fg); color: var(--bg); }
/* Hide scores (follow.js): a marked club's scores, states and goals give way to a Show button until it is tapped */
.hide { margin: 0.5rem 0 0 0.5rem; padding: 8px 16px; border: 0; border-radius: 999px; font: 700 0.875rem var(--sans); cursor: pointer; color: var(--fg); background: var(--glass);
  box-shadow: inset 0 1px 0 var(--rim), 0 8px 20px -10px rgb(27 28 32 / 40%); }
.hide[aria-pressed="true"] { background: var(--fg); color: var(--bg); }
.reveal { border: 0; border-radius: 12px; padding: 7px 12px; min-width: 3.4rem; min-height: 2.25rem; font: 700 0.8125rem var(--sans); cursor: pointer; color: var(--fg);
  background: var(--glass); box-shadow: inset 0 1px 0 var(--rim), 0 1px 2px rgb(27 28 32 / 12%); }
.masked > .mid, .masked > .state, .masked > .events, .masked > .story, [data-spoils].masked { display: none; }
.feature > .reveal { grid-area: mid; justify-self: center; font-size: 1rem; padding: 14px 24px; border-radius: 999px; }
.news li > .reveal { margin: 12px 0; text-align: left; }
.reveal.block { display: block; margin: 0 0 0.5rem; }
.calendar { display: inline-block; margin: 0.5rem 0 0 0.5rem; padding: 8px 16px; line-height: normal; border-radius: 999px; font: 700 0.875rem var(--sans); color: var(--fg); text-decoration: none; background: var(--glass);
  box-shadow: inset 0 1px 0 var(--rim), 0 8px 20px -10px rgb(27 28 32 / 40%); }
.scope { display: inline-flex; gap: 2px; padding: 4px; border-radius: 999px; background: var(--glass); margin-bottom: 0.75rem; }
.scope button { border: 0; padding: 8px 16px; border-radius: 999px; font: 700 0.875rem var(--sans); background: none; color: var(--fg); cursor: pointer; }
.scope button[aria-pressed="true"] { background: var(--fg); color: var(--bg); }
.news { list-style: none; margin: 0; padding: 0; }
.news li { border-bottom: 1px solid var(--line); } .news li:last-child { border-bottom: 0; } .news li[hidden] { display: none; }
.story { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; padding: 12px 0; text-decoration: none; overflow-wrap: anywhere; }
.story .t { font-weight: 700; } .story .s { color: var(--muted); font-size: 0.9375rem; } .story .m { color: var(--accent); font-size: 0.8125rem; font-weight: 700; }
.story:hover .t { text-decoration: underline; }
details { border-bottom: 1px solid var(--line); padding: 6px 0; } summary { cursor: pointer; font-weight: 700; padding: 6px 0; list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
summary::-webkit-details-marker { display: none; }  /* the site's own arrow, not the browser's triangle (look audit 2026-11-18) */
summary .chev { font: 800 1.5rem/1 var(--display); opacity: 0.55; transition: transform 0.2s ease; }
details[open] > summary .chev { transform: rotate(90deg); }
@media (prefers-reduced-motion: reduce) { summary .chev { transition: none; } }
.clubs { list-style: none; margin: 0; padding: 0 0 8px; display: grid; gap: 4px 16px; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); }
.clubs label { display: flex; align-items: center; gap: 8px; padding: 4px 0; cursor: pointer; }
/* bracket pick'em: cards of buttons; a pick is pressed in like the form badges */
.pickem .tabs { display: flex; gap: 4px; padding: 5px; border-radius: 999px; background: var(--line); box-shadow: inset 0 2px 4px rgb(0 0 0 / 12%); margin: 0.5rem 0 0.75rem; }
.pickem .tabs button { flex: 1 1 0; min-width: 0; border: 0; padding: 8px 0; border-radius: 999px; background: none; color: var(--muted); cursor: pointer;
  font: 800 clamp(0.8rem, 3.6vw, 1rem)/1.1 var(--display); text-transform: uppercase; }
.pickem .tabs button[aria-pressed="true"] { background: var(--card); color: var(--fg); box-shadow: 0 1px 3px rgb(0 0 0 / 18%); }
.pickem .tabs small { display: block; font: 600 0.625rem var(--sans); text-transform: none; color: var(--muted); }
.pickem .bar { height: 8px; border-radius: 9px; background: var(--line); box-shadow: inset 0 1px 2px rgb(0 0 0 / 18%); margin-bottom: 1rem; overflow: hidden; }
.pickem .bar i { display: block; height: 100%; border-radius: 9px; background: var(--accent); }
@media (prefers-reduced-motion: no-preference) { .pickem .bar i { transition: width 240ms ease; } }
.pickem .card { padding: 10px; margin-bottom: 12px; border-radius: 16px; background: var(--card); box-shadow: inset 0 1px 0 var(--rim), 0 1px 2px rgb(0 0 0 / 10%), 0 4px 12px rgb(0 0 0 / 6%); }
.pickem .card h3 { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin: 0 4px 8px; font: 800 1.2rem var(--display); text-transform: uppercase; }
.pickem .card h3 span { font: 500 0.75rem var(--sans); text-transform: none; color: var(--muted); text-align: right; }
.pickem .pick { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 8px 12px; border: 0; border-radius: 12px; text-align: left; cursor: pointer;
  font: 15px var(--sans); color: var(--fg); background: var(--bg); box-shadow: 0 1px 2px rgb(0 0 0 / 12%), inset 0 1px 0 var(--rim); }
.pickem .pick + .pick { margin-top: 6px; }
.pickem .pick .code { flex: none; width: 2.6rem; font: 800 1.2rem/1 var(--display); }
.pickem .pick .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pickem .pick .st { flex: none; font: 800 0.75rem var(--display); text-transform: uppercase; letter-spacing: 0.04em; }
.pickem .pick .rank { flex: none; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font: 800 1.05rem var(--display); border: 2px dashed var(--line); }
.pickem .pick[data-rank] .rank, .pickem .pick.through .rank { border: 0; background: rgb(255 255 255 / 18%); }
.pickem .pick.through { color: #fff; background: var(--slate); text-shadow: 0 -1px 0 rgb(0 0 0 / 35%);
  box-shadow: inset 0 4px 7px rgb(0 0 0 / 45%), inset 0 1px 2px rgb(0 0 0 / 40%), inset 0 -2px 2px rgb(255 255 255 / 14%), 0 1px 0 rgb(255 255 255 / 90%); }
@media (prefers-color-scheme: dark) { .pickem .pick.through { background: #1a1f28;
  box-shadow: inset 0 4px 8px rgb(0 0 0 / 70%), inset 0 1px 2px rgb(0 0 0 / 60%), inset 0 -1px 1px rgb(255 255 255 / 8%), 0 1px 0 rgb(255 255 255 / 6%); } }
.pickem .pick.third .rank { background: #e7d9a8; color: #5b4a12; }
.pickem .pick.out { opacity: 0.45; }
.pickem .pick.host { cursor: default; } .pickem .pick.host .rank { font-size: 0.75rem; }
.pickem #score, .pickem #finalists p { margin: 0 0 12px; } .pickem #score { font-weight: 700; }
.pickem .league { margin: 18px 4px 8px; font: 800 1.1rem var(--display); text-transform: uppercase; letter-spacing: 0.03em; color: var(--muted); }
.pickem .now { margin: 6px 4px 0; font-size: 0.75rem; color: var(--muted); }
.pickem .verdict { margin: 4px 4px 0; font-size: 0.875rem; font-weight: 700; color: var(--fg); }
.pickem .verdict.wrong { color: var(--accent); }
.pickem .pick.tbd { cursor: default; color: var(--muted); box-shadow: none; border: 2px dashed var(--line); }
@media (prefers-color-scheme: dark) { .pickem .pick.through { box-shadow: inset 0 4px 7px rgb(0 0 0 / 65%), inset 0 1px 2px rgb(0 0 0 / 55%), inset 0 -2px 2px rgb(255 255 255 / 10%), 0 1px 0 rgb(255 255 255 / 10%); } }
.pickem .pick:focus-visible, .pickem button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.pickem .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 4px; }
.pickem .cta { border: 0; padding: 12px 20px; border-radius: 999px; cursor: pointer; font: 800 1.05rem var(--display); text-transform: uppercase; color: #fff; background: var(--accent);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 25%), 0 2px 6px rgb(179 38 30 / 35%); }
.pickem .quiet { display: block; margin: 1.25rem auto 0; border: 0; background: none; color: var(--muted); font: 600 0.875rem var(--sans); text-decoration: underline; cursor: pointer; padding: 10px; }
.pickem #champion { margin: 0 0 12px; padding: 14px; border-radius: 16px; text-align: center; font: 800 1.4rem var(--display); text-transform: uppercase; background: var(--card); box-shadow: inset 0 1px 0 var(--rim), 0 4px 12px rgb(0 0 0 / 8%); }
@media (prefers-reduced-motion: no-preference) { .glass { transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1); } }
`;

function shell({ title, description, path, body, live = null, here = "", script = false, ld = null, pickem = false }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title>${esc(title)} | golboard</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="golboard">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="description" content="${esc(description)}">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(SITE + path)}">
<link rel="canonical" href="${esc(SITE + path)}">
<link rel="preload" href="/leagues/fonts/barlow-condensed-800-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/leagues/site.css">
${script ? '<script src="/leagues/live.js" defer></script>\n' : ""}${pickem ? '<script src="/leagues/pickem.js" defer></script>\n' : ""}<script src="/leagues/follow.js" defer></script>\n<script src="/theme-toggle.js" defer></script>\n${ld ? `${jsonLd(ld)}\n` : ""}</head>
<body${live ? ` data-sportscore="${esc(live)}"` : ""}>
<nav class="nav" aria-label="Site"><a href="/">Home</a><a href="/leagues/"${here === "all" ? ' aria-current="page"' : ""}>Leagues</a><a href="/news/"${here === "news" ? ' aria-current="page"' : ""}>News</a><a href="/following/"${here === "following" ? ' aria-current="page"' : ""}>Following</a></nav>
${body}
</body>
</html>
`;
}

// A game with no score yet carries its day and teams apart (the live script pairs on them); a scored one carries the same three in data-game (hide.js).
const marks = (m) => (m.score ? ` data-game="${esc(m.home)} ${esc(m.away)} ${m.date}"` : ` data-date="${m.date}" data-home="${esc(m.home)}" data-away="${esc(m.away)}"`);
const mid = (m) => (m.score ? `${m.score.ft[0]}–${m.score.ft[1]}` : (m.time ?? "vs"));  // a lone dash looked like a score

/** A game's score: the link to its game page when it has one (Salah, 2026-11-28: "You should be able to click a match score to get to
 *  the match info"), plain text otherwise. The poster scripts copy this element whole, so a link follows the game it belongs to. */
function scoreOf(m, names, detail) {
  const href = detail?.(m);
  return href ? `<a class="mid" href="${href}" aria-label="${esc(`${names[m.home]} ${mid(m)} ${names[m.away]}: lineups, stats and ratings`)}">${esc(mid(m))}</a>` : `<span class="mid">${esc(mid(m))}</span>`;
}

function game(m, names, today = null, detail = null) {
  const late = today && !m.score && m.date < today ? " · result not in" : "";
  // the link to a game's own page sits outside the parts live.js rewrites (home, mid, away, when)
  // it says what is behind it (Salah, 2026-11-28: "There's no way to click into the match info"; it said "Shots and touches")
  const more = detail?.(m) ? `<a class="more" href="${detail(m)}" aria-label="${esc(`${names[m.home]} ${mid(m)} ${names[m.away]}: lineups, stats and ratings`)}">Lineups, stats and ratings</a>` : "";
  return `<li${marks(m)}><span class="home">${esc(names[m.home])}</span>${scoreOf(m, names, detail)}<span class="away">${esc(names[m.away])}</span><span class="when">${esc(m.round ?? "")} · ${short(m.date)}${late}</span>${more}</li>`;
}

/** The games of a league season that have a page of their own (api/v1/<league>/<season>/games, from ESPN): a function from a match to
 *  its page's address, or null. */
function details(api, league, season) {
  const dir = join(api, league, season, "games");
  const have = new Set(existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : []);
  return (m) => (m.score && have.has(`${m.date}-${m.home}-${m.away}`) ? `/leagues/${league}/${m.date}-${m.home}-${m.away}/` : null);
}

/** One page per game with detail (`league` is a league or a tournament: its id and name): the score on the poster, then gamepage.mjs's timeline, shot map and touch maps. */
function gamePages(league, season, api) {
  const dir = join(api, league.id, season, "games");
  if (!existsSync(dir)) return new Map();
  const { teams } = JSON.parse(readFileSync(join(api, league.id, season, "teams.json"), "utf8"));
  const { matches } = JSON.parse(readFileSync(join(api, league.id, season, "matches.json"), "utf8"));
  const byId = new Map(matches.map((m) => [m.id, m]));
  const seasonFile = join(api, league.id, season, "player-season.json");
  const seasonPlayers = existsSync(seasonFile) ? JSON.parse(readFileSync(seasonFile, "utf8")).players : null;
  const out = new Map();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const g = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const m = byId.get(g.match);
    if (!m?.score) continue;
    const names = { home: teams[g.home.team], away: teams[g.away.team] };
    const past = league.teams === "nations" ? worldCupMeetings(m.home, m.away) : [];
    const name = file.slice(0, -5);
    const title = `${names.home} ${m.score.ft[0]}–${m.score.ft[1]} ${names.away}`;
    const body = `<header class="poster">
<p class="note"><a href="/leagues/${league.id}/">${esc(league.name)}</a> · ${day(m.date)}${m.round ? ` · ${esc(m.round)}` : ""}</p>
<h1 style="--n: ${Math.max(...title.split(/\s+/).map((w) => w.length))}">${esc(names.home)} <span class="score">${m.score.ft[0]}–${m.score.ft[1]}</span> ${esc(names.away)}</h1>
<p class="note">${[g.home.formation, g.away.formation].every(Boolean) ? `${esc(g.home.formation)} v ${esc(g.away.formation)}` : ""}</p>
</header>
<main class="board" style="grid-template-columns: minmax(0, 1fr)">
${gameBody(g, names, { playerHref: (id) => (seasonPlayers?.[id] ? `/leagues/${league.id}/players/${id}/` : null) })}
${previousMeetings(meetings(seasonsOf(api, league.id), m.home, m.away, m.date), teams, league)}
${worldCups(past, names)}
<footer>Lineups, timeline, shots and touches from <a href="${esc(g.source.url)}">ESPN</a>. The score is ours: ${used(m)}.${past.length ? ' World Cup results from <a href="https://github.com/openfootball/worldcup.json">openfootball</a> (public domain).' : ""}</footer>
</main>`;
    out.set(`${league.id}/${name}/index.html`, shell({ title, path: `/leagues/${league.id}/${name}/`, body, here: "league",
      description: `${title}, ${league.name}, ${day(m.date)}: the goals, every shot on a map, and where each player had the ball.` }));
  }
  return out;
}
const used = (m) => SOURCES[m.source] ?? SOURCES.openfootball;

/** Every season's matches on file for a league (a tournament has none here: its games are not league games). */
function seasonsOf(api, id) {
  const dir = join(api, id);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((s) => existsSync(join(dir, s, "matches.json"))).map((s) => JSON.parse(readFileSync(join(dir, s, "matches.json"), "utf8")).matches);
}

/** Under a club's next game: how the two clubs' last league meeting on file ended, or nothing. */
function lastTime(g, teams) {
  return g ? `<p class="note">Last time: ${esc(teams[g.home] ?? g.home)} ${g.score.ft[0]}–${g.score.ft[1]} ${esc(teams[g.away] ?? g.away)}, ${esc(short(g.date))} ${g.date.slice(0, 4)}.</p>` : "";
}

/** A game page's box of the two clubs' earlier league meetings (at most six), or nothing for a cup or a first meeting on file. */
function previousMeetings(list, teams, league) {
  if (!list.length) return "";
  const shown = list.slice(0, 6);
  return `<section class="glass" id="meetings">
<h2>Previous meetings</h2>
<p class="note">${esc(league.name)} games between the two${list.length > shown.length ? `, the last ${shown.length} of ${list.length}` : ""}, newest first.</p>
<ul class="games">${shown.map((g) => `<li><span class="home">${esc(teams[g.home] ?? g.home)}</span><span class="mid">${g.score.ft[0]}–${g.score.ft[1]}</span><span class="away">${esc(teams[g.away] ?? g.away)}</span><span class="when">${esc(short(g.date))} ${g.date.slice(0, 4)}</span></li>`).join("\n")}</ul>
</section>`;
}

/** A nations' game page's box of the two sides' World Cup games, newest first, or nothing when they never met there. */
function worldCups(list, names) {
  if (!list.length) return "";
  return `<section class="glass" id="world-cup">
<h2>At the World Cup</h2>
<p class="note">${esc(names.home)} and ${esc(names.away)} have met there ${list.length === 1 ? "once" : list.length === 2 ? "twice" : `${list.length} times`}.</p>
<ul class="games">${list.map((g) => `<li><span class="home">${esc(g.home)}</span><span class="mid">${g.score[0]}–${g.score[1]}</span><span class="away">${esc(g.away)}</span><span class="when">${g.year} · ${esc(g.stage)}${g.end ? ` · ${esc(g.end)}` : ""}</span></li>`).join("\n")}</ul>
</section>`;
}

/** A table row's form: the last five league results, newest first, as small chips, each said in words. */
function formCell(form, teams) {
  const said = { w: "Won", d: "Drew", l: "Lost" };
  return form.map((g) => `<span class="f-${g.result}" title="${esc(`${said[g.result]} ${g.for}–${g.against} ${g.home ? "v" : "at"} ${teams[g.opponent] ?? g.opponent}, ${short(g.date)}`)}"><span aria-hidden="true">${g.result.toUpperCase()}</span><span class="sr-only">${said[g.result]} ${g.for}–${g.against} ${g.home ? "v" : "at"} ${esc(teams[g.opponent] ?? g.opponent)}</span></span>`).join("");
}

const gamesWord = (n) => `${n} ${n === 1 ? "game" : "games"}`;

/** The league page's leaders from the games with detail (player-season.json): expected goals and assists, top ten each, linking the players. */
function seasonLeaders(api, league, season, teams) {
  const f = join(api, league.id, season, "player-season.json");
  if (!existsSync(f)) return "";
  const { games, players } = JSON.parse(readFileSync(f, "utf8"));
  const box = (id, title, short, word, key, fmt) => {
    const rows = Object.entries(players).filter(([, p]) => p[key] > 0).sort((a, b) => b[1][key] - a[1][key] || a[1].name.localeCompare(b[1].name)).slice(0, 10);
    return `<section class="glass" id="${id}">
<h2>${title}</h2>
${rows.length ? `<table class="standings leaders">
<caption>From the ${gamesWord(games)} ESPN has detail for.</caption>
<thead><tr><th scope="col" class="left"><span aria-hidden="true">#</span><span class="sr-only">Rank</span></th><th scope="col" class="left">Player</th><th scope="col"><abbr title="${word}">${short}</abbr></th></tr></thead>
<tbody>
${rows.map(([pid, p], i) => `<tr class="leader"><td class="pos">${i + 1}</td><th scope="row" class="left"><a href="/leagues/${league.id}/players/${pid}/">${esc(p.name)}</a><span class="club">${esc(teams[p.team] ?? p.team)}</span></th><td class="pts">${fmt(p[key])}</td></tr>`).join("\n")}
</tbody>
</table>` : `<p class="note">No ${word.toLowerCase()} yet in the ${gamesWord(games)} ESPN has detail for.</p>`}
</section>`;
  };
  return box("xg", "Expected goals", "xG", "Expected goals", "xg", (v) => v.toFixed(1)) + "\n" + box("assists", "Assists", "A", "Assists", "assists", String);
}

/** One page per player in a league season with detail (player-season.json): the season's numbers, a heat map of every touch, and each game. */
function playerPages(league, season, api) {
  const f = join(api, league.id, season, "player-season.json");
  const out = new Map();
  if (!existsSync(f)) return out;
  const { games, players } = JSON.parse(readFileSync(f, "utf8"));
  const { teams } = JSON.parse(readFileSync(join(api, league.id, season, "teams.json"), "utf8"));
  const per90 = (v, m) => (m >= 90 ? ((v * 90) / m).toFixed(2) : "–");
  const POS = { G: "Goalkeeper", D: "Defender", M: "Midfielder", F: "Forward" };
  for (const [id, p] of Object.entries(players)) {
    const club = teams[p.team] ?? p.team;
    const row = (label, v) => `<tr><th scope="row">${label}</th><td>${v}</td></tr>`;
    const numbers = [row("Games", `${p.apps}${p.starts !== p.apps ? ` (${p.starts} started)` : ""}`), row("Minutes", p.minutes), row("Goals", `${p.goals}${p.penalties ? ` (${p.penalties} from the spot)` : ""}`),
      row("Assists", p.assists), row("Shots", `${p.shots}${p.shots ? `, ${p.onTarget} on target` : ""}`), row("Expected goals", `${p.xg.toFixed(2)}${p.noXg ? ` <span class="note">(${p.noXg} without an xG)</span>` : ""}`),
      row("Goals and assists per 90", per90(p.goals + p.assists, p.minutes)), row("Touches", p.touches),
      ...(p.rating !== null && p.rating !== undefined ? [row("Average rating", `${p.rating.toFixed(1)} <span class="note">(ours, from ${gamesWord(p.games.filter((g) => g.rating !== null).length)}; how we rate is on each game page)</span>`)] : [])].join("\n");
    const log = p.games.map((g) => `<tr><td class="left">${esc(short(g.date))}</td><th scope="row" class="left"><a href="/leagues/${league.id}/${esc(g.game)}/">${esc(g.title)}</a></th><td>${g.minutes}'</td><td>${g.goals}</td><td>${g.assists}</td><td>${g.shots}</td><td>${g.xg.toFixed(2)}</td><td>${g.rating === null || g.rating === undefined ? "–" : g.rating.toFixed(1)}</td></tr>`).join("\n");
    const body = `<header class="poster">
<h1 style="--n: ${Math.max(...p.name.split(/\s+/).map((w) => w.length))}">${esc(p.name)}</h1>
<p class="stand"><b><a href="/leagues/${league.id}/${esc(p.team)}/">${esc(club)}</a></b>${p.position ? ` · ${esc(POS[p.position] ?? p.position)}` : ""}${p.number !== null ? ` · #${p.number}` : ""}</p>
<p class="note">${esc(league.name)} ${esc(season)} · From the ${gamesWord(games)} ESPN has detail for</p>
</header>
<main class="board">
<section class="glass" id="season">
<h2>The season</h2>
<table class="standings sides"><tbody>
${numbers}
</tbody></table>
</section>
<section class="glass" id="heat">
<h2>Where they had the ball</h2>
<p class="note">Every on-ball touch of the season, counted in 30 zones, attacking right.</p>
${zoneMap(p.zones, p.name, `s${id}`)}
</section>
<section class="glass" id="games">
<h2>Game by game</h2>
<div class="scroll"><table class="standings">
<thead><tr><th scope="col" class="left">Date</th><th scope="col" class="left">Game</th><th scope="col"><abbr title="Minutes">Min</abbr></th><th scope="col"><abbr title="Goals">G</abbr></th><th scope="col"><abbr title="Assists">A</abbr></th><th scope="col"><abbr title="Shots">Sh</abbr></th><th scope="col"><abbr title="Expected goals">xG</abbr></th><th scope="col"><abbr title="Our rating">Rating</abbr></th></tr></thead>
<tbody>
${log}
</tbody></table></div>
</section>
<footer>From <a href="https://www.espn.com/soccer/">ESPN</a>'s game detail; the scores are ours.</footer>
</main>`;
    out.set(`${league.id}/players/${id}/index.html`, shell({ title: `${p.name}, ${club}: ${league.name} ${season}`, path: `/leagues/${league.id}/players/${id}/`, body, here: "league",
      description: `${p.name} (${club}) in ${league.name} ${season}: ${p.goals} goals, ${p.assists} assists, ${p.xg.toFixed(1)} xG in ${p.minutes} minutes, and a heat map of every touch.` }));
  }
  return out;
}

/** The poster's game: the week's first unscored game that has kicked off or is about to (live scores fill it), else the latest result. */
function featured(week, latest, names, today, detail = null) {
  const m = week.find((g) => g.date >= today) ?? latest[0] ?? week[0];
  if (!m) return "";
  // the arrows step through the page's games (live.js shows them; without it the poster just shows this game)
  const arrow = (dir, step, label) => `<button class="arrow ${dir}" type="button" data-step="${step}" aria-label="${label}" hidden>${step < 0 ? '<svg viewBox="0 0 48 24" aria-hidden="true"><path d="M47 12H6M12 5l-7 7 7 7" /></svg>' : '<svg viewBox="0 0 48 24" aria-hidden="true"><path d="M1 12h41M36 5l7 7-7 7" /></svg>'}</button>`;
  const longest = Math.max(...`${names[m.home]} ${names[m.away]}`.split(/\s+/).map((w) => w.length));
  return `<div class="feature"${marks(m)} style="--w: ${longest}">${arrow("prev", -1, "Previous game")}<span class="home">${esc(names[m.home])}</span>${scoreOf(m, names, detail)}<span class="away">${esc(names[m.away])}</span>${arrow("next", 1, "Next game")}<span class="when">${esc(m.round ?? "")} · ${short(m.date)}</span></div>`;
}

function leaguePage(league, competition, api, before, after, zonesFor) {
  const season = competition.current;
  const zoning = zonesFor(season, league.id);
  const names = zoneNames();
  const zoneAt = (pos) => zoning?.zones.find((z) => pos >= z.from && pos <= z.to) ?? null;
  const read = (f) => JSON.parse(readFileSync(join(api, league.id, season, f), "utf8"));
  const { table } = read("table.json");
  const { matches } = read("matches.json");
  const { teams } = read("teams.json");
  const all = JSON.parse(readFileSync(join(api, "meta.json"), "utf8"));
  const meta = all.leagues[league.id][season];
  const today = all.generatedAt.slice(0, 10);
  const leagueGames = matches.filter((m) => m.stage === "league");
  const latest = leagueGames.filter((m) => m.score).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  // This week: every unscored game up to three days ahead, first on the page. A game from before the build day with no score was played
  // (or put off) and its result is just not in yet, so it is never "next"; and a schedule can be a day out (openfootball had LaLiga's
  // 31 October games on 1 November), so the live script pairs games by their two teams within three days.
  const soon = addDays(today, 3);
  const byKickoff = (a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? ""));
  const unscored = leagueGames.filter((m) => !m.score && m.date <= soon).sort(byKickoff);
  // games from today on first; one from before today with no score (put off, or its result is late) goes last, marked
  const week = [...unscored.filter((m) => m.date >= today), ...unscored.filter((m) => m.date < today)];
  const next = leagueGames.filter((m) => !m.score && m.date > soon).sort(byKickoff).slice(0, 10);
  const used = [...new Set(matches.map((m) => (m.source === "correction" ? "openfootball" : m.source)))].filter((s) => SOURCES[s]);
  // live scores from SportScore only where it covers the league and the page has games still to play
  const live = league.sportscore && (week.length || next.length) ? league.sportscore : null;
  const late = meta.overdue ? ` ${meta.overdue === 1 ? "1 result" : `${meta.overdue} results`} from more than three days ago ${meta.overdue === 1 ? "is" : "are"} not in yet.` : "";
  const upTo = (meta.lastResult ? `Results up to ${day(meta.lastResult)}` : "No results yet") + (late ? `.${late.slice(0, -1)}` : "");
  const rows = table.map((r) => { const z = zoneAt(r.position); return `<tr class="row"${z ? ` data-zone="${z.kind}"` : ""}><td class="pos">${r.position}${z ? `<span class="sr-only">, ${esc(names[z.kind])}</span>` : ""}</td><th scope="row" class="left"><button class="star" type="button" data-club="${esc(r.team)}" data-name="${esc(teams[r.team])}" aria-pressed="false" aria-label="Follow ${esc(teams[r.team])}">☆</button><a href="/leagues/${league.id}/${esc(r.team)}/">${esc(teams[r.team])}</a></th><td>${r.played}</td>`
    + `<td class="wdl">${r.won}</td><td class="wdl">${r.drawn}</td><td class="wdl">${r.lost}</td><td>${r.gd > 0 ? "+" : ""}${r.gd}</td><td class="pts">${r.points}</td><td class="formcol">${formCell(formOf(leagueGames, r.team), teams)}</td></tr>`; }).join("\n");
  const range = (z) => (z.from === z.to ? nth(z.from) : `${nth(z.from)}–${nth(z.to)}`);
  const legend = zoning ? `<ul class="zones" aria-label="What the places lead to">${zoning.zones.map((z) => `<li data-zone="${z.kind}"><b>${esc(names[z.kind])}</b> ${range(z)}</li>`).join("")}</ul>
<p class="note">${esc(zoning.note)}</p>` : "";
  const detail = details(api, league.id, season);
  const list = (games) => `<ul class="games" aria-live="polite">${games.map((m) => game(m, teams, today, detail)).join("\n")}</ul>`;
  // Top scorers and clean sheets, copied from the season's Wikipedia page (build.mjs leadersFile); a club we have a page for is linked
  const leaders = existsSync(join(api, league.id, season, "leaders.json")) ? read("leaders.json") : null;
  const board = (id, title, word, short, list) => (list ? `<section class="glass" id="${id}">
<h2>${title}</h2>
<table class="standings leaders">
<caption>${list.asOf ? `Up to ${day(list.asOf)}, from` : "From"} <a href="${esc(leaders.source.url)}">Wikipedia</a>.</caption>
<thead><tr><th scope="col" class="left"><span aria-hidden="true">#</span><span class="sr-only">Rank</span></th><th scope="col" class="left">Player</th><th scope="col"><abbr title="${word}">${short}</abbr></th></tr></thead>
<tbody>
${list.rows.map((r) => `<tr class="leader"><td class="pos">${r.rank}</td><th scope="row" class="left">${esc(r.player)}<span class="club">${r.team ? `<a href="/leagues/${league.id}/${esc(r.team)}/">${esc(teams[r.team] ?? r.club)}</a>` : esc(r.club)}</span></th><td class="pts">${r.value}</td></tr>`).join("\n")}
</tbody>
</table>
</section>` : "");
  const go = (l, dir, word) => `<a class="arrow ${dir}" href="/leagues/${l.id}/" aria-label="${word} league: ${esc(l.name)}">${dir === "prev" ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 12H6M12 5l-7 7 7 7" /></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h16M12 5l7 7-7 7" /></svg>'}</a>`;
  const body = `<header class="poster">
<div class="titlebar">${go(before, "prev", "Previous")}<h1 style="--n: ${Math.max(...league.name.split(/\s+/).map((w) => w.length))}">${esc(league.name)}</h1>${go(after, "next", "Next")}</div>
${featured(week, latest, teams, today, detail)}
<p class="note">${esc(league.country)} · ${esc(season)} · ${upTo}</p>
</header>
<main class="board">
${week.length ? `<section class="glass" id="week">
<h2>This week</h2>
<p class="note">${live ? "Scores update every minute while games are on." : "Games played or due in the next few days."} Kick-offs are ${esc(league.clock)}.</p>
${list(week)}
</section>` : ""}
<section class="glass" id="table">
<h2>The table</h2>
<div class="scroll"><table class="standings">
<caption>Worked out from the results, with ${esc(league.name)}'s own tie-break rules.</caption>
<thead><tr><th scope="col" class="left"><span aria-hidden="true">#</span><span class="note" hidden>Position</span></th><th scope="col" class="left">Club</th><th scope="col"><abbr title="Played">P</abbr></th><th scope="col" class="wdl"><abbr title="Won">W</abbr></th><th scope="col" class="wdl"><abbr title="Drawn">D</abbr></th><th scope="col" class="wdl"><abbr title="Lost">L</abbr></th><th scope="col"><abbr title="Goal difference">GD</abbr></th><th scope="col"><abbr title="Points">Pts</abbr></th><th scope="col" class="formcol">Form</th></tr></thead>
<tbody>
${rows}
</tbody>
</table></div>
${legend}
</section>
<div class="side">
<section class="glass">
<h2>Latest results</h2>
${latest.length ? list(latest) : '<p class="note">None yet.</p>'}
</section>
<section class="glass">
<h2>Next fixtures</h2>
${next.length ? list(next) : '<p class="note">None left this season.</p>'}
</section>
${board("scorers", "Top scorers", "Goals", "G", leaders?.goals)}
${board("keepers", "Clean sheets", "Clean sheets", "CS", leaders?.cleanSheets)}
${seasonLeaders(api, league, season, teams)}
</div>
<footer>Results from ${used.map((s) => SOURCES[s]).join(" and ")}.${leaders ? ` Top scorers and clean sheets from ${used.includes("wikipedia") ? "Wikipedia too" : SOURCES.wikipedia}.` : ""} Kick-off times are ${esc(league.clock)}.${live ? ' Live scores <a href="https://sportscore.com/">powered by SportScore</a>.' : ""}</footer>
</main>`;
  const team = (id) => ({ "@type": "SportsTeam", name: teams[id] });
  const events = [...week, ...next].map((m) => ({ "@type": "SportsEvent", name: `${teams[m.home]} v ${teams[m.away]}`,
    startDate: kickoff(m.date, m.time, league.tz) ?? m.date, eventStatus: "https://schema.org/EventScheduled", sport: "Association football",
    homeTeam: team(m.home), awayTeam: team(m.away), competitor: [team(m.home), team(m.away)],
    superEvent: { "@type": "SportsEvent", name: `${league.name} ${season}` }, url: `${SITE}/leagues/${league.id}/` }));
  const ld = events.length ? { "@context": "https://schema.org", "@graph": events } : null;
  return shell({ title: `${league.name} table, results and fixtures`, path: `/leagues/${league.id}/`, body, live, here: "league", script: true, ld,
    description: `${league.name} ${season}: the table, the latest results and the next fixtures. ${upTo}.` });
}

/** One page per club: where it stands, its last five, the next game, then every result and fixture of its league season. */
function clubPages(league, competition, api, zonesFor) {
  const season = competition.current;
  const read = (f) => JSON.parse(readFileSync(join(api, league.id, season, f), "utf8"));
  const { table } = read("table.json");
  const { matches } = read("matches.json");
  const { teams } = read("teams.json");
  const today = JSON.parse(readFileSync(join(api, "meta.json"), "utf8")).generatedAt.slice(0, 10);
  const zoning = zonesFor(season, league.id);
  const names = zoneNames();
  const detail = details(api, league.id, season);
  const byKickoff = (a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? ""));
  const pages = new Map();
  for (const row of table) {
    const id = row.team, club = teams[id];
    const games = matches.filter((m) => m.stage === "league" && (m.home === id || m.away === id));
    const played = games.filter((m) => m.score).sort((a, b) => byKickoff(b, a));
    const unplayed = games.filter((m) => !m.score).sort(byKickoff);
    const next = unplayed.find((m) => m.date >= today) ?? null;
    const outcome = (m) => { const [h, a] = m.score.ft; const us = m.home === id ? h : a, them = m.home === id ? a : h;
      return us > them ? "w" : us < them ? "l" : "d"; };
    const said = { w: "Won", d: "Drew", l: "Lost" };
    const form = played.slice(0, 5).map((m) => { const o = outcome(m), [h, a] = m.score.ft, home = m.home === id;
      const other = teams[home ? m.away : m.home];
      return `<li class="f-${o}" title="${esc(`${said[o]} ${home ? h : a}–${home ? a : h} ${home ? "v" : "at"} ${other}, ${short(m.date)}`)}"><span aria-hidden="true">${o.toUpperCase()}</span><span class="sr-only">${said[o]} ${home ? h : a}–${home ? a : h} ${home ? "v" : "at"} ${esc(other)}</span></li>`; }).join("");
    const zone = zoning?.zones.find((z) => row.position >= z.from && row.position <= z.to);
    const list = (gs) => `<ul class="games">${gs.map((m) => game(m, teams, today, detail)).join("\n")}</ul>`;
    const gd = `${row.gd > 0 ? "+" : ""}${row.gd}`;
    const body = `<header class="poster">
<h1 style="--n: ${Math.max(...club.split(/\s+/).map((w) => w.length))}">${esc(club)}</h1>
<div data-spoils="${esc(id)}" data-what="place and record">
<p class="stand"><b>${nth(row.position)} in <a href="/leagues/${league.id}/">${esc(league.name)}</a></b> · ${row.points} points${zone ? ` · ${esc(names[zone.kind])} place` : ""}</p>
<p class="note">Won ${row.won}, drawn ${row.drawn}, lost ${row.lost} · goal difference ${gd} · ${esc(season)}</p>
</div>
<button class="follow" type="button" data-club="${esc(id)}" data-name="${esc(club)}" aria-pressed="false">Follow</button>
<button class="hide" type="button" data-hide="${esc(id)}" data-name="${esc(club)}" aria-pressed="false">Hide scores</button>
<a class="calendar" href="${esc(SITE.replace(/^https?:/, "webcal:"))}/api/v1/calendar/${esc(id)}.ics">Add games to my calendar</a>
</header>
<main class="board">
<div class="side">
${next ? `<section class="glass">
<h2>Next game</h2>
<p class="note">Kick-off ${esc(league.clock)}.</p>
${list([next])}
${lastTime(meetings(seasonsOf(api, league.id), next.home, next.away, next.date)[0], teams)}
</section>
` : ""}<section class="glass">
<h2>Form</h2>
${form ? `<ol class="form" aria-label="Last five league games, newest first" data-spoils="${esc(id)}" data-what="form">${form}</ol>` : '<p class="note">No games played yet.</p>'}
</section>
<section class="glass">
<h2>Results</h2>
${played.length ? list(played) : '<p class="note">None yet.</p>'}
</section>
</div>
<div class="side">
<section class="glass">
<h2>Fixtures</h2>
${unplayed.length ? list(unplayed) : '<p class="note">None left this season.</p>'}
</section>
</div>
<footer><a href="/leagues/${league.id}/#table">The full ${esc(league.name)} table</a>.</footer>
</main>`;
    const ld = { "@context": "https://schema.org", "@type": "SportsTeam", name: club, sport: "Association football",
      url: `${SITE}/leagues/${league.id}/${id}/`, memberOf: { "@type": "SportsOrganization", name: league.name } };
    pages.set(`${league.id}/${id}/index.html`, shell({ title: `${club}: ${league.name} results, fixtures and table place`, path: `/leagues/${league.id}/${id}/`,
      body, ld, description: `${club} in ${league.name} ${season}: ${nth(row.position)} on ${row.points} points, the last five results, the next game and every fixture.` }));
  }
  return pages;
}

/** The browser script for live scores (/leagues/live.js). It names clubs with the same slug and aliases as teams.mjs (the function's own
 *  source is copied in, so the two cannot drift), asks SportScore once a minute for today's games of the page's league, writes each score
 *  and state into every element marked with the same two teams (the poster and the row), and stops when they have all finished. */
export function liveScript() {
  return `(function () {
  var CLUB_WORDS = new Set(${JSON.stringify([...CLUB_WORDS])});
  var aliases = ${JSON.stringify(aliasMap())};
  // aliases that hold on one league's pages only (leagues.json liveAliases): Chile's "Everton CD" is Everton de Viña del Mar there, and
  // the Premier League's Everton everywhere else
  var LOCAL = ${JSON.stringify(Object.fromEntries(leagues().filter((l) => l.sportscore && l.liveAliases).map((l) => [l.sportscore, l.liveAliases])))};
  var HERE = document && document.body && document.body.dataset ? document.body.dataset.sportscore : null;
  var slug = ${slug.toString()};
  function teamId(name) {
    var s = slug(name), own = (HERE && LOCAL[HERE]) || {};
    return own[s] !== undefined ? own[s] : aliases[s] !== undefined ? aliases[s] : s;
  }
  window.golboardLive = { teamId: teamId };
  // the poster's arrows step through every game on the page, in page order, going round; once used, the poster stays where it was put
  var feature = document.querySelector ? document.querySelector(".feature") : null;
  function fit(el) {
    var words = (text(el, ".home") + " " + text(el, ".away")).split(/\\s+/);
    el.style.setProperty("--w", String(Math.max.apply(null, words.map(function (w) { return w.length; }))));
  }
  function games() { return Array.prototype.slice.call(document.querySelectorAll(".games > li")); }
  function text(el, k) { var x = el.querySelector(k); return x ? x.textContent : ""; }
  function step(by) {
    var all = games();
    if (!all.length) return;
    var at = all.findIndex(function (li) { return text(li, ".home") === text(feature, ".home") && text(li, ".away") === text(feature, ".away"); });
    var li = all[(at + by + all.length) % all.length];
    [".home", ".away", ".when"].forEach(function (k) { feature.querySelector(k).textContent = text(li, k); });
    feature.replaceChild(li.querySelector(".mid").cloneNode(true), feature.querySelector(".mid"));  // the score, and its link to the game's page
    ["date", "home", "away", "state", "game"].forEach(function (k) { if (li.dataset[k]) feature.dataset[k] = li.dataset[k]; else delete feature.dataset[k]; });
    [".state", ".events"].forEach(function (k) {
      var mine = feature.querySelector(k), theirs = li.querySelector(k);
      if (mine) mine.remove();
      if (theirs) feature.insertBefore(theirs.cloneNode(true), feature.querySelector(".when"));
    });
    fit(feature);
    feature.dataset.pinned = "1";
  }
  if (feature) {
    Array.prototype.forEach.call(feature.querySelectorAll(".arrow"), function (b) {
      b.hidden = games().length < 2;
      b.addEventListener("click", function () { step(Number(b.dataset.step)); });
    });
  }
  var league = document.body && document.body.dataset ? document.body.dataset.sportscore : null;
  if (!league) return;
  function today() { return new Date().toISOString().slice(0, 10); }
  // unscored games within three days of today: a schedule can be a day out, and two teams meet at one ground once a season
  function near(date) { return Math.abs(Date.parse(date + "T00:00:00Z") - Date.parse(today() + "T00:00:00Z")) <= 3 * 86400000; }
  function rows() { return Array.prototype.filter.call(document.querySelectorAll("[data-home]"), function (r) { return near(r.dataset.date) || r.classList.contains("feature"); }); }
  // the league's id, for the live match page's link back (/leagues/<id>/...)
  var LEAGUE = (location.pathname.split("/")[2] || "");
  function show(row, m) {
    if (m.status === "upcoming" || m.home_score == null || m.away_score == null) return;
    row.querySelector(".mid").textContent = m.home_score + "\\u2013" + m.away_score;
    // the score opens the live match page (/live/), unless it already links to the game's own page (Salah, 2026-11-28)
    var mid = row.querySelector(".mid"), key = slugOf(m.url);
    if (key && !(mid.tagName === "A" && mid.getAttribute("href").indexOf("/live/") !== 0)) {
      if (mid.tagName !== "A") { var a = document.createElement("a"); a.className = "mid"; a.textContent = mid.textContent; mid.parentNode.replaceChild(a, mid); mid = a; }
      mid.setAttribute("href", "/live/?m=" + encodeURIComponent(key) + "&l=" + LEAGUE);
      mid.setAttribute("aria-label", (m.home || "") + " " + mid.textContent + " " + (m.away || "") + ": live match");
    }
    var state = row.querySelector(".state");
    if (!state) { state = document.createElement("span"); state.className = "state"; row.insertBefore(state, row.querySelector(".when")); }
    state.textContent = m.status === "finished" ? "Full time" : "Live \\u00b7 " + (m.status_text || "");
    row.dataset.state = m.status;
  }
  // the match detail: the minute, and the goals and cards (substitutions would crowd the row), on the side of the team they belong to
  var told = {};
  function label(type) {
    var t = (type || "").toLowerCase();
    return /own/.test(t) ? "Own goal" : /pen/.test(t) ? "Penalty" : /red|second yellow/.test(t) ? "Red" : /yellow/.test(t) ? "Yellow" : /goal/.test(t) ? "Goal" : type;
  }
  function slugOf(url) { var p = (url || "").split("/").filter(Boolean); return p.length >= 4 ? p[2] + "-" + p[3] : null; }
  function detail(row, d) {
    if (d.live_minute && row.dataset.state === "live") row.querySelector(".state").textContent = "Live \u00b7 " + d.live_minute + "'";
    var list = row.querySelector(".events");
    if (!list) { list = document.createElement("ul"); list.className = "events"; row.insertBefore(list, row.querySelector(".when")); }
    list.textContent = "";
    var poster = row.classList.contains("feature");  // the poster keeps to goals and red cards
    (d.incidents || []).filter(function (e) { return e.is_goal || (e.is_card && (!poster || /red/i.test(e.type))); }).forEach(function (e) {
      var li = document.createElement("li");
      li.className = e.side === "away" ? "ev-away" : "ev-home";
      li.textContent = (e.time + "' " + label(e.type) + " " + (e.player || "")).trim();
      list.appendChild(li);
    });
  }
  function details(found) {
    return Promise.all(found.map(function (f) {
      var key = slugOf(f.m.url);
      if (!key || f.m.status === "upcoming" || (f.m.status === "finished" && told[key])) return null;
      told[key] = true;
      return window.fetch("https://sportscore.com/api/v1/match/?sport=football&slug=" + encodeURIComponent(key))
        .then(function (r) { return r.ok ? r.json() : {}; })
        .then(function (data) { if (data.match) f.rows.forEach(function (row) { detail(row, data.match); }); })
        .catch(function () {});
    }));
  }
  // the poster shows a game that is on: if its own game is not live and one in the lists is, it moves to that one
  function movePoster() {
    var poster = document.querySelector(".feature");
    var on = Array.prototype.find.call(document.querySelectorAll(".games [data-home]"), function (r) { return r.dataset.state === "live"; });
    if (!poster || !on || poster.dataset.state === "live" || poster.dataset.pinned) return;
    ["home", "away", "date", "state"].forEach(function (k) { poster.dataset[k] = on.dataset[k]; });
    delete poster.dataset.game;
    [".home", ".away", ".when"].forEach(function (k) { poster.querySelector(k).textContent = on.querySelector(k).textContent; });
    poster.replaceChild(on.querySelector(".mid").cloneNode(true), poster.querySelector(".mid"));
    var ps = poster.querySelector(".state");
    if (!ps) { ps = document.createElement("span"); ps.className = "state"; poster.insertBefore(ps, poster.querySelector(".when")); }
    ps.textContent = on.querySelector(".state").textContent;
    var old = poster.querySelector(".events");
    if (old) old.remove();
    fit(poster);
  }
  function poll() {
    var mine = rows();
    if (!mine.length) return;
    var url = "https://sportscore.com/api/v1/fixtures/?sport=football&date=" + today() + "&competition=" + encodeURIComponent(league);
    window.fetch(url).then(function (r) { return r.ok ? r.json() : { matches: [] }; }).then(function (data) {
      var games = (data.matches || []).map(function (m) { return { m: m, home: teamId(m.home), away: teamId(m.away) }; });
      function hits(g) { return mine.filter(function (row) { return row.dataset.home === g.home && row.dataset.away === g.away; }); }
      games.forEach(function (g) { hits(g).forEach(function (row) { show(row, g.m); }); });
      movePoster();
      // matched again after the poster moved, so it gets the events of the game it shows now
      return details(games.map(function (g) { return { m: g.m, rows: hits(g) }; }).filter(function (f) { return f.rows.length; }));
    }).then(function () {
    }).catch(function () {}).then(function () {
      // keep asking while a game dated today or earlier is unfinished, or one is live; games days away have no score yet
      var open = mine.filter(function (r) { return r.dataset.state !== "finished" && r.dataset.date <= today(); });
      if (open.length || mine.some(function (r) { return r.dataset.state === "live"; })) setTimeout(poll, 60000);
    });
  }
  poll();
})();
`;
}

/** The browser script for hiding scores (the second half of /leagues/follow.js). Salah, 2026-11-14: "spoiler-free mode (scores hidden until tapped, per team)".
 *  The clubs marked are kept on the device (localStorage "golboard.hideScores", a list of the API's club ids), as Following is. Wherever a
 *  marked club has a score, a live state or its goals on the page, they are covered and a Show button stands in; a tap shows that one
 *  game everywhere on the page and for the rest of the visit (sessionStorage "golboard.shown"). Nothing is removed from the page, so the
 *  live script keeps writing under the cover and a tap shows the score as it stands. Headlines that name a marked club are covered the
 *  same way, and so are a club page's place, record and form. The league table is left alone: it cannot be hidden for one club. */
/** Goal alerts (netlify/functions/push.mts, goal-watch.mts; Salah, 2026-11-28, "Do both"). On /following/ it shows the switch once
 *  /api/push gives its key; on every page that loads follow.js, a phone with alerts on sends its clubs again when they changed. */
export function alertsScript() {
  return `(function () {
  var FOLLOWING = "golboard.following", HIDE = "golboard.hideScores", SENT = "golboard.alertClubs";
  function list(key) { try { var v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : []; } catch (e) { return []; } }
  function clubs() { var hidden = list(HIDE); return list(FOLLOWING).filter(function (c) { return hidden.indexOf(c) < 0; }); }
  function remember(v) { try { localStorage.setItem(SENT, JSON.stringify(v)); } catch (e) {} }
  var can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  var box = document.getElementById("alerts"), button = document.getElementById("alerts-toggle"), state = document.getElementById("alerts-state");
  function say(t) { if (state) state.textContent = t; }
  function send(sub) {
    var c = clubs();
    return fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON(), clubs: c }) })
      .then(function (r) { if (!r.ok) throw new Error("refused"); remember(c); return c; });
  }
  function current() {
    if (!can) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration("/").then(function (reg) { return reg ? reg.pushManager.getSubscription() : null; }).catch(function () { return null; });
  }
  // every page: a phone with alerts on whose clubs changed since they were last sent sends them again
  current().then(function (sub) { if (sub && JSON.stringify(clubs()) !== JSON.stringify(list(SENT))) send(sub).catch(function () {}); });
  if (!box || !button) return;
  var standalone = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (!can) {
    if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !standalone) {
      box.hidden = false; button.hidden = true;
      say("On an iPhone, alerts come to the Home Screen app: tap Share, then Add to Home Screen, and open golboard from there.");
    }
    return;
  }
  function key64(b) { var p = "=".repeat((4 - (b.length % 4)) % 4), s = atob((b + p).replace(/-/g, "+").replace(/_/g, "/")), out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  function show(on) {
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.textContent = on ? "Turn off goal alerts" : "Turn on goal alerts";
  }
  fetch("/api/push").then(function (r) { return r.ok ? r.json() : null; }).then(function (cfg) {
    if (!cfg || !cfg.key) return;
    box.hidden = false;
    current().then(function (sub) { show(!!sub); if (sub) say(clubs().length ? "On for " + clubs().length + (clubs().length === 1 ? " club." : " clubs.") : "On, but you follow no club yet."); });
    button.addEventListener("click", function () {
      button.disabled = true;
      current().then(function (sub) {
        if (sub) {
          return sub.unsubscribe().then(function () {
            return fetch("/api/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
          }).then(function () { remember([]); show(false); say("Off. This phone's address is forgotten."); });
        }
        if (!clubs().length) { say("Follow a club first: tap its star on a table or a club page."); return; }
        return Notification.requestPermission().then(function (p) {
          if (p !== "granted") { say("Alerts need this browser's permission; it was not given."); return; }
          return navigator.serviceWorker.register("/alerts-sw.js", { scope: "/" })
            .then(function () { return navigator.serviceWorker.ready; })
            .then(function (reg) { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key64(cfg.key) }); })
            .then(send).then(function (c) { show(true); say("On for " + c.length + (c.length === 1 ? " club." : " clubs.")); });
        });
      }).catch(function () { say("That did not work; try again in a moment."); }).then(function () { button.disabled = false; });
    });
  }).catch(function () {});
})();
`;
}

export function hideScript() {
  return `(function () {
  if (window.__golboardHide) window.__golboardHide.stop();
  var KEY = "golboard.hideScores", SHOWN = "golboard.shown", FOLLOWING = "golboard.following";
  function store(name) { try { return window[name]; } catch (e) { return null; } }
  function list(name, key) {
    try { var v = JSON.parse(store(name).getItem(key) || "[]"); return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : []; } catch (e) { return []; }
  }
  function save(name, key, value) { try { store(name).setItem(key, JSON.stringify(value)); } catch (e) {} }
  var hidden = list("localStorage", KEY), shown = list("sessionStorage", SHOWN);
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function is(id) { return hidden.indexOf(id) >= 0; }
  function text(el, k) { var x = el.querySelector(k); return x ? x.textContent : ""; }
  var SCORE = /\\d\\s*[\\u2013-]\\s*\\d/;
  // A game by its own marks when it has no score in the built page (the live script may have written one since), else by data-game.
  function keyOf(el) {
    var d = el.dataset;
    return d.home && d.away && d.date ? d.home + " " + d.away + " " + d.date : el.getAttribute("data-game");
  }
  function givesAway(el) { return SCORE.test(text(el, ".mid")) || el.dataset.state === "live" || el.dataset.state === "finished" || !!el.querySelector(".state, .events"); }
  function button(key, label, words, before, block) {
    var b = document.createElement("button");
    b.type = "button"; b.className = block ? "reveal block" : "reveal"; b.textContent = words;
    b.setAttribute("data-key", key);
    if (label) b.setAttribute("aria-label", label);
    before.parentNode.insertBefore(b, before);
    return b;
  }
  function mine(el, sel) { return Array.prototype.filter.call(el.children, function (c) { return c.matches(sel); }); }
  // cover and uncover touch the page only when something changes, so watching the page for changes cannot loop
  function cover(el, key, label, words, inside) {
    if (!el.classList.contains("masked")) el.classList.add("masked");
    mine(el, ".mid, .state, .events, .story").forEach(function (c) { if (c.getAttribute("aria-hidden") !== "true") c.setAttribute("aria-hidden", "true"); });
    var host = inside ? el : el.parentNode;
    var have = Array.prototype.filter.call(host.children, function (c) { return c.className.indexOf("reveal") >= 0 && (inside || c.nextSibling === el); })[0];
    if (have) { if (have.getAttribute("data-key") !== key) { have.setAttribute("data-key", key); if (label) have.setAttribute("aria-label", label); } return; }
    if (inside) { var mid = mine(el, ".mid, .story")[0]; button(key, label, words, mid ? mid.nextSibling || mid : el.firstChild, false); if (mid && mid.nextSibling === null) el.appendChild(el.querySelector(".reveal")); }
    else button(key, label, words, el, true);
  }
  function uncover(el, inside) {
    if (el.classList.contains("masked")) el.classList.remove("masked");
    mine(el, ".mid, .state, .events, .story").forEach(function (c) { if (c.hasAttribute("aria-hidden")) c.removeAttribute("aria-hidden"); });
    var host = inside ? el : el.parentNode;
    Array.prototype.filter.call(host.children, function (c) { return c.className.indexOf("reveal") >= 0 && (inside || c.nextSibling === el); }).forEach(function (b) { b.remove(); });
  }
  function marks() {
    all("[data-hide]").forEach(function (el) {
      var on = is(el.getAttribute("data-hide"));
      if (el.type === "checkbox") { if (el.checked !== on) el.checked = on; return; }
      if (el.getAttribute("aria-pressed") !== String(on)) el.setAttribute("aria-pressed", String(on));
      var words = on ? "Scores hidden" : "Hide scores";
      if (el.textContent !== words) el.textContent = words;
    });
  }
  // the Following page: one switch for each club followed, by the name the page's own picker gives it
  function switches() {
    var box = document.getElementById("hide-clubs");
    if (!box) return;
    var following = list("localStorage", FOLLOWING);
    var want = following.join(" ");
    if (box.getAttribute("data-for") === want) return;
    box.setAttribute("data-for", want);
    box.textContent = "";
    following.forEach(function (id) {
      var named = document.querySelector('[data-club="' + id.replace(/[^a-z0-9-]/g, "") + '"][data-name]');
      var li = document.createElement("li"), label = document.createElement("label"), input = document.createElement("input");
      input.type = "checkbox"; input.setAttribute("data-hide", id);
      label.appendChild(input);
      label.appendChild(document.createTextNode(" " + (named ? named.getAttribute("data-name") : id)));
      li.appendChild(label); box.appendChild(li);
    });
  }
  function apply() {
    switches();
    marks();
    all("[data-game], [data-home]").forEach(function (el) {
      var key = keyOf(el);
      if (!key) return;
      var teams = key.split(" ");
      if ((is(teams[0]) || is(teams[1])) && shown.indexOf(key) < 0 && givesAway(el))
        cover(el, key, "Show the score of " + text(el, ".home") + " against " + text(el, ".away"), "Show", true);
      else uncover(el, true);
    });
    all("li[data-clubs]").forEach(function (li) {
      var link = li.querySelector("a"), key = "story " + (link ? link.getAttribute("href") : "");
      if ((li.getAttribute("data-clubs") || "").split(" ").some(function (id) { return id && is(id); }) && shown.indexOf(key) < 0)
        cover(li, key, "", "A headline about a club whose scores you hide. Show", true);
      else uncover(li, true);
    });
    all("[data-spoils]").forEach(function (el) {
      var id = el.getAttribute("data-spoils"), key = "club " + id + " " + (el.getAttribute("data-what") || "");
      if (is(id) && shown.indexOf(key) < 0) cover(el, key, "", "Show the " + (el.getAttribute("data-what") || "rest"), false);
      else uncover(el, false);
    });
  }
  function set(id, on) {
    var at = hidden.indexOf(id);
    if (on && at < 0) hidden.push(id);
    if (!on && at >= 0) hidden.splice(at, 1);
    save("localStorage", KEY, hidden);
    apply();
  }
  function onClick(e) {
    var t = e.target && e.target.closest ? e.target.closest(".reveal, button[data-hide]") : null;
    if (!t) return;
    if (t.className.indexOf("reveal") >= 0) {
      e.preventDefault();
      var key = t.getAttribute("data-key");
      if (shown.indexOf(key) < 0) { shown.push(key); save("sessionStorage", SHOWN, shown); }
      apply();
    } else set(t.getAttribute("data-hide"), !is(t.getAttribute("data-hide")));
  }
  function onChange(e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute("data-hide") && t.type === "checkbox") set(t.getAttribute("data-hide"), t.checked);
    else if (t && t.getAttribute && t.getAttribute("data-club")) setTimeout(apply, 0);  // a club was followed or unfollowed: the switches follow
  }
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  // the live script writes scores in, and the poster's arrows change its game: cover what arrives
  var watcher = typeof MutationObserver === "function" ? new MutationObserver(function () { if (typeof document !== "undefined") apply(); }) : null;
  if (watcher && document.body) watcher.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-state", "data-game", "data-home", "data-date"] });
  window.__golboardHide = { stop: function () { document.removeEventListener("click", onClick); document.removeEventListener("change", onChange); if (watcher) watcher.disconnect(); } };
  apply();
})();
`;
}

/** The browser script for following clubs (/leagues/follow.js). The clubs followed are kept on the device (localStorage "golboard.following", a
 *  list of the API's club ids). Stars and Follow buttons toggle a club; a News list shows all or only the stories that mention a followed
 *  club; the Following page lists the games of the followed clubs from /api/v1/today.json. Names from the data are written as text. */
export function followScript() {
  return `(function () {
  if (window.__golboardFollow) window.__golboardFollow.stop();
  // the poster font for this page's big red text (public/poster-font.js), loaded from here so each page keeps its script tags
  if (!document.querySelector('script[src="/poster-font.js"]')) { var pf = document.createElement("script"); pf.src = "/poster-font.js"; pf.defer = true; document.head.appendChild(pf); }
  var KEY = "golboard.following", SCOPE = "golboard.newsScope";
  function read(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
  function write(key, value) { try { window.localStorage.setItem(key, value); } catch (e) {} }
  function load() {
    try { var v = JSON.parse(read(KEY) || "[]"); return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : []; } catch (e) { return []; }
  }
  var following = load();
  var scope = read(SCOPE) === "following" ? "following" : "all";
  var todays = null;
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function is(id) { return following.indexOf(id) >= 0; }
  function set(id, on) {
    var at = following.indexOf(id);
    if (on && at < 0) following.push(id);
    if (!on && at >= 0) following.splice(at, 1);
    write(KEY, JSON.stringify(following));
    refresh();
  }
  function theirs(li) { return (li.getAttribute("data-clubs") || "").split(" ").some(function (id) { return id && is(id); }); }
  function marks() {
    all("[data-club]").forEach(function (el) {
      var on = is(el.getAttribute("data-club")), name = el.getAttribute("data-name") || "";
      if (el.type === "checkbox") { el.checked = on; return; }
      el.setAttribute("aria-pressed", String(on));
      if (el.className.indexOf("star") >= 0) { el.textContent = on ? "\\u2605" : "\\u2606"; el.setAttribute("aria-label", (on ? "Unfollow " : "Follow ") + name); }
      else el.textContent = on ? "Following" : "Follow";
    });
    var count = document.getElementById("following-count");
    if (count) count.textContent = following.length ? "Following " + following.length + (following.length === 1 ? " club." : " clubs.") : "You are not following any clubs yet.";
  }
  var generalFile = null, clubFiles = {}, ticket = 0;
  function getJson(url) { return window.fetch(url).then(function (r) { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); }); }
  function general() {
    if (!generalFile) generalFile = getJson("/api/v1/news.json").catch(function () { generalFile = null; return { articles: [] }; });
    return generalFile;
  }
  /** One club's own stories. A club with no file (404) has none, and that is remembered; a network error is tried again next time. */
  function clubNews(id) {
    if (!clubFiles[id]) clubFiles[id] = window.fetch("/api/v1/news/" + encodeURIComponent(id) + ".json")
      .then(function (r) { return r.ok ? r.json() : { articles: [] }; })
      .catch(function () { delete clubFiles[id]; return { articles: [] }; });
    return clubFiles[id];
  }
  function story(a) {
    var li = document.createElement("li"), link = document.createElement("a");
    li.setAttribute("data-clubs", (a.clubs || []).join(" "));
    link.className = "story"; link.href = a.url; link.rel = "noopener";
    function part(cls, text) { var s = document.createElement("span"); s.className = cls; s.textContent = text; link.appendChild(s); }
    part("t", a.title);
    if (a.summary) part("s", a.summary);
    var at = new Date(a.published);
    part("m", a.source + (isNaN(at) ? "" : " \\u00b7 " + at.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })));
    li.appendChild(link);
    return li;
  }
  /** The followed clubs' stories: each club's own file plus the general headlines that name one, newest first, a story once. */
  function mineNews() {
    var list = document.getElementById("mine-news"), none = document.getElementById("news-none");
    if (!list) return;
    var toggle = document.querySelector('ul.news[data-news="toggle"]');
    if (toggle) { toggle.hidden = scope === "following"; list.hidden = scope !== "following"; }
    function say(text) { if (!none) return; none.textContent = text || ""; none.hidden = !text; }
    if (toggle && scope !== "following") { say(""); return; }
    var mine = ++ticket;
    if (!following.length) {
      list.textContent = "";
      return say("You are not following any clubs yet. Pick some on the Following page, or tap a star on a league table.");
    }
    Promise.all([general()].concat(following.map(clubNews))).then(function (files) {
      if (mine !== ticket) return;
      var found = (files[0].articles || []).filter(function (a) { return (a.clubs || []).some(is); });
      files.slice(1).forEach(function (f) { found = found.concat(f.articles || []); });
      found = found.map(function (a, i) { return { a: a, i: i, t: Date.parse(a.published) || 0 }; })
        .sort(function (x, y) { return y.t - x.t || x.i - y.i; }).map(function (x) { return x.a; });
      var seen = {};
      found = found.filter(function (a) {
        if (typeof a.url !== "string" || !/^https?:\\/\\//.test(a.url)) return false;
        var key = a.url.split("#")[0].split("?")[0];
        return seen[key] ? false : (seen[key] = true);
      });
      list.textContent = "";
      found.forEach(function (a) { list.appendChild(story(a)); });
      say(found.length ? "" : "No headlines mention your clubs right now. Stories are found by club name, so one that only names a player will not show here.");
    });
  }
  function news() {
    all("[data-scope]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-scope") === scope)); });
    mineNews();
  }
  function row(m) {
    var li = document.createElement("li"), when = new Date(m.kickoff);
    if (m.home && m.away) li.setAttribute("data-game", m.home + " " + m.away + " " + (m.date || String(m.kickoff || "").slice(0, 10)));
    function cell(cls, text) { var s = document.createElement("span"); s.className = cls; s.textContent = text; li.appendChild(s); }
    cell("home", m.homeName);
    cell("mid", m.score && m.score.ft ? m.score.ft[0] + "\\u2013" + m.score.ft[1] : isNaN(when) ? "vs" : when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    cell("away", m.awayName);
    cell("when", isNaN(when) ? "" : when.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }));
    return li;
  }
  function games() {
    var list = document.getElementById("following-games"), none = document.getElementById("games-none");
    if (!list || !none) return;
    function say(text) { list.textContent = ""; none.textContent = text; none.hidden = false; }
    if (!following.length) return say("Pick some clubs above and their games show here.");
    if (!todays) todays = window.fetch("/api/v1/today.json").then(function (r) { if (!r.ok) throw new Error("today.json " + r.status); return r.json(); });
    var asked = todays;
    asked.then(function (data) {
      var mine = (data.matches || []).filter(function (m) { return is(m.home) || is(m.away); })
        .sort(function (a, b) { return Date.parse(a.kickoff) - Date.parse(b.kickoff); });
      if (!mine.length) return say("No games for your clubs in the days these scores cover.");
      list.textContent = "";
      mine.forEach(function (m) { list.appendChild(row(m)); });
      none.hidden = true;
    }).catch(function () { todays = null; say("The games could not be read just now."); });
  }
  function refresh() { marks(); news(); games(); }
  function onClick(e) {
    var target = e.target && e.target.closest ? e.target : null;
    if (!target) return;
    var club = target.closest("button[data-club]");
    if (club) set(club.getAttribute("data-club"), !is(club.getAttribute("data-club")));
    var pick = target.closest("button[data-scope]");
    if (pick) { scope = pick.getAttribute("data-scope") === "following" ? "following" : "all"; write(SCOPE, scope); news(); }
  }
  function onChange(e) {
    var box = e.target;
    if (box && box.matches && box.matches('input[data-club]')) set(box.getAttribute("data-club"), box.checked);
  }
  // the players chosen in the setup (golboard.players): club, goals when Wikipedia's top scorers list them, the latest game with detail
  function players() {
    var box = document.getElementById("my-players"), none = document.getElementById("players-none");
    if (!box) return;
    var saved = [];
    try { saved = JSON.parse(read("golboard.players") || "[]"); } catch (e) { saved = []; }
    if (!Array.isArray(saved)) saved = [];
    saved = saved.filter(function (p) { return p && typeof p.id === "string" && typeof p.name === "string"; });
    if (none) none.hidden = saved.length > 0;
    if (!saved.length) return;
    function get(path) { return fetch("/api/v1/" + path).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
    function plain(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); }
    function nth(n) { return n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"); }
    get("competitions.json").then(function (c) {
      var comps = {};
      ((c && c.competitions) || []).forEach(function (x) { comps[x.id] = x; });
      var leagues = saved.map(function (p) { return p.league; }).filter(function (l, i, a) { return a.indexOf(l) === i; });
      return Promise.all(leagues.map(function (l) {
        var cur = comps[l];
        if (!cur) return [l, null, null, null];
        return Promise.all([get(l + "/" + cur.current + "/leaders.json"), get(l + "/" + cur.current + "/player-latest.json")])
          .then(function (r) { return [l, cur.name, r[0], r[1]]; });
      }));
    }).then(function (rows) {
      var by = {};
      rows.forEach(function (r) { by[r[0]] = { name: r[1], leaders: r[2], latest: r[3] }; });
      box.textContent = "";
      saved.forEach(function (p) {
        var d = by[p.league] || {};
        var li = document.createElement("li");
        var head = document.createElement("b");
        head.textContent = p.name + (p.club ? " · " + p.club : "");
        li.appendChild(head);
        var scorer = d.leaders && d.leaders.goals ? d.leaders.goals.rows.filter(function (r) { return r.team === p.team && plain(r.player) === plain(p.name); })[0] : null;
        if (scorer) {
          var g = document.createElement("span");
          g.className = "note";
          g.textContent = " " + scorer.value + (scorer.value === 1 ? " goal" : " goals") + ", " + nth(scorer.rank) + " in " + (d.name || "the league");
          li.appendChild(g);
        }
        var last = d.latest && d.latest.players ? d.latest.players[p.id] : null;
        var line = document.createElement("span");
        line.className = "player-last";
        if (last) {
          var a = document.createElement("a");
          a.href = "/leagues/" + p.league + "/" + last.game + "/";
          a.textContent = last.title;
          line.appendChild(document.createTextNode("Last game: "));
          line.appendChild(a);
          line.appendChild(document.createTextNode(", " + last.touches + " touches, " + last.shots + (last.shots === 1 ? " shot" : " shots") + ", " + last.goals + (last.goals === 1 ? " goal" : " goals")));
        } else {
          line.textContent = "No game with detail yet.";
        }
        li.appendChild(line);
        box.appendChild(li);
      });
    });
  }
  players();
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  window.__golboardFollow = { stop: function () { document.removeEventListener("click", onClick); document.removeEventListener("change", onChange); } };
  refresh();
})();
`;
}

const when = (iso) => `${new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
const PUBLISHERS = '<a href="https://www.bbc.co.uk/sport/football">BBC Sport</a>, <a href="https://www.theguardian.com/football">The Guardian</a> and <a href="https://www.espn.com/soccer/">ESPN</a>';

/** The headlines as <li>s, each marked with the clubs it mentions. A story is read on its publisher's own site. */
function newsList(articles, mode) {
  if (!articles.length) return '<p class="note">No headlines yet. They are gathered when the site is built.</p>';
  return `<ul class="news" data-news="${mode}">
${articles.map((a) => `<li data-clubs="${esc(a.clubs.join(" "))}">
<a class="story" href="${esc(a.url)}" rel="noopener"><span class="t">${esc(a.title)}</span>${a.summary ? `<span class="s">${esc(a.summary)}</span>` : ""}<span class="m">${esc(a.source)} · ${when(a.published)}</span></a>
</li>`).join("\n")}
</ul>`;
}

function readNews(api) {
  try { return JSON.parse(readFileSync(join(api, "news.json"), "utf8")); } catch { return { generatedAt: JSON.parse(readFileSync(join(api, "meta.json"), "utf8")).generatedAt, articles: [] }; }
}

/** /news/: every headline, with an All / Following switch (follow.js). */
function newsPage(news) {
  const body = `<header class="poster"><h1 style="--n: 4">News</h1><p class="note">Football headlines from ${PUBLISHERS}. Gathered ${esc(day(news.generatedAt.slice(0, 10)))}, ${esc(when(news.generatedAt).slice(-9))}.</p></header>
<main class="board" style="grid-template-columns: minmax(0, 1fr)">
<section class="glass">
<div class="scope" role="group" aria-label="Show"><button type="button" data-scope="all" aria-pressed="true">All</button><button type="button" data-scope="following" aria-pressed="false">Following</button></div>
<p class="note" id="news-none" hidden></p>
${newsList(news.articles, "toggle")}
<ul class="news" id="mine-news" hidden></ul>
</section>
<footer>Headlines and short summaries come from ${PUBLISHERS}; each story is read on its own site. Clubs are found by name in the headline, so a story that only names a player is not marked.</footer>
</main>`;
  return shell({ title: "News", path: "/news/", here: "news", body, description: "Football headlines from BBC Sport, The Guardian and ESPN, with the clubs you follow first." });
}

/** /following/: pick clubs, then see their games and their headlines. Everything but the headlines is filled in by follow.js. */
function followingPage(served, api, competitions) {
  const groups = served.map((league) => {
    const { teams } = JSON.parse(readFileSync(join(api, league.id, competitions.get(league.id).current, "teams.json"), "utf8"));
    const clubs = Object.entries(teams).sort((a, b) => a[1].localeCompare(b[1]));
    return `<details>
<summary>${esc(league.name)}<span class="chev" aria-hidden="true">›</span></summary>
<ul class="clubs">${clubs.map(([id, name]) => `<li><label><input type="checkbox" data-club="${esc(id)}" data-name="${esc(name)}"> ${esc(name)}</label></li>`).join("\n")}</ul>
</details>`;
  });
  const body = `<header class="poster"><h1 style="--n: 9">Following</h1><p class="note">Your clubs: their games and their headlines. Kept on this device only.</p></header>
<main class="board" style="grid-template-columns: minmax(0, 1fr)">
<section class="glass" id="choose">
<h2>Your clubs</h2>
<p class="note" id="following-count">You are not following any clubs yet.</p>
${groups.join("\n")}
<p class="note"><a href="/?setup=1">Set up golboard again</a>: your leagues, clubs, national teams and players.</p>
<noscript><p class="note">Following needs JavaScript.</p></noscript>
</section>
<section class="glass" id="alerts" hidden>
<h2>Goal alerts</h2>
<p class="note">A notice on this phone for each goal by a club you follow, as it goes in. golboard keeps only this phone's push address and the clubs you follow (not the ones whose scores you hide), and forgets both when you turn alerts off.</p>
<button type="button" class="dent" id="alerts-toggle" aria-pressed="false">Turn on goal alerts</button>
<p class="note" id="alerts-state" aria-live="polite"></p>
</section>
<section class="glass" id="hide">
<h2>Hide scores</h2>
<p class="note" id="hide-none">Watching a game later? Tick a club and its scores stay covered until you tap Show. Follow a club first and it shows here.</p>
<ul class="clubs" id="hide-clubs"></ul>
</section>
<section class="glass" id="players">
<h2>Your players</h2>
<p class="note" id="players-none">Pick players in the <a href="/?setup=1">setup</a> and their goals and last game show here.</p>
<ul class="news" id="my-players" aria-live="polite"></ul>
</section>
<section class="glass" id="games">
<h2>Games</h2>
<p class="note" id="games-none">Pick some clubs above and their games show here.</p>
<ul class="games" id="following-games" aria-live="polite"></ul>
</section>
<section class="glass" id="headlines">
<h2>Headlines</h2>
<p class="note" id="news-none" hidden></p>
<ul class="news" id="mine-news"></ul>
<p class="note">Headlines from ${PUBLISHERS}. Each club's own feeds, The Guardian's and its fan sites', add their latest stories, credited to each.</p>
</section>
</main>`;
  return shell({ title: "Following", path: "/following/", here: "following", body, description: "The clubs you follow: their games and their headlines." });
}

/** A cup or international tournament: its table or every group's, then this week's games, the latest results and the next fixtures. */
function tournamentPage(t, api) {
  const config = tournaments().find((x) => x.id === t.id) ?? {};
  const read = (f) => JSON.parse(readFileSync(join(api, t.id, t.season, f), "utf8"));
  const { groups, zones, hosts } = read("groups.json");
  const { matches } = read("matches.json");
  const { teams } = read("teams.json");
  const all = JSON.parse(readFileSync(join(api, "meta.json"), "utf8"));
  const meta = all.tournaments[t.id][t.season];
  const today = all.generatedAt.slice(0, 10);
  const soon = addDays(today, 3);
  const byKickoff = (a, b) => ((a.kickoff ? new Date(a.kickoff).toISOString() : a.date) + a.id).localeCompare((b.kickoff ? new Date(b.kickoff).toISOString() : b.date) + b.id);
  const latest = matches.filter((m) => m.score).sort((a, b) => byKickoff(b, a)).slice(0, 12);
  const unscored = matches.filter((m) => !m.score && m.date <= soon).sort(byKickoff);
  const week = [...unscored.filter((m) => m.date >= today), ...unscored.filter((m) => m.date < today)];
  const next = matches.filter((m) => !m.score && m.date > soon).sort(byKickoff).slice(0, 12);
  const upTo = meta.lastResult ? `Results up to ${day(meta.lastResult)}` : "No results yet";
  const label = (kind) => (kind === "host" ? "in the finals as hosts" : zones.find((z) => z.kind === kind)?.label ?? kind);
  const single = groups.length === 1;
  const table = ({ group, name, table: rows }) => `<div class="group">
<h3 id="group-${esc(group.toLowerCase())}">${esc(name)}</h3>
<div class="scroll"><table class="standings">
<thead><tr><th scope="col" class="left"><span aria-hidden="true">#</span><span class="note" hidden>Position</span></th><th scope="col" class="left">${t.teams === "clubs" ? "Club" : "Nation"}</th><th scope="col"><abbr title="Played">P</abbr></th><th scope="col" class="wdl"><abbr title="Won">W</abbr></th><th scope="col" class="wdl"><abbr title="Drawn">D</abbr></th><th scope="col" class="wdl"><abbr title="Lost">L</abbr></th><th scope="col"><abbr title="Goal difference">GD</abbr></th><th scope="col"><abbr title="Points">Pts</abbr></th></tr></thead>
<tbody>
${rows.map((r) => `<tr class="row"${r.status ? ` data-zone="${esc(r.status)}"` : ""}><td class="pos">${r.position}${r.status ? `<span class="sr-only">, ${esc(label(r.status))}</span>` : ""}</td><th scope="row" class="left">${esc(teams[r.team])}</th><td>${r.played}</td><td class="wdl">${r.won}</td><td class="wdl">${r.drawn}</td><td class="wdl">${r.lost}</td><td>${r.gd > 0 ? "+" : ""}${r.gd}</td><td class="pts">${r.points}</td></tr>`).join("\n")}
</tbody>
</table></div>
</div>`;
  const hostNames = hosts.map((h) => teams[h]).filter(Boolean).sort();
  const hostLine = hostNames.length ? `${hostNames.length > 1 ? `${hostNames.slice(0, -1).join(", ")} and ${hostNames.at(-1)} are` : `${hostNames[0]} is`} in the finals already as hosts; a host's group sends the host and the best of the rest.` : "";
  const legend = [...new Map(zones.map((z) => [`${z.kind}|${z.label}`, z])).values()];
  const clock = config.clock ? `Kick-offs are ${config.clock}.` : "Kick-offs are local time at each ground.";
  // live scores from SportScore, as on the league pages, while the page has games still to play
  const live = config.sportscore && (week.length || next.length) ? config.sportscore : null;
  const detail = details(api, t.id, t.season);
  const list = (games) => `<ul class="games">${games.map((m) => game(m, teams, today, detail)).join("\n")}</ul>`;
  const longest = Math.max(...t.name.split(/\s+/).map((w) => w.length));
  const body = `<header class="poster">
<div class="titlebar solo"><span aria-hidden="true"></span><h1 style="--n: ${longest}">${esc(t.name)}</h1><span aria-hidden="true"></span></div>
${featured(week, latest, teams, today, detail)}
<p class="note">${esc(t.region)} · ${esc(t.season)} · ${upTo}${t.finals ? ` · ${esc(t.finals)}` : ""}</p>
</header>
<main class="board">
${week.length ? `<section class="glass" id="week">
<h2>This week</h2>
<p class="note">${live ? "Scores update every minute while games are on." : "Games played or due in the next few days."} ${clock}</p>
${list(week)}
</section>` : ""}
<section class="glass${single ? "" : " wide"}" id="table">
<h2>${single ? "The table" : "The groups"}</h2>
<p class="note">Worked out from the results.${config.note ? ` ${esc(config.note)}` : ""}</p>
<div class="groups">
${groups.map(table).join("\n")}
</div>
<ul class="zones" aria-label="What the places lead to">${legend.map((z) => `<li data-zone="${esc(z.kind)}"><b>${esc(z.label)}</b></li>`).join("")}${hostNames.length ? '<li data-zone="host"><b>Hosts</b></li>' : ""}</ul>
${hostLine ? `<p class="note">${esc(hostLine)}</p>` : ""}
</section>
<div class="side">
<section class="glass">
<h2>Latest results</h2>
${latest.length ? list(latest) : '<p class="note">None yet.</p>'}
</section>
<section class="glass">
<h2>Next fixtures</h2>
${next.length ? list(next) : '<p class="note">None left.</p>'}
</section>
</div>
<footer>Results from ${SOURCES.wikipedia}. ${clock}${live ? ' Live scores <a href="https://sportscore.com/">powered by SportScore</a>.' : ""}</footer>
</main>`;
  return shell({ title: `${t.name} ${single ? "table" : "groups"}, results and fixtures`, path: `/leagues/${t.id}/`, body, live, here: "league", script: true,
    description: `${t.full} ${t.season}: ${single ? "the table" : `all ${groups.length} group tables`}, the latest results and the next fixtures. ${upTo}.` });
}

/** A bracket pick'em page (/leagues/bracket/<id>/): the bracket as a JSON data block, drawn and kept by /leagues/pickem.js. */
function bracketPage(bracket, format, names, codes = null) {
  const data = { id: bracket.id, codes, groups: bracket.groups, rounds: bracket.rounds ?? [], format, names, hosts: bracket.hosts ?? [], now: bracket.now ?? null, kickoffs: bracket.kickoffs ?? {}, done: bracket.done ?? {}, advance: bracket.advance ?? {}, labels: bracket.labels ?? {} };
  const qualify = bracket.kind === "qualify";
  const goal = bracket.goal ?? "the finals";
  const hostNames = (bracket.hosts ?? []).map((h) => names[h]);
  const how = qualify
    ? bracket.how ? `${bracket.how} Tap the teams in the order they will finish. No money, no odds, just bragging rights. A group locks when its next game kicks off after you pick. Your picks stay on this device.` : `Pick who makes ${goal}: rank each group, tapping the teams in the order they will finish. The top two go${hostNames.length ? `; ${hostNames.length > 1 ? `${hostNames.slice(0, -1).join(", ")} and ${hostNames.at(-1)} are hosts, so a host's group sends the host and the best of the rest` : `${hostNames[0]} is host, so its group sends the host and the best of the rest`}` : ""}. No money, no odds, just bragging rights. A group locks when its next game kicks off after you pick. Your picks stay on this device.`
    : "Rank every group, pick the best third places, then a winner in every game to the final. No money, no odds, just bragging rights. Your picks stay on this device.";
  const longest = Math.max(...bracket.name.split(/\s+/).map((w) => w.length));
  const body = `<header class="poster">
<div class="titlebar solo"><span aria-hidden="true"></span><h1 style="--n: ${longest}">${esc(bracket.name)}</h1><span aria-hidden="true"></span></div>
<p class="note">${qualify ? "Who qualifies" : "Your bracket"} · ${esc(bracket.full)}</p>
</header>
<main class="board pickem" style="grid-template-columns: minmax(0, 32rem); justify-content: center">
<section class="glass">
<h2>${qualify ? esc(bracket.heading ?? `Who makes ${goal}`) : "Your bracket"}</h2>
<p class="note">${esc(how)}</p>
${bracket.practice ? `<p class="note"><b>${esc(bracket.practice)}</b></p>` : ""}
<div id="bracket"><noscript><p class="note">The bracket needs JavaScript to pick.</p></noscript></div>
<script type="application/json" id="bracket-data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
</section>
</main>`;
  return shell({ title: `${bracket.name} bracket`, path: `/leagues/bracket/${bracket.id}/`, body, pickem: true,
    description: qualify ? `${bracket.heading ?? `Pick who makes ${goal}`} in the ${bracket.full}: rank each group. No money, no odds.` : `Pick the ${bracket.full}: rank every group, then a winner in every game to the final. No money, no odds.` });
}

/** The brackets, each with its format, hidden nations taken out of its groups and every team's name. */
function brackets(data, api) {
  const hidden = hiddenCountries();
  const all = nationNames();
  return data.brackets.flatMap((b) => {
    if (b.kind === "qualify") return qualifying(b, data.formats[b.format], api);
    const groups = Object.fromEntries(Object.entries(b.groups).map(([g, teams]) => [g, teams.filter((t) => !hidden.has(t))]));
    const names = Object.fromEntries(Object.values(groups).flat().map((t) => [t, all[t] ?? t]));
    return [{ bracket: { ...b, groups }, format: data.formats[b.format], names }];
  });
}

/** A qualifying bracket from its tournament's groups in the API (already without hidden teams): the groups, the hosts and who is in the
 *  top two today, whether every game has been played, and each group's kick-offs. Left out when the API has no groups for it. */
function qualifying(b, format, api) {
  const season = tournaments().find((t) => t.id === b.tournament)?.season;
  const dir = join(api, b.tournament, season ?? "");
  if (!season || !existsSync(join(dir, "groups.json")) || !existsSync(join(dir, "teams.json"))) return [];
  const all = JSON.parse(readFileSync(join(dir, "groups.json"), "utf8"));
  const hosts = all.hosts ?? [];
  const { teams } = JSON.parse(readFileSync(join(dir, "teams.json"), "utf8"));
  // A bracket can take one division (the Nations League's League A) and name the table zone that goes through ("qf"; AFCON's is "qualify").
  const groups = (all.groups ?? []).filter((g) => !b.division || g.division === b.division);
  const through = new Set([...(b.through ?? ["qualify"]), "host"]);
  const byGroup = Object.fromEntries(groups.map((g) => [g.group, g.table.map((r) => r.team)]));
  // How many go up from each group (b.advanceBy, by division: the Nations League's League D sends one), and the group's own name.
  const advance = Object.fromEntries(groups.map((g) => [g.group, (b.advanceBy ?? {})[g.division] ?? format.advance]));
  const labels = Object.fromEntries(groups.filter((g) => g.name).map((g) => [g.group, g.name]));
  // Today's places: the rows in a zone that goes up, or, where a division has no such zone in the data (League D), the top by position.
  const zoned = new Set((all.zones ?? []).filter((z) => through.has(z.kind)).map((z) => z.division ?? null));
  const now = Object.fromEntries(groups.map((g) => [g.group, zoned.has(g.division ?? null) || !b.advanceBy
    ? g.table.filter((r) => through.has(r.status)).map((r) => r.team)
    : g.table.slice(0, advance[g.group]).map((r) => r.team)]));
  const over = (g) => g.table.every((r) => r.played >= (g.table.length - 1) * 2);
  const done = Object.fromEntries(groups.map((g) => [g.group, over(g)]));
  const final = groups.every(over);
  const names = Object.fromEntries(Object.values(byGroup).flat().map((t) => [t, teams[t] ?? t]));
  const fifa = Object.fromEntries(Object.entries(nationNames()).map(([code, name]) => [name, code]));
  const codes = Object.fromEntries(Object.keys(names).map((t) => [t, fifa[names[t]] ?? names[t].slice(0, 3).toUpperCase()]));
  // Every group game's kick-off, so a group's picks can lock when its next game starts (a game with no time counts from midnight UTC).
  const matches = existsSync(join(dir, "matches.json")) ? JSON.parse(readFileSync(join(dir, "matches.json"), "utf8")).matches : [];
  const kickoffs = Object.fromEntries(groups.map((g) => [g.group, matches.filter((m) => m.stage === "group" && m.group === g.group)
    .map((m) => new Date(m.kickoff ?? `${m.date}T00:00:00Z`).toISOString()).sort()]));
  return [{ codes, bracket: { ...b, groups: byGroup, hosts: hosts.filter((h) => names[h]), now: { groups: now, final }, kickoffs, done, advance, labels }, format, names }];
}

/** Write <out>/leagues/ from the API at <api>: index.html, site.css, live.js, fonts and <league>/index.html. All or nothing. */
export function pages({ api = "public/api/v1", out = "public", zones = loadZones, pickem = pickemData() } = {}) {
  const { competitions } = JSON.parse(readFileSync(join(api, "competitions.json"), "utf8"));
  const byId = new Map(competitions.map((c) => [c.id, c]));
  const files = new Map([["site.css", CSS + GAME_CSS], ["live.js", liveScript()], ["follow.js", followScript() + hideScript() + alertsScript()], ["pickem.js", pickemScript()]]);  // hiding scores rides in follow.js: both are about your clubs, and a page keeps to two scripts
  for (const font of FONTS) files.set(`fonts/${font}`, readFileSync(join(HERE, "assets", "fonts", font)));
  const served = leagues().filter((l) => byId.has(l.id));
  served.forEach((league, i) => files.set(`${league.id}/index.html`, leaguePage(league, byId.get(league.id), api,
    served[(i - 1 + served.length) % served.length], served[(i + 1) % served.length], zones)));
  for (const league of served) for (const [path, html] of clubPages(league, byId.get(league.id), api, zones)) files.set(path, html);
  for (const league of served) for (const [path, html] of gamePages(league, byId.get(league.id).current, api)) files.set(path, html);
  for (const league of served) for (const [path, html] of playerPages(league, byId.get(league.id).current, api)) files.set(path, html);
  const cups = existsSync(join(api, "tournaments.json")) ? JSON.parse(readFileSync(join(api, "tournaments.json"), "utf8")).tournaments : [];
  for (const t of cups) files.set(`${t.id}/index.html`, tournamentPage(t, api));
  for (const t of cups) for (const [path, html] of gamePages(t, t.season, api)) files.set(path, html);
  const picks = brackets(pickem, api);
  for (const { bracket, format, names, codes } of picks) files.set(`bracket/${bracket.id}/index.html`, bracketPage(bracket, format, names, codes));
  files.set("index.html", shell({ title: "Leagues", path: "/leagues/", here: "all", description: `Tables, results and fixtures for eight European leagues${cups.length ? `, ${cups.map((t) => t.name).join(", ")}` : ""}.`,
    body: `<header class="poster"><h1>golboard</h1><p class="note">Tables, results and fixtures, worked out from open data.</p></header>
<main class="board" style="grid-template-columns: minmax(0, 1fr)">
<ul class="list">${served.map((l) => `<li><a class="glass" href="/leagues/${l.id}/"><b>${esc(l.name)}</b><span>${esc(l.country)}</span></a></li>`).join("\n")}</ul>
${[["clubs", "European cups"], ["nations", "International"]].map(([kind, heading]) => {
    const these = cups.filter((t) => t.teams === kind);
    return these.length ? `<h2>${heading}</h2>
<ul class="list">${these.map((t) => `<li><a class="glass" href="/leagues/${t.id}/"><b>${esc(t.name)}</b><span>${esc(t.region)}</span></a></li>`).join("\n")}</ul>` : "";
  }).join("\n")}
${picks.length ? `<h2>Brackets</h2>
<ul class="list">${picks.map(({ bracket: b }) => `<li><a class="glass" href="/leagues/bracket/${b.id}/"><b>${esc(b.name)}</b><span>${b.kind === "qualify" ? "Pick who qualifies" : b.practice ? "Practice bracket" : "Pick every game"}</span></a></li>`).join("\n")}</ul>` : ""}
</main>` }));
  const fresh = join(out, "leagues.next"), live = join(out, "leagues"), old = join(out, "leagues.old");
  rmSync(fresh, { recursive: true, force: true });
  for (const [path, body] of files) {
    mkdirSync(dirname(join(fresh, path)), { recursive: true });
    writeFileSync(join(fresh, path), body);
  }
  rmSync(old, { recursive: true, force: true });
  try { renameSync(live, old); } catch { /* first build */ }
  renameSync(fresh, live);
  rmSync(old, { recursive: true, force: true });
  // News and Following sit at the site's root, beside /leagues/, and are written after it so a failed league build leaves them as they were
  const news = readNews(api);
  const extra = new Map([["news/index.html", newsPage(news)], ["following/index.html", followingPage(served, api, byId)]]);
  for (const [path, html] of extra) {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), html);
  }
  // the sitemap: the app's own pages, then every league and club page, all as of the API's build day
  const lastmod = JSON.parse(readFileSync(join(api, "meta.json"), "utf8")).generatedAt.slice(0, 10);
  const urls = ["/", "/standings", "/results", "/news/", "/following/", ...[...files.keys()].filter((p) => p.endsWith("index.html")).map((p) => `/leagues/${p.replace(/index\.html$/, "")}`)];
  writeFileSync(join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
    + urls.map((u) => `<url><loc>${esc(SITE + u)}</loc><lastmod>${lastmod}</lastmod></url>`).join("\n") + "\n</urlset>\n");
  writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
  return { pages: [...files.keys()].filter((p) => p.endsWith(".html")).length + extra.size };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const done = pages({ api: arg("api", join(root, "public/api/v1")), out: arg("out", join(root, "public")) });
  console.log(`pages: ${done.pages} pages`);
}
