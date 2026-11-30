import type {
  EvidenceList,
  EvidenceRow,
  EvidenceTab,
  OversightSession,
} from "@academorix/oversight-api";
import { useEvidenceAccess } from "@academorix/oversight-api/react";
import { CircleExclamation, Lock } from "@gravity-ui/icons";
import { Button, Tabs } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { OfficialLine, useCaseWords } from "@/components/case-kit/case-kit";
import { BulkBar } from "@/components/bulk-bar/bulk-bar";
import { EntityLink } from "@/components/entity-link/entity-link";
import {
  EvidenceStatusChip,
  SafetyChip,
  useWaitWords,
} from "@/components/evidence-kit/evidence-kit";
import { Loading, Panel } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Stat } from "@/components/kpi/kpi";
import { EmptyState } from "@/components/kit-console/empty-state";
import { ErrorState } from "@/components/kit-console/error-state";
import { ALL, type ResourceFilter } from "@/components/kit-console/filters";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { LiveAsOf } from "@/components/live-feed/live-feed";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
} from "@/components/kit-console/resource-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { inServerOrder } from "@/functions/cursor-list.function";
import { useKeyedState } from "@/functions/keyed-state.function";
import { useOffices } from "@/components/map-filters/map-filters";
import { ActionLink } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Evidence (design canvas, board CcEvidenceQueue): what academies sent for the authority's
 * standards, waiting for a decision. Oldest first, safety items first among those that wait the
 * same time: the server's order. A document is never part of the list; it opens on the review
 * page through a signed link, and every opening is recorded. An official without the reviewer
 * role is told who reviews, and sees no queue.
 */

const TABS: readonly EvidenceTab[] = ["waiting", "escalated", "decided"];
const PILLARS = [
  "licensing",
  "people",
  "safeguarding",
  "health_safety",
  "facilities",
  "financial",
  "family",
] as const;
const SOURCES = ["document", "registry", "declaration", "system", "inspection", "survey"] as const;
const EVIDENCE_TABLE = "evidence";
const rowId = (row: EvidenceRow) => row.id;
const reviewHref = (row: EvidenceRow) => `/evidence/${encodeURIComponent(row.id)}`;

const noEvidencePicked = (): ReadonlyMap<string, EvidenceRow> => new Map();

function useColumns(
  tab: EvidenceTab,
  targetDays: number | undefined,
): ResourceColumn<EvidenceRow>[] {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const names = useNames();
  const words = useCaseWords();
  const wait = useWaitWords();
  const sentence = useTextRef();
  return [
    {
      id: "academy",
      header: t("oversight.drawer.academy.label"),
      isPrimary: true,
      cell: (row) => (
        <span className="block space-y-0.5">
          <EntityLink className="font-semibold" entity={{ kind: "academy", id: row.academy.id }}>
            {text(row.academy.name)}
          </EntityLink>
          <span className="block text-xs font-normal text-muted">{names.office(row.officeId)}</span>
        </span>
      ),
    },
    {
      id: "standard",
      header: t("oversight.cases.col.standard"),
      cell: (row) => (
        <span className="block min-w-52 space-y-0.5">
          <span className="block">{words.standard(row.standardKey)}</span>
          <span className="block text-xs text-muted">
            {[
              row.branch ? text(row.branch) : "",
              row.context && row.context.key !== "context.branch"
                ? sentence("oversight.evidence.", row.context)
                : "",
              t(`oversight.pillar.${row.pillar}`),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      ),
    },
    {
      id: "evidence",
      header: t("oversight.standards.col.evidence"),
      cell: (row) => (
        <span className="flex flex-col items-start gap-1">
          <span>{t(`oversight.source.${row.source}`)}</span>
          {row.safety ? <SafetyChip /> : null}
          {row.selfDeclared ? (
            <span className="text-xs text-muted">{t("oversight.evidence.selfDeclared")}</span>
          ) : null}
        </span>
      ),
    },
    tab === "decided"
      ? {
          id: "decided",
          header: t("oversight.evidence.col.decided"),
          cell: (row) => (row.decidedAt ? date(row.decidedAt.slice(0, 10)) : null),
        }
      : {
          id: "waiting",
          header: t("oversight.evidence.col.waiting"),
          cell: (row) => <span className="whitespace-nowrap">{wait(row.waitingMinutes)}</span>,
        },
    {
      id: "status",
      header: t("oversight.rulebook.col.status"),
      card: "status",
      cell: (row) => <EvidenceStatusChip row={row} targetDays={targetDays} />,
    },
    {
      id: "reviewer",
      header: t("oversight.evidence.col.reviewer"),
      cell: (row) => {
        const who = tab === "decided" ? (row.decidedBy ?? row.reviewer) : row.reviewer;
        return who ? (
          <OfficialLine official={who} />
        ) : (
          <span className="text-muted">{t("oversight.evidence.anyone")}</span>
        );
      },
    },
  ];
}

function Openings({ list }: { list: EvidenceList }) {
  const { t, text } = useI18n();
  const { n, time } = useFmt();
  const sentence = useTextRef();
  return (
    <Panel
      aside={
        <span className="text-sm text-muted tabular-nums">{n(list.openingsToday.length)}</span>
      }
      title={t("oversight.evidence.openings.title")}
    >
      {list.openingsToday.length === 0 ? (
        <p className="text-sm text-muted">{t("oversight.evidence.openings.none")}</p>
      ) : (
        <ul className="space-y-3 text-sm">
          {list.openingsToday.map((o) => (
            <li key={o.id} className="flex gap-3">
              <span className="shrink-0 text-muted tabular-nums" dir="ltr">
                {time(o.at)}
              </span>
              <span className="min-w-0 space-y-0.5">
                <span className="block font-medium">
                  {text(o.academy.name)} · {sentence("oversight.evidence.", o.document)}
                </span>
                <span className="block text-xs text-muted">
                  {sentence("oversight.evidence.", o.note)}
                </span>
                {o.live ? (
                  <ActionLink href={`/evidence/${encodeURIComponent(o.itemId)}`}>
                    {t("oversight.evidence.openings.openNow")}
                  </ActionLink>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">{t("oversight.evidence.openings.logged")}</p>
    </Panel>
  );
}

function Week({ list }: { list: EvidenceList }) {
  const { t } = useI18n();
  const { n, pct } = useFmt();
  return (
    <Panel title={t("oversight.evidence.week.title")}>
      <div className="grid grid-cols-2 gap-4">
        <Stat
          hint={
            list.week.reviewers !== null
              ? t("oversight.evidence.week.by", { reviewers: list.week.reviewers })
              : undefined
          }
          label={t("oversight.evidence.week.decided")}
          value={n(list.week.decided)}
        />
        <Stat
          hint={t("oversight.evidence.week.within", { days: list.summary.targetDays })}
          label={t("oversight.evidence.week.onTime")}
          value={pct(list.week.onTimePct)}
        />
      </div>
      <p className="mt-3 text-xs text-muted">{t("oversight.evidence.week.selfDeclared")}</p>
    </Panel>
  );
}

function Queue({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab: EvidenceTab = TABS.find((x) => x === params.get("tab")) ?? "waiting";
  const scope = params.get("scope") ?? undefined;
  const pillar = PILLARS.find((p) => p === params.get("pillar"));
  const source = SOURCES.find((s) => s === params.get("source"));
  const reviewer = params.get("reviewer") ?? undefined;
  const offices = useOffices(session);
  // A changed filter, tab or word is another query: the list starts over at its first page.
  const set = (changes: Record<string, string | null>) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  };

  // Typing searches after a short pause. What is typed stays in this component: never in the
  // address bar or the history (the other filters are in the address, a typed word is not).
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const searched = typed.trim();
    if (searched === q) return;
    const timer = setTimeout(() => setQ(searched), 250);
    return () => clearTimeout(timer);
  }, [typed, q]);

  const {
    resource,
    paging,
    first: data,
  } = useCursorList(
    "evidence",
    "listEvidence",
    {
      tab,
      ...(q ? { q } : {}),
      ...(scope ? { scope } : {}),
      ...(pillar ? { pillar } : {}),
      ...(source ? { source } : {}),
      ...(reviewer ? { reviewer } : {}),
    },
    { tableId: EVIDENCE_TABLE, getId: rowId },
  );
  const columns = useColumns(tab, data?.summary.targetDays);

  // The rows chosen for the selection bar, kept across pages and filters; a selection belongs to
  // the tab it was made in. "Review" opens the oldest of the ones the official may review.
  const [picked, setPicked] = useKeyedState(tab, noEvidencePicked);
  const reviewable = inServerOrder(picked, resource.rows ?? [], rowId).filter(
    (row) => row.canReview,
  );
  const onPick = (next: Set<string>) =>
    setPicked((prev) => {
      const kept = new Map<string, EvidenceRow>();
      for (const id of next) {
        const row = resource.rows?.find((r) => r.id === id) ?? prev.get(id);
        if (row) kept.set(id, row);
      }
      return kept;
    });

  const filters: ResourceFilter[] = [
    ...(offices.length > 1
      ? [
          {
            id: "scope",
            label: t("oversight.scope.label"),
            allLabel: t("oversight.scope.all"),
            options: offices.map((o) => ({ id: o.id, label: text(o.name) })),
            value: scope ?? ALL,
            onChange: (value: string) => set({ scope: value === ALL ? null : value }),
          },
        ]
      : []),
    {
      id: "pillar",
      label: t("oversight.evidence.filter.pillar"),
      allLabel: t("oversight.evidence.filter.allPillars"),
      options: PILLARS.map((p) => ({ id: p, label: t(`oversight.pillar.${p}`) })),
      value: pillar ?? ALL,
      onChange: (value) => set({ pillar: value === ALL ? null : value }),
    },
    {
      id: "source",
      label: t("oversight.standards.col.evidence"),
      allLabel: t("oversight.standards.filter.allEvidence"),
      options: SOURCES.map((s) => ({ id: s, label: t(`oversight.source.${s}`) })),
      value: source ?? ALL,
      onChange: (value) => set({ source: value === ALL ? null : value }),
    },
    {
      id: "reviewer",
      label: t("oversight.evidence.col.reviewer"),
      allLabel: t("oversight.evidence.anyone"),
      options: [
        { id: "unassigned", label: t("oversight.evidence.filter.unassigned") },
        ...(data?.reviewers ?? []).map((o) => ({ id: o.id, label: text(o.name) })),
      ],
      value: reviewer ?? ALL,
      onChange: (value) => set({ reviewer: value === ALL ? null : value }),
    },
  ];

  const rowActions: RowAction<EvidenceRow>[] = [
    {
      id: "review",
      label: t("oversight.evidence.review"),
      isAvailable: (row) => row.canReview,
      onAction: (row) => void navigate(reviewHref(row)),
    },
    {
      id: "open",
      label: t("oversight.evidence.open"),
      isAvailable: (row) => !row.canReview,
      onAction: (row) => void navigate(reviewHref(row)),
    },
  ];

  const s = data?.summary;
  const unfiltered = tab === "waiting" && !q && !scope && !pillar && !source && !reviewer;
  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          s ? (
            <>
              <LiveAsOf surface="evidence" />
              {s.overTarget > 0 ? (
                <StatusChip
                  icon={CircleExclamation}
                  label={t("oversight.evidence.overTargetCount", {
                    count: s.overTarget,
                    days: s.targetDays,
                  })}
                  tone="warning"
                />
              ) : null}
              {data?.oldestId ? (
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() =>
                    void navigate(`/evidence/${encodeURIComponent(data.oldestId ?? "")}`)
                  }
                >
                  {t("oversight.evidence.reviewOldest")}
                </Button>
              ) : null}
            </>
          ) : undefined
        }
        description={t("oversight.evidence.subtitle", {
          authority: session.authority.shortName,
        })}
        title={t("oversight.nav.evidence")}
      />

      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => set({ tab: key === "waiting" ? null : String(key) })}
      >
        <Tabs.ListContainer className="max-w-full overflow-x-auto">
          <Tabs.List aria-label={t("oversight.nav.evidence")}>
            {TABS.map((x) => (
              <Tabs.Tab key={x} id={x}>
                {t(`oversight.evidence.tab.${x}`)}
                {s && data && x !== "decided" ? (
                  <span className="ms-1.5 text-muted tabular-nums">
                    {n(x === "waiting" ? data.counts.waiting : data.counts.escalated)}
                  </span>
                ) : null}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="px-0 pt-4" id={tab}>
          {/* The queue's table needs about 900 px: the side panels sit beside it only where the page
              leaves it that much (1700 px and up), else below it, two side by side. */}
          <div className="grid gap-4 min-[1700px]:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-2">
              <ResourceTable
                ariaLabel={t(`oversight.evidence.tableLabel.${tab}`)}
                columns={columns}
                empty={{
                  title: t(`oversight.evidence.empty.${tab}.title`),
                  description: t(`oversight.evidence.empty.${tab}.body`),
                }}
                filters={filters}
                getRowId={rowId}
                minWidth={900}
                paging={paging}
                resource={resource}
                rowActions={rowActions}
                selection={
                  tab === "decided"
                    ? undefined
                    : { selected: new Set(picked.keys()), onChange: onPick }
                }
                onRowAction={(row) => void navigate(reviewHref(row))}
                rowTitle={(row) => text(row.academy.name)}
                search={{ value: typed, onChange: setTyped, label: t("oversight.evidence.find") }}
                summary={
                  data
                    ? t("oversight.evidence.listed", {
                        shown: n(paging.loaded),
                        // The whole queue counts the items of academies the list does not name.
                        total: n(unfiltered ? data.summary.waiting : data.total),
                      })
                    : undefined
                }
                tableId={EVIDENCE_TABLE}
                onClearAll={() => {
                  setTyped("");
                  setQ("");
                  set({ scope: null, pillar: null, source: null, reviewer: null });
                }}
              />
              <p className="text-xs text-muted">{t("oversight.evidence.order")}</p>
            </div>
            {data ? (
              <div className="grid items-start gap-4 md:grid-cols-2 min-[1700px]:grid-cols-1">
                <Openings list={data} />
                <Week list={data} />
              </div>
            ) : null}
          </div>
        </Tabs.Panel>
      </Tabs>

      <BulkBar
        count={picked.size}
        label={t("oversight.evidence.bulk.label")}
        onClear={() => setPicked(new Map())}
      >
        <Button
          isDisabled={reviewable.length === 0}
          size="sm"
          variant="secondary"
          onPress={() => {
            const first = reviewable[0];
            if (first) void navigate(reviewHref(first));
          }}
        >
          {t("oversight.evidence.bulk.review")}
        </Button>
        {reviewable.length === 0 ? (
          <span className="text-xs">{t("oversight.evidence.bulk.none")}</span>
        ) : null}
      </BulkBar>
    </PageShell>
  );
}

/** Board CcEvidenceQueue, second frame: an official without the reviewer role. */
function NotYours({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { list } = useFmt();
  const access = useEvidenceAccess();
  const data = access.data;
  return (
    <PageShell variant="list">
      <PageHeader title={t("oversight.nav.evidence")} />
      {data ? (
        <EmptyState
          action={
            session.can.sections.includes("academies") ? (
              <ActionLink href="/academies">{t("oversight.evidence.notYours.action")}</ActionLink>
            ) : undefined
          }
          icon={<Lock aria-hidden className="size-5" />}
          title={t("oversight.evidence.notYours.title")}
          why={t("oversight.evidence.notYours.why", {
            reviewers: list(data.reviewers.map((o) => text(o.name))),
            granters: list(data.grantedBy.map((o) => text(o.name))),
            role: td(`oversight.role.${session.official.role}`, session.official.role),
          })}
        />
      ) : access.isError ? (
        <ErrorState error={access.error} onRetry={() => void access.refetch()} />
      ) : (
        <Loading rows={4} />
      )}
    </PageShell>
  );
}

export function EvidenceScreen({ session }: { session: OversightSession }) {
  // The server's answer, never the role's name: the section and the capability together.
  return session.can.sections.includes("evidence") && session.can.reviewEvidence ? (
    <Queue session={session} />
  ) : (
    <NotYours session={session} />
  );
}
