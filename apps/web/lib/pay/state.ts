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

/** The two letters of an academy's crest when it has no logo ("Elite Sports Academy" is "ES"). */
export function crestInitials(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[1]] : [words[0] ?? ""];
  return letters
    .map((w) => Array.from(w)[0] ?? "")
    .join("")
    .toLocaleUpperCase("en");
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
