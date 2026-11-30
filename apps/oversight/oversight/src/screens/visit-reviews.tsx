import type { OversightSession, ReviewFlag, VisitReview } from "@academorix/oversight-api";
import { CircleInfo, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { Tabs } from "@heroui/react";
import { useCallback, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { OfficialLine } from "@/components/case-kit/case-kit";
import { EntityLink } from "@/components/entity-link/entity-link";
import { InspectionsTabs } from "@/components/inspections-tabs/inspections-tabs";
import { StatusChip } from "@/components/kit-console/status-chip";
import { ALL, type ResourceFilter } from "@/components/kit-console/filters";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
} from "@/components/kit-console/resource-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { ReviewSheet } from "@/components/visit-mode/review-sheet";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  canDecide,
  REVIEW_FLAGS,
  REVIEW_STATES,
  reviewQuery,
  reviewViewOf,
} from "@/functions/visit-reviews.function";
import { NotAvailableScreen } from "@/screens/not-available";

/*
 * The review queue of closed visits (wave 7, officials who review visits): the visits the app flagged (a start off
 * site, answers too fast, evidence missing, a tamper signal, a long absence) come first, then clean ones picked at
 * random; each is decided once, accepted, needing a follow-up or escalated, with a reason when it is not accepted.
 * The server owns the order and the page; the decision is a sheet named in the address (`?decide=`).
 */

const TABLE = "visit-reviews";
const rowId = (r: VisitReview) => r.id;

export function VisitReviewsScreen({ session }: { session: OversightSession }) {
  return session.can.reviewVisits ? (
    <Queue session={session} />
  ) : (
    <NotAvailableScreen kind="forbidden" />
  );
}

/** A flag is a chip with an icon and words; the random pick is information, the rest are warnings. */
function FlagChip({ flag }: { flag: ReviewFlag }) {
  const { t } = useI18n();
  const sample = flag === "random_sample";
  return (
    <StatusChip
      icon={sample ? CircleInfo : TriangleExclamation}
      label={t(`oversight.visitReviews.flag.${flag}`)}
      tone={sample ? "default" : "warning"}
    />
  );
}

/*
 * The table cells that draw markup are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and formats where it is drawn.
 */

function VisitCell({ row }: { row: VisitReview }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  return (
    <span className="block space-y-1">
      <EntityLink entity={{ kind: "academy", id: row.academy.id }}>
        {text(row.academy.name)}
      </EntityLink>
      <span className="block text-xs font-normal text-muted">
        {t("oversight.visitReviews.closed", { date: date(row.closedAt.slice(0, 10)) })}
      </span>
    </span>
  );
}
const visitOf = (r: VisitReview) => <VisitCell row={r} />;
const inspectorOf = (r: VisitReview) => <OfficialLine official={r.inspector} />;

function FlagsCell({ row }: { row: VisitReview }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {row.flags.map((f) => (
        <FlagChip key={f} flag={f} />
      ))}
    </span>
  );
}
const flagsOf = (r: VisitReview) => <FlagsCell row={r} />;

function StateCell({ row }: { row: VisitReview }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  return row.state === "waiting" ? (
    <StatusChip icon={Clock} label={t("oversight.visitReviews.state.waiting")} tone="warning" />
  ) : (
    <span className="block text-sm">
      <span className="block font-medium">
        {row.decision
          ? t(`oversight.visitReviews.decision.${row.decision}`)
          : t("oversight.visitReviews.state.decided")}
      </span>
      {row.decidedBy && row.decidedAt ? (
        <span className="block text-xs text-muted">
          {t("oversight.visitReviews.decidedBy", {
            name: text(row.decidedBy.name),
            date: date(row.decidedAt.slice(0, 10)),
          })}
        </span>
      ) : null}
    </span>
  );
}
const stateOf = (r: VisitReview) => <StateCell row={r} />;

function Queue({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const view = reviewViewOf({ state: params.get("state"), flag: params.get("flag") });
  const { resource, paging, first } = useCursorList(
    "inspections",
    "listVisitReviews",
    reviewQuery(view),
    { tableId: TABLE, getId: rowId },
  );
  const rows = resource.rows;
  const decideId = params.get("decide");
  const deciding = useMemo(() => rows?.find((r) => r.id === decideId) ?? null, [rows, decideId]);

  const go = useCallback(
    (next: { state?: string; flag?: ReviewFlag | null }) =>
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          out.delete("decide");
          const state = next.state ?? view.state;
          const flag = next.flag === undefined ? view.flag : next.flag;
          if (state === "waiting") out.delete("state");
          else out.set("state", state);
          if (flag === null) out.delete("flag");
          else out.set("flag", flag);
          return out;
        },
        { replace: true },
      ),
    [setParams, view.flag, view.state],
  );

  const openDecision = (r: VisitReview) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        out.set("decide", r.id);
        return out;
      },
      { state: { decide: true } },
    );
  // Opened from this page, closing is the way back; from a link it only leaves the address.
  const openedHere = (location.state as { decide?: boolean } | null)?.decide === true;
  const closeDecision = () => {
    if (openedHere) void navigate(-1);
    else
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          out.delete("decide");
          return out;
        },
        { replace: true },
      );
  };

  const filters: ResourceFilter[] = [
    {
      id: "flag",
      label: t("oversight.visitReviews.filter.flag"),
      allLabel: t("oversight.visitReviews.filter.allFlags"),
      options: REVIEW_FLAGS.map((id) => ({ id, label: t(`oversight.visitReviews.flag.${id}`) })),
      value: view.flag ?? ALL,
      onChange: (value) => go({ flag: REVIEW_FLAGS.find((f) => f === value) ?? null }),
    },
  ];

  const columns: ResourceColumn<VisitReview>[] = [
    {
      id: "visit",
      header: t("oversight.visitReviews.col.visit"),
      isPrimary: true,
      cell: visitOf,
    },
    {
      id: "inspector",
      header: t("oversight.visitReviews.col.inspector"),
      cell: inspectorOf,
    },
    {
      id: "flags",
      header: t("oversight.visitReviews.col.flags"),
      cell: flagsOf,
    },
    {
      id: "state",
      header: t("oversight.visitReviews.col.state"),
      cell: stateOf,
    },
  ];

  const rowActions: RowAction<VisitReview>[] = [
    {
      id: "decide",
      label: t("oversight.visitReviews.act.decide"),
      isAvailable: canDecide,
      onAction: openDecision,
    },
    {
      id: "visit",
      label: t("oversight.visitReviews.act.visit"),
      isAvailable: () => session.can.sections.includes("inspections"),
      onAction: (r) => void navigate(`/inspections/${r.inspectionId}/checklist`),
    },
  ];

  const table = (
    <ResourceTable
      ariaLabel={t(`oversight.visitReviews.state.tab.${view.state}`)}
      columns={columns}
      empty={{
        title: t(`oversight.visitReviews.empty.${view.state}.title`),
        description: t(`oversight.visitReviews.empty.${view.state}.body`),
      }}
      filters={filters}
      getRowId={rowId}
      minWidth={820}
      paging={paging}
      resource={resource}
      rowActions={rowActions}
      rowTitle={(r) => `${text(r.academy.name)} · ${date(r.closedAt.slice(0, 10))}`}
      summary={
        first
          ? t("oversight.visitReviews.listed", { shown: n(paging.loaded), total: n(first.total) })
          : undefined
      }
      tableId={TABLE}
      onClearAll={() => go({ flag: null })}
      onRowAction={(r) => {
        if (canDecide(r)) openDecision(r);
      }}
    />
  );

  return (
    <PageShell variant="list">
      <PageHeader
        description={t("oversight.visitReviews.subtitle", {
          authority: session.authority.shortName,
        })}
        title={t("oversight.visitReviews.title")}
      />
      <InspectionsTabs current="reviews" session={session} />
      <Tabs selectedKey={view.state} onSelectionChange={(key) => go({ state: String(key) })}>
        <Tabs.ListContainer className="max-w-full overflow-x-auto">
          <Tabs.List aria-label={t("oversight.visitReviews.state.label")}>
            {REVIEW_STATES.map((s) => (
              <Tabs.Tab key={s} id={s}>
                {t(`oversight.visitReviews.state.tab.${s}`)}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="space-y-4 px-0 pt-4" id={view.state}>
          {table}
        </Tabs.Panel>
      </Tabs>
      {deciding && canDecide(deciding) ? (
        <ReviewSheet review={deciding} onClose={closeDecision} />
      ) : null}
    </PageShell>
  );
}
