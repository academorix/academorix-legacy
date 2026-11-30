import { useCustomDomains } from "@academorix/api/react";
import { buttonVariants } from "@heroui/react";
import { Link } from "react-router";

import { CopyValue, LifecycleChip } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";

import { RowsSkeleton } from "../ui";
import { addressOf, recordsToAdd, type AddressState } from "./branding-studio/guard-model";
import { SettingsCard } from "./kit";
import { settingsHref, settingsItem } from "./registry";

/*
 * The academy's own address, as the Branding page shows it (R1-28). Read only: the state comes from
 * the domains list (not set up / waiting for DNS / DNS verified / live), the records still to add
 * sit in `CopyValue` while DNS waits, and the set-up itself stays on Settings → Web address. The own
 * address is a priced add-on: with none set up, the card links to Apps and never sells from here.
 */

const CHIP: Record<AddressState, "inactive" | "pending" | "processing" | "active"> = {
  none: "inactive",
  pending: "pending",
  verified: "processing",
  live: "active",
};

export function BrandingAddressCard() {
  const { t } = useI18n();
  const list = useCustomDomains();
  const domainsPage = settingsItem("domains");
  // Without the right to see domains (or while loading, or on error) the card stays out of the way:
  // the full address page carries the error and retry.
  if (list.isPending)
    return (
      <SettingsCard title={t("console.brand.r128.address.title")}>
        <div className="px-4 pb-4 sm:px-5">
          <RowsSkeleton label={t("console.settings.domains.loading")} rows={1} />
        </div>
      </SettingsCard>
    );
  if (list.isError || !list.data.canManage) return null;
  const { state, domain } = addressOf(list.data.domains);
  const records = domain && state === "pending" ? recordsToAdd(domain) : [];
  return (
    <SettingsCard
      helper={t("console.brand.r128.address.helper")}
      title={t("console.brand.r128.address.title")}
    >
      <div className="space-y-4 px-4 pb-4 sm:px-5" data-testid="brand-address">
        <div className="flex flex-wrap items-center gap-2">
          {domain ? (
            <span className="min-w-0 flex-1 truncate font-medium" dir="ltr">
              {domain.hostname}
            </span>
          ) : (
            <span className="min-w-0 flex-1 type-small text-muted">
              {t("console.brand.r128.address.noneBody")}
            </span>
          )}
          <LifecycleChip
            label={t(`console.brand.r128.address.state.${state}`)}
            status={CHIP[state]}
          />
        </div>
        {records.length ? (
          <ul aria-label={t("console.settings.domains.records")} className="space-y-3">
            {records.map((r) => (
              <li key={r.purpose} className="grid gap-3 sm:grid-cols-2">
                <CopyValue
                  label={`${r.type} · ${t("console.settings.domains.recordName")}`}
                  value={r.name}
                />
                <CopyValue
                  label={`${r.type} · ${t("console.settings.domains.recordValue")}`}
                  value={r.value}
                />
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {state === "none" ? (
            <Link className={buttonVariants({ size: "sm", variant: "secondary" })} to="/apps">
              {t("console.brand.r128.address.apps")}
            </Link>
          ) : null}
          <Link
            className={buttonVariants({ size: "sm", variant: "tertiary" })}
            to={domainsPage ? settingsHref(domainsPage) : "/settings/domains"}
          >
            {t("console.brand.r128.address.manage")}
          </Link>
        </div>
      </div>
    </SettingsCard>
  );
}
