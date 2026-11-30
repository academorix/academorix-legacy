import type {
  OversightSession,
  VisitException,
  VisitExceptionKind,
} from "@academorix/oversight-api";
import { VISIT_EXCEPTION_KINDS } from "@academorix/oversight-api";
import { useVisitExceptionCounts } from "@academorix/oversight-api/react";
import { CircleInfo, Clock, Lock, TriangleExclamation } from "@gravity-ui/icons";
import { Tabs } from "@heroui/react";
import { useCallback, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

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
import { OfficialLine } from "@/components/case-kit/case-kit";
import { DecideExceptionSheet } from "@/components/presence/decide-sheets";
import { OneTimeSecretDialog, useOneTimeSecret } from "@/components/settings/one-time-secret";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  inboxQuery,
  inboxViewOf,
  INBOX_STATES,
  kindTone,
  rowDecision,
  type InboxState,
} from "@/functions/visit-exceptions.function";
import { NotAvailableScreen } from "@/screens/not-available";

/*
 * Visit exceptions (PRESENCE-AND-PROOF.md section 4: every way through the lock is counted and reviewed by a second
 * person): what inspectors report from the field that the office decides or acknowledges. A place proposal, an
 * attempted visit, a closure, a refused entry, a start that needs approval, a visit an inspector cannot make, a
 * conflict, a call for help, an immediate measure. For officials who review visits (`can.reviewVisits`); a closure is decided only by a
 * licensing officer (`can.decideClosures`, the row's `canDecide`); anyone else is told "Not available". Open first, a
 * cursor page at a time; the decision is a sheet named in the address (`?decide=`); a start approval's one-time
 * code is shown once, in the one-time dialog, and kept nowhere. Whether a row may be decided by the caller is the
 * server's answer on the row, never worked out here; nobody decides their own.
 */

const TABLE = "visit-exceptions";
const rowId = (e: VisitException) => e.id;

const ICON: Record<ReturnType<typeof kindTone>, typeof Clock> = {
  danger: TriangleExclamation,
  warning: Lock,
  default: CircleInfo,
};

/*
 * The table cells that draw more than a word are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and formats where it is drawn.
 */

function WhatCell({ row }: { row: VisitException }) {
  const { t, td } = useI18n();
  return (
    <span className="block max-w-80 space-y-1">
      <StatusChip
        icon={ICON[kindTone(row.kind)]}
        label={t(`oversight.visitInbox.kind.${row.kind}`)}
        tone={kindTone(row.kind)}
      />
      <span className="block text-sm font-normal text-muted">
        {td(`oversight.visitException.${row.summary.key}`, "")}
      </span>
    </span>
  );
}
const whatOf = (e: VisitException) => <WhatCell row={e} />;

function AcademyCell({ row }: { row: VisitException }) {
  const { text } = useI18n();
  return (
    <EntityLink entity={{ kind: "academy", id: row.academy.id }}>
      {text(row.academy.name)}
    </EntityLink>
  );
}
const academyOf = (e: VisitException) => <AcademyCell row={e} />;

const inspectorOf = (e: VisitException) => <OfficialLine official={e.inspector} />;

function WhenCell({ row }: { row: VisitException }) {
  const { date, time } = useFmt();
  return (
    <span className="whitespace-nowrap">
      {date(row.at.slice(0, 10))} · <bdi dir="ltr">{time(row.at)}</bdi>
    </span>
  );
}
const whenOf = (e: VisitException) => <WhenCell row={e} />;

function StateCell({ row }: { row: VisitException }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  return row.state === "open" ? (
    <StatusChip icon={Clock} label={t("oversight.visitInbox.state.open")} tone="warning" />
  ) : (
    <span className="block text-sm">
      <span className="block font-medium">
        {row.decision
          ? t(`oversight.visitInbox.decided.${row.decision}`)
          : t("oversight.visitInbox.state.decided")}
      </span>
      {row.decidedBy && row.decidedAt ? (
        <span className="block text-xs text-muted">
          {t("oversight.visitInbox.decidedBy", {
            name: text(row.decidedBy.name),
            date: date(row.decidedAt.slice(0, 10)),
          })}
        </span>
      ) : null}
    </span>
  );
}
const stateOf = (e: VisitException) => <StateCell row={e} />;

export function VisitExceptionsScreen({ session }: { session: OversightSession }) {
  // The list is the office's to read (`can.reviewVisits`); `can.decideClosures` is what lets a licensing officer decide a closure.
  return session.can.reviewVisits ? (
    <Inbox session={session} />
  ) : (
    <NotAvailableScreen kind="forbidden" />
  );
}

function Inbox({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, time } = useFmt();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const view = inboxViewOf({ state: params.get("state"), kind: params.get("kind") });
  const counts = useVisitExceptionCounts({}, session.can.reviewVisits);
  const secret = useOneTimeSecret();
  const [secretEnds, setSecretEnds] = useState<string | null>(null);
  const { resource, paging, first } = useCursorList(
    "inspections",
    "listVisitExceptions",
    inboxQuery(view),
    { tableId: TABLE, getId: rowId },
  );
  const rows = resource.rows;
  const decideId = params.get("decide");
  const deciding = useMemo(() => rows?.find((e) => e.id === decideId) ?? null, [rows, decideId]);

  const go = useCallback(
    (next: { state?: InboxState; kind?: VisitExceptionKind | null }) =>
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          out.delete("decide");
          const state = next.state ?? view.state;
          const kind = next.kind === undefined ? view.kind : next.kind;
          if (state === "open") out.delete("state");
          else out.set("state", state);
          if (kind === null) out.delete("kind");
          else out.set("kind", kind);
          return out;
        },
        { replace: true },
      ),
    [setParams, view.kind, view.state],
  );

  const openDecision = (e: VisitException) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        out.set("decide", e.id);
        return out;
      },
      { state: { decide: true } },
    );
  // Opened from this page: closing is the way back, so Back never opens the sheet again. From a link: it leaves the address.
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

  const kindCount = (kind: VisitExceptionKind) =>
    counts.data?.byKind.find((c) => c.kind === kind)?.total;
  const filters: ResourceFilter[] = [
    {
      id: "kind",
      label: t("oversight.visitInbox.filter.kind"),
      allLabel: t("oversight.visitInbox.filter.allKinds"),
      options: VISIT_EXCEPTION_KINDS.map((id) => {
        const count = kindCount(id);
        return {
          id,
          label:
            count === undefined
              ? t(`oversight.visitInbox.kind.${id}`)
              : t("oversight.visitInbox.kindCount", {
                  kind: t(`oversight.visitInbox.kind.${id}`),
                  count: n(count),
                }),
        };
      }),
      value: view.kind ?? ALL,
      onChange: (value) => go({ kind: VISIT_EXCEPTION_KINDS.find((k) => k === value) ?? null }),
    },
  ];

  const columns: ResourceColumn<VisitException>[] = [
    { id: "what", header: t("oversight.visitInbox.col.what"), isPrimary: true, cell: whatOf },
    { id: "academy", header: t("oversight.visitInbox.col.academy"), cell: academyOf },
    { id: "inspector", header: t("oversight.visitInbox.col.inspector"), cell: inspectorOf },
    { id: "when", header: t("oversight.visitInbox.col.when"), cell: whenOf },
    { id: "state", header: t("oversight.visitInbox.col.state"), cell: stateOf },
  ];

  const rowActions: RowAction<VisitException>[] = [
    {
      id: "decide",
      label: t("oversight.visitInbox.act.decide"),
      isAvailable: (e) => rowDecision(e) !== null,
      onAction: openDecision,
    },
    {
      id: "visit",
      label: t("oversight.visitInbox.act.visit"),
      isAvailable: () => session.can.sections.includes("inspections"),
      onAction: (e) => void navigate(`/inspections/${e.inspectionId}/checklist`),
    },
  ];

  const openCount = counts.data?.open;
  const decidedCount = counts.data ? counts.data.total - counts.data.open : undefined;
  const stateCount = (s: InboxState) =>
    s === "open" ? openCount : s === "decided" ? decidedCount : counts.data?.total;

  const table = (
    <ResourceTable
      ariaLabel={t(`oversight.visitInbox.state.tab.${view.state}`)}
      columns={columns}
      empty={{
        title: t(`oversight.visitInbox.empty.${view.state}.title`),
        description: t(`oversight.visitInbox.empty.${view.state}.body`),
      }}
      filters={filters}
      getRowId={rowId}
      minWidth={900}
      paging={paging}
      resource={resource}
      rowActions={rowActions}
      rowTitle={(e) => `${t(`oversight.visitInbox.kind.${e.kind}`)} · ${text(e.academy.name)}`}
      summary={
        first
          ? t("oversight.visitInbox.listed", { shown: n(paging.loaded), total: n(first.total) })
          : undefined
      }
      tableId={TABLE}
      onClearAll={() => go({ kind: null })}
      onRowAction={(e) => {
        if (rowDecision(e)) openDecision(e);
      }}
    />
  );

  return (
    <PageShell variant="list">
      <PageHeader
        description={t("oversight.visitInbox.subtitle", { authority: session.authority.shortName })}
        title={t("oversight.visitInbox.title")}
      />
      <InspectionsTabs current="exceptions" session={session} />
      <Tabs selectedKey={view.state} onSelectionChange={(key) => go({ state: key as InboxState })}>
        <Tabs.ListContainer className="max-w-full overflow-x-auto">
          <Tabs.List aria-label={t("oversight.visitInbox.state.label")}>
            {INBOX_STATES.map((s) => {
              const count = stateCount(s);
              return (
                <Tabs.Tab
                  key={s}
                  aria-label={
                    count === undefined
                      ? t(`oversight.visitInbox.state.tab.${s}`)
                      : t("oversight.visitInbox.state.count", {
                          state: t(`oversight.visitInbox.state.tab.${s}`),
                          count: n(count),
                        })
                  }
                  id={s}
                >
                  {t(`oversight.visitInbox.state.tab.${s}`)}
                  {count !== undefined ? (
                    <span aria-hidden className="ms-1.5 text-muted tabular-nums">
                      {n(count)}
                    </span>
                  ) : null}
                  <Tabs.Indicator />
                </Tabs.Tab>
              );
            })}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="space-y-4 px-0 pt-4" id={view.state}>
          {table}
        </Tabs.Panel>
      </Tabs>
      {deciding && rowDecision(deciding) ? (
        <DecideExceptionSheet
          exception={deciding}
          onClose={closeDecision}
          onSecret={(made) => {
            setSecretEnds(made.expiresAt);
            secret.show(made.code);
          }}
        />
      ) : null}
      <OneTimeSecretDialog
        body={t("oversight.visitInbox.start.secretBody", {
          time: secretEnds ? time(secretEnds) : "",
        })}
        dispatch={secret.dispatch}
        state={secret.state}
        title={t("oversight.visitInbox.start.secretTitle")}
        what={t("oversight.visitInbox.start.secretShort")}
      />
    </PageShell>
  );
}
