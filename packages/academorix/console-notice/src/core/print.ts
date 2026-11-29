import type { ConsoleNoticeEnvironment, ConsoleNoticeOptions, ConsoleSink } from "#contracts";

import { buildConsoleNotice } from "#core/build";

/** The once-per-page-load mark, shared by every copy of this package on the page. */
const PRINTED = Symbol.for("academorix.console-notice.printed");

const pageConsole = (): ConsoleSink | undefined =>
  typeof window === "undefined" ? undefined : globalThis.console;

/**
 * Prints the notice in the browser's developer console, once per page load, in a production build.
 * Returns whether it printed. It never throws and never blocks: it is a warning, not a control (the
 * controls are the content security policy, a session cookie scripts cannot read and short sessions).
 */
export function printConsoleNotice(
  options: ConsoleNoticeOptions,
  environment: ConsoleNoticeEnvironment = {},
): boolean {
  try {
    if (options.production !== true) return false;
    const scope = environment.scope ?? globalThis;
    if (Reflect.get(scope, PRINTED) === true) return false;
    const sink = environment.console ?? pageConsole();
    if (!sink || typeof sink.log !== "function") return false;
    // Marked before printing: a console that throws half way is not asked again.
    Reflect.set(scope, PRINTED, true);
    for (const call of buildConsoleNotice(options)) sink.log(...call);
    return true;
  } catch {
    // A console that cannot take it gets nothing broken: the notice is only a courtesy.
    return false;
  }
}
