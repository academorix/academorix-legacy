import { useSupportRouting } from "@academorix/api/react";
import { Star } from "@gravity-ui/icons";

import { useI18n } from "@/components/i18n/i18n";

/*
 * Premium support routing (ACA-949): when the academy holds the `premium_support` add-on (on its
 * plan or running for it), the support centre says its requests go to the premium queue. The
 * answer is the server's (`GET /support/routing`); without the add-on nothing is shown: no price,
 * no offer (pricing is the owner's).
 */
export function PremiumRouting({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const q = useSupportRouting({ enabled });
  if (!q.data?.premium) return null;
  return (
    <p
      className="flex items-start gap-3 rounded-surface border border-separator bg-surface p-3 type-small"
      data-testid="support-premium"
    >
      <Star aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
      <span>
        <span className="block font-semibold">{t("support.premium.title")}</span>
        <span className="block text-muted">{t("support.premium.body")}</span>
      </span>
    </p>
  );
}
