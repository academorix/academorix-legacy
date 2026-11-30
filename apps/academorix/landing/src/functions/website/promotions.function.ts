/**
 * Promotions for a page (`GET /website/public/promotions?path&locale&currency`): the announcement
 * bar and the pricing callout draw THEIR words, filled on the server. Server only.
 *
 * A read answers one of:
 *   - `ok` with the promotions to show on the page (possibly none: then nothing is drawn);
 *   - `unconfigured` / `unreachable`: no answer. The caller draws the founding words of the page
 *     document so the bar never disappears silently (the fallback is recorded by `client.ts`).
 */
import type { PromotionKind, PublicPromotion, WebsiteCurrency } from "@academorix/api";

import { copyLocale, type Locale } from "@/src/functions/i18n/locale.function";

import { readPromotions } from "./client.function";

export type { PublicPromotion } from "@academorix/api";

export type PromotionsRead =
  | { status: "ok"; promotions: PublicPromotion[] }
  | { status: "unconfigured" | "unreachable" };

/**
 * Every promotion the backend says to show on `path` (a site path, no locale prefix).
 *
 * WORDS fall back to English. Editors write promotion words in en, ar and ru only; the site has fifteen
 * languages. `copyLocale(locale)` sends one of those three (the visitor's own when it is one of them,
 * else `en`), so Hindi, French, Chinese ... visitors never fail and read the English words. The backend
 * applies the same rule to any locale it is sent, and for a promotion with no words in the asked language
 * it answers the English ones.
 */
export async function promotionsFor(
  path: string,
  locale: Locale,
  currency: WebsiteCurrency = "AED",
): Promise<PromotionsRead> {
  const read = await readPromotions(path, copyLocale(locale), currency);
  return read.status === "ok"
    ? { status: "ok", promotions: read.data.promotions ?? [] }
    : { status: read.status };
}

/** The one promotion of a kind to draw: the highest priority wins (the backend ranks, this agrees). */
export function winningPromotion(
  promotions: readonly PublicPromotion[],
  kind: PromotionKind,
): PublicPromotion | null {
  let best: PublicPromotion | null = null;
  for (const p of promotions) {
    if (p.kind !== kind || !p.text) continue;
    if (!best || p.priority > best.priority) best = p;
  }
  return best;
}

/** True once a promotion's own end instant has passed (the backend already filters; this is the browser's clock). */
export const promotionEnded = (endsAt: string | null, now = Date.now()): boolean =>
  endsAt !== null && now > new Date(endsAt).getTime();
