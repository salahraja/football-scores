type Seasons = Record<string, Record<string, { overdue: number; lastResult: string | null }>>;
export function check(meta: { leagues: Seasons; tournaments?: Seasons }): string[];
/** One line when the build is older than `hours` (or has no usable time); empty when it is recent. */
export function built(meta: { generatedAt?: string }, now?: Date, hours?: number): string[];
