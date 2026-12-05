export interface Goal { date: string; game: string; minute: string; kind: "goal" | "penalty" | "own-goal"; team: string; against: string;
  player: string | null; name: string | null; assist: string | null; assistName: string | null }
export function goalsIndex(files: Map<string, unknown>, matches: unknown[]): { goals: Goal[]; short: string[] };
