import {
  useOperatorSubscriptions,
  useOperatorTenants,
  useVerificationReviewQueue,
} from "@academorix/api/react";
import { Link } from "react-router";

import { KpiTile, KpiTiles } from "@/components/kpi-tiles";
import { useI18n } from "@/lib/i18n";
import {
  requirementReviews,
  type RequirementKind,
  type RequirementRow,
  type RequirementSection,
} from "@/lib/requirements";
import {
  Empty,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  Section,
  StatusNote,
  SummaryTable,
} from "@/ui";

/*
 * Requirement reviews (R1-108e, board OpsRequirements): what each academy still needs a person to
 * look at, one section per kind (identity cases, country mismatch, no safeguarding lead). It only
 * gathers reads the console already has; each row opens the academy, and identity cases are worked
 * in Verification. Academy names and counts only. The identity queue is the reviewers' read: an
 * operator without it sees that section marked out and the others in full.
 */
export function RequirementsScreen() {
  const { t, format } = useI18n();
  const tenants = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const queue = useVerificationReviewQueue({ limit: 100 });
  if (tenants.isPending || subs.isPending || queue.isPending) return <Loading />;
  if (tenants.isError || subs.isError)
    return (
      <LoadError
        onRetry={() => {
          void tenants.refetch();
          void subs.refetch();
        }}
      />
    );
  const sections = requirementReviews({
    tenants: tenants.data,
    subscriptions: subs.data.subscriptions,
    cases: queue.isError ? null : queue.data.items,
  });
  const more = !queue.isError && Boolean(queue.data.nextCursor);

  const columns = (kind: RequirementKind) => [
    {
      id: "academy",
      header: t("ops.requirements.col.academy"),
      cell: (r: RequirementRow) => (
        <Link className="font-medium text-link hover:underline" to={`/tenants/${r.tenantId}`}>
          {r.name}
        </Link>
      ),
    },
    ...(kind === "identity"
      ? [
          {
            id: "cases",
            header: t("ops.requirements.col.cases"),
            align: "end" as const,
            cell: (r: RequirementRow) => format.number(r.cases),
          },
          {
            id: "escalated",
            header: t("ops.requirements.col.escalated"),
            align: "end" as const,
            cell: (r: RequirementRow) => format.number(r.escalated),
          },
          {
            id: "since",
            header: t("ops.requirements.col.since"),
            cell: (r: RequirementRow) => (r.since ? format.date(r.since) : "—"),
          },
        ]
      : []),
  ];

  const body = (s: RequirementSection) =>
    !s.available ? (
      <StatusNote body={t("ops.requirements.identityHidden")} title={t("ops.verify.noAccess")} />
    ) : s.rows.length === 0 ? (
      <Empty icon="ok" size="sm">
        {t("ops.requirements.none")}
      </Empty>
    ) : (
      <SummaryTable
        caption={t(`ops.requirements.kind.${s.kind}`)}
        columns={columns(s.kind)}
        getRowId={(r) => r.tenantId}
        rows={s.rows}
      />
    );

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <RefreshAction
            isPending={tenants.isFetching || subs.isFetching || queue.isFetching}
            onRefresh={() => {
              void tenants.refetch();
              void subs.refetch();
              void queue.refetch();
            }}
          />
        }
        description={t("ops.requirements.note")}
        title={t("ops.requirements.title")}
      />
      <KpiTiles>
        {sections.map((s) => (
          <KpiTile
            key={s.kind}
            label={t(`ops.requirements.kind.${s.kind}`)}
            value={s.available ? format.number(s.rows.length) : "—"}
          />
        ))}
      </KpiTiles>
      {sections.map((s) => (
        <Section key={s.kind} title={t(`ops.requirements.kind.${s.kind}`)}>
          <p className="text-sm text-muted">{t(`ops.requirements.hint.${s.kind}`)}</p>
          {body(s)}
          {s.kind === "identity" && more ? (
            <p className="text-xs text-muted">{t("ops.requirements.firstPage")}</p>
          ) : null}
        </Section>
      ))}
    </div>
  );
}
