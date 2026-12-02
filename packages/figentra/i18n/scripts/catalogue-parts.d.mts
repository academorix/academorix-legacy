export interface PartSpec {
  prefixes: string[];
  keys: Record<string, number>;
}
export interface PartsConfig {
  parts: Record<string, PartSpec>;
}
export function readPartsConfig(pkgDir: string): PartsConfig;
export function mainPath(pkgDir: string, lang: string): string;
export function partPath(pkgDir: string, lang: string, part: string): string;
export function inPart(key: string, spec: PartSpec): boolean;
export function languageOfFile(rel: string): string | null;
export function readParts(pkgDir: string, lang: string): Record<string, Record<string, string>>;
export const LOCALE_INDEX: string;
export function flattenNamespace(
  value: unknown,
  prefix: string,
  out?: Record<string, string>,
): Record<string, string>;
export function readModuleNamespaces(pkgDir: string, lang: string): Record<string, string>;
export function readCatalogue(pkgDir: string, lang: string): Record<string, string>;
