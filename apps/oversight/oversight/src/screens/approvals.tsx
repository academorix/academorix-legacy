import type {
  ApprovalScope,
  ApprovalState,
  OversightSession,
  PendingAction,
} from "@academorix/oversight-api";
import { Tabs } from "@heroui/react";
import { useNavigate, useSearchParams } from "react-router";

import { ApprovalSheet } from "@/components/approval-sheet/approval-sheet";
import { ApprovalStateChip, useApprovalWords } from "@/components/approval-kit/approval-kit";
import { Ltr, OfficialLine } from "@/components/case-kit/case-kit";
import { EntityLink } from "@/components/entity-link/entity-link";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
} from "@/components/kit-console/resource-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import {
  daysLeft,
  inboxQuery,
  inboxViewOf,
  nextStep,
  scopeCount,
  scopesFor,
  stateCount,
  stateTabsFor,
} from "@/functions/approvals.function";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Approvals (boards CcApprovals, CcApprovalChain): a governed action does not apply when it is asked
 * for, it waits here for the approvers its chain names. Three views with the server's own counts:
 * what waits for me, what I asked for, and (for whoever may see them all) everyone's; under the last
 * two the states, because "asked by me" and "everyone's" hold what was decided as well. A row opens
 * the approval as a sheet named in the address. Nothing is worked out here: who may decide, who is
 * next and how long it waits are the server's answers.
 */

const TABLE = "approvals";
const rowId = (a: PendingAction) => a.approvalId;

function useColumns(session: OversightSession): ResourceColumn<PendingAction>[] {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const words = useApprovalWords();
  return [
    {
      id: "what",
      header: t("oversight.approvals.col.what"),
      isPrimary: true,
      cell: (a) => (
        <span className="block max-w-80 space-y-0.5">
          <span className="block font-semibold">{words.summary(a)}</span>
          <span className="flex flex-wrap items-center gap-x-2 text-xs font-normal text-muted">
            <Ltr>{a.approvalId}</Ltr>
            {a.subject.kind === "case" || a.subject.kind === "request" ? (
              <EntityLink entity={{ kind: "academy", id: a.subject.academy.id }}>
                {text(a.subject.academy.name)}
              </EntityLink>
            ) : null}
          </span>
        </span>
      ),
    },
    {
      id: "askedBy",
      header: t("oversight.approvals.col.askedBy"),
      cell: (a) => (
        <span className="block space-y-0.5">
          <OfficialLine official={a.requestedBy} />
          <span className="block text-xs text-muted">
            {date(a.requestedAt.slice(0, 10))} · <bdi dir="ltr">{time(a.requestedAt)}</bdi>
          </span>
        </span>
      ),
    },
    {
      id: "stands",
      header: t("oversight.approvals.col.stands"),
      cell: (a) => {
        const next = nextStep(a);
        return (
          <span className="flex max-w-60 flex-col items-start gap-1">
            <ApprovalStateChip state={a.state} />
            <span className="text-xs text-muted">
              {next
                ? `${t("oversight.approvals.row.stepOf", {
                    step: next.index + 1,
                    steps: a.steps.length,
                  })} · ${t("oversight.approvals.row.next", { who: words.who(next) })}`
                : a.closedAt
                  ? t("oversight.approvals.closedOn", {
                      state: words.state(a.state),
                      date: date(a.closedAt.slice(0, 10)),
                    })
                  : ""}
            </span>
          </span>
        );
      },
    },
    {
      id: "left",
      header: t("oversight.approvals.col.left"),
      cell: (a) => {
        const left = daysLeft(a, session.now);
        return left === null ? null : (
          <span className="whitespace-nowrap">
            {t("oversight.approvals.left", { count: left })}
          </span>
        );
      },
    },
  ];
}

export function ApprovalsScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const routeSheet = useRouteSheet();
  const [params, setParams] = useSearchParams();
  const offered = scopesFor(session.can);
  const view = inboxViewOf({ scope: params.get("scope"), state: params.get("state") }, offered);
  const columns = useColumns(session);
  const { resource, paging, first } = useCursorList("access", "listApprovals", inboxQuery(view), {
    tableId: TABLE,
    getId: rowId,
  });
  const counts = first?.counts;
  const stateTabs = stateTabsFor(view.scope);
  const openSheet = routeSheet.sheet?.name === "approval" ? routeSheet.sheet.ref : null;

  // Another scope or state is another query: the list starts again at its first page.
  const go = (next: { scope?: ApprovalScope; state?: ApprovalState | null }) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        const scope = next.scope ?? view.scope;
        const state = next.scope !== undefined ? null : (next.state ?? null);
        if (scope === "mine") out.delete("scope");
        else out.set("scope", scope);
        if (state === null) out.delete("state");
        else out.set("state", state);
        return out;
      },
      { replace: true },
    );

  const rowActions: RowAction<PendingAction>[] = [
    {
      id: "open",
      label: t("oversight.approvals.rowAction.open"),
      onAction: (a) => routeSheet.open("approval", null, a.approvalId),
    },
    {
      id: "about",
      label: t("oversight.approvals.openAbout"),
      isAvailable: (a) =>
        a.subject.kind === "case"
          ? session.can.sections.includes("cases")
          : a.subject.kind === "request"
            ? session.can.sections.includes("requests")
            : false,
      onAction: (a) =>
        void navigate(
          `/${a.subject.kind === "case" ? "cases" : "requests"}/${encodeURIComponent(a.subject.id)}`,
        ),
    },
  ];

  const scopeLabel = (s: ApprovalScope) => t(`oversight.approvals.scope.${s}`);
  const stateWord = (s: ApprovalState | null) =>
    s === null
      ? t("oversight.approvals.state.any")
      : s === "pending"
        ? t("oversight.approvals.stateTab.pending")
        : t(`oversight.approvals.state.${s}`);

  const table = (
    <ResourceTable
      ariaLabel={scopeLabel(view.scope)}
      columns={columns}
      empty={
        view.state !== null
          ? {
              title: t("oversight.approvals.empty.state.title"),
              description: t("oversight.approvals.empty.state.body"),
            }
          : {
              title: t(`oversight.approvals.empty.${view.scope}.title`),
              description: t(`oversight.approvals.empty.${view.scope}.body`),
            }
      }
      getRowId={rowId}
      minWidth={880}
      paging={paging}
      resource={resource}
      rowActions={rowActions}
      rowTitle={(a) => `${a.approvalId} · ${text(a.requestedBy.name)}`}
      summary={
        first
          ? t("oversight.approvals.listed", { shown: n(paging.loaded), total: n(first.total) })
          : undefined
      }
      tableId={TABLE}
      onRowAction={(a) => routeSheet.open("approval", null, a.approvalId)}
    />
  );

  return (
    <PageShell variant="list">
      <PageHeader
        description={t("oversight.approvals.subtitle", { authority: session.authority.shortName })}
        title={t("oversight.approvals.title")}
      />

      <Tabs
        selectedKey={view.scope}
        onSelectionChange={(key) => go({ scope: key as ApprovalScope })}
      >
        <Tabs.ListContainer className="max-w-full overflow-x-auto">
          <Tabs.List aria-label={t("oversight.approvals.scope.label")}>
            {offered.map((s) => {
              const count = scopeCount(counts, s);
              return (
                <Tabs.Tab
                  key={s}
                  aria-label={
                    count === undefined
                      ? scopeLabel(s)
                      : t("oversight.approvals.scope.count", {
                          scope: scopeLabel(s),
                          count: n(count),
                        })
                  }
                  id={s}
                >
                  {scopeLabel(s)}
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
        <Tabs.Panel className="space-y-4 px-0 pt-4" id={view.scope}>
          {stateTabs.length > 0 ? (
            <Tabs
              selectedKey={view.state ?? "any"}
              onSelectionChange={(key) =>
                go({ state: key === "any" ? null : (key as ApprovalState) })
              }
            >
              <Tabs.ListContainer className="max-w-full overflow-x-auto">
                <Tabs.List aria-label={t("oversight.approvals.state.label")}>
                  {stateTabs.map((s) => {
                    const count = stateCount(counts, s);
                    return (
                      <Tabs.Tab
                        key={s ?? "any"}
                        aria-label={
                          count === undefined
                            ? stateWord(s)
                            : t("oversight.approvals.scope.count", {
                                scope: stateWord(s),
                                count: n(count),
                              })
                        }
                        id={s ?? "any"}
                      >
                        {stateWord(s)}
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
              <Tabs.Panel className="px-0 pt-4" id={view.state ?? "any"}>
                {table}
              </Tabs.Panel>
            </Tabs>
          ) : (
            table
          )}
        </Tabs.Panel>
      </Tabs>

      {openSheet ? (
        <ApprovalSheet approvalId={openSheet} session={session} onClose={routeSheet.close} />
      ) : null}
    </PageShell>
  );
}
