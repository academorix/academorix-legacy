import type { ReferralQuery, ReferralView } from "@academorix/api";
import { useApplyReferralReward, useReferrals } from "@academorix/api/react";
import type { ReferralRewardState } from "@academorix/domain";
import { CircleCheck, Clock } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";
import { ResourceKpis, type KpiSpec } from "@/components/platform";

import { ALL } from "../filters";
import { EnumCombobox } from "../pickers";
import {
  bulkConfirm,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import { ToneChip } from "../tone-chip";
import { ErrorNote, PageHeader } from "../ui";
import { useErrorText, useFormatDateTime, useMayManageMarketing } from "./shared";

/*
 * /marketing/referrals (row 15.25) — the family referral programme: who invited whom, whether
 * the new family qualified, and each side's free-month reward (owed → applied). Totals come from
 * the server so they cover every page. "Mark reward given" records that staff gave the month;
 * the server checks `marketing.manage` and the row version.
 */

const STATUSES = ["pending", "qualified", "owed"] as const;
type Side = "referrer" | "referee";

function RewardChip({ state }: { state: ReferralRewardState | null }) {
  const t = useT();
  if (!state) return <span className="text-muted">—</span>;
  return state === "applied" ? (
    <ToneChip icon={CircleCheck} label={t("marketing.referrals.reward.applied")} tone="success" />
  ) : (
    <ToneChip icon={Clock} label={t("marketing.referrals.reward.owed")} tone="warning" />
  );
}

export function MarketingReferralsView() {
  const t = useT();
  const when = useFormatDateTime();
  const errorText = useErrorText();
  const mayManage = useMayManageMarketing();
  const [status, setStatus] = useState<string>(ALL);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const query: ReferralQuery = {
    ...(status !== ALL ? { status: status as ReferralQuery["status"] } : {}),
    ...(cursor ? { cursor } : {}),
    limit: 50,
  };
  const q = useReferrals(query);
  const apply = useApplyReferralReward();
  const referrals = useResource({
    noun: t("marketing.referrals.noun"),
    plural: t("marketing.referrals.plural"),
    module: "M10",
    list: { ...q, data: q.data?.items },
  });

  const giveReward = async (r: ReferralView, side: Side) => {
    try {
      await apply.mutateAsync({ referralId: r.id, side, version: r.version });
      notify.success(t("marketing.referrals.applied"));
    } catch (e) {
      notify.danger(t("marketing.referrals.applyFailed"), { description: errorText(e) });
    }
  };

  const columns = referralColumns(t, when);

  const sideAction = (side: Side): RowAction<ReferralView> => ({
    id: `apply-${side}`,
    label: t(`marketing.referrals.apply.${side}`),
    isAvailable: (r) =>
      mayManage && r[side === "referrer" ? "referrerReward" : "refereeReward"] === "owed",
    confirm: (r) => ({
      title: t(`marketing.referrals.apply.${side}`),
      body: t("marketing.referrals.apply.body", {
        name: side === "referrer" ? r.referrerName : r.refereeName,
        months: r.rewardMonths,
      }),
      confirmLabel: t("marketing.referrals.apply.confirm"),
    }),
    onAction: (r) => giveReward(r, side),
  });

  const owed = (side: Side) => (r: ReferralView) =>
    r[side === "referrer" ? "referrerReward" : "refereeReward"] === "owed";
  const sideBulk = (side: Side): BulkAction<ReferralView> => ({
    id: `apply-${side}`,
    label: t(`marketing.referrals.apply.${side}`),
    confirm: (picked) =>
      bulkConfirm(t, t(`marketing.referrals.apply.${side}`), picked.filter(owed(side)).length),
    onAction: (picked) =>
      runBulk(t, picked, (r) => apply.mutateAsync({ referralId: r.id, side, version: r.version }), {
        applies: owed(side),
      }),
  });
  const bulkActions: readonly BulkAction<ReferralView>[] = mayManage
    ? [sideBulk("referrer"), sideBulk("referee")]
    : [];

  const totals = q.data?.totals;
  const kpis: readonly KpiSpec<ReferralView>[] = useMemo(
    () => [
      {
        id: "pending",
        label: t("marketing.referrals.kpi.pending"),
        value: () => totals?.pending ?? 0,
      },
      {
        id: "qualified",
        label: t("marketing.referrals.kpi.qualified"),
        value: () => totals?.qualified ?? 0,
      },
      {
        id: "owed",
        label: t("marketing.referrals.kpi.owed"),
        value: () => totals?.rewardsOwed ?? 0,
        warn: "warning",
      },
      {
        id: "applied",
        label: t("marketing.referrals.kpi.applied"),
        value: () => totals?.rewardsApplied ?? 0,
      },
    ],
    [totals, t],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        description={t("marketing.referrals.pageDescription")}
        title={t("marketing.referrals.pageTitle")}
      />

      {q.data && !q.data.programme.enabled ? (
        <Card className="p-4">
          <p className="type-small text-muted">
            {t("marketing.referrals.off")}{" "}
            <Link className="text-link" to="/settings/referrals">
              {t("marketing.referrals.openSettings")}
            </Link>
          </p>
        </Card>
      ) : null}

      <ResourceKpis
        items={kpis}
        label={t("marketing.referrals.kpi.label")}
        rows={q.data ? q.data.items : null}
      />

      <Card className="gap-0 p-0">
        <div className="flex flex-wrap items-end gap-3 border-b border-separator px-4 py-3">
          <EnumCombobox
            allLabel={t("marketing.referrals.allStatuses")}
            className="w-56"
            label={t("marketing.referrals.status")}
            options={STATUSES.map((s) => ({ id: s, label: t(`marketing.referrals.filter.${s}`) }))}
            value={status}
            onChange={(v) => {
              setStatus(v ?? ALL);
              setCursor(undefined);
            }}
          />
        </div>
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <ResourceTable
            ariaLabel={t("marketing.referrals.pageTitle")}
            columns={columns}
            csvFilename="marketing-referrals"
            empty={{
              title: t("marketing.referrals.empty"),
              description: t("marketing.referrals.emptyHint"),
              illustration: "onboarding",
            }}
            getRowId={(r) => r.id}
            initialSort={{ column: "created", direction: "descending" }}
            resource={referrals}
            rowActions={[sideAction("referrer"), sideAction("referee")]}
            bulkActions={bulkActions}
          />
        )}
        {q.data?.nextCursor || cursor ? (
          <div className="flex justify-end gap-2 border-t border-separator px-4 py-3">
            {cursor ? (
              <Button size="sm" variant="secondary" onPress={() => setCursor(undefined)}>
                {t("marketing.common.firstPage")}
              </Button>
            ) : null}
            {q.data?.nextCursor ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => setCursor(q.data?.nextCursor ?? undefined)}
              >
                {t("marketing.common.nextPage")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </Card>
    </div>
  );
}

/** The referrals table columns. Module-level: its cells are not components defined during render. */
function referralColumns(
  t: ReturnType<typeof useT>,
  when: ReturnType<typeof useFormatDateTime>,
): readonly ResourceColumn<ReferralView>[] {
  return [
    {
      id: "referrer",
      header: t("marketing.referrals.referrer"),
      isPrimary: true,
      sortable: true,
      value: (r) => r.referrerName,
      cell: (r) => <span className="font-semibold">{r.referrerName || "—"}</span>,
    },
    {
      id: "referee",
      header: t("marketing.referrals.referee"),
      sortable: true,
      card: "subtitle",
      value: (r) => r.refereeName,
    },
    {
      id: "status",
      header: t("marketing.referrals.status"),
      sortable: true,
      card: "status",
      value: (r) => t(`marketing.referrals.state.${r.status}`),
      cell: (r) =>
        r.status === "qualified" ? (
          <ToneChip
            icon={CircleCheck}
            label={t("marketing.referrals.state.qualified")}
            tone="success"
          />
        ) : (
          <ToneChip icon={Clock} label={t("marketing.referrals.state.pending")} tone="default" />
        ),
    },
    {
      id: "referrerReward",
      header: t("marketing.referrals.referrerReward"),
      card: "field",
      value: (r) => r.referrerReward ?? "",
      cell: (r) => <RewardChip state={r.referrerReward} />,
    },
    {
      id: "refereeReward",
      header: t("marketing.referrals.refereeReward"),
      card: "field",
      value: (r) => r.refereeReward ?? "",
      cell: (r) => <RewardChip state={r.refereeReward} />,
    },
    {
      id: "created",
      header: t("marketing.referrals.created"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.createdAt,
      cell: (r) => <time dateTime={r.createdAt}>{when(r.createdAt)}</time>,
    },
  ];
}
