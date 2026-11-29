import type { SessionReport, SessionReportGroup } from "@academorix/api";
import { useSessionReport } from "@academorix/api/react";
import { formatMinorPlain, formatMoney, money } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useState } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { SummaryTable } from "@/components/platform/summary-table";
import { useI18n } from "@/components/i18n/i18n";

import { downloadCsv, toCsv } from "../crud";
import { ViewSegment } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { academyToday } from "../datetime";

/*
 * Spec 058 E.41 — session reports for finance (entitlements.view): utilisation and earned
 * revenue by programme / coach / venue / kind, the unused-sessions liability rolled forward,
 * and a per-session reconciliation CSV. Units used are valued at their lot's list price. Hidden
 * when the caller can't read it or nothing was funded yet.
 */

const PERIODS = ["7", "30", "90"] as const;
type Period = (typeof PERIODS)[number];
const GROUPS: readonly SessionReportGroup[] = ["programme", "coach", "venue", "kind"];

const day = (offset: number) => academyToday(new Date(Date.now() + offset * 86_400_000));

const moneyList = (list: SessionReport["rows"][number]["earned"]) =>
  list.length ? list.map((m) => formatMoney(money(m.amountMinor, m.currency))).join(" · ") : "—";

export function SessionReportsPanel() {
  const { t } = useI18n();
  const [period, setPeriod] = useState<Period>("30");
  const [by, setBy] = useState<SessionReportGroup>("programme");
  const q = useSessionReport({ from: day(-Number(period)), to: day(0), by });
  if (q.isError) {
    // No entitlements.view: the widget stays out of the way.
    if ((q.error as { code?: string } | null)?.code === "permission_denied") return null;
    return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  }
  const r = q.data;
  const label = (k: string, fallback: string) => t.dynamic(k, fallback);
  return (
    <Panel
      action={
        r?.sessions.length ? (
          <Button size="sm" variant="secondary" onPress={() => exportSessions(r, t)}>
            {t("console.analytics.finance.sessions.export")}
          </Button>
        ) : null
      }
      description={t("console.analytics.finance.sessions.hint")}
      title={t("console.analytics.finance.sessionReports")}
    >
      <div className="mb-4 flex flex-wrap gap-2">
        <ViewSegment<Period>
          ariaLabel={t("console.analytics.finance.sessions.period")}
          options={PERIODS.map((id) => ({
            id,
            label: t("console.analytics.finance.sessions.lastDays", { count: Number(id) }),
          }))}
          size="sm"
          value={period}
          onChange={setPeriod}
        />
        <ViewSegment<SessionReportGroup>
          ariaLabel={t("console.analytics.finance.sessions.groupBy")}
          options={GROUPS.map((id) => ({
            id,
            label: label(`console.analytics.finance.sessions.by.${id}`, id),
          }))}
          size="sm"
          value={by}
          onChange={setBy}
        />
      </div>
      {!r ? (
        <RowsSkeleton rows={3} />
      ) : (
        <div className="space-y-6">
          {r.rows.length ? (
            <SummaryTable
              caption={t("console.analytics.finance.sessions.utilisation")}
              columns={[
                {
                  id: "group",
                  header: label(`console.analytics.finance.sessions.by.${by}`, by),
                  cell: (x) => x.label || t("console.analytics.finance.sessions.notRecorded"),
                },
                {
                  id: "bookings",
                  header: t("console.analytics.finance.sessions.bookings"),
                  align: "end",
                  cell: (x) => x.bookings,
                },
                {
                  id: "attended",
                  header: t("console.analytics.finance.sessions.attended"),
                  align: "end",
                  cell: (x) => x.attended,
                },
                {
                  id: "forfeited",
                  header: t("console.analytics.finance.sessions.forfeited"),
                  align: "end",
                  cell: (x) => x.forfeited,
                },
                {
                  id: "released",
                  header: t("console.analytics.finance.sessions.released"),
                  align: "end",
                  cell: (x) => x.released,
                },
                {
                  id: "earned",
                  header: t("console.analytics.finance.sessions.earned"),
                  align: "end",
                  cell: (x) => moneyList(x.earned),
                },
              ]}
              getRowId={(x) => x.key || "none"}
              rows={r.rows}
            />
          ) : (
            <EmptyState
              title={t("console.analytics.finance.sessions.empty")}
              why={t("console.analytics.finance.sessions.emptyWhy")}
            />
          )}
          {r.rollForward.length ? (
            <SummaryTable
              caption={t("console.analytics.finance.sessions.rollForward")}
              columns={[
                {
                  id: "currency",
                  header: t("console.analytics.finance.currency"),
                  cell: (x) => x.currency ?? t("console.analytics.finance.sessions.unpriced"),
                },
                ...(
                  [
                    ["opening", "openingUnits", "openingMinor"],
                    ["granted", "grantedUnits", "grantedMinor"],
                    ["used", "usedUnits", "usedMinor"],
                    ["expired", "expiredUnits", "expiredMinor"],
                    ["closing", "closingUnits", "closingMinor"],
                  ] as const
                ).map(([id, units, minor]) => ({
                  id,
                  header: label(`console.analytics.finance.sessions.roll.${id}`, id),
                  align: "end" as const,
                  cell: (x: SessionReport["rollForward"][number]) =>
                    x.currency
                      ? `${x[units]} · ${formatMoney(money(x[minor], x.currency))}`
                      : String(x[units]),
                })),
              ]}
              getRowId={(x) => x.currency ?? "unpriced"}
              rows={r.rollForward}
            />
          ) : null}
          {r.truncated ? (
            <p className="type-small text-muted">
              {t("console.analytics.finance.sessions.truncated")}
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

/** The reconciliation export by session: one row per funded booking (built on the device). */
function exportSessions(r: SessionReport, t: ReturnType<typeof useI18n>["t"]) {
  type S = SessionReport["sessions"][number];
  const amt = (v: number | null, c: string | null) =>
    v === null || !c ? "" : formatMinorPlain(v, c);
  downloadCsv(
    `sessions-${r.from}-${r.to}`,
    toCsv<S>(
      [
        {
          id: "startsAt",
          header: t("console.analytics.finance.sessions.csv.startsAt"),
          value: (s) => s.startsAt ?? "",
        },
        {
          id: "session",
          header: t("console.analytics.finance.sessions.csv.session"),
          value: (s) => s.sessionId,
        },
        {
          id: "booking",
          header: t("console.analytics.finance.sessions.csv.booking"),
          value: (s) => s.bookingId,
        },
        {
          id: "programme",
          header: t("console.analytics.finance.sessions.csv.programme"),
          value: (s) => s.programme,
        },
        {
          id: "kind",
          header: t("console.analytics.finance.sessions.csv.kind"),
          value: (s) => s.kind,
        },
        {
          id: "source",
          header: t("console.analytics.finance.sessions.csv.source"),
          value: (s) => s.source,
        },
        {
          id: "status",
          header: t("console.analytics.finance.sessions.csv.status"),
          value: (s) => s.status,
        },
        {
          id: "units",
          header: t("console.analytics.finance.sessions.csv.units"),
          value: (s) => s.units,
        },
        {
          id: "currency",
          header: t("console.analytics.finance.currency"),
          value: (s) => s.currency ?? "",
        },
        {
          id: "list",
          header: t("console.analytics.finance.sessions.csv.list"),
          value: (s) => amt(s.listMinor, s.currency),
        },
        {
          id: "sibling",
          header: t("console.analytics.finance.sessions.csv.sibling"),
          value: (s) => amt(s.siblingMinor, s.currency),
        },
        {
          id: "promotion",
          header: t("console.analytics.finance.sessions.csv.promotion"),
          value: (s) => amt(s.promotionMinor, s.currency),
        },
        {
          id: "amount",
          header: t("console.analytics.finance.sessions.csv.amount"),
          value: (s) => amt(s.amountMinor, s.currency),
        },
      ],
      r.sessions,
    ),
  );
}
