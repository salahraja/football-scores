<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { getDataNote, getResultRounds, getStandings } from "../data";
import { competitions, gamePages, league as loadLeague, zoneOf, type Competition, type League } from "../data/leagues";
import { covered, today, type TodayGame } from "../data/live";
import { teamId } from "../data/clubid";
import { clubNews, loadFollowing, loadLeagues, loadScope, mergeStories, news, saveFollowing, saveScope, setupDone, type Article, type Scope } from "../data/follow";
import Onboarding from "../components/Onboarding.vue";
import { clubColour } from "../data/clubColours";
import { covered as hides, gameKey, HIDE, loadHidden, loadShown, saveShown, storyCovered, storyKey } from "../data/hide";
import { drawPoster, sharePoster } from "../data/sharePoster";
import { breakCups, cupGames, groupOf, loadDay, localDay, type Cup, type DayMatch, type Group } from "../data/internationals";

// The homepage (Salah, 2026-10-30, the Stadio "Poster" with glass boxes): the league's name and the newest round's result set as a
// poster (Juventus's when they played), then the table, the round's results, and places for top scorers and headlines that stay empty
// until their data exists. Since 2026-11-07 any of the eight leagues (Salah: the home page should carry what the league pages have).
// Serie A, shown first, keeps its fresher feed; the others come from the site's own API, and show only once they have arrived.
// Since 2026-11-12 (Salah: "why is the main page not being updated"): the Headlines box shows the site's news file, and a star in a table follows a club.
// The marked row and the poster's first game are a followed club's; Juventus is only what is marked while nothing is followed.
const FAVOURITE = "Juventus";
const HOME = "it-1";

const table = getStandings();
const newest = computed(() => getResultRounds()[0]);
const note = getDataNote();

const list = ref<Competition[]>([]);
// each league's game pages, so a result links to its lineups, stats and ratings (data/leagues.ts, gamePages)
const pages = ref<Record<string, Record<string, string>>>({});
const pageOf = (league: string, home: string, away: string) => { const name = pages.value[league]?.[`${home}-${away}`]; return name ? `/leagues/${league}/${name}/` : null; };
const pageLabel = (home: string, away: string, score: string) => `${home} ${score} ${away}: lineups, stats and ratings`;
// a game of today with no page yet opens the live match page (LiveMatchView; Salah, 2026-11-28: "It shows goal scored but I can't click the score")
const liveHref = (slug: string | null | undefined, league: string) => (slug ? `/live/?m=${encodeURIComponent(slug)}&l=${league}` : null);
// Built as HTML with Serie A chosen; the league in the address, if any, is opened once the page runs (so the built HTML and the
// first render in the browser agree).
const chosen = ref(HOME);
// The league on the poster and in the table: it follows `chosen` once that league has arrived, so a swipe never shows Serie A while
// the next league is on its way (Salah, 2026-11-21: "Every time you swipe to a different league, it goes back to ... Serie A").
const onPoster = ref(HOME);
const loaded = ref<Record<string, League>>({});
const failed = ref(false);
const pick = ref<HTMLElement | null>(null);
const other = computed(() => (onPoster.value === HOME ? null : loaded.value[onPoster.value] ?? null));
// In an international break (internationals.ts) the nations' tournaments lead the list; a cup has no league table, only its groups.
const cups = ref<Cup[]>([]);
const dayMatches = ref<DayMatch[]>([]);
const cup = computed(() => cups.value.find((c) => c.id === onPoster.value) ?? null);
const cupDay = computed(() => (cup.value ? cupGames(dayMatches.value, cup.value.id, localDay()) : []));
const group = ref<Group | null>(null);
const zones = computed(() => loaded.value[onPoster.value]?.zones ?? []);
const zoneNote = computed(() => loaded.value[onPoster.value]?.note ?? "");
const clubIds = computed(() => Object.fromEntries((loaded.value[HOME]?.table ?? []).map((r) => [r.name, r.id])));
// Serie A's own feed names clubs its own way ("Inter", "Como 1907"), so a row's id comes from the API's table when it has the name, else from the name.
const idFor = (name: string) => clubIds.value[name] ?? teamId(name);

const following = ref<string[]>([]);
const scope = ref<Scope>("all");
const articles = ref<Article[] | null>(null);
const newsFailed = ref(false);
const isMine = (id: string) => (following.value.length ? following.value.includes(id) : id === teamId(FAVOURITE));
const on = (id: string) => following.value.includes(id);
function toggleFollow(id: string) {
  following.value = on(id) ? following.value.filter((x) => x !== id) : [...following.value, id];
  saveFollowing(following.value);
}
function setScope(next: Scope) {
  scope.value = next;
  saveScope(next);
}
// Each followed club's own file (the general feeds may never mention a club, e.g. Juventus), read once and kept.
const clubFiles = ref<Record<string, Article[]>>({});
const asked = new Set<string>();
async function loadClubs() {
  for (const id of following.value) {
    if (asked.has(id)) continue;
    asked.add(id);
    clubFiles.value = { ...clubFiles.value, [id]: await clubNews(id) };
  }
}
watch(following, loadClubs, { deep: true });
// Six stories: the newest, or the newest about a club you follow (the general headlines that name it plus its own file).
const stories = computed(() => {
  const all = articles.value ?? [];
  if (scope.value !== "following") return all.slice(0, 6);
  const mine = all.filter((a) => a.clubs.some((c) => following.value.includes(c)));
  return mergeStories([mine, ...following.value.map((id) => clubFiles.value[id] ?? [])]).slice(0, 6);
});
const when = (iso: string) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function zoneClass(position: number) {
  const zone = zoneOf(zones.value, position);
  return zone ? `zone--${zone.kind}` : "";
}
// A name's longest word sets its size in the poster, so "Manchester" fits beside the score and never breaks mid-word.
function longestWord(name: string) {
  return Math.max(...name.split(/\s+/).map((w) => w.length));
}
function places(z: { from: number; to: number }) {
  return z.from === z.to ? `${z.from}` : `${z.from}–${z.to}`;
}
// One read per league at a time: a swipe onto a league that is already being read ahead waits for that read.
const reading = new Map<string, Promise<void>>();
function read(id: string): Promise<void> {
  const c = list.value.find((x) => x.id === id);
  if (!c || loaded.value[id] || cups.value.some((x) => x.id === id)) return Promise.resolve();
  let r = reading.get(id);
  if (!r) {
    r = loadLeague(c)
      .then((l) => void (loaded.value = { ...loaded.value, [id]: l }))
      .finally(() => reading.delete(id));
    reading.set(id, r);
  }
  return r;
}
async function open(id: string) {
  failed.value = false;
  try {
    await read(id);
  } catch {
    if (chosen.value === id) failed.value = true;
  }
}
// The leagues either side, read ahead so the next swipe is there at once; a failed read here says nothing until it is chosen.
function readAhead() {
  const at = list.value.findIndex((c) => c.id === chosen.value);
  if (at < 0 || list.value.length < 2) return;
  for (const by of [1, -1]) read(list.value[(at + by + list.value.length) % list.value.length].id).catch(() => {});
}
// Puts the chosen league on the poster once it has arrived; one that could not be read leaves the last league up, with the note.
let nextSlide: { name: string; league: boolean } | null = null;
async function show(id: string) {
  await open(id);
  const ready = id === HOME || !!loaded.value[id] || cups.value.some((x) => x.id === id);
  if (chosen.value !== id || !ready || onPoster.value === id) return;
  if (nextSlide) slide.value = nextSlide;
  nextSlide = null;
  onPoster.value = id;
}
function choose(id: string) {
  chosen.value = id;
  const url = new URL(window.location.href);
  if (id === HOME) url.searchParams.delete("league");
  else url.searchParams.set("league", id);
  window.history.replaceState(window.history.state, "", url);
}
// The poster's arrows, as on the league pages: one pair walks the leagues, one the round's games, and both go round at the ends.
const title = computed(() => other.value?.name ?? cup.value?.name ?? "Serie A");
// On a phone each part gets its own line: taller and bolder, never squeezed. A long one-word name is split where the word itself
// joins two parts (Salah, 2026-11-08: one line stretched to fill the poster looked "way too elongated" beside the others).
const BREAKS: Record<string, string[]> = { Bundesliga: ["Bundes", "liga"], Eredivisie: ["Ere", "divisie"], Championship: ["Champion", "ship"], LaLiga: ["La", "Liga"] };
const lines = computed(() => (title.value.includes(" ") ? title.value.split(" ") : BREAKS[title.value] ?? [title.value]));
const longName = computed(() => lines.value.length > 1);
// Every league's name at one size on a phone (Salah, 2026-11-22: "La Liga takes up a lot of space, let's try to make the league names
// fit similarly despite word count"): sized as if its longest word had 8 letters ("Primeira", "Champion", the longest of any league
// shown), so "LA / LIGA" and "SERIE / A" no longer draw nearly twice the size of "PREMIER / LEAGUE". A longer word still fits.
const NAME_CHARS = 8;
const nameChars = computed(() => Math.max(NAME_CHARS, ...lines.value.map((x) => x.length)));
// Salah, 2026-11-07: "live scores should always show first". Today's games lead whenever there are any, with those on now at the front; the last round fills in.
const todays = ref<Record<string, TodayGame[]>>({});
const nowGames = computed(() => todays.value[onPoster.value] ?? []);
watch([() => list.value, () => onPoster.value], async ([all, id]) => {
  const c = all.find((x) => x.id === id);
  if (c && !(id in pages.value)) pages.value = { ...pages.value, [id]: await gamePages(c) };
}, { immediate: true });
const games = computed(() => {
  const ids = (home: string, away: string) => ({ homeId: teamId(home), awayId: teamId(away) });
  if (nowGames.value.length) return nowGames.value.map((g) => ({ home: g.home, away: g.away, ...ids(g.home, g.away), score: g.score, status: g.status, text: g.text, slug: g.slug }));
  if (cup.value) return cupDay.value.map((g) => ({ home: g.home, away: g.away, ...ids(g.home, g.away), score: g.score, status: g.status, text: g.text }));
  if (other.value) return other.value.matches.map((m) => ({ home: m.home, away: m.away, homeId: m.homeId, awayId: m.awayId, score: m.score as [number, number] | null, status: "finished", text: other.value!.round }));
  return (newest.value?.events ?? []).map((e) => ({ home: e.homeTeam.name, away: e.awayTeam.name, homeId: idFor(e.homeTeam.name), awayId: idFor(e.awayTeam.name), score: [e.homeScore.current, e.awayScore.current] as [number, number] | null, status: "finished", text: `Matchday ${newest.value?.round} · ${note}` }));
});
const shown = ref(0); // how far the arrows have moved from the first game shown
const first = computed(() => {
  if (games.value[0]?.status === "live") return 0;
  return Math.max(0, games.value.findIndex((g) => isMine(teamId(g.home)) || isMine(teamId(g.away))));
});
const game = computed(() => {
  const all = games.value;
  return all.length ? all[(((first.value + shown.value) % all.length) + all.length) % all.length] : null;
});
// Hide scores (data/hide.ts): a hidden club's result gives way to a Show button on the poster and in the round's list, and a
// headline naming the club to one of its own. Read once the page runs; until then a device that hides any club sees no score at
// all (Page.astro marks it, and the board is "ready" once read), so the built page's result never flashes past.
const hidden = ref<string[]>([]);
const shownKeys = ref<string[]>([]);
const ready = ref(false);
function readHidden() {
  hidden.value = loadHidden();
  shownKeys.value = loadShown();
  ready.value = true;
}
const hid = (home: string, away: string, givesAway: boolean) => hides(hidden.value, shownKeys.value, home, away, givesAway);
const showLabel = (home: string, away: string) => `Show the score of ${home} against ${away}`;
function reveal(key: string) {
  if (shownKeys.value.includes(key)) return;
  shownKeys.value = [...shownKeys.value, key];
  saveShown(shownKeys.value);
}
// the poster's finished game links to its own page (Salah, 2026-11-28: "You should be able to click a match score to get to the match info")
const posterPage = computed(() => {
  const g = game.value as (typeof game.value & { slug?: string | null }) | null;
  if (!g) return null;
  return (g.score && g.status === "finished" ? pageOf(onPoster.value, g.homeId, g.awayId) : null) ?? liveHref(g.slug, onPoster.value);
});
const posterHidden = computed(() => !!game.value && hid(game.value.homeId, game.value.awayId, !!game.value.score || game.value.status === "live"));
// a club hidden in another tab, or on a club page before coming Back to this one, is hidden here too
const onStorage = (e: StorageEvent) => { if (e.key === HIDE) readHidden(); };
const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) readHidden(); };
onMounted(() => {
  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", onPageShow);
});
onUnmounted(() => {
  window.removeEventListener("storage", onStorage);
  window.removeEventListener("pageshow", onPageShow);
});
const meta = computed(() => (posterHidden.value ? "Score hidden" : game.value?.text ?? ""));
// the poster in the two clubs' colours (clubColours.ts); a club we have no colour for keeps the slate on its side
const clubs = computed(() => {
  const home = clubColour(game.value?.home), away = clubColour(game.value?.away);
  if (!home && !away) return null;
  const vars: Record<string, string> = {};
  if (home) vars["--home-c"] = home;
  if (away) vars["--away-c"] = away;
  return vars;
});
// the same colours on the page root, so the body's --top (base.css), which Safari paints under the status bar, matches the poster's top
function clubsOnRoot(vars: Record<string, string> | null) {
  if (typeof document === "undefined") return;  // the build renders this page on the server
  const root = document.documentElement.style;
  for (const name of ["--home-c", "--away-c"]) {
    if (vars?.[name]) root.setProperty(name, vars[name]);
    else root.removeProperty(name);
  }
  paintBar(vars !== null || document.querySelector(".poster") !== null);
}
// Safari reads its bar's colour (and, on a wide screen such as the iPhone Duo's outer one, its side strip's) from the body's background
// when the page loads, and kept the first game's club colours after a swipe changed only the variables under it (Salah, 2026-11-25). So
// each change of game writes the resolved colour onto the body itself, and into theme-color for browsers that read that instead.
function paintBar(onHome: boolean) {
  const body = document.body.style;
  body.removeProperty("background-color");
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!onHome) { meta?.remove(); return; }
  const colour = getComputedStyle(document.body).backgroundColor;
  if (!colour) return;
  body.setProperty("background-color", colour);
  if (!meta) { meta = document.createElement("meta"); meta.name = "theme-color"; document.head.append(meta); }
  meta.content = colour;
}
watch(clubs, clubsOnRoot, { immediate: true });
onUnmounted(() => { clubsOnRoot(null); paintBar(false); });
function liveIn(id: string) {
  return (todays.value[id] ?? []).some((g) => g.status === "live");
}
async function readToday(id: string) {
  const games = await today(id);
  todays.value = { ...todays.value, [id]: games }; // spread after the wait: leagues arrive in any order, and none may overwrite another
}
// The share poster (sharePoster.ts): the game on the poster as a Stories-size image, to the share sheet or downloaded.
const sharing = ref(false);
const slug = (t: string) => t.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
async function shareGame() {
  const g = game.value;
  if (!g || sharing.value) return;
  sharing.value = true;
  try {
    const score = g.score ? `${g.score[0]}–${g.score[1]}` : "v";
    const blob = await drawPoster({ league: title.value, home: g.home, away: g.away, score: g.score, meta: meta.value, homeColour: clubColour(g.home) ?? null, awayColour: clubColour(g.away) ?? null });
    if (blob) await sharePoster(blob, `${slug(g.home)}-${g.score ? `${g.score[0]}-${g.score[1]}` : "v"}-${slug(g.away)}.png`, `${g.home} ${score} ${g.away}`);
  } finally {
    sharing.value = false;
  }
}
let poll: ReturnType<typeof setInterval> | undefined;
onUnmounted(() => clearInterval(poll));
function stepGame(by: number) {
  slide.value = { name: by > 0 ? "from-right" : "from-left", league: false };
  shown.value += by;
}
// A swipe on a phone or tablet does what the arrows do: on the score it changes the game, anywhere else on the poster the league. Mostly-sideways only, so scrolling
// down the page stays a scroll.
const SWIPE = 45;
// The poster's lettering (Salah, 2026-11-13): the league's name is the plain block at its natural shape, and the score is drawn
// TALLER into the empty poster between the name and the result ("make the red score elongated so there's less empty space").
// The score is stretched upward from its foot, and given a top margin of the height it gains, so the row grows up into the gap.
const TALLEST = 1.5;
const titleEl = ref<HTMLElement | null>(null);
const scoreEl = ref<HTMLElement | null>(null);
function fillWithScore() {
  const score = scoreEl.value, name = titleEl.value;
  if (!score || !name) return;
  score.style.setProperty("--tall", "1");
  score.style.marginTop = "0";
  const result = score.closest(".poster__result") as HTMLElement | null;
  const bar = name.closest(".poster__titlebar") as HTMLElement | null;
  if (!result || !bar) return;
  const gap = result.getBoundingClientRect().top - bar.getBoundingClientRect().bottom; // the empty poster above the result
  const h = Math.max(score.offsetHeight, 1);
  const tall = Math.min(TALLEST, Math.max(1, 1 + (gap * 0.8) / h));
  score.style.setProperty("--tall", String(tall));
  score.style.marginTop = `${h * (tall - 1)}px`;
}
watch([title, game, titleEl, scoreEl, posterHidden], async () => {
  await nextTick();
  fillWithScore();
});
onMounted(() => {
  fillWithScore();
  document.fonts?.ready?.then(fillWithScore);
  window.addEventListener("resize", fillWithScore);
});
onUnmounted(() => window.removeEventListener("resize", fillWithScore));
// Which way the new league or game slides in, and whether the league moved too: a game alone leaves the league's name still
// (Salah, 2026-11-07: "the league also refreshes even though I'm not swiping that").
const slide = ref<{ name: string; league: boolean }>({ name: "", league: false });
let slideDone: ReturnType<typeof setTimeout> | undefined;
watch(slide, ({ name }) => {
  clearTimeout(slideDone);
  if (name) slideDone = setTimeout(() => (slide.value = { name: "", league: false }), 260); // handed back, so the scroll's own drift runs again
});
let touch: { x: number; y: number; game: boolean } | null = null;
function swipeStart(e: TouchEvent) {
  const t = e.changedTouches[0];
  touch = { x: t.clientX, y: t.clientY, game: !!(e.target as Element | null)?.closest?.('[data-swipe="game"]') };
}
function swipeEnd(e: TouchEvent) {
  if (!touch) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touch.x;
  const dy = t.clientY - touch.y;
  const onGame = touch.game;
  touch = null;
  if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  const by = dx < 0 ? 1 : -1;
  if (onGame && games.value.length > 1) stepGame(by);
  else if (list.value.length) step(by);
}
function neighbour(by: number) {
  const at = list.value.findIndex((c) => c.id === chosen.value);
  return list.value[(at + by + list.value.length) % list.value.length].name;
}
function step(by: number) {
  nextSlide = { name: by > 0 ? "from-right" : "from-left", league: true }; // played when the league goes up, not before
  const at = list.value.findIndex((c) => c.id === chosen.value);
  choose(list.value[(at + by + list.value.length) % list.value.length].id);
}
watch(other, () => {
  shown.value = 0;
});
watch(cup, () => {
  shown.value = 0;
});
// a cup's table is the group of the game on the poster
watch([cup, game], async ([c, g]) => {
  group.value = c && g ? await groupOf(c, g.home) : null;
});
watch(chosen, async (id) => {
  await nextTick();
  pick.value?.querySelector(".on")?.scrollIntoView?.({ inline: "center", block: "nearest", behavior: "smooth" });
  await show(id);
  readAhead();
});
onMounted(async () => {
  readHidden();
  following.value = loadFollowing();
  scope.value = loadScope();
  loadClubs();
  try {
    articles.value = await news();
  } catch {
    newsFailed.value = true; // the table and the scores stand on their own
  }
});
// The setup (components/Onboarding.vue): on a first visit by someone who follows nothing, or when the address asks for it (?setup=1,
// the Following page's link). Afterwards Home opens on the first league chosen.
const setup = ref(false);
function setupFinished() {
  setup.value = false;
  following.value = loadFollowing();
  const first = loadLeagues().find((id) => list.value.some((c) => c.id === id));
  if (first) { choose(first); show(first); }
  const url = new URL(window.location.href);
  if (url.searchParams.has("setup")) { url.searchParams.delete("setup"); window.history.replaceState(window.history.state, "", url); }
}
onMounted(() => {
  setup.value = new URLSearchParams(window.location.search).get("setup") === "1" || (!setupDone() && loadFollowing().length === 0);
});
onMounted(async () => {
  const asked = new URLSearchParams(window.location.search).get("league") ?? loadLeagues()[0] ?? null;
  if (asked) chosen.value = asked;
  try {
    list.value = await competitions();
    const day = await loadDay();
    const found = breakCups(day.matches, day.cups, list.value.map((c) => c.id), localDay());
    if (found.length) {
      cups.value = found;
      dayMatches.value = day.matches;
      list.value = [...found.map((c) => ({ id: c.id, name: c.name, current: c.season })), ...list.value];
      if (!asked) choose(found[0].id);
    }
    await open(HOME);
    if (chosen.value !== HOME) await show(chosen.value);
    readAhead();
    await Promise.all(list.value.map((c) => readToday(c.id)));
    // nothing on in the first league and a game on elsewhere: open on the game that is on, unless the address asked for a league
    // (`asked`, read before the break above wrote a cup into the address)
    if (!asked && !liveIn(chosen.value)) {
      const on = list.value.find((c) => liveIn(c.id));
      if (on) choose(on.id);
    }
    poll = setInterval(() => {
      if (covered(chosen.value) && nowGames.value.some((g) => g.status !== "finished")) readToday(chosen.value);
    }, 60000);
  } catch {
    list.value = []; // the Serie A board stands on its own
  }
});
</script>

<template>
  <section class="board" :class="{ ready }">
    <!-- The poster, as on the league pages: the league's name between its arrows, then a game between its arrows (Juventus's first when they played). -->
    <section v-if="game" class="poster" data-test="hero" aria-label="Featured result" @touchstart.passive="swipeStart" @touchend.passive="swipeEnd">
      <div v-if="clubs" :key="`${game.home}-${game.away}`" class="poster__club" :style="clubs" aria-hidden="true"></div>
      <div class="poster__titlebar" :key="title" :class="slide.league ? slide.name : ''">
        <button v-if="list.length" type="button" class="arrow" :aria-label="`Previous league: ${neighbour(-1)}`" data-test="league-prev" @click="step(-1)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 12H6M12 5l-7 7 7 7" /></svg></button>
        <h1 ref="titleEl" class="poster__title" :aria-label="title">
          <span class="poster__line" :class="{ wide: longName }" :style="{ '--len': title.length }">{{ title }}</span>
          <template v-if="longName"><span v-for="w in lines" :key="w" class="poster__word" :style="{ '--chars': nameChars }" aria-hidden="true">{{ w }}</span></template>
        </h1>
        <button v-if="list.length" type="button" class="arrow" :aria-label="`Next league: ${neighbour(1)}`" data-test="league-next" @click="step(1)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h16M12 5l7 7-7 7" /></svg></button>
      </div>
      <div class="poster__result" data-swipe="game" :key="`${game.home}-${game.away}`" :class="slide.name">
        <span class="poster__team home" :style="{ '--word': longestWord(game.home) }">{{ game.home }}</span>
        <!-- a hidden score keeps the score's place and shape (a faded "?–?", stretched like a score), so the poster is not left empty -->
        <div v-if="posterHidden" class="poster__hidden">
          <span ref="scoreEl" class="poster__score poster__unknown" aria-hidden="true" @click="reveal(gameKey(game.homeId, game.awayId))">?–?</span>
          <button type="button" class="poster__show" data-test="show-score" :aria-label="showLabel(game.home, game.away)" @click="reveal(gameKey(game.homeId, game.awayId))">Show score</button>
        </div>
        <component :is="posterPage ? 'a' : 'span'" v-else ref="scoreEl" class="poster__score" :href="posterPage ?? undefined" :aria-label="posterPage ? pageLabel(game.home, game.away, game.score ? `${game.score[0]}–${game.score[1]}` : 'v') : undefined">{{ game.score ? `${game.score[0]}–${game.score[1]}` : "v" }}</component>
        <span class="poster__team away" :style="{ '--word': longestWord(game.away) }">{{ game.away }}</span>
        <div v-if="games.length > 1" class="poster__gamenav">
          <button type="button" class="arrow long" aria-label="Previous game" data-test="game-prev" @click="stepGame(-1)"><svg viewBox="0 0 48 24" aria-hidden="true"><path d="M47 12H6M12 5l-7 7 7 7" /></svg></button>
          <button type="button" class="arrow long" aria-label="Next game" data-test="game-next" @click="stepGame(1)"><svg viewBox="0 0 48 24" aria-hidden="true"><path d="M1 12h41M36 5l7 7-7 7" /></svg></button>
        </div>
        <p class="poster__meta" :class="{ onair: game.status === 'live' && !posterHidden }" data-test="state">{{ meta }}</p>
        <button v-if="!posterHidden" type="button" class="share" :disabled="sharing" data-test="share" aria-label="Share this result as a picture" @click="shareGame"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>Share</button>
      </div>
      <nav v-if="list.length" ref="pick" class="pick" aria-label="Choose a league" data-test="leagues">
        <button v-for="c in list" :key="c.id" type="button" :aria-pressed="chosen === c.id" :class="{ on: chosen === c.id }" data-test="league" @click="choose(c.id)"><span v-if="liveIn(c.id)" class="ondot" aria-label="Live now"></span>{{ c.name }}</button>
      </nav>
      <p v-if="nowGames.length" class="poster__credit">Live scores powered by <a href="https://sportscore.com">SportScore</a></p>
    </section>
    <p v-if="failed" class="note" role="status" data-test="league-failed">That league could not be read just now. <button type="button" class="again" @click="show(chosen)">Try again</button></p>

    <div class="sheet">
    <div class="board__grid">
      <section class="glass" data-test="table" aria-labelledby="t-table">
        <h2 id="t-table">The table</h2>
        <p v-if="cup && group" class="note" data-test="group">{{ group.name }}</p>
        <table class="mini">
          <thead><tr><th class="left">#</th><th class="left">Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>Pts</th></tr></thead>
          <tbody>
            <template v-if="cup">
              <tr v-for="row in group?.table ?? []" :key="row.team">
                <td class="pos">{{ row.position }}</td><td class="left">{{ row.name }}</td><td>{{ row.played }}</td><td>{{ row.won }}</td>
                <td>{{ row.drawn }}</td><td>{{ row.lost }}</td><td class="pts">{{ row.points }}</td>
              </tr>
            </template>
            <template v-else-if="other">
              <tr v-for="row in other.table" :key="row.id" :class="[{ mine: on(row.id) }, zoneClass(row.position)]">
                <td class="pos">{{ row.position }}</td><td class="left"><button type="button" class="star" :data-club="row.id" :aria-pressed="on(row.id)" :aria-label="`${on(row.id) ? 'Unfollow' : 'Follow'} ${row.name}`" @click="toggleFollow(row.id)">{{ on(row.id) ? "★" : "☆" }}</button><a class="club" :href="`/leagues/${other.id}/${row.id}/`">{{ row.name }}</a></td><td>{{ row.played }}</td><td>{{ row.won }}</td>
                <td>{{ row.drawn }}</td><td>{{ row.lost }}</td><td class="pts">{{ row.points }}</td>
              </tr>
            </template>
            <template v-else>
            <tr v-for="row in table" :key="row.id" :class="[{ mine: isMine(idFor(row.team.name)) }, zoneClass(row.position)]">
              <td class="pos">{{ row.position }}</td><td class="left"><button type="button" class="star" :data-club="idFor(row.team.name)" :aria-pressed="on(idFor(row.team.name))" :aria-label="`${on(idFor(row.team.name)) ? 'Unfollow' : 'Follow'} ${row.team.name}`" @click="toggleFollow(idFor(row.team.name))">{{ on(idFor(row.team.name)) ? "★" : "☆" }}</button><a v-if="clubIds[row.team.name]" class="club" :href="`/leagues/it-1/${clubIds[row.team.name]}/`">{{ row.team.name }}</a><template v-else>{{ row.team.name }}</template></td><td>{{ row.matches }}</td><td>{{ row.wins }}</td>
              <td>{{ row.draws }}</td><td>{{ row.losses }}</td><td class="pts">{{ row.points }}</td>
            </tr>
                      </template>
</tbody>
        </table>
        <ul v-if="zones.length" class="zones" data-test="zones">
          <li v-for="z in zones" :key="z.kind" :class="`zone--${z.kind}`"><span class="zones__key"></span>{{ places(z) }} {{ z.label }}</li>
        </ul>
        <p v-if="zoneNote" class="note zones__note">{{ zoneNote }}</p>
        <a v-if="cup" class="more" :href="`/leagues/${cup.id}/`">Full table</a>
        <a v-else-if="other" class="more" :href="`/leagues/${other.id}/`">Full table</a>
        <a v-else class="more" href="/standings">Full table</a>
      </section>

      <div class="board__side">
        <section class="glass" data-test="round" aria-labelledby="t-round">
          <template v-if="nowGames.length">
            <h2 id="t-round">Today</h2>
            <div v-for="m in nowGames" :key="m.home" class="match" :class="{ onair: m.status === 'live' }">
              <span class="match__h">{{ m.home }}</span>
              <button v-if="hid(teamId(m.home), teamId(m.away), !!m.score || m.status === 'live')" type="button" class="dent match__s reveal" :aria-label="showLabel(m.home, m.away)" @click="reveal(gameKey(teamId(m.home), teamId(m.away)))">Show</button>
              <a v-else-if="m.score && m.status === 'finished' && pageOf(onPoster, teamId(m.home), teamId(m.away))" class="dent match__s" :href="pageOf(onPoster, teamId(m.home), teamId(m.away))!" :aria-label="pageLabel(m.home, m.away, `${m.score[0]}–${m.score[1]}`)">{{ m.score[0] }}–{{ m.score[1] }}</a>
              <a v-else-if="m.slug" class="dent match__s" :href="liveHref(m.slug, onPoster)!" :aria-label="`${m.home} ${m.score ? `${m.score[0]}–${m.score[1]}` : 'v'} ${m.away}: live match`">{{ m.score ? `${m.score[0]}–${m.score[1]}` : m.text.replace("Today ", "") }}</a>
              <span v-else class="dent match__s">{{ m.score ? `${m.score[0]}–${m.score[1]}` : m.text.replace("Today ", "") }}</span>
              <span>{{ m.away }}</span>
            </div>
            <a class="more" :href="`/leagues/${onPoster}/`">All results</a>
          </template>
          <template v-else-if="cup">
            <h2 id="t-round">{{ cupDay[0]?.text.includes("Yesterday") ? "Yesterday" : "Today" }}</h2>
            <div v-for="m in cupDay" :key="m.home" class="match" :class="{ onair: m.status === 'live' }">
              <span class="match__h">{{ m.home }}</span>
              <button v-if="hid(teamId(m.home), teamId(m.away), !!m.score || m.status === 'live')" type="button" class="dent match__s reveal" :aria-label="showLabel(m.home, m.away)" @click="reveal(gameKey(teamId(m.home), teamId(m.away)))">Show</button>
              <span v-else class="dent match__s">{{ m.score ? `${m.score[0]}–${m.score[1]}` : m.text.split(" · ").pop()?.replace("Today ", "") }}</span>
              <span>{{ m.away }}</span>
            </div>
            <a class="more" :href="`/leagues/${cup.id}/`">All results</a>
          </template>
          <template v-else-if="other">
            <h2 id="t-round">{{ other.round }}</h2>
            <div v-for="m in other.matches" :key="m.id" class="match">
              <span class="match__h">{{ m.home }}</span>
              <button v-if="hid(m.homeId, m.awayId, true)" type="button" class="dent match__s reveal" :aria-label="showLabel(m.home, m.away)" @click="reveal(gameKey(m.homeId, m.awayId))">Show</button>
              <a v-else-if="pageOf(other.id, m.homeId, m.awayId)" class="dent match__s" :href="pageOf(other.id, m.homeId, m.awayId)!" :aria-label="pageLabel(m.home, m.away, `${m.score[0]}–${m.score[1]}`)">{{ m.score[0] }}–{{ m.score[1] }}</a>
              <span v-else class="dent match__s">{{ m.score[0] }}–{{ m.score[1] }}</span>
              <span>{{ m.away }}</span>
            </div>
            <a class="more" :href="`/leagues/${other.id}/`">All results</a>
          </template>
          <template v-else>
            <h2 id="t-round">Matchday {{ newest?.round }}</h2>
            <div v-for="m in newest?.events ?? []" :key="m.id" class="match">
              <span class="match__h">{{ m.homeTeam.name }}</span>
              <button v-if="hid(idFor(m.homeTeam.name), idFor(m.awayTeam.name), true)" type="button" class="dent match__s reveal" :aria-label="showLabel(m.homeTeam.name, m.awayTeam.name)" @click="reveal(gameKey(idFor(m.homeTeam.name), idFor(m.awayTeam.name)))">Show</button>
              <a v-else-if="pageOf(HOME, idFor(m.homeTeam.name), idFor(m.awayTeam.name))" class="dent match__s" :href="pageOf(HOME, idFor(m.homeTeam.name), idFor(m.awayTeam.name))!" :aria-label="pageLabel(m.homeTeam.name, m.awayTeam.name, `${m.homeScore.current}–${m.awayScore.current}`)">{{ m.homeScore.current }}–{{ m.awayScore.current }}</a>
              <span v-else class="dent match__s">{{ m.homeScore.current }}–{{ m.awayScore.current }}</span>
              <span>{{ m.awayTeam.name }}</span>
            </div>
            <a class="more" href="/results">All results</a>
          </template>
        </section>
        <section class="glass accent" data-test="scorers" aria-labelledby="t-scorers">
          <h2 id="t-scorers">Top scorers</h2>
          <p class="slot">Goals, assists and penalties arrive with the live build.</p>
        </section>
        <section class="glass dark" data-test="headlines" aria-labelledby="t-news">
          <h2 id="t-news">Headlines</h2>
          <div class="scope" role="group" aria-label="Show">
            <button type="button" data-test="news-all" :aria-pressed="scope === 'all'" @click="setScope('all')">All</button>
            <button type="button" data-test="news-following" :aria-pressed="scope === 'following'" @click="setScope('following')">Following</button>
          </div>
          <p v-if="newsFailed" class="note">Headlines could not be read just now.</p>
          <p v-else-if="!articles" class="note">Loading headlines…</p>
          <p v-else-if="!stories.length" class="note">{{ scope === "following" ? (following.length ? "No headlines mention your clubs right now." : "Follow clubs with the star in a table and their stories show here.") : "No headlines yet." }}</p>
          <ul v-else class="stories">
            <li v-for="a in stories" :key="a.url"><button v-if="storyCovered(hidden, shownKeys, a.clubs, a.url)" type="button" class="reveal block" @click="reveal(storyKey(a.url))">A headline about a club whose scores you hide. Show</button><a v-else class="story" :href="a.url" rel="noopener"><span class="t">{{ a.title }}</span><span class="m">{{ a.source }} · {{ when(a.published) }}</span></a></li>
          </ul>
          <p class="headlines__links"><a class="more" href="/news/">All headlines</a><a class="more" href="/following/">Choose clubs</a></p>
        </section>
      </div>
    </div>
    </div>
    <Onboarding v-if="setup" @done="setupFinished" />
  </section>
</template>

<style>
/* The share poster's button: a small glass pill under the result, in the poster's ink. */
.poster__result .share { grid-column: 1 / -1; justify-self: center; display: inline-flex; align-items: center; gap: 6px; margin-top: 4px; padding: 8px 16px;
  border: 0; border-radius: 999px; font: 700 0.875rem var(--font-sans); color: var(--fg); background: var(--glass-fill); cursor: pointer; }
.poster__result .share svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.poster__result .share:disabled { opacity: 0.5; }
</style>
