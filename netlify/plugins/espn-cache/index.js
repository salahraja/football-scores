// Keeps data/espn (the ESPN games and squads that scripts/api/fetch-espn.mjs and fetch-squads.mjs save, git-ignored) in Netlify's
// build cache, so each build asks ESPN only for what is new: restored before the build command, saved after it. Without it every
// build started empty, fetched all 156 squads again, and saw only the last three days of games.
// data/bzzoiro too (fetch-bzzoiro.mjs, Brazil, Turkey and Chile): git-ignored, as Bzzoiro's licence does not let us re-serve its raw data,
// so a season that could not be fetched in one build is still there from the last.
const DIRS = ["data/espn", "data/bzzoiro"];

export const onPreBuild = async ({ utils }) => {
  for (const dir of DIRS) await utils.cache.restore(dir);
};

export const onPostBuild = async ({ utils }) => {
  for (const dir of DIRS) await utils.cache.save(dir);
};
