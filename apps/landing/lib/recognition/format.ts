/**
 * Dates of the certificate check, in the page's language with Latin digits (the landing's rule).
 * Pure, so the node test can run it. A day (`2026-11-02`) is a calendar date: it prints as that day
 * whatever the visitor's time zone. "Checked" is a moment: it prints in the platform's time zone
 * (Gulf Standard Time), the one every academy and the support team work in.
 */
const RIGHT_TO_LEFT_COMMA = new Set(["ar", "fa", "ur"]);

/** English is day first here ("2 Nov 2026", the board), not the US order `Intl` picks for `en`. */
const tagOf = (htmlLang: string) => `${htmlLang === "en" ? "en-GB" : htmlLang}-u-nu-latn`;

/** `2026-11-02` → `2 Nov 2026`. An unreadable day gives an empty string. */
export function formatDay(day: string, htmlLang: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat(tagOf(htmlLang), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(at);
}

/** `Sat 14 Nov 2026, 10:42`: a weekday, the day and the time of day, 24 hours. */
export function formatMoment(at: Date, htmlLang: string): string {
  const tag = tagOf(htmlLang);
  const zone = "Asia/Dubai";
  const weekday = new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: zone }).format(at);
  const date = new Intl.DateTimeFormat(tag, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: zone,
  }).format(at);
  const time = new Intl.DateTimeFormat(tag, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: zone,
  }).format(at);
  const comma = RIGHT_TO_LEFT_COMMA.has(htmlLang.split("-")[0] ?? "") ? "، " : ", ";
  return `${weekday} ${date}${comma}${time}`;
}
