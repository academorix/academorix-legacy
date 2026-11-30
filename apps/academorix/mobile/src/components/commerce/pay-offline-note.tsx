import { Callout } from "@/src/components/safety/callout";
import { useT } from "@/src/components/i18n/i18n";

/**
 * Shown instead of a "Pay" button when this build / academy can't take card payments (no
 * Stripe test key, or `card` isn't an enabled method — `useCardPayments()`): the family pays
 * the academy directly and the academy records it, which settles the invoice or order here.
 */
export function PayOfflineNote({ what }: { what: "invoice" | "order" }) {
  const t = useT();
  return (
    <Callout tone="info" title={t("mobile.commerce.payOffline.title")}>
      {t(
        what === "invoice"
          ? "mobile.commerce.payOffline.invoice"
          : "mobile.commerce.payOffline.order",
      )}
    </Callout>
  );
}
