export const RULES: [string, string][];
export function ratingFor(game: any, id: string): { rating: number; parts: [string, number][] } | null;
export function ratingsOf(game: any): Record<string, { rating: number; parts: [string, number][] }>;
