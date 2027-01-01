# golboard API, version 1

Our own football data: results, fixtures, tables and team ids for eight leagues, the three European cups, the Nations League and AFCON qualifying, as a folder of static JSON. No server and no key, so any
app or page can read it. Built by `npm run api` (download, then build) into `public/api/v1/`, which Astro copies to the site.

## Files

| Path | What it holds |
|---|---|
| `api/v1/competitions.json` | `{ competitions: [{ id, name, country, seasons, current }] }` |
| `api/v1/<league>/<season>/matches.json` | `{ competition, season, matches: [{ id, round, stage, date, time, home, away, status, score, source }] }` |
| `api/v1/<league>/<season>/table.json` | `{ competition, season, table: [{ position, team, played, won, drawn, lost, gf, ga, gd, points, adjustment }], adjustments }` |
| `api/v1/<league>/<season>/teams.json` | `{ competition, season, teams: { <team id>: <name> } }` |
| `api/v1/<league>/<season>/leaders.json` | `{ competition, season, source, goals, cleanSheets }`: the top scorers and goalkeepers' clean sheets, each `{ asOf, rows: [{ rank, player, club, team, value }] }` or null. Copied from the season's Wikipedia page, not computed (we have no per-game scorers for the leagues); `asOf` is the date its editors give, or null; `team` is our id for `club`, or null when no team this season has that name; `source.url` names the revision. Left out when the page has no table we can read |
| `api/v1/<league>/<season>/players.json` | `{ competition, season, source, players: [{ id, name, team, number, position }] }`: every player of the season's clubs, for choosing whom to follow, from each club's squad in ESPN's feeds (`scripts/api/fetch-squads.mjs`, kept a week), by club then shirt number. `id` is ESPN's player id, the same the game files use; `position` is G, D, M or F. 4,824 players on 25 November 2026 |
| `api/v1/<league>/<season>/player-latest.json` | `{ competition, season, players: { <ESPN player id>: { game, date, title, touches, shots, goals } } }`: each player's latest game with detail (`games/<game>.json`), its score line, and the player's touches, shots and goals in it (own goals not counted); only players who started or came on. For Following's players |
| `api/v1/<league or tournament>/<season>/games/<date>-<home>-<away>.json` | One finished game in detail (the leagues, the cups and the internationals), from ESPN's feeds: `{ competition, season, match, source, kickoff, home, away, players, events, shots, positions, touches }`. `match` is our match id; `players` the lineups (`id`, `name`, `side`, `number`, `position`, `starter`); `events` the goals, cards and substitutions in order; `shots` every shot with where it was taken from (`x`, `y`), `outcome`, `xg` (null where ESPN has none) and `penalty`; `touches` each player's on-ball touches counted in 30 zones. Positions are percent of the pitch, the player's own team attacking toward x = 100, y = 0 its right touchline. Only for games ESPN has and our results agree with |
| `api/v1/<league>/<season>/player-season.json` | `{ competition, season, games, players: { <ESPN player id>: { name, team, position, number, apps, starts, minutes, goals, penalties, assists, shots, onTarget, xg, noXg, touches, zones, games } } }` (2026-11-28): each player's season added up from the games with detail (`games` says how many): minutes from substitutions and red cards (90 otherwise), goals with penalties in and own goals out, ESPN's xG with shots that have none counted in `noXg` (never guessed), the 30 touch zones added up for a season heat map, and each game newest first. Only players who started or came on. For the player pages and the leaders |
| `api/v1/<league or tournament>/<season>/goals.json` | `{ competition, season, games, goals: [{ date, game, minute, kind, team, against, player, name, assist, assistName }], short }` (2026-12-05): every goal of the season in one file, newest first (the latest game, then the latest minute), from the games with detail (`games` says how many). `kind` is `goal`, `penalty` or `own-goal`. `team` is the side the goal counted for, so an own goal's `player` plays for `against`: leave own goals out when counting a player's goals. `player` and `assist` are ESPN's ids, with the names written out; a scorer the feed did not name is null, never guessed. An assist is given for open-play goals only. A penalty shootout's kicks are left out (each side's penalties past its score). `short` names the games whose goals do not add up to the score, so a reader can say an answer may be incomplete. A goal the feed lists twice (same minute, player, side and kind) is counted once; `over` names the games whose goals still add up to more than the score (the feed kept a goal that did not count, and which one is unknown), so a reader can say an answer may be wrong. For the app's questions ("when did X last score?"). A competition or season the site has no matches of its own for (one fetched from ESPN alone, or a season before our data starts) gets this file too, straight from the saved ESPN games: the date is the kick-off's (UTC), the teams are our ids for ESPN's names, and it is the only file under that path. A hidden country's national team (`tournaments.json` `hide`) and any team named in `data/api/espn-only.json` `hideTeams` are left out, and so is any game of an Israeli club, known by its name (`HIDDEN_TEAM` in `scripts/api/goals.mjs`), because ESPN's games carry no country |
| `api/v1/goals/<season>.json` | `{ season, goals }` (2026-12-05): the same goals for every league and tournament of one season in one file, newest first, each with its `competition`. A phone keeps a few of these and answers with no network |
| `api/v1/<league or tournament>/<season>/games/<date>-<home>-<away>.json` | One finished game in detail (the leagues, the cups and the internationals), from ESPN's feeds: `{ competition, season, match, source, kickoff, home, away, players, events, shots, positions, touches, stats }`. `stats` (2026-11-28) is each side's team stats from ESPN's boxscore (`possession` in percent, `shots`, `onTarget`, `corners`, `fouls`, `offsides`, `yellow`, `red`, `saves`, `passes`, `accuratePasses`, `tackles`), or null when ESPN has none; games saved earlier get theirs from the fetch's backfill, at most 30 a run. `match` is our match id; `players` the lineups (`id`, `name`, `side`, `number`, `position`, `starter`); `events` the goals, cards and substitutions in order; `shots` every shot with where it was taken from (`x`, `y`), `outcome`, `xg` (null where ESPN has none) and `penalty`; `touches` each player's on-ball touches counted in 30 zones. Positions are percent of the pitch, the player's own team attacking toward x = 100, y = 0 its right touchline. Only for games ESPN has and our results agree with |
| `api/v1/meta.json` | version, when it was built, the sources and their licences, per league season: games finished and to play, the date of the last result, corrections applied; and `files`: every other file of the build with the sha256 of its bytes |
| `api/v1/news.json` | `{ generatedAt, articles: [{ title, summary, url, source, published, image, clubs }] }`: football headlines, newest first (at most 60), from BBC Sport, The Guardian and ESPN's own RSS feeds; `clubs` lists the team ids the story names. Written by `scripts/api/news.mjs`, after `build.mjs`, so it is not in `meta.json`'s file list |
| `api/v1/news/<club id>.json` | `{ generatedAt, articles }` in the same shape, at most 30 per club, newest first: the general headlines that name the club plus The Guardian's own feed for it (`data/api/guardian-feeds.json`) and its independent fan sites' feeds (`data/api/fan-feeds.json`, each story credited to the site: 108 feeds for 71 clubs on 2026-11-26, Juvefc.com for Juventus first; RSS or Atom; no site of a network with betting links or founded in Israel). One file per club of every league, so a club the three general feeds never mention (Juventus had none on 2026-11-12) still has its stories. A club with no Guardian feed gets only the general ones |
| `api/v1/tournaments.json` | `{ tournaments: [{ id, name, full, region, teams, season, finals }] }`: cups and international tournaments; `teams` is `clubs` or `nations`. Kept apart from `competitions.json`, whose readers expect one league table per competition |
| `api/v1/<tournament>/<season>/matches.json` | `{ tournament, season, matches }`: like a league's, plus `group` (`A`, `A1`, or `league` for a single league-phase table), `stage` `group`, `round` (`Group A`, `League A, Group 1`, `Matchday 3`), and `kickoff` with a UTC offset |
| `api/v1/<tournament>/<season>/groups.json` | `{ tournament, season, zones: [{ kind, label, from, to, division }], hosts, groups: [{ group, name, division, table }] }`: one computed table per group; each row adds `status`: the kind of zone its place falls in, `host` (in the finals already as a host), or null |
| `api/v1/<tournament>/<season>/teams.json` | `{ tournament, season, teams: { <team id>: <name> } }` |
| `api/v1/schema.json` | the contract: a JSON Schema (2020-12) with one `$defs` entry per file type (`competitions`, `matches`, `table`, `teams`, `leaders`, `players`, `playerLatest`, `game`, `tournaments`, `tournamentMatches`, `groups`, `tournamentTeams`, `today`, `news`, `meta`). Kept in `data/api/schema.json` |

League ids: `it-1` Serie A, `en-1` Premier League, `es-1` LaLiga, `de-1` Bundesliga, `fr-1` Ligue 1, `nl-1` Eredivisie, `pt-1` Primeira
Liga, `en-2` Championship. Tournament ids: `afcon` AFCON qualifying (48 nations, 12 groups of four, September 2026 to March 2027), `champions-league`,
`europa-league` and `conference-league` (one league-phase table of 36 each), `nations-league` (14 groups in Leagues A to D). Seasons look like `2026-27`. Nation ids are the name as a slug (`morocco`, `dr-congo`), from the FIFA codes in `data/api/nations.json`.

A match: `status` is `finished` (with `score.ft`, and `score.ht` when known) or `scheduled` (`score` null). `date` is the day the game was played or is due. A game played on another day than its fixture's (brought forward, or put back) has that day in `date` and the fixture's in `movedFrom`; its `id` still carries the fixture's day, so an id a reader holds keeps pointing at the game (2026-12-16: LaLiga's Real Sociedad v Real Madrid and Barcelona v Atlético Madrid, round 23, were played on 2 December 2026 and stood as results dated 7 February 2027). The played day comes from Bzzoiro's finished game, or from ESPN's saved game where a copy is built without Bzzoiro. `stage` is `league` or `playoffs`;
play-off games never count in a table. `source` is `openfootball`, `correction` with `correctionSource` naming the official record, or `wikipedia` with `sourceUrl` naming the
revision its score came from.
A match id is `<league>:<date>:<home>-<away>`. Team ids are our own (`inter`, `napoli`, `manchester-united`): one id per club whatever a
source calls it (`scripts/api/teams.mjs`, `data/api/aliases.json`).

## The contract

The web pages and the iPhone app read the same shapes, so the shapes are written down once, in `data/api/schema.json`, and published
with the data. `tests/api-schema.test.ts` builds the API and checks every file against it, and checks a broken file is caught. A reader can
check `meta.files` too: a file whose sha256 does not match comes from a half-published or older build. Change the schema in the same
change as the data it describes.

## Pages

`npm run api:build` also writes plain HTML pages from the API it just built (`scripts/api/pages.mjs`): `/leagues/` and
`/leagues/<league>/` in the site's Stadio look (the facelift: a slate poster with the league in brick-red Barlow Condensed over the
game of the moment, then glass boxes for this week, the table, the latest results, the next fixtures, and the top scorers and clean
sheets where the season's Wikipedia page has them). Each game ESPN has
detail for (`games/*.json`), in a league, a cup or an international, gets a page of its own, `/leagues/<league or tournament>/<date>-<home>-<away>/`,
linked as "Shots and touches" from the league's, the clubs' and the cup's game lists (`scripts/api/gamepage.mjs`): the score, the timeline, home and away shots and expected
goals, a shot map (every shot from where it was taken; a circle's area grows with its xG; filled for a goal, a thick ring saved, a thin
ring off target, dashed blocked) with a list of every shot, and touch maps for each side and each player: on-ball touches counted in 30
zones (the boxes, the six-yard boxes' width, halfway and a third of each half), coloured by touches per square metre in five steps
of one red, with the count printed in each zone. All drawn as SVG when the page is built: no script, colours from CSS classes so the
dark theme works, a title and a description on each map for screen readers. A page with 34 maps is about 9 KB compressed. ESPN has no
positions for AFCON qualifying, so those pages have the timeline and numbers only. A hidden team's game (Israel) gets no file and no page. No framework (in our test on a
throttled phone a plain page showed in 376 ms against 912 ms for the Vue app), one stylesheet (`/leagues/site.css`) and the two fonts
(OFL) served from `/leagues/fonts/`, light and dark.
**Lineups** (`scripts/api/lineup.mjs`, 2026-11-28): a game page opens with both starting elevens on one pitch in their formations,
home on the left attacking right. The rows come from the formation ("4-2-3-1"), the order from how deep each ESPN position plays (CD,
LB, DM, CM, AM, LW, F...), and left to right from its L or R; the page says it is our reading of ESPN's positions. Each surname goes under
its shirt, or over it, a line further out or 3 m to the side, whichever keeps 2.5 m clear of every other name and off every shirt
(widths measured on the live page). Each bench folds
under it, with the players who came on marked. Left out when the positions do not add up to the formation (all 19 real Serie A games
of 7–22 November 2026 were drawn).
**Player pages and leaders** (`scripts/api/players.mjs`, 2026-11-28): every player who played gets `/leagues/<league>/players/<id>/`:
the season's numbers (games, minutes, goals, assists, shots, xG, goals and assists per 90, touches), a heat map of every touch, and a
game-by-game log linking each game's page. The league page adds **Expected goals** and **Assists** leaders, top ten each. Both say how
many games they come from: only the games ESPN has detail for, not the whole season. Each player on a game page links to their season.
**Match stats and the xG race** (`scripts/api/gamepage.mjs`, 2026-11-28): a game page with `stats` has a Match stats box, each stat a
two-sided bar under the two numbers. Every game with xG has **How the chances came**: each side's expected goals added up shot by shot
as two step lines, a dot on a goal, drawn as SVG at build time; shots ESPN gave no xG are left out and counted in the note.
**Form and previous meetings** (`scripts/api/form.mjs`, 2026-11-28): the league table has a Form column, each club's last five league
results newest first, as chips said in words for a screen reader. It answers to the table box's own width: a tight box drops W, D and L
first, and only a phone-narrow one drops Form, which the club page shows anyway. Each game page has **Previous meetings**, the two clubs'
earlier league games in every season on file, up to six, newest first. A club's next game says how their last meeting ended.
**Game pages from Home** (2026-11-28, Salah: "The new match info isn't live yet is it?"): each league season with game pages lists
them in `<league>/<season>/games.json` (`gameIndex` in the schema), and Home's result chips link to their page when it is listed: the
newest round, another league's round, and today's finished games once their page is built (about six hours after full time). A score
covered by Hide scores keeps its Show button and no link.
Every score of a game with a page is itself the link to it (Salah, 2026-11-28: "You should be able to click a match score to get to
the match info"): the league and club pages' rows and posters (the poster carries the link of the game it steps to), Home's chips and
poster, and the Results page's scores. The league and club pages' link under each game with a page says "Lineups, stats and ratings" (it said "Shots and touches" until
2026-11-28, and Salah could find no way in), and the Results page's cards link the same way.
**The live match page** (`/live/?m=<SportScore slug>&l=<league>`, `src/views/LiveMatchView.vue`; Salah, 2026-11-28: "It shows goal
scored but I can't click the score to get the match info"): a game on today has no game page until ESPN's detail is in, about six hours
after full time. Its score (Home's chips and poster, a league page's rows once the live script has the game) opens this page instead,
built in the browser from SportScore's match detail and read again every minute while the game is on: the score, minute and half-time
score, ground and referee, both lineups on the same pitch drawing, the goals and cards, and SportScore's stats. SportScore's odds are
never read (no betting on golboard). A club whose scores are hidden keeps the score, timeline and stats covered until Show. Once the
game's own page exists, the live page links to it, and every score links there instead.
**Goal alerts** (2026-11-28, Salah: "Do both"): a notice on a phone for each goal by a club it follows, like FotMob's and
OneFootball's. The switch is on /following/ (`alertsScript()` in follow.js); it shows only once `/api/push` gives its public key, asks
the browser's own permission, registers `/alerts-sw.js` (which shows notices and does nothing else: no cache, no page requests) and
sends the push address, its two keys and the clubs followed minus those whose scores are hidden. Nothing else is kept: Netlify Blobs
(store `push`), under a hash of the address; turning alerts off deletes it, and so does a push service that says the address is gone.
`netlify/functions/goal-watch.mts` runs every two minutes and does nothing unless someone has subscribed and a game is on: it reads the
kick-off times from SportScore once every three hours and a league's live scores only from five minutes before a kick-off to two and a
half hours after, then sends one notice per goal (`netlify/lib/alerts.ts` decides). On an iPhone, alerts come to the Home Screen app
only (iOS 16.4 and later); the box says so. Dormant until the push keys are set: `node scripts/setup-alerts.mjs` (Salah, once).
**Ratings** (`scripts/api/ratings.mjs`, 2026-11-28): our own rating for every player on for 15 minutes or more, 3.0 to 10.0 from 6.0,
built only from what our game files hold: goals (+1, a penalty +0.6), assists (+0.8), the xG of chances not scored (+0.5 a unit), a
keeper's saves (+0.25) and shots on target kept out against their xG (+0.3 a unit), a clean sheet for a keeper or defender (+0.6),
goals conceded while on (-0.25), the result (+/-0.2), outfield touches (+0.01, at most +0.8), cards (-0.3, -1.5), own goals (-1) and
missed penalties (-0.5). A game page lists each side's best three with every point said in words, the rest folded, and the rules under
How we rate; `player-season.json` and the player pages carry each game's rating and the season's average. It cannot see tackles, passes
or duels, and says so. SofaScore's and FotMob's ratings are their own (Opta, behind their apps) and are not used. On the 19 real Serie A
games of 7-22 November 2026: median 6.4, 90% at 7.6 or below; position means 6.4 to 6.7.
Each page says how far its results go, gives kick-off times in the league's own time zone (`clock` in `data/api/leagues.json`), and
credits only the sources it used. "This week" comes first: every unscored game up to three days ahead (a game from before the build day
with no score is waiting for its result, never "next").
A nations' game page also says how the two met at World Cups since 1930 (`data/api/world-cups.json`, 336 games, made by `scripts/api/world-cups.mjs` from
openfootball/worldcup.json, public domain; make it again after a World Cup). West Germany is Germany; countries that are gone are left out.

**Live scores** (`/leagues/live.js`, the only script): on a page with games still to play, in a league SportScore covers (`sportscore` in
`data/api/leagues.json`; not Primeira Liga yet), and on the cup and international pages (`sportscore` in `data/api/tournaments.json`: all five,
AFCON qualifying under SportScore's `caf-africa-cup-of-nations`), the browser asks SportScore's free API once a minute for that league's games today and
writes each score and state ("Live · 2nd half", "Full time") into the row with the same two teams, within three days of today because a
schedule can be a day out (openfootball had LaLiga's 31 October games on 1 November); the poster moves to a game that is live; it stops
when they have all finished.
The live rows and the homepage show the match minute ("Live · 67'") from SportScore's match detail, one call per live game; without
it they show the half ("Live · 2nd half").
SportScore's terms ask for a visible link, so those pages say "Live scores powered by SportScore". The script names clubs with the same
function and aliases as `teams.mjs` (copied in at build time). A name the feed uses that makes a different id from ours is a club whose
live scores never show, so the names are checked against the feed itself: `node scripts/api/check-live-names.mjs` reads SportScore's
fixtures for a window of days and lists every name that is not a team of ours. On 17 November 2026 it found four, all promoted clubs
(Deportivo La Coruña, Le Havre, Troyes, Excelsior), now in `data/api/aliases.json` and `tests/api-league-live-names.test.ts`; the cups
and internationals were clean. Run it when a season starts or a competition is added. On 31 October 2026 goals showed on SportScore a median 0.2 min after ESPN
and final whistles 1.2 min after (each ±1 min). The site's CSP allows `connect-src https://sportscore.com` for this. Without the script the
page is still complete. A hidden team (Israel) has no row, so a game of theirs that SportScore sends is never shown.

## News and Following

**The setup** (`src/components/Onboarding.vue`, Salah, 2026-11-25): a first visit to Home by someone who follows nothing opens four
steps, and `/?setup=1` (linked from Following) opens them again: the leagues and cups you follow (Home then opens on the first), your
clubs (from those leagues and cups, or all leagues), national teams (from the internationals), and players (searched by name in every
league's `players.json`, the chosen leagues' first). Skip leaves everything as it was. All of it stays on the device: clubs and national teams join the
stars' list (`golboard.following`), with `golboard.leagues`, `golboard.players` and `golboard.setup` beside it. Following shows each
chosen player with their club, their goals when Wikipedia's top scorers list them, and their latest game with detail, from
`player-latest.json`.

`npm run api:fetch` also downloads the three football feeds into `data/news/` (a feed that fails keeps its saved copy), and `api:build`
turns them into `api/v1/news.json` (`scripts/api/news.mjs`; it never fails the build). Only the headline, a short plain-text summary, the
picture's address and the link are kept: a story is read on its publisher's site. The Guardian offers its feeds for personal,
non-commercial use; BBC's and ESPN's current terms were not confirmed (the BBC page reachable was a 2011 copy).

`api:fetch` also reads The Guardian's feed for each club that has one (`https://www.theguardian.com/football/<tag>/rss`, the tag per club in
`data/api/guardian-feeds.json`: 122 of the 156 clubs; found by trying the club's name as a tag and keeping a feed only when its stories are about the
club). The requests go three at a time with a pause between, because the Guardian rate-limits bursts; a club whose feed fails keeps its saved copy in
`data/news/club/`. Those tags are the Guardian's own, so a roundup ("European football: ...") appears under every club it covers.

A story is tagged with a club when the club's name, or a well-known short name ("Man Utd", "Spurs"), appears as whole words in the
headline, the summary or the feed's own tags. A short name that could mean two clubs ("United", "Manchester", "Madrid") is left out, so a
story may be missed but is not filed under the wrong club; a one-word name needs a capital letter ("Nice" the club, not "nice"). Stories
that only name a player are not tagged. The iPhone app has the same rules (`Golboard/Follow.swift`); the tests hold the same cases.

The homepage carries both too (`src/views/HomeView.vue`): its Headlines box shows the six newest stories from `api/v1/news.json` with an All /
Following switch (Following adds each followed club's own `news/<id>.json`), a star beside each club in its table follows the club, and the marked row and the poster's first game are a followed club's
(Juventus, the old fixed favourite, only while nothing is followed). Serie A's rows come from football-data's own names ("Inter", "Como 1907"), so
`src/data/clubid.ts` gives each the site's id (the rule of `teams.mjs`; a test holds the real feed's 20 names against the API's 20 ids).

`pages.mjs` also writes `/news/` (every headline, with an All / Following switch) and `/following/` (pick clubs; their league and European games from
`api/v1/today.json`; their headlines), and puts a star beside each club in the league tables and a Follow button on each club page.
`/leagues/follow.js`, served from the site itself so the CSP needs nothing new, keeps the followed clubs on the device
(`localStorage` key `golboard.following`, a list of team ids). The headlines are only as fresh as the last build, as is everything else
on these pages.


### Hide scores (spoiler-free)

A club's scores can be hidden until tapped (Salah, 2026-11-14: "spoiler-free mode (scores hidden until tapped, per team)"). A club page's
**Hide scores** button, or the switch beside each followed club on `/following/`, adds the club to `golboard.hideScores` (localStorage, kept
on the device). Then, on every page that shows the club's games, a played or live game gives way to a **Show** button: the league, club, news and
Following pages (`hideScript()` in `scripts/api/pages.mjs`, folded into `follow.js`), and the homepage's poster, round list and headlines
(`src/views/HomeView.vue`, `src/data/hide.ts`). A club page also covers the club's place, record and form. A game shown stays shown for the
visit (`golboard.shown`, sessionStorage), on any page. A kick-off time is never covered. The league tables are not covered.

The homepage is built with Serie A's result already in its HTML, so a small script in the page's head (`HIDE_GUARD`, allowed by its hash)
marks a device that hides any club, and the homepage keeps every score out of sight until it has read which. The poster keeps the score's
shape (a faded "?–?") with a **Show score** button under it.

## Where it comes from, and how we know it is right

- **Results and fixtures:** [openfootball/football.json](https://github.com/openfootball/football.json), public domain (CC0), free for any
  use including an app. It is kept by volunteers and runs behind: on 2026-10-31 the 2026-27 results stopped at 2026-09-20.
  `meta.json` says so per league (`lastResult`), so a page can say "results up to 20 Sep" rather than present a stale table as current.
- **Recent results:** English Wikipedia's season pages (CC BY-SA 4.0), whose results grids volunteers fill in within hours
  (`scripts/api/fetch-wikipedia.mjs` saves the grid and its revision to `data/wikipedia/`; `scripts/api/wikipedia.mjs` reads it). A
  grid score fills a league game openfootball has not scored yet, and only a game dated before the build day, because editors update the
  grid while games are on. It never replaces a score openfootball has: where the two differ, `meta.json` lists it under the league
  season's `wikipedia.disagreements`, with the revision used and how many games it filled. A club the grid names that we cannot map stops
  the build until it gets an alias. On 31 October 2026 this filled 254 games (results up to 25-30 October instead of 20 September); 139 of
  them could be paired with SportScore's results and all 139 agreed. The reader reproduces all 3,016 official 2025-26 scores from the
  grids (`tests/api-wikipedia.test.ts`). Pages that use this data credit Wikipedia under CC BY-SA.
- **League leaders:** the "Season statistics" section of the same Wikipedia pages (`scripts/api/leaders.mjs`): the top-scorers table on
  all eight, clean sheets on six (La Liga's Zamora table is a ratio, so it is not used; the Eredivisie page has none).
  Copied as the page gives them, ties and all; a closing row such as "Six players" names no one and is left out; a table we cannot read
  gives no list rather than a wrong one, and never stops the build.
  The fetch keeps the section with the season page's own revision, even when the grid comes from a template. On 25 November 2026 La
  Liga's 11 rows equalled laliga.com's and the Bundesliga's top ten equalled bundesliga.com's (`tests/api-leaders.test.ts` holds the
  eight sections of that day). The pages trail the leagues by up to a few weeks (Primeira Liga's said 2 November), so each list shows its
  own "up to" date.
- **Kick-off times not yet in openfootball** (2026-12-05: today.json had no time for any Serie A, La Liga, Bundesliga, Ligue 1 or
  Primeira Liga game of the weekend, so the app could only say "Today"): `scripts/api/fetch-kickoffs.mjs` asks ESPN's scoreboard (the
  same feed and terms as the game detail below) only for the league days around a date on which openfootball has a game with no time and
  no score, from yesterday to ten days ahead, and keeps each answered day for 12 hours in `data/espn/kickoffs.json`, so a build asks only
  what is new (about 60 league days on a first run, none on the next build). `build.mjs` then gives such a game ESPN's time in the league's
  own clock and ESPN's day as its date (openfootball often dates a whole untimed matchday on the Saturday), so `kickoff` still starts with
  `date` and `time`; the id stays. A time openfootball has is never replaced, and a played game is never touched. Checked on 2026-12-05:
  every game of today.json had a kick-off (it had none for those five leagues).
  **With a `BZZOIRO_TOKEN`** in the build's environment (a free token from sports.bzzoiro.com; Netlify's site settings, never the repo)
  the same step asks Bzzoiro instead and ESPN not at all: its licence (v4.0) allows showing the data in our own app and site. One request
  for its league list, then one per league over the whole window (its events list takes a date range); leagues are matched by country
  and name, and one it does not have is named in the build log. Only the events list is read (no odds, no predictions). The token is sent
  only in the Authorization header and never written anywhere.
- **Brazil's Série A, Turkey's Süper Lig and Chile's Liga de Primera** (`br-1`, `tr-1`, `cl-1`; Salah, 2026-12-05: "Add that and
  Chile"): openfootball has no Chile, no Turkey 2026-27 and a Brazil months behind, so their games come from Bzzoiro
  (sports.bzzoiro.com; its API Data Licence v4.0 allows showing the data in our own site and app, not re-serving it raw).
  `scripts/api/fetch-bzzoiro.mjs` (needs `BZZOIRO_TOKEN`) asks each league for its current season, then that season's games page by page,
  and saves them in openfootball's shape under `data/bzzoiro/<season>/<league>.json`: git-ignored, kept in Netlify's build cache with
  `data/espn`. `build.mjs` reads them like openfootball files (`source: "bzzoiro"`, credited on the pages and in meta.json). A season is
  named by its years: `2026` for Brazil and Chile (calendar-year seasons), `2026-27` for Turkey; `competitions.json` lists each league's own
  seasons and `current`. The kick-off comes with each game, in the league's own clock. Clubs: every Bzzoiro and SportScore name of the three
  leagues was checked against our ids on 2026-12-06 (state suffixes such as "Botafogo - RJ" and a few spellings are aliases); Brazil's
  Vitória is "Vitória - BA" (`vitoria-ba`), since "Vitória" is Portugal's Vitória de Guimarães here, and Chile's "Everton CD" is Everton de
  Viña del Mar only on Chile's pages (leagues.json `liveAliases`), never the Premier League's Everton. Not yet for these three: table zones,
  top scorers (no Wikipedia page read), squads and game detail (no ESPN).
- **This season's goals** (`api/v1/goals/<season>.json` and each competition's `goals.json`, PR #115's shape; overnight queue,
  2026-12-06): from Bzzoiro's match incidents for every league with a `bzzoiro` id. `scripts/api/fetch-bzzoiro-goals.mjs` lists each
  league's finished games of its current season (again after six hours), then fetches each game not saved yet, newest first, at most 150 a
  build (`BZZOIRO_GOALS_MAX`): its incidents and its lineups (for the full names), saved reduced in `data/bzzoiro/goals/<season>/<event>.json`
  (git-ignored, Netlify's cache). A game is fetched once. Where Bzzoiro has a competition's season, its goals take the place of ESPN's in
  the goals files (`source: "bzzoiro"`). Checked on the archive's 471 games of four leagues (2026-12-06): every club reached our ids, and
  the goals added up to the full-time score in every game (a list read mid-game can be a goal short, so the score is the incidents' own).
  Brazil and Chile's goals are in `goals/2026.json`, their season.
- **Game detail (lineups, timeline, shots, touch zones):** ESPN's football feeds, read by `scripts/api/fetch-espn.mjs` and reduced
  to our own small summary by `scripts/api/espn.mjs`. **Salah's decision, 25 November 2026: use them while golboard has no customers.**
  ESPN's terms (Disney's Terms of Use) allow personal, non-commercial use only and forbid automated access and public display without
  written permission; the feeds are undocumented and can change or close. So: only the build asks, never a visitor's browser; one
  scoreboard per league per day for the last three days, then each finished game once, six hours after kick-off, at most 40 a run;
  betting blocks are dropped; we publish our summary (counts by zone, shots), never the feeds. The Pages workflow keeps `data/espn`
  between runs so each run asks only for new games, and so does Netlify, through a build plugin of our own
  (`netlify/plugins/espn-cache`, Netlify's build cache). Each game file links to ESPN's page for it. Checked on 25 November 2026: in
  Juventus 4-0 Venezia the shots per side (13 and 13) and Venezia's expected goals (0.83) equal ESPN's own box score; the goals in the
  timeline equal the score in every game read. Eredivisie and Primeira Liga shots carry no expected goals.
  **The season's older games** (Salah, 2026-11-28, "Do both"): each build fetched only the last three days, so games before about
  25 November had no game page. Both builds now also walk every competition back through the season (`ESPN_HISTORY`, the season's first day): one list of a
  competition's games, then each game not saved yet, at most `ESPN_HISTORY_MAX` a run (100), remembering what is done in
  `data/espn/history.json`; after that it asks nothing more. **Which build fetches what (2026-12-16):** Netlify's free plan has 300
  build minutes a month and stops building when they run out, and the minutes of the Pages build are free. So the Pages build
  (`api-pages.yml`: 300 games a run) fetches everything, the competitions kept for the goals index only among them, and the app
  reads that copy first. Netlify's build sets `ESPN_GOALS_ONLY=off` (`netlify.toml`): it asks nothing about those competitions and
  leaves their goals out of its index, since the site shows none of them. Before this, one Netlify build spent 5 of its 8 minutes
  on 100 of their old games with 631 left, while the Pages copy had no older games at all and dated 37 games on the fixture's day.
  A goals-only competition is saved from its summary alone (no plays): it has no game page to show shots on.
- **A second witness:** a score Wikipedia's grid filled in that ESPN's game contradicts is not used; the game waits for openfootball
  and `meta.json` names it (`espn.overruled`). On 23 November 2026 the grid said Juventus 0-10 Venezia for a 4-0, and the table had
  counted it. On Netlify, whose builds keep no ESPN data between runs, the witness sees only the last three days, so that
  score is also put right in `data/api/corrections.json` (2026-27), citing ESPN's match page.
- **Tournaments:** English Wikipedia pages (CC BY-SA 4.0), one match box per game with the date, the kick-off (a local time with its
  UTC offset, or Central European time for UEFA's) and the score (`scripts/api/tournament.mjs`; `data/api/tournaments.json` names the
  pages and what each one's headings mean). A tournament's pages are saved together or not at all, so a table never mixes two days. A score on a game dated the build day or later is not used yet. Group
  tables use CAF's rules: points, then head-to-head points, goal difference, goals and away goals, then overall goal difference and goals.
  A host (Kenya, Tanzania, Uganda) is in the finals already; its group sends the host and the best of the rest. On 14 November 2026 our
  Group A matched Wikipedia's own table, and later all twelve did; all 72 Champions League scores equal Wikipedia's separate results grid;
  Nations League groups A4, B1, B2 and B4 match the order Wikipedia's editors typed (`tests/api-tournament.test.ts`). UEFA's league
  phases use UEFA's in-season rules: points, goal difference, goals, away goals, wins, away wins.
- **Teams never shown:** `data/api/tournaments.json` `hide` (Israel: the national team, and clubs by their flag). Their rows and games
  are left out; every other team's record still counts its games against them, so places and zones stay true.
- **Tables are computed, never copied**, with each league's own tie-break rules (`data/api/leagues.json`) and any points a league took
  away (`data/api/adjustments.json`, each with its reason and source).
- **Checked against the official record** (`tests/api.test.ts`): for 2025-26, all 3,016 league scores equal the official results, and all
  eight final tables equal the official tables in order, games, goals and points. Four scores openfootball had missing or wrong are put
  right in `data/api/corrections.json`, each citing its source; a correction the source no longer needs stops the build.
- **Nothing broken is published:** a build checks every season (duplicate ids, a team playing itself, impossible scores, unknown teams)
  and writes nothing if any check fails, so the last good API stays up. A download that fails keeps the saved copy.

## Not here yet

- The AFCON finals (Kenya, Tanzania and Uganda, from 19 June 2027): groups, then a knockout bracket.
- The cups and AFCON in the app's home league choices; the cups' knockout rounds. (`today.json` has their games since 14 November 2026,
  under the tournament's id; the app skips an id it does not know.)

- Same-day and live results: SportScore's free API (attribution required, measured against ESPN on 31 October) or football-data.org once
  its terms for apps are confirmed.
- A schedule: a job that rebuilds every 30 minutes on match days. Netlify's free build minutes are too few for that, so it will publish
  from a separate place.
- Live minute-by-minute scores (licensed by the leagues), club crests and league logos (trademarks).
