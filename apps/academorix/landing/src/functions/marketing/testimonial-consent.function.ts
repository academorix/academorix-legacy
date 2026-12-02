/**
 * The publishing guard for testimonials (ACA-124, CTO recommendation of 26 Nov).
 *
 * No quote or logo goes live without a signed consent on file. A testimonial item is drawn only
 * when it carries a complete consent record (the signed form's reference and a valid signing date
 * that is not in the future) or is marked `illustrative: true`; an illustrative item is drawn with a
 * visible "Illustrative" label. Anything else, including a Sanity document edited around the
 * Studio's validation, is dropped here before it reaches the page.
 *
 * The checklist editors follow is
 * `apps/academorix/docs/src/internal/policies/legal/testimonial-publishing-checklist.en.md`.
 */

/** A testimonial as it may arrive from Sanity or the snapshot: every field is checked, none trusted. */
export interface TestimonialCandidate {
  quote?: string | null;
  name?: string | null;
  role?: string | null;
  consent?: { reference?: string | null; signedOn?: string | null } | null;
  illustrative?: boolean | null;
}

/** Whether an item may be drawn, and how: as a real consented quote, as an illustration, or not at all. */
export type TestimonialStanding = "consented" | "illustrative" | "blocked";

/** One item the page may draw, with whether it needs the "Illustrative" label. */
export interface PublishableTestimonial<T> {
  item: T;
  illustrative: boolean;
}

const SIGNED_ON = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Today's date in UTC as `YYYY-MM-DD`. */
function isoDay(today: Date): string {
  return today.toISOString().slice(0, 10);
}

/**
 * Whether `signedOn` is a real calendar day written `YYYY-MM-DD` and not after `today` (UTC).
 *
 * @param signedOn - The signing date from the consent record.
 * @param today - The day the page is built or rendered.
 */
export function isSignedOnValid(signedOn: string | null | undefined, today: Date): boolean {
  const m = SIGNED_ON.exec(signedOn ?? "");
  if (!m) return false;
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(day.getTime()) || isoDay(day) !== signedOn) return false;
  return (signedOn as string) <= isoDay(today);
}

/**
 * Whether a consent record is complete: a reference of at least three characters and a valid
 * signing date that is not in the future.
 *
 * @param consent - The item's consent record, if any.
 * @param today - The day the page is built or rendered.
 */
export function hasSignedConsent(
  consent: TestimonialCandidate["consent"],
  today: Date = new Date(),
): boolean {
  if (!consent) return false;
  const reference = (consent.reference ?? "").trim();
  return reference.length >= 3 && isSignedOnValid(consent.signedOn, today);
}

/**
 * The standing of one item. `illustrative: true` wins over a consent record, so an item marked as
 * an illustration is always labelled as one; an item with neither is blocked.
 *
 * @param item - The testimonial to check.
 * @param today - The day the page is built or rendered.
 */
export function testimonialStanding(
  item: TestimonialCandidate | null | undefined,
  today: Date = new Date(),
): TestimonialStanding {
  if (!item || !item.quote?.trim()) return "blocked";
  if (item.illustrative === true) return "illustrative";
  return hasSignedConsent(item.consent, today) ? "consented" : "blocked";
}

/**
 * The items a page may draw, in their order, each with whether it carries the "Illustrative"
 * label. Blocked items are left out.
 *
 * @param items - The section's items (absent or `null` reads as none).
 * @param today - The day the page is built or rendered.
 */
export function publishableTestimonials<T extends TestimonialCandidate>(
  items: readonly T[] | null | undefined,
  today: Date = new Date(),
): PublishableTestimonial<T>[] {
  const out: PublishableTestimonial<T>[] = [];
  for (const item of items ?? []) {
    const standing = testimonialStanding(item, today);
    if (standing !== "blocked") out.push({ item, illustrative: standing === "illustrative" });
  }
  return out;
}
