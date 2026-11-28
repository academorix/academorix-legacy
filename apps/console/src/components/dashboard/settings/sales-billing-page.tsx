import { useSettingsScopes } from "@academorix/api/react";
import { useMemo } from "react";
import { Navigate } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { useI18n } from "@/lib/i18n";

import { RowsSkeleton } from "../ui";
import { FrameworkCards, useFrameworkEdited, useFrameworkScope } from "./framework/framework-page";
import { SALES_SECTIONS, kindOf, pageGroups } from "./framework/model";
import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "./kit";
import { LegacyValuesNotice } from "./legacy-notice";
import { moneyTabHref } from "./money-model";
import { useMoneyTabsOn } from "./money-tabs";

/*
 * Settings → Sales & billing (settings audit §5.2): invoices, tax, currency, payment methods,
 * refunds, PDFs and finance emails, all drawn by the Shared Renderer from the Form Metadata.
 * The page edits the scope the header switcher shows (ACA-2645): the academy or a branch; a branch
 * inherits the academy's value and shows where it came from. Domain data (entities, ZATCA) stays
 * on its own page, linked below.
 */
export function SalesBillingPage() {
  // Under the new shell Sales & invoicing is the Invoicing tab of Money; the address still lands.
  const v2 = useMoneyTabsOn();
  return v2 ? <Navigate replace to={moneyTabHref("invoicing")} /> : <SalesBillingLegacy />;
}

function SalesBillingLegacy() {
  const { t } = useI18n();
  const scopes = useSettingsScopes();
  const options = useMemo(
    () =>
      (scopes.data ?? []).filter((o) =>
        SALES_SECTIONS.some((s) => pageGroups(s.page, kindOf(o.selector), s.groups).length > 0),
      ),
    [scopes.data],
  );
  const scope = useFrameworkScope(options);
  // The scope line names what the sections edit (ACA-2645), not the organization a coded page would.
  const editing = useFrameworkEdited(scope, options);
  const title = t("settings.item.sales-billing");

  return (
    <SettingsPage
      description={t("settings.salesBilling.branchNote")}
      editing={editing}
      itemId="sales-billing"
      title={title}
    >
      <LegacyValuesNotice />
      {scopes.isError ? (
        <p className="type-small text-danger">{t("settings.fw.loadError")}</p>
      ) : !scopes.data ? (
        <RowsSkeleton label={title} rows={4} />
      ) : !scope ? (
        <EmptyState title={t("settings.fw.empty")} why={t("settings.fw.emptyWhy")} />
      ) : (
        SALES_SECTIONS.filter((s) => pageGroups(s.page, kindOf(scope), s.groups).length > 0).map(
          (s) => (
            <section key={s.page} aria-labelledby={`sales-${s.page}-title`} className="space-y-3">
              <h2 className="type-h3" id={`sales-${s.page}-title`}>
                {t.dynamic(`settingPage.${s.page}`, s.page)}
              </h2>
              <FrameworkCards groups={s.groups} page={s.page} scope={scope} />
            </section>
          ),
        )
      )}
      <SettingsCard flush title={t("settings.salesBilling.links.title")}>
        <SettingsRows>
          <SettingsRow
            label={t("settings.salesBilling.links.organization")}
            to="/settings/organization"
          />
          <SettingsRow
            label={t("settings.salesBilling.links.invoicing")}
            to="/settings/invoicing"
          />
        </SettingsRows>
      </SettingsCard>
    </SettingsPage>
  );
}
