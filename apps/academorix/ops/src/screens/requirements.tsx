import { isApiError } from "@academorix/api";
import {
  useDecidedRequirements,
  useOperatorPayments,
  useOperatorSubscriptions,
  useOperatorTenants,
  useRequirementOpenings,
  useRequirementQueue,
  useVerificationReviewQueue,
} from "@academorix/api/react";
import { VERIFICATION_PURPOSES } from "@academorix/domain";
import { Clock, CreditCard, Flag, Hourglass, ShieldKeyhole } from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { ToneChip, type ChipIcon, type ChipTone } from "@/components/tone-chip/tone-chip";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { useI18n } from "@/components/i18n/i18n";
import { nextRequirement } from "@/functions/requirement-review.function";
import {
  requirementBoard,
  requirementView,
  REQUIREMENT_VIEWS,
  type RequirementItem,
  type RequirementState,
  type RequirementView,
} from "@/functions/requirements.function";
import { Empty, LoadError, Loading, PageHeader, RefreshAction, StatusNote } from "@/components/ui";

import { CountryReviewDialog } from "./country-review";
import {
  AskDocument,
  DecidedView,
  documentLabel,
  requesterLabel,
  RequirementPanel,
} from "./requirement-review";
import { CasePanel } from "./verification";

/** The board's views: the queue's states, and the reviewers' decisions ("Decided"). */
type BoardView = RequirementView | "decided";
const BOARD_VIEWS: readonly BoardView[] = [...REQUIREMENT_VIEWS, "decided"];
const isBoardView = (v: string | null): v is BoardView =>
  v !== null && (BOARD_VIEWS as readonly string[]).includes(v);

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
 *
 * Documents from the academy requirement register (ACA-2444) are decided here in the decide panel
 * (open the document through a 5-minute signed link, reveal the reference with a reason, decide
 * with the academy's reason, "What the academy sees", next item); "Decided" lists the reviewers'
 * decisions with their total, and "Your openings today" counts the caller's own openings. The
 * view and the open item are in the address (ids only).
 */
export function RequirementsScreen() {
  const { t, format } = useI18n();
  const [params, setParams] = useSearchParams();
  const viewParam = params.get("view");
  const view: BoardView = isBoardView(viewParam) ? viewParam : "all";
  const openRequirement = params.get("requirement");
  const setParam = (key: "view" | "requirement", value: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: key === "requirement" },
    );
  const setView = (v: BoardView) => setParam("view", v === "all" ? null : v);
  const setRequirement = (id: string | null) => setParam("requirement", id);
  const [openCase, setOpenCase] = useState<string | null>(null);
  const [country, setCountry] = useState<RequirementItem | null>(null);
  const tenants = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const queue = useVerificationReviewQueue({ limit: 100 });
  const docs = useRequirementQueue({ limit: 100 });
  const openings = useRequirementOpenings();
  const decided = useDecidedRequirements({ limit: 50 });
  const payments = useOperatorPayments();
  const now = useNow(
    Math.max(
      tenants.dataUpdatedAt,
      subs.dataUpdatedAt,
      queue.dataUpdatedAt,
      docs.dataUpdatedAt,
      payments.dataUpdatedAt,
    ),
  );

  const refresh = (
    <RefreshAction
      isPending={
        tenants.isFetching ||
        subs.isFetching ||
        queue.isFetching ||
        docs.isFetching ||
        payments.isFetching
      }
      onRefresh={() => {
        void tenants.refetch();
        void subs.refetch();
        void queue.refetch();
        void docs.refetch();
        void openings.refetch();
        void decided.refetch();
        void payments.refetch();
      }}
    />
  );

  if (
    tenants.isPending ||
    subs.isPending ||
    queue.isPending ||
    docs.isPending ||
    payments.isPending
  )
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
    documents: docs.isError ? null : docs.data.items,
    payments: payments.isError ? null : payments.data.payments,
    now,
  });
  const rows = view === "decided" ? [] : requirementView(board.items, view);
  const more = !queue.isError && Boolean(queue.data.nextCursor);
  const moreDocs = !docs.isError && Boolean(docs.data.nextCursor);
  const { counts } = board;
  const names = new Map(board.items.map((i) => [i.tenantId, i.name]));
  for (const tn of tenants.data) names.set(tn.id, tn.name);
  const nameOf = (id: string) => names.get(id) ?? id;
  // "Next item" walks the documents in the order of the view on screen (the whole queue in Decided).
  const docOrder = (view === "decided" ? board.items : rows).flatMap((i) =>
    i.requirementId ? [i.requirementId] : [],
  );
  const decidedTotal = decided.isError ? null : (decided.data?.total ?? null);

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
            {requirementLabel(t, r)} ·{" "}
            {r.kind === "document" && r.requester
              ? requesterLabel(t, r.requester)
              : t(`ops.requirements.source.${r.source}`)}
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
        <RowAction
          open={openCase}
          openDocument={openRequirement}
          row={r}
          onCase={setOpenCase}
          onCountry={setCountry}
          onDocument={setRequirement}
        />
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
        {board.documentsAvailable ? (
          <KpiTile
            hint={t("ops.requirements.kpi.openingsHint")}
            label={t("ops.requirements.kpi.openings")}
            state={openings.isPending ? "loading" : openings.isError ? "error" : "ready"}
            value={format.number(openings.data?.count ?? 0)}
          />
        ) : null}
      </KpiTiles>
      {board.identityAvailable && board.documentsAvailable ? null : (
        <IdentityNotice error={queue.isError ? queue.error : docs.error} />
      )}
      {board.stripeAvailable ? null : (
        <StatusNote
          body={t("ops.requirements.identityErrorBody")}
          icon={<CreditCard aria-hidden className="size-5" />}
          title={t("ops.requirements.stripeError")}
        />
      )}
      <section aria-labelledby="requirements-queue" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-heading text-lg font-bold uppercase" id="requirements-queue">
              {t("ops.requirements.queue")}
            </h2>
            {board.documentsAvailable ? (
              <AskDocument
                academies={tenants.data.map((tn) => ({ id: tn.id, label: tn.name }))}
                onAsked={setRequirement}
              />
            ) : null}
          </div>
          <div
            aria-label={t("ops.requirements.views")}
            className="flex flex-wrap gap-1"
            role="group"
          >
            {BOARD_VIEWS.map((v) => {
              // The Decided count is the reviewers' read: left out when it isn't open to this operator.
              if (v === "decided" && !board.documentsAvailable) return null;
              const count = v === "decided" ? decidedTotal : v === "all" ? counts.queue : counts[v];
              return (
                <Button
                  key={v}
                  aria-pressed={view === v}
                  size="sm"
                  variant={view === v ? "secondary" : "ghost"}
                  onPress={() => setView(v)}
                >
                  {t(`ops.requirements.view.${v}`)}
                  {count === null ? null : (
                    <span className="text-muted tabular-nums">{format.number(count)}</span>
                  )}
                </Button>
              );
            })}
          </div>
        </div>
        {view === "decided" ? (
          <DecidedView nameOf={nameOf} />
        ) : rows.length === 0 ? (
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
        {view === "decided" ? (
          <p className="text-xs text-muted">{t("ops.requirements.decided.note")}</p>
        ) : (
          <>
            <p className="text-xs text-muted">{t("ops.requirements.order")}</p>
            {more ? <p className="text-xs text-muted">{t("ops.requirements.firstPage")}</p> : null}
            {moreDocs ? (
              <p className="text-xs text-muted">{t("ops.requirements.firstPageDocs")}</p>
            ) : null}
          </>
        )}
      </section>
      {openRequirement ? (
        <RequirementPanel
          key={openRequirement}
          id={openRequirement}
          nameOf={nameOf}
          nextId={nextRequirement(docOrder, openRequirement)}
          onClose={() => setRequirement(null)}
          onNext={setRequirement}
        />
      ) : null}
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

/**
 * What a row's button does: review an identity case or a document here, resolve a country, open
 * the academy.
 */
function RowAction({
  row,
  open,
  openDocument,
  onCase,
  onCountry,
  onDocument,
}: {
  row: RequirementItem;
  open: string | null;
  openDocument: string | null;
  onCase: (id: string) => void;
  onCountry: (row: RequirementItem) => void;
  onDocument: (id: string) => void;
}) {
  const { t } = useI18n();
  if (row.kind === "document" && row.requirementId) {
    const id = row.requirementId;
    return (
      <Button
        aria-label={t("ops.requirements.reviewDocOf", {
          document: row.document ? documentLabel(t, row.document) : "",
          name: row.name,
        })}
        size="sm"
        variant={openDocument === id ? "primary" : "secondary"}
        onPress={() => onDocument(id)}
      >
        {t("ops.requirements.review")}
      </Button>
    );
  }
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

/**
 * Why the identity cases and register documents are not on the board (state C on the board), and
 * that the rest is. Both are the reviewers' reads behind the same gate.
 */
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
  if (r.kind === "document") return r.document ? documentLabel(t, r.document) : "";
  if (r.kind !== "identity") return t(`ops.requirements.kind.${r.kind}`);
  const purpose =
    r.purpose && (VERIFICATION_PURPOSES as readonly string[]).includes(r.purpose)
      ? t(`ops.verify.purpose.${r.purpose}` as Parameters<T>[0])
      : (r.purpose ?? "");
  return t("ops.requirements.identityOf", { purpose });
}
