export type LeagueDay = { league: string; espn: string; date: string };
export type EspnKickoff = { espn: string; kickoff: string; home: string; away: string };
export function untimed(opts: { dir: string; leagues?: { id: string; espn?: string; openfootball?: string }[]; now?: Date; days?: number }): LeagueDay[];
export function fetchKickoffs(opts: { out: string; days: LeagueDay[]; fresh?: number; fetchFn?: (url: string, init?: unknown) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
  wait?: (ms: number) => Promise<void>; now?: Date }): Promise<{ asked: number; games: number; failed: string[] }>;
export function fillKickoffs<M extends { date: string; time: string | null; kickoff: string | null; home: string; away: string }>(matches: M[], espn: EspnKickoff[], tz: string): M[];
export function savedKickoffs(file: string, league: string): EspnKickoff[];
