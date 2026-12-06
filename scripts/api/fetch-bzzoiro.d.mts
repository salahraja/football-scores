export type BzzoiroLeague = { id: string; bzzoiro?: number; tz: string; name?: string; names?: Record<string, string> };
export function seasonLabel(s: { name?: string; start_date?: string | null; end_date?: string | null } | null): string | null;
export function toSeason(events: any[], league: BzzoiroLeague, name: string): { name: string; source: "bzzoiro"; matches: any[] };
export function fetchBzzoiroSeasons(opts: { out: string; token?: string; leagues?: BzzoiroLeague[];
  fetchFn?: (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>; wait?: (ms: number) => Promise<void>; now?: Date }):
  Promise<{ saved: string[]; failed: string[] }>;
