// Types for freshness.mjs (the stale-data alarm), so the /api/fresh function and the tests are type-checked against it.
export interface Verdict { ok: boolean; ageHours: number | null; limitHours: number; matchDay: boolean; generatedAt: string | null; reason: string }
export interface SiteVerdict extends Verdict { site: string }
export const LIMIT_HOURS: { matchDay: number; otherDay: number };
export const SITES: { netlify: string; pages: string };
export function isMatchDay(today: unknown, now: Date): boolean;
export function verdict(meta: unknown, today: unknown, now: Date): Verdict;
export function checkSite(site: string, base: string, now?: Date, get?: typeof fetch): Promise<SiteVerdict>;
export function checkAll(now?: Date, get?: typeof fetch): Promise<SiteVerdict[]>;
export function report(results: SiteVerdict[]): string;
