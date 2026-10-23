import type { AcademyPlanView } from "@academorix/api";
import { useEffect } from "react";
import { useSearchParams } from "react-router";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

/** The view's price-book quote, in the shape `quotedPeriodMinor` takes. */
export const pricingQuote = (v: AcademyPlanView) => ({
  book: v.pricing.priceBook,
  version: v.pricing.version,
  currency: v.pricing.currency,
});

/**
 * Back from Stripe Checkout (`?checkout=done|cancelled`, set as the session's return URLs):
 * say what happened once, drop the flag from the URL and, after a payment, refetch while the
 * signed webhook lands (the subscription exists only once Stripe reports it).
 */
export function useCheckoutReturn(refetch: () => void) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const result = params.get("checkout");
  useEffect(() => {
    if (result !== "done" && result !== "cancelled") return;
    if (result === "done") notify.success(t("console.settings.billing.checkoutDone"));
    else notify.info(t("console.settings.billing.checkoutCancelled"));
    setParams(
      (p) => {
        p.delete("checkout");
        return p;
      },
      { replace: true },
    );
    // shortcut: timed refetches, not a pushed event; upgrade when billing changes reach the client live.
    if (result === "done") for (const ms of [2000, 5000, 10000]) setTimeout(refetch, ms);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per return, keyed on the flag
  }, [result]);
}
