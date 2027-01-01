export interface WorldCupMeeting { year: number; stage: string; home: string; away: string; score: [number, number]; end: string }
export function stage(round: string, group?: string): string;
export function reduce(year: number, matches: unknown[], codes: Map<string, string>): unknown[][];
export function worldCupMeetings(one: string, other: string): WorldCupMeeting[];
