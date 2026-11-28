/*
 * The pure half of the hirer-contact retention (hire-contact-retention.ts; V7, ACA-749). CTO decision 26 Nov 2026: an
 * outside hirer's name, email and phone are kept 24 months from the end of the hire, then cleared by a daily job; the
 * booking, the quote and every amount stay. The job's first run is a dry run that only logs the counts; the backlog
 * (the backfill) is cleared from the next run on. No I/O here, so plain vitest runs it.
 */

/** How long an outside hirer's contact is kept after the hire ends (CTO decision, 26 Nov 2026). Not an academy setting. */
export const HIRE_CONTACT_RETENTION_MONTHS = 24;

/** What a cleared row shows in its required name and email columns (organisation and phone become empty). */
export const CLEARED_NAME = "[removed]";
export const CLEARED_EMAIL = "removed@removed.invalid";

/** Quote statuses with no way out: the quote is closed. */
export const CLOSED_QUOTE_STATUSES = ["accepted", "declined", "expired", "replaced"] as const;
/**
 * Quote statuses still being worked on. Expiry is lazy (a lapsed quote becomes `expired` only when somebody reads it),
 * so an open quote whose validity ended is ABANDONED, and its clock starts at the end of its validity.
 */
export const OPEN_QUOTE_STATUSES = ["draft", "sent", "viewed"] as const;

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
  status: string;
  /** The last change: for a closed quote, the moment it closed. */
  updatedAt: Date;
  validUntil: Date;
  /** The hire's end; null for a sponsorship, a group deal or another one-off. */
  endsAt: Date | null;
}

/**
 * When a quote's retention clock starts, or null while it never runs out (an unknown status). A quote that names a hire
 * window is never cleared before the hire has ended (the CTO's "from hire end"). Beside that: a closed quote counts from
 * when it closed, or from the end of its validity if that is earlier (an `expired` quote is settled lazily, so its last
 * change is a later read, not the lapse); an open quote counts from the end of its validity, so one still inside its
 * validity never runs out.
 */
export function quoteClockStart(q: QuoteClockInput): Date | null {
  let from: Date;
  if ((CLOSED_QUOTE_STATUSES as readonly string[]).includes(q.status))
    from = q.updatedAt < q.validUntil ? q.updatedAt : q.validUntil;
  else if ((OPEN_QUOTE_STATUSES as readonly string[]).includes(q.status)) from = q.validUntil;
  else return null;
  return q.endsAt && q.endsAt > from ? q.endsAt : from;
}

/** Is this quote's hirer contact due to be cleared at `now`? */
export function quoteContactDue(q: QuoteClockInput, now: Date): boolean {
  const start = quoteClockStart(q);
  return start !== null && start < contactCutoff(now);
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
