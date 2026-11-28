<script setup lang="ts">
// The live match page (Salah, 2026-11-28: "It shows goal scored but I can't click the score to get the match info"). /live/?m=<slug>&l=<league>
// opens a game that is on, or ended today, before its game page exists (about six hours after full time, from ESPN's detail): the score
// and minute, both lineups on a pitch, the goals and cards and a few stats, from SportScore's match detail, read again every minute while
// the game is live. A club whose scores are hidden keeps everything that gives the score away covered until Show.
import { computed, onMounted, onUnmounted, ref } from "vue";
import { lineupPitch } from "../../scripts/api/lineup.mjs";
import { teamId } from "../data/clubid";
import { covered, gameKey, loadHidden, loadShown, saveShown } from "../data/hide";
import { competitions, gamePages } from "../data/leagues";
import { liveLineupGame, liveMatch, type LiveDetail } from "../data/live";

const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
const slug = params.get("m") ?? "", league = params.get("l") ?? "";
const match = ref<LiveDetail | null>(null);
const failed = ref(false);
const fullPage = ref<string | null>(null);
const shown = ref<string[]>([]), hidden = ref<string[]>([]);
let timer: ReturnType<typeof setInterval> | null = null;

const ids = computed(() => (match.value ? { home: teamId(match.value.home), away: teamId(match.value.away) } : null));
const hiddenNow = computed(() => !!match.value && !!ids.value && covered(hidden.value, shown.value, ids.value.home, ids.value.away, !!match.value.score || match.value.status === "live"));
const score = computed(() => (match.value?.score ? `${match.value.score[0]}–${match.value.score[1]}` : "v"));
const state = computed(() => {
  const m = match.value;
  if (!m) return "";
  if (m.status === "finished") return "Full time";
  if (m.status === "upcoming") return `Kick-off ${new Date(m.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  return `Live · ${m.minute ? `${m.minute}'` : m.statusText}`;
});
const pitch = computed(() => {
  const g = match.value && liveLineupGame(match.value);
  return g ? lineupPitch(g, { home: match.value!.home, away: match.value!.away }) : "";
});
const LABEL = { goal: "Goal", penalty: "Penalty", "own-goal": "Own goal", yellow: "Yellow card", red: "Red card", sub: "Substitution" } as const;
// the timeline's lines, every match fact (Salah, 2026-11-28): goals with the score they made, cards, substitutions, and half time and
// full time once the game is past them
const lines = computed(() => {
  const m = match.value;
  if (!m) return [];
  const past = m.status === "finished" || /2nd|second|extra|pen/i.test(m.statusText) || (Number.parseInt(m.minute ?? "", 10) || 0) > 45;
  const out: { key: string; side: string; text: string }[] = [];
  let ht = false;
  m.events.forEach((e, i) => {
    if (!ht && past && e.minute > 45 && m.ht) { out.push({ key: "ht", side: "break", text: `HT Half time ${m.ht[0]}–${m.ht[1]}` }); ht = true; }
    const who = e.kind === "sub" ? `${e.player} on${e.other ? `, ${e.other} off` : ""}` : e.player;
    out.push({ key: String(i), side: e.side, text: `${e.minute}' ${LABEL[e.kind]} ${who}${e.score ? ` · ${e.score[0]}–${e.score[1]}` : ""}`.trim() });
  });
  if (!ht && past && m.ht) out.push({ key: "ht", side: "break", text: `HT Half time ${m.ht[0]}–${m.ht[1]}` });
  if (m.status === "finished" && m.score) out.push({ key: "ft", side: "break", text: `FT Full time ${m.score[0]}–${m.score[1]}` });
  return out;
});

async function read() {
  const m = await liveMatch(slug);
  if (!m) { if (!match.value) failed.value = true; return; }
  match.value = m;
  if (m.status !== "live" && timer) { clearInterval(timer); timer = null; }
}
function reveal() {
  if (!ids.value) return;
  shown.value = [...shown.value, gameKey(ids.value.home, ids.value.away)];
  saveShown(shown.value);
}
onMounted(async () => {
  hidden.value = loadHidden(); shown.value = loadShown();
  if (!slug) { failed.value = true; return; }
  await read();
  if (match.value?.status === "live" || match.value?.status === "upcoming") timer = setInterval(read, 60_000);
  // once ESPN's detail is in, the game's own page has more: say so
  try {
    const c = (await competitions()).find((x) => x.id === league);
    const name = c && ids.value ? (await gamePages(c))[`${ids.value.home}-${ids.value.away}`] : null;
    if (name) fullPage.value = `/leagues/${league}/${name}/`;
  } catch { /* no link to the full page */ }
});
onUnmounted(() => { if (timer) clearInterval(timer); });
</script>

<template>
  <section class="live board">
    <p v-if="failed" class="note">golboard can't read this game right now. <a :href="league ? `/leagues/${league}/` : '/'">Back to the league</a></p>
    <template v-else-if="match">
      <header class="glass live__head">
        <p class="note">{{ [match.competition, match.round].filter(Boolean).join(" · ") }}</p>
        <div class="live__result">
          <span class="live__team">{{ match.home }}</span>
          <button v-if="hiddenNow" type="button" class="dent live__show" data-test="live-show" @click="reveal">Show score</button>
          <span v-else class="live__score" data-test="live-score">{{ score }}</span>
          <span class="live__team">{{ match.away }}</span>
        </div>
        <p v-if="!hiddenNow" class="live__state" :class="{ onair: match.status === 'live' }" data-test="live-state">{{ state }}<template v-if="match.ht && match.status !== 'upcoming'"> · half time {{ match.ht[0] }}–{{ match.ht[1] }}</template></p>
        <p class="note">{{ [match.venue, match.referee ? `Referee ${match.referee}` : null].filter(Boolean).join(" · ") }}</p>
        <p v-if="fullPage" class="note"><a :href="fullPage">The full match page: ratings, xG and every shot</a></p>
      </header>
      <section v-if="pitch" class="glass">
        <h2>Lineups</h2>
        <div v-html="pitch"></div>
        <p class="note">{{ match.home }} {{ match.lineups?.home.formation }}, attacking right · {{ match.away }} {{ match.lineups?.away.formation }}. Places are our reading of the lineup.</p>
      </section>
      <template v-if="!hiddenNow">
        <section v-if="lines.length" class="glass">
          <h2>Timeline</h2>
          <ul class="live__events" data-test="live-events">
            <li v-for="l in lines" :key="l.key" :class="`ev-${l.side}`">{{ l.text }}</li>
          </ul>
        </section>
        <section v-if="match.stats.length" class="glass" data-test="live-stats">
          <h2>Stats</h2>
          <div v-for="s in match.stats" :key="s.label" class="live__stat">
            <div class="live__row"><b>{{ s.home }}</b><span>{{ s.label }}</span><b>{{ s.away }}</b></div>
            <div class="live__bars" aria-hidden="true"><span class="b-home" :style="{ width: `${s.share}%` }"></span><span class="b-away" :style="{ width: `${100 - s.share}%` }"></span></div>
          </div>
        </section>
      </template>
      <p class="note">Live from <a href="https://sportscore.com">SportScore</a>, read again every minute while the game is on.</p>
    </template>
    <p v-else class="note">Loading the game…</p>
  </section>
</template>

<style>
.live { display: grid; gap: var(--space-3, 12px); grid-template-columns: minmax(0, 1fr); }
.live__result { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px; }
.live__team { font: 800 1.4rem/1.05 var(--font-display); text-transform: uppercase; } .live__team:first-child { text-align: right; }
.live__score { font: 800 3.2rem/1 var(--font-display); color: var(--accent); white-space: nowrap; }
.live__state { text-align: center; font-weight: 700; } .live__state.onair { color: var(--accent); }
.live__events { list-style: none; margin: 0; padding: 0; } .live__events li { padding: 6px 0; border-bottom: 1px solid var(--border); }
.live__events .ev-away { text-align: right; } .live__events .ev-break { text-align: center; font-weight: 700; color: var(--fg-muted); }
.live__row { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; text-align: center; margin-top: 8px; }
.live__bars { display: flex; gap: 3px; } .live__bars span { display: block; height: 6px; border-radius: 3px; } .live__bars .b-home { background: var(--accent); } .live__bars .b-away { background: var(--fg-muted); }
.live .pitch { display: block; width: 100%; height: auto; margin: 0.5rem 0; }
.live .pitch .pl rect, .live .pitch .pl line, .live .pitch .pl circle { fill: none; stroke: var(--fg-muted); stroke-width: 0.3; } .live .pitch .pl .spot { fill: var(--fg-muted); }
.live .lineup .man circle { stroke-width: 0.35; } .live .lineup .man.home circle { fill: var(--accent); stroke: #fff; } .live .lineup .man.away circle { fill: var(--fg); stroke: var(--bg); }
.live .lineup .man text { text-anchor: middle; font-family: var(--font-sans); } .live .lineup .num { font-size: 2.6px; font-weight: 800; dominant-baseline: middle; }
.live .lineup .man.home .num { fill: #fff; } .live .lineup .man.away .num { fill: var(--bg); } .live .lineup .nm { font-size: 2.25px; font-weight: 600; fill: var(--fg); }
</style>
