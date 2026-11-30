import type { AppMode, ConfigProblem } from "./config.function";

/*
 * What the page does when the build's configuration is wrong (`lib/config.ts`). Pure: `config-failure.ts` draws it,
 * `config-failure.test.ts` runs it.
 *
 *   production   any problem stops the app before the first render and names the variable: a wrong API address or
 *                map style is a deployment mistake to see at once, never one to guess around in front of an official;
 *   demo         only a mode word that is neither `demo` nor `production` stops it (a typo of `production` must not
 *                quietly become a demo on a real address); any other problem leaves the default standing.
 */
export function mustStop(problems: readonly ConfigProblem[], mode: AppMode): boolean {
  return mode === "production"
    ? problems.length > 0
    : problems.some((p) => p.reason === "unknown_mode");
}

export interface FailureRow {
  /** The variable's name: never its value (a wrong value may be a key pasted by mistake). */
  variable: string;
  /** The catalogue key that says what is wrong with it. */
  reasonKey: `oversight.configFailure.reason.${ConfigProblem["reason"]}`;
}

export function failureRows(problems: readonly ConfigProblem[]): FailureRow[] {
  return problems.map((p) => ({
    variable: p.variable,
    reasonKey: `oversight.configFailure.reason.${p.reason}`,
  }));
}
