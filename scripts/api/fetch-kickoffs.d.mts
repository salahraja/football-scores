export type LeagueDay = { league: string; espn: string; date: string };
export type EspnKickoff = { espn?: string; bzzoiro?: string; kickoff: string; home: string; away: string; round?: number };
export function untimed(opts: { dir: string; leagues?: { id: string; espn?: string; openfootball?: string }[]; now?: Date; days?: number; all?: boolean }): LeagueDay[];
export function fetchKickoffs(opts: { out: string; days: LeagueDay[]; fresh?: number; fetchFn?: (url: string, init?: unknown) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
  wait?: (ms: number) => Promise<void>; now?: Date }): Promise<{ asked: number; games: number; failed: string[] }>;
export function fillKickoffs<M extends { date: string; time: string | null; kickoff: string | null; home: string; away: string }>(matches: M[], espn: EspnKickoff[], tz: string): M[];
export function savedKickoffs(file: string, league: string): EspnKickoff[];
export function kickoffSource(env?: Record<string, string | undefined>): "bzzoiro" | "espn";
export function bzzoiroLeagues(theirs: { id: number; name: string; country: string; is_women?: boolean }[], ours?: { id: string; name: string; country: string }[]): { ids: Record<string, number>; unmatched: string[] };
export function fetchKickoffsBzzoiro(opts: { out: string; days: LeagueDay[]; token?: string; leagues?: { id: string; name: string; country: string }[];
  fetchFn?: (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>; wait?: (ms: number) => Promise<void>; now?: Date; fresh?: number }):
  Promise<{ asked: number; games: number; failed: string[]; unmatched: string[] }>;
