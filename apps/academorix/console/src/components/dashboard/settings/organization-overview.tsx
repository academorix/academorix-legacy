import { useOrganizationHome, useOrganizationMembers } from "@academorix/api/react";
import {
  isApiError,
  type OrganizationMember,
  type OrganizationAcademyRollup,
} from "@academorix/api";
import { dataRegion, formatMoney } from "@academorix/domain";
import { Chip } from "@heroui/react";

import { DataRegionHostingLabel, DataRegionLabel } from "@/components/platform/data-region";
import { EmptyState } from "@/components/platform/empty-state";
import { Notice } from "@/components/platform/notice";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useI18n, useT } from "@/components/i18n/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsCard } from "./kit";

/*
 * Organization overview and members (R1-107). Both read the organization's own endpoints through
 * `useOrganizationHome` / `useOrganizationMembers`. Who may read is the server's answer
 * (permission_denied shows through `ErrorNote`); money is integer minor units and is never summed
 * across currencies; the safeguarding figure is a count, or "not shown" when the server sends null.
 * Each academy row names two facts in their own columns, as the academies table does (ACA-2872 r3,
 * r4): its region (flag + the country's full name) and where its personal data is hosted (map pin
 * + the place). The visible words are each cell's accessible text; no combined chip or label.
 *
 * "Finish setting up single sign-on" (ACA-2677 finding 1, CTO ruling 2 Dec 2026): when the server
 * says so (`finishSsoSetup`: the Ops floor requires single sign-on, the organization's connection
 * hasn't passed a test sign-in, and the reader manages its single sign-on), a warning notice (icon +
 * word, warning soft) sits above the figures. The console never works it out itself.
 */

type RollupRow = OrganizationAcademyRollup;
type MemberRow = OrganizationMember;

const ROLE_KEY = {
  owner: "console.settings.organization.role.owner",
  admin: "console.settings.organization.role.admin",
  viewer: "console.settings.organization.role.viewer",
} as const;

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="type-caption text-muted">{label}</dt>
      <dd className="type-body font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

export function OrganizationOverviewCard({
  organizationId,
}: {
  organizationId: string | undefined;
}) {
  const t = useT();
  const { formatLocale } = useI18n();
  const home = useOrganizationHome(organizationId);
  const data = home.data;
  const num = new Intl.NumberFormat(formatLocale);

  const columns: SummaryColumn<RollupRow>[] = [
    {
      id: "name",
      header: t("console.settings.organization.overview.academy"),
      cell: (r) => <span className="block truncate font-medium">{r.name}</span>,
    },
    {
      // The region the academy operates in: its flag, then the country's full name.
      id: "region",
      header: t("console.settings.organization.academyRegion"),
      cell: (r) => {
        const region = dataRegion(r.dataRegion);
        return region ? <DataRegionLabel region={region} /> : null;
      },
    },
    {
      // Where its personal data is hosted: the map pin, then the place ("Helsinki, Finland"), by the
      // one hosting label every console screen draws (ui.md "Flags").
      id: "hosting",
      header: t("dataRegion.personalDataHostedIn"),
      cell: (r) => {
        const region = dataRegion(r.dataRegion);
        return region ? <DataRegionHostingLabel region={region} /> : null;
      },
    },
    {
      id: "athletes",
      align: "end",
      header: t("console.settings.organization.overview.athletes"),
      cell: (r) => num.format(r.activeAthletes),
    },
    {
      id: "overdue",
      align: "end",
      header: t("console.settings.organization.overview.overdue"),
      cell: (r) =>
        `${num.format(r.overdueInvoices)} · ${formatMoney({ amountMinor: r.overdueMinor, currency: r.currency }, formatLocale)}`,
    },
    {
      id: "collected",
      align: "end",
      header: t("console.settings.organization.overview.collected"),
      cell: (r) =>
        formatMoney({ amountMinor: r.collected30dMinor, currency: r.currency }, formatLocale),
    },
    {
      id: "safeguarding",
      align: "end",
      header: t("console.settings.organization.overview.concerns"),
      cell: (r) =>
        r.safeguardingConcerns30d === null
          ? t("console.settings.organization.overview.notShown")
          : num.format(r.safeguardingConcerns30d),
    },
  ];

  return (
    <SettingsCard
      flush
      helper={t("console.settings.organization.overview.helper")}
      title={t("console.settings.organization.overview.title")}
    >
      {data?.finishSsoSetup ? (
        <div className="px-4 pt-4 sm:px-5">
          <Notice
            data-testid="organization.ssoSetup"
            kind="warning"
            title={t("console.settings.organization.ssoSetup.title")}
          >
            {t("console.settings.organization.ssoSetup.body")}
          </Notice>
        </div>
      ) : null}
      {home.isError && !data ? (
        <ErrorNote error={home.error} onRetry={() => void home.refetch()} />
      ) : !data ? (
        <div className="px-4 py-4">
          <RowsSkeleton label={t("console.settings.organization.overview.loading")} rows={2} />
        </div>
      ) : data.academies.length === 0 ? (
        <EmptyState
          title={t("console.settings.organization.overview.emptyTitle")}
          why={t("console.settings.organization.overview.emptyBody")}
        />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-4 px-4 pt-4 sm:grid-cols-4 sm:px-5">
            <Stat
              label={t("console.settings.organization.overview.academies")}
              value={num.format(data.totals.academies)}
            />
            <Stat
              label={t("console.settings.organization.overview.athletes")}
              value={num.format(data.totals.activeAthletes)}
            />
            <Stat
              label={t("console.settings.organization.overview.overdueInvoices")}
              value={num.format(data.totals.overdueInvoices)}
            />
            <Stat
              label={t("console.settings.organization.overview.concerns")}
              value={
                data.totals.safeguardingConcerns30d === null
                  ? t("console.settings.organization.overview.notShown")
                  : num.format(data.totals.safeguardingConcerns30d)
              }
            />
            {data.totals.money.map((m) => (
              <Stat
                key={m.currency}
                label={`${t("console.settings.organization.overview.collected")} (${m.currency})`}
                value={formatMoney(
                  { amountMinor: m.collected30dMinor, currency: m.currency },
                  formatLocale,
                )}
              />
            ))}
          </dl>
          <SummaryTable
            caption={t("console.settings.organization.overview.title")}
            columns={columns}
            rows={data.academies}
            getRowId={(r) => r.tenantId}
            minWidth={960}
          />
        </>
      )}
    </SettingsCard>
  );
}

export function OrganizationMembersCard({
  organizationId,
  academyNames,
}: {
  organizationId: string | undefined;
  /** Academy id → name, from the academies list the page already holds. */
  academyNames: Record<string, string>;
}) {
  const t = useT();
  const members = useOrganizationMembers(organizationId);
  const rows = members.data as MemberRow[] | undefined;

  const columns: SummaryColumn<MemberRow>[] = [
    {
      id: "who",
      header: t("console.settings.organization.members.person"),
      cell: (m) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{m.name}</span>
          <span className="truncate type-caption text-muted">{m.email}</span>
        </span>
      ),
    },
    {
      id: "role",
      header: t("console.settings.organization.members.role"),
      cell: (m) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span>{t(ROLE_KEY[m.role])}</span>
          {m.pending ? (
            <Chip size="sm" variant="soft">
              <Chip.Label>{t("console.settings.organization.members.pending")}</Chip.Label>
            </Chip>
          ) : null}
        </span>
      ),
    },
    {
      id: "reach",
      header: t("console.settings.organization.members.reach"),
      cell: (m) =>
        m.academyIds === null
          ? t("console.settings.organization.members.allAcademies")
          : m.academyIds.map((id) => academyNames[id] ?? id).join(", "),
    },
  ];

  // Members are for the organization's owners and admins: when the server refuses, the card is not
  // shown at all, never an error with Retry on a page the person may see (review of R1-107).
  if (isApiError(members.error, "permission_denied")) return null;

  return (
    <SettingsCard
      flush
      helper={t("console.settings.organization.members.helper")}
      title={t("console.settings.organization.members.title")}
    >
      {members.isError && !rows ? (
        <ErrorNote error={members.error} onRetry={() => void members.refetch()} />
      ) : !rows ? (
        <div className="px-4 py-4">
          <RowsSkeleton label={t("console.settings.organization.members.loading")} rows={2} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          title={t("console.settings.organization.members.emptyTitle")}
          why={t("console.settings.organization.members.emptyBody")}
        />
      ) : (
        <SummaryTable
          caption={t("console.settings.organization.members.title")}
          columns={columns}
          rows={rows}
          getRowId={(m) => m.userId}
        />
      )}
    </SettingsCard>
  );
}
