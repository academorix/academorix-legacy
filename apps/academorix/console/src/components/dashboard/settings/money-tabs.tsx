import { useCommerceSettings, useFlag, useSettingsScopes } from "@academorix/api/react";
import type { SettingsScopeSelector } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { useI18n } from "@/components/i18n/i18n";

import { PageTabs } from "../layout";
import { EnumCombobox } from "../pickers";
import { RowsSkeleton } from "../ui";
import { FrameworkCards, useFrameworkScope, useScopeLabels } from "./framework/framework-page";
import { kindOf, pageGroups } from "./framework/model";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";
import { LegacyValuesNotice } from "./legacy-notice";
import { MONEY_SECTIONS, MONEY_TABS, moneyTabHref, type MoneyTab } from "./money-model";

/*
 * Settings > Money as two tabs (R1-19): Payments and Invoicing, under `console.shell.v2`. The tab
 * bar goes to the tab's own address, so a refresh or a shared link opens the same tab. Rules the
 * settings framework already draws (with the branch override badge it shows) are drawn by it here
 * too; nothing is a new setting. Board comparison pending.
 */

/** Whether the two-tab Money settings are on (the old shell keeps its nine items). */
export const useMoneyTabsOn = (): boolean => useFlag("console.shell.v2");

export function MoneyTabs({ tab }: { tab: MoneyTab }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <PageTabs
      ariaLabel={t("console.money.r119.tabs")}
      param={false}
      tabs={MONEY_TABS.map((id) => ({ id, label: t(`console.money.r119.tab.${id}`) }))}
      value={tab}
      onChange={(id) => {
        if (id !== tab) void navigate(moneyTabHref(id));
      }}
    />
  );
}

/**
 * What a change to the invoice settings does and does not touch. True for the invoice settings
 * only, so it is drawn only where `for="invoicing"` says so: nothing on the Payments tab, and not
 * over the exchange rates, which convert movements already written (the server's answer says how
 * many). A sentence about what will happen is taken from the server or it is not written.
 */
export function AppliesToNewInvoices({ for: scope }: { for?: "invoicing" } = {}) {
  const { t } = useI18n();
  if (scope !== "invoicing") return null;
  return <p className="type-small text-muted">{t("console.money.r119.appliesInvoiceSettings")}</p>;
}

/**
 * The framework sections of one tab, under one scope switcher (the academy or a branch). A branch
 * inherits the academy's value and keeps its "overridden here" badge, drawn by `FrameworkCards`.
 */
export function MoneyFrameworkSections({ tab }: { tab: MoneyTab }) {
  const { t } = useI18n();
  const sections = MONEY_SECTIONS[tab];
  const scopes = useSettingsScopes();
  const options = useMemo(
    () =>
      (scopes.data ?? []).filter((o) =>
        sections.some((s) => pageGroups(s.page, kindOf(o.selector), s.groups).length > 0),
      ),
    [scopes.data, sections],
  );
  const [scope, setScope] = useFrameworkScope(options);
  const labels = useScopeLabels(scopes.data ?? []);
  const title = t(`console.money.r119.tab.${tab}`);

  return (
    <div className="space-y-4">
      <LegacyValuesNotice />
      {options.length > 1 ? (
        <div className="w-56">
          <EnumCombobox
            label={t("settings.fw.scope.label")}
            options={options.map((o) => ({
              id: o.selector,
              label: labels.optionLabel(o),
              ...(labels.groupOf(o) ? { group: labels.groupOf(o) } : {}),
            }))}
            value={scope}
            onChange={(id) => id && setScope(id as SettingsScopeSelector)}
          />
        </div>
      ) : null}
      {scopes.isError ? (
        <p className="type-small text-danger">{t("settings.fw.loadError")}</p>
      ) : !scopes.data ? (
        <RowsSkeleton label={title} rows={4} />
      ) : !scope ? (
        <EmptyState title={t("settings.fw.empty")} why={t("settings.fw.emptyWhy")} />
      ) : (
        sections
          .filter((s) => pageGroups(s.page, kindOf(scope), s.groups).length > 0)
          .map((s) => (
            <section
              key={`${s.page}:${s.groups?.join(",") ?? ""}`}
              aria-labelledby={`money-${s.page}-title`}
              className="space-y-3"
            >
              <h2 className="type-h3" id={`money-${s.page}-title`}>
                {t.dynamic(`settingPage.${s.page}`, s.page)}
              </h2>
              <FrameworkCards groups={s.groups} page={s.page} scope={scope} />
            </section>
          ))
      )}
    </div>
  );
}

/**
 * The refund and reminder rules that live in the commerce settings (`GET /commerce/admin/settings`):
 * the amount from which a refund needs a second approver, the reminder days, the retries and the
 * grace. Read here, edited where they always were (Memberships). Who may refund is the permission
 * the server checks on each refund; there is no setting for it.
 */
export function RefundAndReminderRules() {
  const { t } = useI18n();
  const q = useCommerceSettings();
  const s = q.data;
  const days = (list: readonly number[]) =>
    list.length ? list.join(", ") : t("console.money.r119.rules.none");
  return (
    <SettingsCard
      flush
      helper={t("console.money.r119.rules.helper")}
      title={t("console.money.r119.rules.title")}
    >
      {q.isPending ? (
        <div className="p-4">
          <RowsSkeleton label={t("console.money.r119.rules.title")} rows={3} />
        </div>
      ) : q.isError || !s ? (
        <p className="type-small p-4 text-danger">{t("console.money.r119.rules.error")}</p>
      ) : (
        <SettingsRows>
          <SettingsRow
            description={t("console.money.r119.rules.approvalBody")}
            label={t("console.money.r119.rules.approval")}
            to="/finance/memberships/plans"
            value={formatMoney(s.refundApprovalThreshold)}
          />
          <SettingsRow
            description={t("console.money.r119.rules.remindersBody")}
            label={t("console.money.r119.rules.reminders")}
            to="/finance/memberships/plans"
            value={days(s.dunning.reminderDays)}
          />
          <SettingsRow
            label={t("console.money.r119.rules.retries")}
            to="/finance/memberships/plans"
            value={days(s.dunning.retryDays)}
          />
          <SettingsRow
            label={t("console.money.r119.rules.grace")}
            to="/finance/memberships/plans"
            value={t("console.money.r119.rules.graceDays", { count: s.graceDays })}
          />
        </SettingsRows>
      )}
    </SettingsCard>
  );
}
