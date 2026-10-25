import { formatMoney, type Money } from "@academorix/domain";

import type { Locale } from "@/lib/i18n/locale";

/**
 * A price in the page's language: Russian groups and places the currency the Russian way
 * («1 234 AED»); English and Arabic pages keep the Latin form («AED 1,234») with Western digits.
 */
export function formatPrice(m: Money, locale: Locale): string {
  return formatMoney(m, locale === "ru" ? "ru-RU" : "en");
}
