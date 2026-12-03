/**
 * What `/pay/<token>` shows, decided from the two answers the server gives: whether commerce still
 * resolves the link (`PayLinkView` or nothing) and the `redirect_status` Stripe puts on the return
 * trip. Pure, no imports of the app, so the node test reads it directly. Nothing here marks an invoice
 * paid or recomputes a status: the words follow the server's answer; settlement is the signed webhook.
 *
 * - `ready`      the link is live: the invoice and the card step.
 * - `declined`   the link is live and Stripe came back with a failed payment (`requires_payment_method`,
 *                `failed`): the card step again with the decline line (the card step shows the same line
 *                itself when `confirmPayment` answers an error without leaving the page).
 * - `paid`       Stripe says `succeeded` and the link no longer resolves (the invoice settled and closed it).
 * - `processing` Stripe says `processing` (the bank is still confirming), or says `succeeded` while the
 *                link still resolves: the webhook has not settled the invoice yet, so the page claims no
 *                more than "confirming". A query value anyone can type never shows "paid" on a live link.
 * - `gone`       commerce no longer resolves the link: paid, cancelled, expired or replaced all come back
 *                as one answer, so one state.
 * - `error`      a `redirect_status` this page does not know: never guessed at, never "paid".
 */
export type PayState = "ready" | "declined" | "paid" | "processing" | "gone" | "error";

/** The values of Stripe's `redirect_status` that mean the card was not charged. */
const NOT_CHARGED = new Set(["requires_payment_method", "failed"]);

/** `redirect_status` as the page receives it (a query value can repeat: the first one counts). */
export function redirectStatusOf(value: string | string[] | undefined): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first ? first : null;
}

export function payState(returned: string | null, linkLive: boolean): PayState {
  if (returned === "succeeded") return linkLive ? "processing" : "paid";
  if (returned === "processing") return "processing";
  if (returned !== null && !NOT_CHARGED.has(returned)) return "error";
  if (!linkLive) return "gone";
  return returned === null ? "ready" : "declined";
}

/**
 * The brand drawing above an end state of the link (ACA-3885, board PayLinkPage). The board shows the
 * tinted strip alone; the UI standard wins over the board here: "the end of a public flow that replaces
 * its page (paid, booked)" and "a link that is gone" are full-page states, and a full-page state always
 * carries a brand illustration (`docs/src/internal/standards/ui.md`, "Full-page states always carry a
 * brand illustration", owner 28 Nov). So each end state draws one, above the same tinted strip, and the
 * strip's words carry the meaning. Drawings come from the set only (no new art):
 * - `paid`              `pennant-win`
 * - `processing`        `payment`: the bank is still confirming, nothing has failed
 * - `gone` / dead link  `error`: the set has no broken link; ui.md names `error` for a link that is gone
 * - `error`             `payment` on a live link: the charge may have gone through, so no failure drawing
 * - `ready` / `declined` none: the card step is on the page, not an end state
 * Names are a subset of `BrandIllustrationName`; the page passes them straight to `BrandIllustration`.
 */
export type PayEndArt = "pennant-win" | "payment" | "error";

export function payEndArt(state: PayState, linkLive: boolean): PayEndArt | null {
  if (state === "paid") return "pennant-win";
  if (state === "processing") return "payment";
  if (state === "gone" || !linkLive) return "error";
  if (state === "error") return "payment";
  return null;
}

/** The languages Stripe's Payment Element ships words for, by this site's language code. */
const STRIPE_LOCALE: Record<string, string> = {
  en: "en",
  ar: "ar",
  ru: "ru",
  fr: "fr",
  es: "es",
  de: "de",
  tr: "tr",
  fil: "fil",
  "pt-br": "pt-BR",
  "zh-hans": "zh",
};

/** Stripe's own choice (`auto`, the browser's language) for a language it has no words for. */
export const stripeLocale = (locale: string): string => STRIPE_LOCALE[locale] ?? "auto";

/**
 * What the card step of a live link shows, from four facts the form knows. Pure, so the node test reads it.
 * - `notSetUp`   this build has no Stripe key: nothing a retry can fix, so no retry.
 * - `loadFailed` Stripe.js or the intent did not arrive (offline, blocked, the service is down): a retry.
 * - `loading`    the card form is on its way: the skeleton, the pay button disabled.
 * - `ready`      the Payment Element is mounted: the pay button works.
 * `notSetUp` wins over `loadFailed`, which wins over the rest.
 */
export type CardStep = "notSetUp" | "loadFailed" | "loading" | "ready";

export function cardStep(facts: {
  configured: boolean;
  failed: boolean;
  mounted: boolean;
}): CardStep {
  if (!facts.configured) return "notSetUp";
  if (facts.failed) return "loadFailed";
  return facts.mounted ? "ready" : "loading";
}

/**
 * What the pay page draws for a live link (ACA-2952 u5): the site's `POST /api/pay/view` turns
 * commerce's answer into it on the server (the amount formatted, the crest's initials), so the
 * browser page bundles no money or domain code. The amount and the academy only: no names, no lines.
 */
export interface PayLinkDisplay {
  invoiceNumber: string;
  /** `YYYY-MM-DD`. */
  dueOn: string;
  /** The amount due, formatted (`formatPrice`). */
  amountLabel: string;
  academy: { name: string | null; logoUrl: string | null; initials: string | null };
}
