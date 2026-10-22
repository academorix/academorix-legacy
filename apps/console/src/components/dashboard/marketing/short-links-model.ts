import type { ShortLinkInput } from "@academorix/api";
import { isShortenableTarget, type UtmParams } from "@academorix/domain";

/*
 * Short links + QR (row 11.7): the create form → `createShortLink` input. The house UTM
 * convention is picked, not typed: the placement (`source`) fixes the medium, and the campaign
 * is slugged from free text. Pure, so it is tested without a screen.
 */

/** Where the link will be placed → the medium class it belongs to. */
export const SHORT_LINK_PLACEMENTS = {
  qr: "print",
  poster: "print",
  whatsapp: "message",
  sms: "message",
  social: "social",
} as const satisfies Record<string, string>;

export type ShortLinkPlacement = keyof typeof SHORT_LINK_PLACEMENTS;

export const PLACEMENT_IDS = Object.keys(SHORT_LINK_PLACEMENTS) as ShortLinkPlacement[];

export interface ShortLinkFormValues extends Record<string, unknown> {
  label: string;
  targetUrl: string;
  placement: string;
  campaign: string;
  /** `YYYY-MM-DD`, or "" for never. */
  expiresOn: string;
  idempotencyKey: string;
}

/** "Summer Camp 2026!" → "summer-camp-2026" (the UTM slug: a-z, 0-9, "-", ≤ 40). */
export function campaignSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      // drop the accents NFKD split off ("é" → "e"), or they would become "-"
      .replace(/\p{M}/gu, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "")
  );
}

/** UTM for the form, or undefined when no campaign was given (the target stays as typed). */
export function utmFor(placement: string, campaign: string): UtmParams | undefined {
  const slug = campaignSlug(campaign);
  if (!slug || !(placement in SHORT_LINK_PLACEMENTS)) return undefined;
  const source = placement as ShortLinkPlacement;
  return { source, medium: SHORT_LINK_PLACEMENTS[source], campaign: slug };
}

/**
 * The last moment of the chosen day.
 * shortcut: end of the day in UTC, not the academy's time zone; take the zone from the tenant
 * settings when an academy asks for to-the-hour expiry.
 */
export const expiryOf = (day: string): string | undefined =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T23:59:59.000Z` : undefined;

export type ShortLinkFormError = "label" | "targetUrl" | "campaign" | "expiresOn";

/** Field → problem; empty when the form may be sent. `today` is `YYYY-MM-DD`. */
export function shortLinkFormErrors(
  v: ShortLinkFormValues,
  today: string,
): Partial<Record<ShortLinkFormError, true>> {
  const e: Partial<Record<ShortLinkFormError, true>> = {};
  const label = v.label.trim();
  if (label.length < 2 || label.length > 80) e.label = true;
  if (!isShortenableTarget(v.targetUrl.trim())) e.targetUrl = true;
  if (v.campaign.trim() && !campaignSlug(v.campaign)) e.campaign = true;
  if (v.expiresOn && (!expiryOf(v.expiresOn) || v.expiresOn < today)) e.expiresOn = true;
  return e;
}

export function toShortLinkInput(v: ShortLinkFormValues): ShortLinkInput {
  const utm = utmFor(v.placement, v.campaign);
  const expiresAt = expiryOf(v.expiresOn);
  return {
    idempotencyKey: v.idempotencyKey,
    label: v.label.trim(),
    targetUrl: v.targetUrl.trim(),
    ...(utm ? { utm } : {}),
    ...(expiresAt ? { expiresAt } : {}),
  };
}

/**
 * The server's per-UTC-day counters (only days with scans) → one row per day for the last
 * `days` days ending `today` (`YYYY-MM-DD`, UTC), zeros filled, oldest first — so the chart's
 * time axis is continuous.
 */
export function scanSeries(
  items: readonly { day: string; scans: number }[],
  days: number,
  today: string,
): { day: string; scans: number }[] {
  const byDay = new Map(items.map((i) => [i.day, i.scans]));
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(end - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day, scans: byDay.get(day) ?? 0 };
  });
}
