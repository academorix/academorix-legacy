export const LANGUAGES: string[];
export function pluralCategories(code: string): string[];
export function checkCatalogue(
  en: Record<string, string>,
  catalogue: Record<string, string>,
  code: string,
): { errors: string[]; covered: number; missing: string[] };
export function percentOf(covered: number, total: number): number;
export function arabicGlossaryProblems(message: string): string[];
