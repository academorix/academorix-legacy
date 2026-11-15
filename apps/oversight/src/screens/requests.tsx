import type { OversightSession, RequestRow, RequestTab } from "@academorix/oversight-api";
import { useRequests } from "@academorix/oversight-api/react";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button, Tabs } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Ltr, OfficialLine } from "@/components/case-kit";
import { DataTable, type Column } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { Panel, QueryState } from "@/components/kit";
import { KpiTile, KpiTiles } from "@/components/kpi";
import { Notice } from "@/components/notice";
import { RequestStatusChip, useRequestWords } from "@/components/request-kit";
import { RequestSheet } from "@/components/request-sheet";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { useTextRef } from "@/lib/text-ref";

/*
 * Named record requests (design canvas, board CcRequests): the one way a record about one child
 * reaches the authority. Each is approved by a second official and answered by the academy, and
 * every opening is logged. The list never shows a record, only where each request stands.
 */

const TABS = ["all", "open", "shared", "refused", "closed"] as const;
type TabKey = (typeof TABS)[number];
const PAGE = 25;

function useColumns(): Column<RequestRow>[] {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const names = useNames();
  const words = useRequestWords();
  const sentence = useTextRef();
  const navigate = useNavigate();
  return [
    {
      id: "request",
      header: t("oversight.requests.col.request"),
      render: (r) => (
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
      render: (r) => (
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
      render: (r) => (
        <span className="block space-y-0.5">
          <OfficialLine official={r.askedBy} />
          <span className="block text-xs text-muted">{words.when(r.askedAt)}</span>
        </span>
      ),
    },
    {
      id: "approvedBy",
      header: t("oversight.requests.col.approvedBy"),
      render: (r) => (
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
      render: (r) => (
        <span className="flex max-w-52 flex-col items-start gap-1">
          <RequestStatusChip status={r.status} />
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
      render: (r) => (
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
    {
      id: "open",
      header: t("oversight.requests.col.open"),
      align: "end",
      render: (r) => (
        <Button
          aria-label={t("oversight.requests.openLabel", { id: r.id })}
          size="sm"
          variant={r.can.approve || r.can.openView ? "primary" : "secondary"}
          onPress={() => void navigate(`/requests/${encodeURIComponent(r.id)}`)}
        >
          {t("oversight.requests.open")}
        </Button>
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
  const [params, setParams] = useSearchParams();
  const tab: TabKey = TABS.find((x) => x === params.get("tab")) ?? "all";
  const [limit, setLimit] = useState(PAGE);
  const columns = useColumns();
  const requests = useRequests({ ...(tab === "all" ? {} : { tab: tab as RequestTab }), limit });

  const setTab = (next: TabKey) => {
    setLimit(PAGE);
    setParams(next === "all" ? {} : { tab: next }, { replace: true });
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="type-page-title">{t("oversight.requests.title")}</h1>
          <p className="max-w-3xl text-sm text-muted">
            {t("oversight.requests.subtitle", { authority: session.authority.shortName })}
          </p>
        </div>
        {session.can.requestRecords ? (
          <Button size="sm" variant="primary" onPress={() => void navigate("/requests/new")}>
            {t("oversight.requests.ask")}
          </Button>
        ) : null}
      </header>

      <Notice role="note" title={t("oversight.requests.noticeTitle")}>
        {t("oversight.requests.noticeBody")}
      </Notice>

      <QueryState query={requests} rows={8}>
        {(page) => {
          const s = page.summary;
          const readable = s.readableNow[0];
          return (
            <>
              <KpiTiles label={t("oversight.requests.figures")}>
                <KpiTile
                  hint={t("oversight.requests.kpi.yearHint", {
                    shared: n(s.shared),
                    refused: n(s.refused),
                    open: n(s.open),
                  })}
                  label={t("oversight.requests.kpi.year")}
                  value={n(s.thisYear)}
                />
                <KpiTile
                  hint={t("oversight.requests.kpi.openHint", {
                    approver: n(s.awaitingApprover),
                    academy: n(s.awaitingAcademy),
                  })}
                  label={t("oversight.requests.kpi.open")}
                  value={n(s.open)}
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
                  label={t("oversight.requests.kpi.readable")}
                  value={n(s.readableNow.length)}
                />
                <KpiTile label={t("oversight.requests.kpi.refused")} value={n(s.refused)} />
              </KpiTiles>

              <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(key as TabKey)}>
                <Tabs.ListContainer className="max-w-full overflow-x-auto">
                  <Tabs.List aria-label={t("oversight.requests.tabs")}>
                    {TABS.map((x) => (
                      <Tabs.Tab
                        key={x}
                        aria-label={t("oversight.requests.tabCount", {
                          label: t(`oversight.requests.tab.${x}`),
                          count: n(page.counts[x]),
                        })}
                        id={x}
                      >
                        {t(`oversight.requests.tab.${x}`)}
                        <span className="ms-1.5 text-xs text-muted">{n(page.counts[x])}</span>
                        <Tabs.Indicator />
                      </Tabs.Tab>
                    ))}
                  </Tabs.List>
                </Tabs.ListContainer>
                <Tabs.Panel className="space-y-3 px-0 pt-4" id={tab}>
                  {page.items.length ? (
                    <>
                      <DataTable
                        caption={t("oversight.requests.title")}
                        columns={columns}
                        getRowId={(r) => r.id}
                        minWidth={1060}
                        rows={page.items}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-muted">
                          {t("oversight.requests.listed", {
                            shown: n(page.items.length),
                            total: n(page.total),
                          })}
                        </p>
                        {page.nextCursor && limit < 100 ? (
                          <Button
                            isPending={requests.isFetching}
                            size="sm"
                            variant="secondary"
                            onPress={() => setLimit((l) => Math.min(100, l + PAGE))}
                          >
                            {t("oversight.register.showMore")}
                          </Button>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <EmptyState>
                      <EmptyState.Header>
                        <EmptyState.Title>{t("oversight.requests.empty.title")}</EmptyState.Title>
                        <EmptyState.Description>
                          {t("oversight.requests.empty.body")}
                        </EmptyState.Description>
                      </EmptyState.Header>
                    </EmptyState>
                  )}
                </Tabs.Panel>
              </Tabs>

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
            </>
          );
        }}
      </QueryState>

      {asking && session.can.requestRecords ? (
        <RequestSheet
          academyId={params.get("academy")}
          session={session}
          onClose={() => void navigate("/requests")}
        />
      ) : null}
    </div>
  );
}
