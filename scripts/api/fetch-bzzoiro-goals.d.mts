export function reduceGame(e: any, incidents: any, lineups: any, league: { id: string; season: string }): any;
export function fetchBzzoiroGoals(opts: { out: string; token?: string; leagues?: any[]; max?: number;
  fetchFn?: (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>; wait?: (ms: number) => Promise<void>; now?: Date }):
  Promise<{ fetched: number; left: number; failed: string[] }>;
export function goalsFromBzzoiro(dir: string, leagues?: { id: string; tz?: string; names?: Record<string, string> }[]): Map<string, Map<string, { games: number; goals: any[] }>>;
export function assistsLeaders(goals: any[], names?: Record<string, string>): { asOf: string | null; rows: { rank: number; player: string; club: string; team: string; value: number }[] } | null;
export function bzzoiroFinished(dir: string): Map<string, { season: string; finished: number }>;
