import { usePriceDisplay } from "@academorix/api/react";
import { formatMoney, type Money } from "@academorix/domain";
import { useCallback } from "react";

import { useT } from "../components/i18n/i18n";

/** A catalogue price as the academy shows it to families, with "incl./excl. VAT" when VAT applies. */
export function usePriceText(): (price: Money) => string {
  const t = useT();
  const shown = usePriceDisplay();
  return useCallback(
    (price: Money) => {
      const s = shown(price);
      const text = formatMoney(s.price);
      if (s.vat === "incl") return t("common.price.inclVat", { price: text });
      if (s.vat === "excl") return t("common.price.exclVat", { price: text });
      return text;
    },
    [t, shown],
  );
}
