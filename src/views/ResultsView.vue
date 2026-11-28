<script setup lang="ts">
import { onMounted, ref } from "vue";
import { getDataNote, getResultRounds } from "../data";
import { teamId } from "../data/clubid";
import { competitions, gamePages, teamIds } from "../data/leagues";
const rounds = getResultRounds();
const note = getDataNote();
// each game's own page (lineups, stats, ratings), from the list Home uses (Salah, 2026-11-28: "There's no way to click into the match info")
const pages = ref<Record<string, string>>({});
const ids = ref<Record<string, string>>({});
// a name as Home matches it: the API's own name for the club, else the shared rule (clubid.ts)
const idOf = (name: string) => ids.value[name] ?? teamId(name);
const pageOf = (home: string, away: string) => { const n = pages.value[`${idOf(home)}-${idOf(away)}`]; return n ? `/leagues/it-1/${n}/` : null; };
onMounted(async () => {
  try {
    const serieA = (await competitions()).find((c) => c.id === "it-1");
    if (serieA) [pages.value, ids.value] = await Promise.all([gamePages(serieA), teamIds(serieA)]);
  } catch { /* the cards just do not link */ }
});
</script>

<template>
  <section>
    <h1>Match Results</h1>
    <p class="note">{{ note }}</p>
    <template v-for="{ round, events } in rounds" :key="round">
      <h2 class="round">Matchday {{ round }}</h2>
      <div class="cards">
        <article v-for="e in events" :key="e.id" class="card" :data-outcome="e.outcome">
          <p class="status">{{ e.status.type }}</p>
          <div class="teams">
            <div class="side">
              <component :is="pageOf(e.homeTeam.name, e.awayTeam.name) ? 'a' : 'span'" class="score" :href="pageOf(e.homeTeam.name, e.awayTeam.name) ?? undefined" :aria-label="pageOf(e.homeTeam.name, e.awayTeam.name) ? `${e.homeTeam.name} ${e.homeScore.current}–${e.awayScore.current} ${e.awayTeam.name}: lineups, stats and ratings` : undefined">{{ e.homeScore.current }}</component>
              <h3>{{ e.homeTeam.name }}</h3>
            </div>
            <span class="vs">vs</span>
            <div class="side">
              <component :is="pageOf(e.homeTeam.name, e.awayTeam.name) ? 'a' : 'span'" class="score" :href="pageOf(e.homeTeam.name, e.awayTeam.name) ?? undefined" :aria-label="pageOf(e.homeTeam.name, e.awayTeam.name) ? `${e.homeTeam.name} ${e.homeScore.current}–${e.awayScore.current} ${e.awayTeam.name}: lineups, stats and ratings` : undefined">{{ e.awayScore.current }}</component>
              <h3>{{ e.awayTeam.name }}</h3>
            </div>
          </div>
          <p class="status">Matchday {{ e.roundInfo.round }}</p>
          <a v-if="pageOf(e.homeTeam.name, e.awayTeam.name)" class="more" :href="pageOf(e.homeTeam.name, e.awayTeam.name)!"
            :aria-label="`${e.homeTeam.name} ${e.homeScore.current}–${e.awayScore.current} ${e.awayTeam.name}: lineups, stats and ratings`">Lineups, stats and ratings</a>
        </article>
      </div>
    </template>
  </section>
</template>
