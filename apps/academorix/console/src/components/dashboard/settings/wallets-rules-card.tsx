import { useI18n } from "@/components/i18n/i18n";

import { FrameworkCards } from "./framework/framework-page";
import { WALLET_RULES } from "./wallets-model";

/*
 * Family wallet, the credit rules the server holds (row 12.33): low-balance alert, expiry,
 * excused make-up and the parent funding override. Academy-wide, so no scope switcher. Mount it
 * on the wallet page under the page's own card. Nothing here is a new setting.
 */
export function WalletsRulesCard() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="wallet-rules-title" className="space-y-3">
      <h2 className="type-h3" id="wallet-rules-title">
        {t("console.settings.wallets.rulesTitle")}
      </h2>
      <FrameworkCards
        groups={WALLET_RULES.groups}
        page={WALLET_RULES.page}
        scope={WALLET_RULES.scope}
      />
    </section>
  );
}
