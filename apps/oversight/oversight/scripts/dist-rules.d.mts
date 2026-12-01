export const FIXTURE_ONLY: readonly string[];
export const DEMO_ONLY: readonly string[];
export const DEMO_PUBLIC_FILES: readonly RegExp[];
export function isDemoPublicFile(relative: string): boolean;
export function mockFlags(
  env: Readonly<Record<string, string | undefined>>,
  argv?: readonly string[],
): string[];
export function productionFindings(input: {
  scripts: readonly { name: string; text: string }[];
  publicFiles: readonly string[];
  html: string;
  build: { id?: string; mode?: string } | null;
  flags: readonly string[];
  demoPhrases?: readonly string[];
}): string[];
