import { useT } from "@/lib/i18n";

import { ComingSoon } from "../coming-soon";

/*
 * /marketing/automations — Phase 3 of spec 048 (trigger → wait → condition → message). Until
 * then the shared "Coming soon" page, never a mock on demo data.
 */
export function AutomationsView() {
  const t = useT();
  return (
    <ComingSoon backTo="/marketing/campaigns" name={t("nav.item.marketing-automations")}>
      {t("marketing.automations.soon")}
    </ComingSoon>
  );
}
