export const PRODUCTION_SUFFIX: string;
export const DEMO_ONLY_PREFIXES: readonly string[];
export function isDemoOnlyKey(key: string): boolean;
export function catalogueForMode(
  catalogue: Readonly<Record<string, string>>,
  mode: "demo" | "production",
): Record<string, string>;
export function modeCatalogueProblems(catalogue: Readonly<Record<string, string>>): string[];
export function demoOnlyPhrases(
  catalogue: Readonly<Record<string, string>>,
  minLength?: number,
): string[];
export function isCatalogueFile(id: string): boolean;
export function isEnglishCatalogueFile(id: string): boolean;
