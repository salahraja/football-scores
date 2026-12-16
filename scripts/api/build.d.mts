// validate takes data that may be broken: that is its job, so its input is loose.
export function validate(season: { matches: Array<Record<string, any>> }, teams: Record<string, string>): string[];
export function build(opts?: { input?: string; wikipedia?: string; espn?: string; bzzoiro?: string; bzzoiroGoals?: string; out?: string; seasons?: string[]; now?: string; mutate?: (season: any) => void; goalsOnly?: boolean }): { files: number; competitions: number };
export function leadersFile(stats: { revid: number; text: string } | null, teams: Record<string, string>): {
  source: { name: string; url: string; licence: string };
  goals: { asOf: string | null; rows: Array<{ rank: number; player: string; club: string; team: string | null; value: number }> } | null;
  cleanSheets: { asOf: string | null; rows: Array<{ rank: number; player: string; club: string; team: string | null; value: number }> } | null;
} | null;
export function gameFiles(dir: string, matches: Array<Record<string, any>>, teams: Record<string, string>, overruled?: string[], hidden?: Set<string>):
  { files: Map<string, Record<string, unknown>>; report: { games: number; unknown: string[]; disagree: string[] } } | null;
export function witness(merged: Array<Record<string, any>>, unmerged: Array<Record<string, any>>, dir: string): { matches: Array<Record<string, any>>; overruled: string[] };
export function playersFile(dir: string, teams: Record<string, string>): { source: { name: string; url: string }; players: Array<{ id: string; name: string; team: string; number: number | null; position: string | null }> } | null;
export function latestByPlayer(files: Map<string, any>, matches: Array<Record<string, any>>, teams: Record<string, string>): Record<string, { game: string; date: string; title: string; touches: number; shots: number; goals: number }>;
export function bzzoiroResults(dir: string, league: { id: string; names?: Record<string, string> }, season: string): Array<{ id: number; kickoff: string; home: string; away: string; ft: number[] }>;
export function movedGames(matches: Array<Record<string, any>>, dir: string, tz?: string): Array<Record<string, any>>;
export function fillFromBzzoiro(matches: Array<Record<string, any>>, results: Array<{ kickoff: string; home: string; away: string; ft: number[] }>, tz?: string):
  { matches: Array<Record<string, any>>; filled: number; overruled: string[] };

/** Which Bzzoiro id is which of our clubs and leagues, for api/v1/crests.json. */
export function crestIds(lists: Record<string, { games?: Array<Record<string, unknown>> }> | null | undefined,
  leagues: Array<{ id: string; bzzoiro?: number; names?: Record<string, string> }>,
  teams: Map<string, Record<string, string>>): { teams: Record<string, number>; leagues: Record<string, number> };
