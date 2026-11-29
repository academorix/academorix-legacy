/** Types and constants of @academorix/console-notice: no runtime behaviour beyond constants. */

/** The warning's words in one language (catalogue keys `common.consoleNotice.stop` / `.warning`). */
export interface NoticeText {
  readonly stop: string;
  readonly warning: string;
}

export interface ConsoleNoticeOptions {
  /**
   * True only in a production build (`import.meta.env.PROD`, `NODE_ENV === "production"`). A
   * development build prints nothing.
   */
  readonly production: boolean;
  /** The page's language (`<html lang>`). A language without its own words prints English. */
  readonly locale?: string | null;
  /**
   * False on a white-label academy site: the warning only, without the mark, the brand's colours or
   * the hiring line. Default true.
   */
  readonly brand?: boolean;
  /** The website and the help centre only: one closing hiring line in English. Default false. */
  readonly hiring?: boolean;
}

/** The smallest console the notice needs. */
export interface ConsoleSink {
  log: (...data: unknown[]) => void;
}

/** Where the notice prints. Tests pass their own; the page uses its console and `globalThis`. */
export interface ConsoleNoticeEnvironment {
  /** Default: the page's console (and nothing at all outside a browser). */
  readonly console?: ConsoleSink;
  /** Holds the once-per-page-load mark. Default: `globalThis`. */
  readonly scope?: object;
}

/** One `console.log` call: a format string with `%c` directives, then one style per directive. */
export type ConsoleNoticeCall = readonly [format: string, ...styles: string[]];

/**
 * The closing line of the website and the help centre (never inside the product, never on a white
 * label). English on every page by the owner's decision (ACA-2865).
 */
export const HIRING_LINE =
  "Who's in? You are. We're hiring engineers who love the game → academorix.com/careers";
