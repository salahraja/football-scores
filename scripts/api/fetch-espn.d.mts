export function fetchMatches(opts?: { out?: string; season?: string; now?: Date; days?: number; ids?: string[]; max?: number; backfill?: number;
  history?: { from: string; max: number; until?: string; days?: number } | null; catchUp?: number; light?: boolean; goalsOnly?: boolean; stopAfter?: number;
  fetchFn?: (url: string, init?: unknown) => Promise<{ ok: boolean; status: number; json: () => Promise<any> }>; wait?: () => Promise<void> }):
  Promise<{ saved: string[]; kept: string[]; later: number; backfilled: string[]; stopped?: string; history?: { saved: string[]; done: string[]; later: number } }>;
export function espnOnly(): { id: string; espn: string; name: string }[];
export const HIDDEN: RegExp;
/** One run's settings from the command line, then the environment (ESPN_HISTORY, ESPN_HISTORY_MAX, ESPN_GOALS_ONLY). */
export function options(argv?: string[], env?: Record<string, string | undefined>):
  { season: string; days: number; light: boolean; goalsOnly: boolean; history: { from: string; max: number; until?: string } | null };
