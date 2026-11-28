import { useI18n } from "@/lib/i18n";

import { FrameworkCards } from "./framework/framework-page";
import { WALLET_RULES } from "./wallets-model";

/*
 * Family wallet, the credit rules the server holds (row 12.33): low-balance alert, expiry,
 * excused make-up and the parent funding override. Academy-wide, so no scope switcher, and it says
 * so ("Applies to the whole academy.") because the page's own fields above save at the settings
 * scope (ACA-2645 r3). Mount it on the wallet page under the page's own card. Nothing here is a new
 * setting.
 */
export function WalletsRulesCard() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="wallet-rules-title" className="space-y-3">
      <h2 className="type-h3" id="wallet-rules-title">
        {t("console.settings.wallets.rulesTitle")}
      </h2>
      {/* The page's own fields save at the settings scope; these rules always save academy-wide. */}
      <p className="type-small text-muted" data-testid="wallet-rules-academy-wide">
        {t("console.settings.header.appliesAcademy")}
      </p>
      <FrameworkCards
        groups={WALLET_RULES.groups}
        page={WALLET_RULES.page}
        scope={WALLET_RULES.scope}
      />
    </section>
  );
}
