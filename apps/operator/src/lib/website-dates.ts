/*
 * Dates on the Website pages, as the boards write them: "10 Nov" for a day, "21 Oct 15:12" for a
 * moment, "Today 09:20" for one today, all in Dubai time (the platform's clock). Pure: the caller
 * passes the language's formatter and the word for "today".
 */

export const DUBAI = "Asia/Dubai";

type Format = {
  date(value: Date | number | string, options?: Intl.DateTimeFormatOptions): string;
  time(value: Date | number | string, options?: Intl.DateTimeFormatOptions): string;
};

/** "10 Nov": the day, then the short month, in every language (the formatter's own order may be month first). */
export const shortDay = (format: Format, at: string): string =>
  `${format.date(at, { day: "numeric", timeZone: DUBAI })} ${format.date(at, { month: "short", timeZone: DUBAI })}`;

const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: DUBAI });

/** "21 Oct 15:12", or `today(time)` when the moment is on today's date in Dubai. */
export function moment(
  format: Format,
  at: string,
  today: (time: string) => string,
  now: Date = new Date(),
): string {
  const time = format.time(at, { hourCycle: "h23", timeZone: DUBAI });
  return dayKey(new Date(at)) === dayKey(now) ? today(time) : `${shortDay(format, at)} ${time}`;
}
