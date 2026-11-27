import { isApiError } from "@academorix/api";
import {
  useOperatorPayments,
  useOperatorSubscriptions,
  useOperatorTenants,
  useVerificationReviewQueue,
} from "@academorix/api/react";
import { VERIFICATION_PURPOSES } from "@academorix/domain";
import { Clock, CreditCard, Flag, Hourglass, ShieldKeyhole } from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { KpiTile, KpiTiles } from "@/components/kpi-tiles";
import { ToneChip, type ChipIcon, type ChipTone } from "@/components/tone-chip";
import { OpsGrid } from "@/components/ops-grid";
import { useI18n } from "@/lib/i18n";
import {
  requirementBoard,
  requirementView,
  REQUIREMENT_VIEWS,
  type RequirementItem,
  type RequirementState,
  type RequirementView,
} from "@/lib/requirements";
import { Empty, LoadError, Loading, PageHeader, RefreshAction, StatusNote } from "@/ui";

import { CountryReviewDialog } from "./country-review";
import { CasePanel } from "./verification";

type T = ReturnType<typeof useI18n>["t"];

const clock = () => Date.now();
/** The current time, read each render: the board compares it with refreshed data. */
const useNow = (_refreshedAt: number): number => clock();

/** Each state as a tone and an icon, so no two read the same without colour. */
const STATE_STYLE: Record<RequirementState, { tone: ChipTone; icon: ChipIcon }> = {
  waiting: { tone: "accent", icon: Hourglass },
  overdue: { tone: "warning", icon: Clock },
  escalated: { tone: "warning", icon: Flag },
};

/*
 * Requirement reviews (R1-108e, board OpsRequirements): one queue of what academies sent that
 * waits for a person, oldest first, safety first on the same wait, with a one-day target. It
 * gathers the reads the console has: identity cases a provider handed to a human (decided right
 * here, through the same audited decision as Identity review, second step included), billing
 * country mismatches (resolved here with a reason) and academies with open safeguarding cases and
 * no lead (a yes or no, never a case: the row opens the academy), and what Stripe Connect still has
 * "currently due" on an academy's connected account, grouped (names only: the row opens the academy,
 * the academy sends them to Stripe). Academy names, codes and times only. The identity queue is the reviewers' read: an operator without it sees why, and the rest.
 */
export function RequirementsScreen() {
  const { t, format } = useI18n();
  const [view, setView] = useState<RequirementView>("all");
  const [openCase, setOpenCase] = useState<string | null>(null);
  const [country, setCountry] = useState<RequirementItem | null>(null);
  const tenants = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const queue = useVerificationReviewQueue({ limit: 100 });
  const payments = useOperatorPayments();
  const now = useNow(
    Math.max(
      tenants.dataUpdatedAt,
      subs.dataUpdatedAt,
      queue.dataUpdatedAt,
      payments.dataUpdatedAt,
    ),
  );

  const refresh = (
    <RefreshAction
      isPending={tenants.isFetching || subs.isFetching || queue.isFetching || payments.isFetching}
      onRefresh={() => {
        void tenants.refetch();
        void subs.refetch();
        void queue.refetch();
        void payments.refetch();
      }}
    />
  );

  if (tenants.isPending || subs.isPending || queue.isPending || payments.isPending)
    return (
      <div className="space-y-6">
        <PageHeader
          actions={refresh}
          description={t("ops.requirements.note")}
          title={t("ops.requirements.title")}
        />
        <Loading />
      </div>
    );
  if (tenants.isError || subs.isError)
    return (
      <LoadError
        onRetry={() => {
          void tenants.refetch();
          void subs.refetch();
        }}
      />
    );

  const board = requirementBoard({
    tenants: tenants.data,
    subscriptions: subs.data.subscriptions,
    cases: queue.isError ? null : queue.data.items,
    payments: payments.isError ? null : payments.data.payments,
    now,
  });
  const rows = requirementView(board.items, view);
  const more = !queue.isError && Boolean(queue.data.nextCursor);
  const { counts } = board;

  const columns: DataGridColumn<RequirementItem>[] = [
    {
      id: "academy",
      header: t("ops.requirements.col.academy"),
      isRowHeader: true,
      cell: (r) => (
        <div className="min-w-0 space-y-0.5">
          <Link className="font-medium text-link hover:underline" to={`/tenants/${r.tenantId}`}>
            {r.name}
          </Link>
          <p className="text-xs text-muted">
            {requirementLabel(t, r)} · {t(`ops.requirements.source.${r.source}`)}
            {r.kind === "stripe" && r.due.length > 1
              ? ` · ${t("ops.requirements.stripeItems", { count: r.due.length })}`
              : null}
          </p>
        </div>
      ),
    },
    {
      id: "waiting",
      header: t("ops.requirements.col.waiting"),
      cellClassName: "whitespace-nowrap tabular-nums",
      cell: (r) => (r.since ? format.relative(r.since) : "—"),
    },
    {
      id: "status",
      header: t("ops.requirements.col.status"),
      cell: (r) => (
        <ToneChip
          className="whitespace-nowrap"
          icon={STATE_STYLE[r.state].icon}
          label={t(`ops.requirements.state.${r.state}`)}
          tone={STATE_STYLE[r.state].tone}
        />
      ),
    },
    {
      id: "action",
      header: t("ops.requirements.col.action"),
      align: "end",
      cell: (r) => (
        <RowAction open={openCase} row={r} onCase={setOpenCase} onCountry={setCountry} />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={refresh}
        badge={
          counts.overdue > 0 ? (
            <ToneChip
              icon={Clock}
              label={t("ops.requirements.overTarget", { count: format.number(counts.overdue) })}
              tone="warning"
            />
          ) : null
        }
        description={t("ops.requirements.note")}
        title={t("ops.requirements.title")}
      />
      <KpiTiles label={t("ops.requirements.title")}>
        <KpiTile label={t("ops.requirements.kpi.queue")} value={format.number(counts.queue)} />
        <KpiTile label={t("ops.requirements.kpi.waiting")} value={format.number(counts.waiting)} />
        <KpiTile
          hint={t("ops.requirements.kpi.targetHint")}
          label={t("ops.requirements.kpi.overdue")}
          value={format.number(counts.overdue)}
        />
        <KpiTile
          label={t("ops.requirements.kpi.escalated")}
          value={format.number(counts.escalated)}
        />
      </KpiTiles>
      {board.identityAvailable ? null : <IdentityNotice error={queue.error} />}
      {board.stripeAvailable ? null : (
        <StatusNote
          body={t("ops.requirements.identityErrorBody")}
          icon={<CreditCard aria-hidden className="size-5" />}
          title={t("ops.requirements.stripeError")}
        />
      )}
      <section aria-labelledby="requirements-queue" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-heading text-lg font-bold uppercase" id="requirements-queue">
            {t("ops.requirements.queue")}
          </h2>
          <div
            aria-label={t("ops.requirements.views")}
            className="flex flex-wrap gap-1"
            role="group"
          >
            {REQUIREMENT_VIEWS.map((v) => (
              <Button
                key={v}
                aria-pressed={view === v}
                size="sm"
                variant={view === v ? "secondary" : "ghost"}
                onPress={() => setView(v)}
              >
                {t(`ops.requirements.view.${v}`)}
                <span className="text-muted tabular-nums">
                  {format.number(v === "all" ? counts.queue : counts[v])}
                </span>
              </Button>
            ))}
          </div>
        </div>
        {rows.length === 0 ? (
          <Empty icon={view === "all" ? "ok" : "search"} size="sm">
            {t(view === "all" ? "ops.requirements.none" : "ops.requirements.noneInView")}
          </Empty>
        ) : (
          <OpsGrid<RequirementItem>
            aria-label={t("ops.requirements.queue")}
            columns={columns}
            contentClassName="min-w-[760px]"
            data={rows}
            getRowId={(r) => r.key}
          />
        )}
        <p className="text-xs text-muted">{t("ops.requirements.order")}</p>
        {more ? <p className="text-xs text-muted">{t("ops.requirements.firstPage")}</p> : null}
      </section>
      {openCase ? (
        <CasePanel key={openCase} id={openCase} onClose={() => setOpenCase(null)} />
      ) : null}
      {country ? (
        <CountryReviewDialog
          name={country.name}
          note={country.note}
          tenantId={country.tenantId}
          onClose={() => setCountry(null)}
        />
      ) : null}
    </div>
  );
}

/** What a row's button does: review an identity case here, resolve a country, open the academy. */
function RowAction({
  row,
  open,
  onCase,
  onCountry,
}: {
  row: RequirementItem;
  open: string | null;
  onCase: (id: string) => void;
  onCountry: (row: RequirementItem) => void;
}) {
  const { t } = useI18n();
  if (row.kind === "identity" && row.caseId) {
    const id = row.caseId;
    return (
      <Button
        aria-label={t("ops.requirements.reviewOf", { name: row.name })}
        size="sm"
        variant={open === id ? "primary" : "secondary"}
        onPress={() => onCase(id)}
      >
        {t("ops.requirements.review")}
      </Button>
    );
  }
  if (row.kind === "country")
    return (
      <Button
        aria-label={t("ops.subs.review.resolveOf", { name: row.name })}
        size="sm"
        variant="secondary"
        onPress={() => onCountry(row)}
      >
        {t("ops.subs.review.resolve")}
      </Button>
    );
  return (
    <Link
      aria-label={t("ops.requirements.openAcademyOf", { name: row.name })}
      className="text-sm font-medium text-link hover:underline"
      to={`/tenants/${row.tenantId}`}
    >
      {t("ops.requirements.openAcademy")}
    </Link>
  );
}

/** Why the identity cases are not on the board (state C on the board), and that the rest is. */
function IdentityNotice({ error }: { error: unknown }) {
  const { t } = useI18n();
  const [title, body] = isApiError(error, "not_found")
    ? [t("ops.requirements.noAccess"), t("ops.requirements.noAccessBody")]
    : isApiError(error, "permission_denied")
      ? [t("ops.gate.factorRequired"), t("ops.requirements.factorBody")]
      : [t("ops.requirements.identityError"), t("ops.requirements.identityErrorBody")];
  return (
    <StatusNote body={body} icon={<ShieldKeyhole aria-hidden className="size-5" />} title={title} />
  );
}

function requirementLabel(t: T, r: RequirementItem): string {
  if (r.kind === "stripe") return t(`ops.requirements.stripe.${r.group ?? "other"}`);
  if (r.kind !== "identity") return t(`ops.requirements.kind.${r.kind}`);
  const purpose =
    r.purpose && (VERIFICATION_PURPOSES as readonly string[]).includes(r.purpose)
      ? t(`ops.verify.purpose.${r.purpose}` as Parameters<T>[0])
      : (r.purpose ?? "");
  return t("ops.requirements.identityOf", { purpose });
}
