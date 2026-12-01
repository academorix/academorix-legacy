import { useCustomDomains } from "@academorix/api/react";
import type { TenantThemeInput } from "@academorix/theming";
import { buttonVariants } from "@heroui/react";
import { Link } from "react-router";

import { LifecycleChip } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";

import { ErrorNote, RowsSkeleton } from "#components/dashboard/ui";
import { SettingsCard } from "../kit";
import { settingsHref, settingsItem } from "../registry";
import { domainRows, whiteLabelRows } from "./brand-model";

/*
 * White label and the domain states (R1-48). White label is what makes the academy's product look
 * like its own: its brand on every plan, its own address and sender as priced add-ons in Apps. The
 * server returns no white-label entitlement and no price, so none is shown: each part says whether
 * the academy has it now, and buying goes through Apps. "Powered by Academorix" stays on every
 * surface (owner decision 30): nothing here offers to hide it.
 *
 * The domain states list every address the server holds with its stage in words and what the last
 * check found. Setting an address up stays on Settings, Web address.
 */

export function BrandWhiteLabel({ theme }: { theme: TenantThemeInput }) {
  const { t } = useI18n();
  const list = useCustomDomains();
  const rows = whiteLabelRows(theme, list.data?.canManage ? list.data.domains : null);
  return (
    <SettingsCard
      helper={t("console.brand.r148.white.helper")}
      title={t("console.brand.r148.white.title")}
    >
      <div className="space-y-3 px-4 pb-4 sm:px-5" data-testid="brand-white-label">
        <ul className="space-y-1">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className="min-w-0">
                <span className="type-small block font-medium">
                  {t(`console.brand.r148.white.part.${row.id}`)}
                </span>
                <span className="type-caption block text-muted">
                  {t(`console.brand.r148.white.kind.${row.kind}`)}
                </span>
              </span>
              <LifecycleChip
                label={t(
                  row.inUse
                    ? "console.brand.r148.white.inUse"
                    : "console.brand.r148.white.notInUse",
                )}
                status={row.inUse ? "active" : "inactive"}
              />
            </li>
          ))}
        </ul>
        <Link className={buttonVariants({ size: "sm", variant: "secondary" })} to="/apps">
          {t("console.brand.r148.white.apps")}
        </Link>
      </div>
    </SettingsCard>
  );
}

export function BrandDomainStates() {
  const { t } = useI18n();
  const list = useCustomDomains();
  const domainsPage = settingsItem("domains");
  if (list.isPending)
    return (
      <SettingsCard title={t("console.brand.r148.domains.title")}>
        <div className="px-4 pb-4 sm:px-5">
          <RowsSkeleton label={t("console.settings.domains.loading")} rows={2} />
        </div>
      </SettingsCard>
    );
  if (list.isError)
    return (
      <SettingsCard title={t("console.brand.r148.domains.title")}>
        <div className="px-4 pb-4 sm:px-5">
          <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
        </div>
      </SettingsCard>
    );
  // Without the right to manage domains the state is not the person's to read.
  if (!list.data.canManage) return null;
  const rows = domainRows(list.data.domains);
  return (
    <SettingsCard
      helper={t("console.brand.r148.domains.helper")}
      title={t("console.brand.r148.domains.title")}
    >
      <div className="space-y-3 px-4 pb-4 sm:px-5" data-testid="brand-domain-states">
        {rows.length ? (
          <ul className="space-y-1">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="min-w-0">
                  <span className="type-small block truncate font-medium" dir="ltr">
                    {row.hostname}
                  </span>
                  <span className="type-caption block text-muted">
                    {t.dynamic(`console.brand.r148.domains.purpose.${row.purpose}`, row.purpose)}
                    {row.problem
                      ? ` · ${t(`console.brand.r148.domains.problem.${row.problem}`)}`
                      : ""}
                  </span>
                </span>
                <LifecycleChip
                  label={t(`console.brand.r148.domains.stage.${row.stage}`)}
                  status={row.chip}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-small text-muted">{t("console.brand.r148.domains.none")}</p>
        )}
        <Link
          className={buttonVariants({ size: "sm", variant: "tertiary" })}
          to={domainsPage ? settingsHref(domainsPage) : "/settings/domains"}
        >
          {t("console.brand.r128.address.manage")}
        </Link>
      </div>
    </SettingsCard>
  );
}
