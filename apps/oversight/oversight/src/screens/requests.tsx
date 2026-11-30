import type { OversightSession, RequestRow, RequestTab } from "@academorix/oversight-api";
import { Button } from "@heroui/react";
import { useNavigate, useSearchParams } from "react-router";

import { ApprovalStateChip } from "@/components/approval-kit/approval-kit";
import { Ltr, OfficialLine } from "@/components/case-kit/case-kit";
import { EntityLink } from "@/components/entity-link/entity-link";
import { Panel } from "@/components/kit/kit";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { LiveAsOf } from "@/components/live-feed/live-feed";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
} from "@/components/kit-console/resource-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { Notice } from "@/components/notice/notice";
import { RequestStatusChip, useRequestWords } from "@/components/request-kit/request-kit";
import { RequestSheet } from "@/components/request-sheet/request-sheet";
import { RECORD_LISTS, useDrawers } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Named record requests (design canvas, board CcRequests): the one way a record about one child
 * reaches the authority. Each is approved by a second official and answered by the academy, and
 * every opening is logged. The list never shows a record, only where each request stands.
 */

const TABS = ["all", "open", "shared", "refused", "closed"] as const;
type TabKey = (typeof TABS)[number];
/** The table's key: its saved layout, and the order a request's drawer steps through. */
const REQUESTS_TABLE = RECORD_LISTS.request;
const rowId = (r: RequestRow) => r.id;

function useColumns(): ResourceColumn<RequestRow>[] {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const names = useNames();
  const words = useRequestWords();
  const sentence = useTextRef();
  return [
    {
      id: "request",
      header: t("oversight.requests.col.request"),
      isPrimary: true,
      cell: (r) => (
        <span className="block max-w-60 space-y-0.5">
          <EntityLink className="font-semibold" entity={{ kind: "request", id: r.id }}>
            <Ltr>{r.id}</Ltr>
          </EntityLink>
          <span className="block font-normal">{words.kind(r.recordKind)}</span>
          <span className="block text-xs font-normal text-muted">
            <bdi>{words.scope(r)}</bdi> · {text(r.legalBasis.label)}
          </span>
        </span>
      ),
    },
    {
      id: "academy",
      header: t("oversight.requests.col.academy"),
      cell: (r) => (
        <span className="block space-y-0.5">
          <EntityLink className="font-medium" entity={{ kind: "academy", id: r.academy.id }}>
            {text(r.academy.name)}
          </EntityLink>
          <span className="block text-xs text-muted">
            {names.area(r.areaId)} · {names.office(r.officeId)}
          </span>
        </span>
      ),
    },
    {
      id: "askedBy",
      header: t("oversight.requests.col.askedBy"),
      cell: (r) => (
        <span className="block space-y-0.5">
          <OfficialLine official={r.askedBy} />
          <span className="block text-xs text-muted">{words.when(r.askedAt)}</span>
        </span>
      ),
    },
    {
      id: "approvedBy",
      header: t("oversight.requests.col.approvedBy"),
      cell: (r) => (
        <span className="block space-y-0.5">
          <OfficialLine official={r.approver} />
          <span className="block text-xs text-muted">
            {r.approvedAt ? words.when(r.approvedAt) : t("oversight.requests.askedToApprove")}
          </span>
        </span>
      ),
    },
    {
      id: "status",
      header: t("oversight.requests.col.status"),
      cell: (r) => (
        <span className="flex max-w-52 flex-col items-start gap-1">
          <RequestStatusChip status={r.status} />
          {r.pendingApprovalId ? <ApprovalStateChip state="pending" /> : null}
          <span className="text-xs text-muted">
            {r.status === "awaiting_approval"
              ? t("oversight.requests.line.academyNext")
              : r.status === "awaiting_academy" && r.answerBy
                ? t("oversight.requests.line.answerBy", { date: date(r.answerBy) })
                : r.status === "refused" && r.refusal
                  ? `${t("oversight.requests.line.refusedBy", {
                      name: text(r.refusal.by.name),
                      date: date(r.refusal.at),
                    })} · ${sentence("oversight.requestRefusal.", r.refusal.reason)}`
                  : r.status === "declined" && r.declined
                    ? t("oversight.requests.line.declinedBy", {
                        name: text(r.declined.by.name),
                        date: date(r.declined.at),
                      })
                    : r.status === "shared" && r.shared
                      ? `${t("oversight.requests.line.sharedBy", {
                          name: text(r.shared.by.name),
                          date: date(r.shared.at),
                        })}${r.shared.familyTold ? ` · ${t("oversight.requests.line.familyTold")}` : ""}`
                      : t("oversight.requests.line.readTimes", { count: r.openings })}
          </span>
        </span>
      ),
    },
    {
      id: "until",
      header: t("oversight.requests.col.until"),
      cell: (r) => (
        <span className="block space-y-0.5">
          {r.status === "shared" && r.readableUntil ? (
            <>
              <span className="block font-medium">{words.when(r.readableUntil)}</span>
              <span className="block text-xs text-muted">
                {r.firstOpenedAt
                  ? t("oversight.requests.until.firstOpened", { when: words.when(r.firstOpenedAt) })
                  : t("oversight.requests.until.notOpened")}
              </span>
            </>
          ) : r.status === "shared" || r.status === "awaiting_approval" ? (
            <span>{t("oversight.requests.until.days", { days: r.days })}</span>
          ) : r.status === "awaiting_academy" ? (
            <span>{t("oversight.requests.until.then", { days: r.days })}</span>
          ) : r.endedAt ? (
            <>
              <span className="block">
                {t("oversight.requests.until.ended", { when: words.when(r.endedAt) })}
              </span>
              <span className="block text-xs text-muted">
                {t("oversight.requests.until.noLonger")}
              </span>
            </>
          ) : (
            <span className="text-muted">{t("oversight.requests.until.nothing")}</span>
          )}
        </span>
      ),
    },
  ];
}

export function RequestsScreen({
  session,
  asking = false,
}: {
  session: OversightSession;
  /** The address is `/requests/new`: the sheet is open over the list. */
  asking?: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useRequestWords();
  const navigate = useNavigate();
  const drawers = useDrawers();
  const [params, setParams] = useSearchParams();
  const tab: TabKey = TABS.find((x) => x === params.get("tab")) ?? "all";
  const columns = useColumns();
  const {
    resource,
    paging,
    first: page,
  } = useCursorList("requests", "listRequests", tab === "all" ? {} : { tab: tab as RequestTab }, {
    tableId: REQUESTS_TABLE,
    getId: rowId,
  });
  const s = page?.summary;
  const readable = s?.readableNow[0];

  // Another tab is another query: the list starts over at its first page.
  const setTab = (next: TabKey) => {
    setParams(next === "all" ? {} : { tab: next }, { replace: true });
  };

  const rowActions: RowAction<RequestRow>[] = [
    {
      id: "page",
      label: t("oversight.drawer.openPage"),
      onAction: (r) => void navigate(`/requests/${encodeURIComponent(r.id)}`),
    },
    {
      id: "view",
      label: t("oversight.request.openView"),
      isAvailable: (r) => r.can.openView,
      onAction: (r) => void navigate(`/requests/${encodeURIComponent(r.id)}/view`),
    },
  ];

  const table = (
    <ResourceTable
      ariaLabel={t("oversight.requests.title")}
      columns={columns}
      empty={{
        title: t("oversight.requests.empty.title"),
        description: t("oversight.requests.empty.body"),
      }}
      getRowId={rowId}
      minWidth={1060}
      paging={paging}
      resource={resource}
      rowActions={rowActions}
      rowTitle={rowId}
      onRowAction={(r) => drawers.open({ kind: "request", id: r.id })}
      summary={
        page
          ? t("oversight.requests.listed", { shown: n(paging.loaded), total: n(page.total) })
          : undefined
      }
      tableId={REQUESTS_TABLE}
    />
  );

  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <LiveAsOf surface="requests" />
            {session.can.requestRecords ? (
              <Button size="sm" variant="primary" onPress={() => void navigate("/requests/new")}>
                {t("oversight.requests.ask")}
              </Button>
            ) : null}
          </div>
        }
        description={t("oversight.requests.subtitle", { authority: session.authority.shortName })}
        title={t("oversight.requests.title")}
      />

      <Notice role="note" title={t("oversight.requests.noticeTitle")}>
        {t("oversight.requests.noticeBody")}
      </Notice>

      {s ? (
        <KpiTiles label={t("oversight.requests.figures")}>
          <KpiTile
            hint={t("oversight.requests.kpi.yearHint", {
              shared: n(s.shared),
              refused: n(s.refused),
              open: n(s.open),
            })}
            isSelected={tab === "all"}
            label={t("oversight.requests.kpi.year")}
            value={n(page?.counts.all ?? s.thisYear)}
            onPress={() => setTab("all")}
          />
          <KpiTile
            hint={t("oversight.requests.kpi.openHint", {
              approver: n(s.awaitingApprover),
              academy: n(s.awaitingAcademy),
            })}
            isSelected={tab === "open"}
            label={t("oversight.requests.kpi.open")}
            value={n(s.open)}
            onPress={() => setTab("open")}
          />
          <KpiTile
            hint={
              readable ? (
                <bdi>
                  {t("oversight.requests.kpi.readableHint", {
                    id: readable.id,
                    until: words.when(readable.until),
                  })}
                </bdi>
              ) : (
                t("oversight.requests.kpi.readableNone")
              )
            }
            isSelected={tab === "shared"}
            label={t("oversight.requests.kpi.shared")}
            value={n(page?.counts.shared ?? 0)}
            onPress={() => setTab("shared")}
          />
          <KpiTile
            isSelected={tab === "refused"}
            label={t("oversight.requests.kpi.refused")}
            value={n(s.refused)}
            onPress={() => setTab("refused")}
          />
          <KpiTile
            hint={t("oversight.requests.kpi.closedHint")}
            isSelected={tab === "closed"}
            label={t("oversight.requests.kpi.closed")}
            value={n(page?.counts.closed ?? 0)}
            onPress={() => setTab("closed")}
          />
        </KpiTiles>
      ) : null}

      {table}

      <Panel title={t("oversight.requests.how.title")}>
        <ol className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
          {(["1", "2", "3", "4"] as const).map((step) => (
            <li key={step} className="space-y-1">
              <p className="font-semibold">
                {n(Number(step))}. {t(`oversight.requests.how.${step}.title`)}
              </p>
              <p className="text-muted">{t(`oversight.requests.how.${step}.body`)}</p>
            </li>
          ))}
        </ol>
      </Panel>

      {asking && session.can.requestRecords ? (
        <RequestSheet
          academyId={params.get("academy")}
          session={session}
          onClose={() => void navigate("/requests")}
        />
      ) : null}
    </PageShell>
  );
}
