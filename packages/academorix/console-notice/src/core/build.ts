import { HIRING_LINE, type ConsoleNoticeCall, type ConsoleNoticeOptions } from "#contracts";

import { MARK_LINES, TILE, VOLT } from "#core/notice.generated";
import { resolveNoticeText } from "#core/text";

const TEXT_FONT = 'system-ui,-apple-system,"Segoe UI",sans-serif';

/** One cell run of the mark: the tile behind it, the run's colour in front. */
const markStyle = (colour: string | null): string =>
  `font-size:12px;line-height:1.15;background:${TILE};color:${colour ?? TILE}`;
/** "STOP." on a branded page: volt on graphite, large, bold, italic. */
const STOP_BRAND = `font:italic 800 44px/1.2 "Barlow Condensed",${TEXT_FONT};color:${VOLT};background:${TILE};padding:2px 16px;border-radius:6px`;
/** "STOP." on a white label: the same size and weight in the console's own colour. */
const STOP_PLAIN = `font:italic 800 44px/1.2 ${TEXT_FONT}`;
const BODY = `font:400 14px/1.5 ${TEXT_FONT}`;
const SMALL = `font:400 12px/1.6 ${TEXT_FONT}`;

/** Text inside a format string: a `%` prints as itself, never as a directive. */
export const escapeFormat = (text: string): string => text.replace(/%/g, "%%");

/** The mark as one call: each line's runs, each run styled on the tile. */
const markCall = (): ConsoleNoticeCall => {
  const format = MARK_LINES.map((runs) =>
    runs.map(([text]) => `%c${escapeFormat(text)}`).join(""),
  ).join("\n");
  const styles = MARK_LINES.flatMap((runs) => runs.map(([, colour]) => markStyle(colour)));
  return [format, ...styles];
};

/**
 * The `console.log` calls of the notice, in order: the mark (branded pages), "STOP.", the warning,
 * and the hiring line (branded website and help centre). Only fixed words: nothing about the visitor,
 * the page or the academy is ever part of it. A console that ignores `%c` still shows every word.
 */
export function buildConsoleNotice(options: ConsoleNoticeOptions): ConsoleNoticeCall[] {
  const brand = options.brand !== false;
  const text = resolveNoticeText(options.locale);
  const calls: ConsoleNoticeCall[] = [];
  if (brand) calls.push(markCall());
  calls.push([`%c${escapeFormat(text.stop)}`, brand ? STOP_BRAND : STOP_PLAIN]);
  calls.push([`%c${escapeFormat(text.warning)}`, BODY]);
  if (brand && options.hiring === true) calls.push([`%c${escapeFormat(HIRING_LINE)}`, SMALL]);
  return calls;
}
