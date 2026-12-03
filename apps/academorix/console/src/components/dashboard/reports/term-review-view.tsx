import { EmptyState } from "@/components/platform/empty-state";
import { SummaryTable } from "@/components/platform/summary-table";
import type { TermReviewExport, TermReviewQuery } from "@academorix/api";
import {
  useExportTermReview,
  useFlag,
  useTermReview,
  useTermReviewAthletes,
} from "@academorix/api/react";
import {
  ATHLETE_REPORTS,
  REPORT_EXPORT_GUARD_FLAG,
  REPORT_PERIODS,
  isTermReviewAudience,
  TERM_REVIEW_AUDIENCES,
  type Id,
  type IsoDate,
  type ReportExportReason,
  type ReportPeriod,
  type TermAward,
  type TermGoalItem,
  type TermReview,
  type TermReviewAudience,
  type TermReviewFormat,
} from "@academorix/domain";
import { ArrowDownToLine, Printer } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";
import { saveFile } from "@/functions/save-file.function";

import { KpiStrip, MetricKpi } from "../analytics";
import { Bound } from "../commerce/kit";
import { useParamPatch } from "../crud";
import { formatDate, formatNumber } from "../format";
import { PageShell } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { ExportReasonDialog } from "./export-reason-dialog";
import { serverAsksReason, termReviewAsksReason } from "./export-reason-model";
import { printOnce, usePrintLock } from "./print-lock";
import { TermReviewDrafts } from "./term-review-drafts";
import {
  PrintHeader,
  PrintStyles,
  pct,
  usePeriodOptions,
  useReportsCan,
  useReportText,
} from "./kit";

/*
 * /reports/term-review — one athlete's term or season on a page: attendance rate, assessments
 * and card change, goals set / achieved, awards and the coach notes shared with the family.
 *
 * `?athlete=ath_…&period=12w&audience=family` (or `period=custom&from=…&to=…`) keeps the
 * choice in the address, so a review can be linked. The server decides what the caller may
 * see (athletes under their grants, family-visible content only); the "family" copy also
 * leaves out card numbers where the academy hides them by age. CSV and PDF are audited
 * exports (`reports.export`): the PDF is the audited copy handed to the browser's print dialog.
 *
 * ACA-3228 (flag `reports.exportGuard`): a term review names its athlete, so the CSV and the PDF
 * both open "Why do you need it?" first; the server checks the reason, asks for the passkey and
 * keeps the reason on the export record. The browser's own print stays locked meanwhile
 * (`usePrintLock`): only the audited copy prints. The flag is guarded by default everywhere
 * (ACA-4005); a press the console sent without the dialog and the server refused with
 * `reports_export_reason_required` opens the dialog instead of an error.
 */

const DEFINITION = ATHLETE_REPORTS[0]!;
const DEFAULT_PERIOD: ReportPeriod = "12w";
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const isPeriod = (v: string | null): v is ReportPeriod =>
  v === "custom" || REPORT_PERIODS.some((p) => p.id === v);

const signed = (n: number) => (n > 0 ? `+${formatNumber(n)}` : formatNumber(n));

export function TermReviewView() {
  const t = useT();
  const text = useReportText();
  const can = useReportsCan();
  const [params] = useSearchParams();
  const periods = usePeriodOptions();

  const athleteId = (params.get("athlete") || null) as Id<"athlete"> | null;
  const rawPeriod = params.get("period");
  const period = isPeriod(rawPeriod) ? rawPeriod : DEFAULT_PERIOD;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const rawAudience = params.get("audience") ?? "";
  const audience: TermReviewAudience = isTermReviewAudience(rawAudience) ? rawAudience : "staff";

  const customReady = ISO_DAY.test(from) && ISO_DAY.test(to) && from <= to;
  const ready = period !== "custom" || customReady;
  const query: TermReviewQuery = {
    period,
    ...(period === "custom" && customReady ? { from: from as IsoDate, to: to as IsoDate } : {}),
    audience,
  };
  const queryKey = JSON.stringify([athleteId, query]);

  const athletes = useTermReviewAthletes(can.view);
  const q = useTermReview(athleteId, query, can.view && ready);
  const ex = useExportTermReview();
  // ACA-4005: the server's answer wins over the console's read of the flag. A press that skipped
  // the dialog and is refused with `reports_export_reason_required` asks first from then on.
  const [serverAsked, setServerAsked] = useState(false);
  const guardOn = useFlag(REPORT_EXPORT_GUARD_FLAG);
  const asksReason = serverAsked || termReviewAsksReason(guardOn);
  // The audited copy of the last PDF export, shown (and printed) while the choice is unchanged.
  const [printed, setPrinted] = useState<{ key: string; review: TermReview } | null>(null);
  const [pending, setPending] = useState<TermReviewFormat | null>(null);
  // The format "Why do you need it?" is open for (kept while the dialog closes).
  const [asking, setAsking] = useState(false);
  const [askFormat, setAskFormat] = useState<TermReviewFormat>("csv");
  usePrintLock(asksReason);

  useEffect(() => {
    if (!printed) return;
    // One frame later, so the audited copy is what the print dialog sees; the print lock is lifted
    // for this one print (the server recorded it with its reason).
    const frame = window.requestAnimationFrame(printOnce);
    return () => window.cancelAnimationFrame(frame);
  }, [printed]);

  const set = useParamPatch();

  const title = text.title(DEFINITION.key, DEFINITION.title);
  if (!can.view)
    return (
      <PageShell title={title} variant="list">
        <EmptyState
          title={t("console.ops.reports.home.noAccess")}
          why={t("console.ops.reports.view.askOwner")}
        />
      </PageShell>
    );

  const fresh = q.data && q.data.athlete.id === athleteId ? q.data : undefined;
  const review = printed && printed.key === queryKey ? printed.review : fresh;
  const canExport = can.export && !!athleteId && ready;

  const done = (x: TermReviewExport) => {
    if (x.format === "csv" && x.csv !== null) {
      // BOM so Excel opens UTF-8 (Arabic names) correctly.
      saveFile(x.filename, new Blob(["﻿", x.csv], { type: "text/csv;charset=utf-8" }));
    } else {
      setPrinted({ key: queryKey, review: x.review });
    }
  };
  const readyWords = (format: TermReviewFormat) =>
    format === "csv"
      ? t("console.ops.reports.csvDownloaded")
      : t("console.ops.reports.termReview.pdfReady");

  const runExport = (format: TermReviewFormat) => {
    if (!athleteId) return;
    if (asksReason) {
      setAskFormat(format);
      setAsking(true);
      return;
    }
    setPending(format);
    void ex
      .mutateAsync({ ...query, athleteId, format })
      .then((x) => {
        done(x);
        notify.success(readyWords(format));
      })
      .catch((e: unknown) => {
        if (serverAsksReason(e)) {
          setServerAsked(true);
          setAskFormat(format);
          setAsking(true);
          return;
        }
        notify.apiError(e);
      })
      .finally(() => setPending(null));
  };

  /** The export once the member said why (the dialog keeps itself open on an error). */
  const exportWithReason = async (reason: ReportExportReason) => {
    if (!athleteId) return;
    setPending(askFormat);
    try {
      done(await ex.mutateAsync({ ...query, athleteId, format: askFormat, reason }));
      notify.success(readyWords(askFormat));
    } finally {
      setPending(null);
    }
  };

  const audienceLabel: Record<TermReviewAudience, string> = {
    staff: t("console.ops.reports.termReview.audience.staff"),
    family: t("console.ops.reports.termReview.audience.family"),
  };
  const list = athletes.data ?? [];
  /** The dialog's filter line: whose review, which dates, which copy. */
  const termScope = (r: TermReview) =>
    [
      r.athlete.name,
      t("console.ops.reports.termReview.range", {
        from: formatDate(r.range.from),
        to: formatDate(r.range.to),
      }),
      audienceLabel[r.audience],
    ].join(" · ");

  return (
    <PageShell
      actions={
        can.export ? (
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              isDisabled={!canExport}
              isPending={pending === "pdf"}
              size="sm"
              variant="secondary"
              onPress={() => runExport("pdf")}
            >
              <Printer aria-hidden className="size-4" />
              {t("console.ops.reports.termReview.exportPdf")}
            </Button>
            <Button
              isDisabled={!canExport}
              isPending={pending === "csv"}
              size="sm"
              variant="secondary"
              onPress={() => runExport("csv")}
            >
              <ArrowDownToLine aria-hidden className="size-4" />
              {t("console.ops.reports.exportCsv")}
            </Button>
            {asksReason ? (
              // A term review names one athlete: the dialog's athlete words (attendance by athlete).
              <ExportReasonDialog
                isOpen={asking}
                output={askFormat === "pdf" ? "print" : "download"}
                report={title}
                reportKey="attendance"
                groupBy="athlete"
                scope={fresh ? termScope(fresh) : undefined}
                onExport={exportWithReason}
                onOpenChange={setAsking}
              />
            ) : null}
          </div>
        ) : null
      }
      description={text.description(DEFINITION.key, DEFINITION.description)}
      eyebrow={
        <Link className="type-small text-link underline-offset-4 hover:underline" to="/reports">
          {t("console.ops.reports.home.title")}
        </Link>
      }
      title={title}
      variant="list"
    >
      <PrintStyles />
      <div className="report-print space-y-6">
        {review ? (
          <PrintHeader
            generatedAt={review.generatedAt}
            scope={[
              review.athlete.name,
              ...review.teams,
              t("console.ops.reports.termReview.range", {
                from: formatDate(review.range.from),
                to: formatDate(review.range.to),
              }),
              audienceLabel[review.audience],
            ].join(" · ")}
            title={title}
          />
        ) : null}

        <div className="space-y-2 print:hidden">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <Bound
                field={{
                  name: "athlete",
                  label: t("console.ops.reports.termReview.athlete"),
                  kind: "select",
                  options: [
                    { id: "", label: t("console.ops.reports.termReview.chooseTitle") },
                    ...list.map((a) => ({
                      id: a.id,
                      label: a.teams.length ? `${a.name} · ${a.teams.join(", ")}` : a.name,
                    })),
                  ],
                }}
                value={athleteId ?? ""}
                onChange={(v) => set({ athlete: (v as string) || null })}
              />
            </div>
            <Bound
              field={{
                name: "period",
                label: t("console.ops.reports.filter.period"),
                kind: "select",
                options: [
                  ...periods,
                  { id: "custom", label: t("console.ops.reports.termReview.customDates") },
                ],
              }}
              value={period}
              onChange={(v) =>
                set(
                  v === "custom"
                    ? { period: "custom" }
                    : { period: v as string, from: null, to: null },
                )
              }
            />
            <Bound
              field={{
                name: "audience",
                label: t("console.ops.reports.termReview.copyFor"),
                kind: "select",
                options: TERM_REVIEW_AUDIENCES.map((a) => ({ id: a, label: audienceLabel[a] })),
              }}
              value={audience}
              onChange={(v) => set({ audience: v === "family" ? "family" : null })}
            />
            {period === "custom" ? (
              <>
                <Bound
                  field={{
                    name: "from",
                    label: t("console.ops.reports.termReview.from"),
                    kind: "date",
                    required: true,
                  }}
                  value={from}
                  onChange={(v) => set({ from: typeof v === "string" ? v : null })}
                />
                <Bound
                  error={
                    from && to && !customReady
                      ? t("console.ops.reports.termReview.datesOrder")
                      : undefined
                  }
                  field={{
                    name: "to",
                    label: t("console.ops.reports.termReview.to"),
                    kind: "date",
                    required: true,
                  }}
                  value={to}
                  onChange={(v) => set({ to: typeof v === "string" ? v : null })}
                />
              </>
            ) : null}
          </div>
          <p className="type-small text-muted">
            {audience === "family"
              ? t("console.ops.reports.termReview.familyHint")
              : t("console.ops.reports.termReview.staffHint")}
          </p>
        </div>

        {athletes.isError ? (
          <ErrorNote error={athletes.error} onRetry={() => void athletes.refetch()} />
        ) : !athleteId ? (
          athletes.data && list.length === 0 ? (
            <EmptyState
              title={t("console.ops.reports.termReview.noAthletes")}
              why={t("console.ops.reports.termReview.noAthletesWhy")}
            />
          ) : (
            <EmptyState
              title={t("console.ops.reports.termReview.chooseTitle")}
              why={t("console.ops.reports.termReview.chooseWhy")}
            />
          )
        ) : !ready ? (
          <EmptyState
            title={t("console.ops.reports.termReview.datesTitle")}
            why={t("console.ops.reports.termReview.datesWhy")}
          />
        ) : q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !review ? (
          <RowsSkeleton label={t("console.ops.reports.view.running")} rows={8} />
        ) : (
          <>
            <ReviewBody review={review} />
            <TermReviewDrafts athleteId={athleteId} />
          </>
        )}
      </div>
    </PageShell>
  );
}

function ReviewBody({ review: r }: { review: TermReview }) {
  const t = useT();
  const none = "—";
  const goalStatus = (status: string) =>
    t.dynamic(`console.goals.status.${status}`, status.replace(/_/g, " "));
  return (
    <>
      <div className="print:hidden">
        <h2 className="type-heading-sm">
          <bdi>{r.athlete.name}</bdi>
        </h2>
        <p className="type-small text-muted">
          {[
            ...r.teams,
            t("console.ops.reports.termReview.range", {
              from: formatDate(r.range.from),
              to: formatDate(r.range.to),
            }),
          ].join(" · ")}
        </p>
      </div>

      <KpiStrip label={t("console.ops.reports.view.keyFigures")}>
        <MetricKpi
          detail={t("console.ops.reports.termReview.sessionsCount", {
            count: r.attendance.sessions,
          })}
          display={pct(r.attendance.rate)}
          label={t("console.ops.reports.termReview.attendanceRate")}
          value={null}
        />
        <MetricKpi
          detail={t("console.ops.reports.termReview.goalsSetCount", { count: r.goals.set })}
          display={formatNumber(r.goals.achieved)}
          label={t("console.ops.reports.termReview.goalsAchieved")}
          value={null}
        />
        <MetricKpi
          detail={
            r.numbersHidden
              ? t("console.ops.reports.termReview.numbersHidden")
              : t("console.ops.reports.termReview.assessmentsCount", { count: r.card.count })
          }
          display={r.card.change === null ? none : signed(r.card.change)}
          label={t("console.ops.reports.termReview.cardChange")}
          value={null}
        />
        <MetricKpi
          display={formatNumber(r.awards.length)}
          label={t("console.ops.reports.termReview.awards")}
          value={null}
        />
      </KpiStrip>

      <Panel title={t("console.ops.reports.termReview.attendance")}>
        {r.attendance.sessions === 0 ? (
          <Quiet>{t("console.ops.reports.termReview.noRegisters")}</Quiet>
        ) : (
          <Facts
            items={[
              [t("console.ops.reports.termReview.attendanceRate"), pct(r.attendance.rate)],
              [t("console.ops.reports.termReview.sessions"), formatNumber(r.attendance.sessions)],
              [t("console.ops.reports.termReview.present"), formatNumber(r.attendance.present)],
              [t("console.ops.reports.termReview.late"), formatNumber(r.attendance.late)],
              [t("console.ops.reports.termReview.absent"), formatNumber(r.attendance.absent)],
              [t("console.ops.reports.termReview.excused"), formatNumber(r.attendance.excused)],
            ]}
          />
        )}
      </Panel>

      <Panel title={t("console.ops.reports.termReview.card")}>
        {r.card.count === 0 ? (
          <Quiet>{t("console.ops.reports.termReview.noAssessments")}</Quiet>
        ) : (
          <div className="space-y-4">
            <Facts
              items={[
                [t("console.ops.reports.termReview.assessments"), formatNumber(r.card.count)],
                [
                  t("console.ops.reports.termReview.lastAssessed"),
                  r.card.lastAssessedOn ? formatDate(r.card.lastAssessedOn) : none,
                ],
                ...(r.numbersHidden
                  ? []
                  : ([
                      [
                        t("console.ops.reports.termReview.overallStart"),
                        r.card.startOverall === null ? none : formatNumber(r.card.startOverall),
                      ],
                      [
                        t("console.ops.reports.termReview.overallEnd"),
                        r.card.endOverall === null ? none : formatNumber(r.card.endOverall),
                      ],
                      [
                        t("console.ops.reports.termReview.cardChange"),
                        r.card.change === null ? none : signed(r.card.change),
                      ],
                    ] as [string, string][])),
              ]}
            />
            {r.numbersHidden ? (
              <Quiet>{t("console.ops.reports.termReview.numbersHiddenNote")}</Quiet>
            ) : null}
            {r.card.changed.length ? (
              <div>
                <h3 className="type-label text-muted">
                  {t("console.ops.reports.termReview.attributesUpdated")}
                </h3>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {r.card.changed.map((label) => (
                    <li
                      key={label}
                      className="type-small rounded-surface border border-separator px-2 py-1"
                    >
                      {label}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </Panel>

      <Panel
        description={t("console.ops.reports.termReview.goalsSummary", {
          set: r.goals.set,
          achieved: r.goals.achieved,
        })}
        title={t("console.ops.reports.termReview.goals")}
      >
        {r.goals.items.length === 0 ? (
          <Quiet>{t("console.ops.reports.termReview.noGoals")}</Quiet>
        ) : (
          <SummaryTable<TermGoalItem>
            caption={t("console.ops.reports.termReview.goals")}
            getRowId={(_, i) => String(i)}
            rows={r.goals.items}
            columns={[
              {
                id: "goal",
                header: t("console.ops.reports.termReview.goal"),
                cell: (g) => <bdi dir="auto">{g.title}</bdi>,
              },
              {
                id: "status",
                header: t("console.ops.reports.termReview.status"),
                cell: (g) => goalStatus(g.status),
              },
              {
                id: "setOn",
                header: t("console.ops.reports.termReview.setOn"),
                align: "end",
                cell: (g) => formatDate(g.setOn),
              },
              {
                id: "achievedOn",
                header: t("console.ops.reports.termReview.achievedOn"),
                align: "end",
                cell: (g) => (g.achievedOn ? formatDate(g.achievedOn) : none),
              },
            ]}
          />
        )}
      </Panel>

      <Panel title={t("console.ops.reports.termReview.awards")}>
        {r.awards.length === 0 ? (
          <Quiet>{t("console.ops.reports.termReview.noAwards")}</Quiet>
        ) : (
          <SummaryTable<TermAward>
            caption={t("console.ops.reports.termReview.awards")}
            getRowId={(_, i) => String(i)}
            rows={r.awards}
            columns={[
              {
                id: "award",
                header: t("console.ops.reports.termReview.award"),
                cell: (a) => <bdi dir="auto">{a.name}</bdi>,
              },
              {
                id: "detail",
                header: t("console.ops.reports.termReview.awardDetail"),
                cell: (a) => [a.level, a.period].filter(Boolean).join(" · ") || none,
              },
              {
                id: "issuedOn",
                header: t("console.ops.reports.termReview.issuedOn"),
                align: "end",
                cell: (a) => formatDate(a.issuedOn),
              },
            ]}
          />
        )}
      </Panel>

      <Panel
        description={t("console.ops.reports.termReview.notesDescription")}
        title={t("console.ops.reports.termReview.notes")}
      >
        {r.notes.length === 0 ? (
          <Quiet>{t("console.ops.reports.termReview.noNotes")}</Quiet>
        ) : (
          <ul className="space-y-4">
            {r.notes.map((n, i) => (
              <li key={`${n.sharedOn}-${i}`} className="border-s-2 border-separator ps-3">
                <p className="whitespace-pre-line">
                  <bdi dir="auto">{n.body}</bdi>
                </p>
                <p className="type-small mt-1 text-muted">
                  {[n.authorName, n.period, formatDate(n.sharedOn)].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

/** Label / figure pairs as a definition list (read as pairs by a screen reader). */
function Facts({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="type-small text-muted">{label}</dt>
          <dd className="font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="type-small text-muted">{children}</p>;
}
