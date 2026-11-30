/*
 * The pure half of the hirer-contact retention (hire-contact-retention.ts; V7, ACA-749). CTO decision 26 Nov 2026: an
 * outside hirer's name, email and phone are kept 24 months from the end of the hire (its created date when it names
 * no end), then cleared by a daily job; the booking, the quote and every amount stay. The job's first run is a dry
 * run that only logs the counts; the backlog (the backfill) is cleared from the next run on. The audit records the
 * counts, never a value. No I/O here, so plain vitest runs it.
 */

/** How long an outside hirer's contact is kept after the hire ends (CTO decision, 26 Nov 2026). Not an academy setting. */
export const HIRE_CONTACT_RETENTION_MONTHS = 24;

/** What a cleared row shows in its required name and email columns (organisation and phone become empty). */
export const CLEARED_NAME = "[removed]";
export const CLEARED_EMAIL = "removed@removed.invalid";

/**
 * Was this hirer's contact cleared by the retention job? The wire answers it (`hirerRemoved` on a quote, `removed` on
 * an external customer), so a screen shows a translated "hirer removed" and never the stored placeholder.
 */
export function isClearedHirer(name: string): boolean {
  return name === CLEARED_NAME;
}

/** The instant before which a hire's end makes its contact due: `months` calendar months before `now` (UTC). */
export function contactCutoff(now: Date, months = HIRE_CONTACT_RETENTION_MONTHS): Date {
  const d = new Date(now.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last)); // 31 March minus one month is the end of February, not 3 March
  return d;
}

/** The fields of a quote the clock reads (the SQL in hire-contact-retention.ts says the same thing). */
export interface QuoteClockInput {
  createdAt: Date;
  validUntil: Date;
  /** The hire's end; null for a sponsorship, a group deal or another one-off. */
  endsAt: Date | null;
}

/**
 * When a quote's retention clock starts, as the CTO decision says: the end of the hire it names, or its created date
 * when it names none (a sponsorship, a group deal, another one-off).
 */
export function quoteClockStart(q: QuoteClockInput): Date {
  return q.endsAt ?? q.createdAt;
}

/**
 * Is this quote's hirer contact due to be cleared at `now`? Its clock ran out, and the quote is no longer open to its
 * hirer: an offer still inside its validity is never cleared under the hirer's eyes.
 */
export function quoteContactDue(q: QuoteClockInput, now: Date): boolean {
  return quoteClockStart(q) < contactCutoff(now) && q.validUntil < now;
}

/** Is an external booking's hirer contact due? Its clock starts when the hire ends (cancelled hires too). */
export function bookingContactDue(endsAt: Date, now: Date): boolean {
  return endsAt < contactCutoff(now);
}

/**
 * Is an external hire series' contact due? Once the series has been on file 24 months and none of its occurrences ends
 * inside the last 24 months (`lastEnd` is the latest occurrence's end, null when it has none).
 */
export function seriesContactDue(createdAt: Date, lastEnd: Date | null, now: Date): boolean {
  const cutoff = contactCutoff(now);
  return createdAt < cutoff && (lastEnd === null || lastEnd < cutoff);
}

/**
 * Whether a run of the job only counts (dry) or clears: the very first run is a dry run that logs the counts, every run
 * after a recorded dry run clears. A caller may ask for a dry run at any time (`explicit: true`), but nothing ever
 * clears before a dry run has been recorded, not even when the caller asks (`explicit: false`).
 */
export function runIsDry(explicit: boolean | undefined, hadDryRun: boolean): boolean {
  return explicit === true || !hadDryRun;
}

/** The counts one academy's clearing produced (never a value). */
export interface ClearedCounts {
  quotes: number;
  bookings: number;
  series: number;
}

/**
 * The audit line's changes for one academy's clearing: counts only, never a name, an address or a number (the CTO
 * decision: "the audit records the count, never a value"). Empty when nothing was cleared, so no line is written.
 */
export function clearedAuditChanges(
  c: ClearedCounts,
): { field: string; after: number; class: "internal" }[] {
  if (c.quotes + c.bookings + c.series === 0) return [];
  return [
    { field: "quotesCleared", after: c.quotes, class: "internal" },
    { field: "bookingsCleared", after: c.bookings, class: "internal" },
    { field: "seriesCleared", after: c.series, class: "internal" },
  ];
}
