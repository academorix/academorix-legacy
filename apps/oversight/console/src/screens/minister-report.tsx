import type { Count, MinisterReport, OversightSession } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useMinisterReport } from "@academorix/oversight-api/react";
import { Printer, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import { ExportStatusSheet, useExportRun } from "@/components/export-run/export-run";
import { EmptyState } from "@/components/kit-console/empty-state";
import { useCaseWords } from "@/components/case-kit/case-kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import {
  BandsBar,
  CountValue,
  PersonAvatar,
  PersonLine,
  LoadError,
  Loading,
  RateValue,
  SafetyValue,
  useFindingsText,
  useSafetyText,
  VisitChip,
} from "@/components/kit/kit";
import { useMode } from "@/components/brand/brand";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { useEditionNames } from "@/screens/reports";

/*
 * The minister's monthly report (design canvas, board CcMinisterReport): two A4 pages drawn from
 * the answer, on screen in the theme and on paper in light. Every figure about children is
 * printed as the server sent it, so a suppressed cell prints as the same words. "Print or save
 * as PDF" records the export first; only then does the browser's print dialogue open, and only
 * the report prints (styles.css, "print").
 */

function Sec({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <h2 className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-base font-semibold">
        {title}
        {aside ? <small className="text-xs font-normal text-muted">{aside}</small> : null}
      </h2>
      {children}
    </section>
  );
}

function Stats({ children, columns }: { children: ReactNode; columns: 3 | 5 }) {
  return (
    <div
      className={`grid grid-cols-2 gap-px overflow-hidden rounded-control border border-separator bg-separator ${
        columns === 5 ? "sm:grid-cols-5 print:grid-cols-5" : "sm:grid-cols-3 print:grid-cols-3"
      }`}
    >
      {children}
    </div>
  );
}

function Stat({ value, label, hint }: { value: ReactNode; label: string; hint?: ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5 bg-surface px-3.5 py-3">
      <p className="text-2xl leading-tight type-figure">{value}</p>
      <p className="text-sm text-muted">{label}</p>
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

function PageHead({
  r,
  session,
  full,
}: {
  r: MinisterReport;
  session: OversightSession;
  full: boolean;
}) {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const editions = useEditionNames();
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b-2 border-foreground pb-4">
      <div className="flex min-w-0 items-center gap-3">
        <AuthorityMark authority={session.authority} tone="brand" />
        <div className="min-w-0">
          <p className="font-semibold">{text(session.authority.name)}</p>
          {r.footer.sampleData ? (
            <p className="text-xs text-muted">{t("oversight.minister.sampleAuthority")}</p>
          ) : null}
          <h2 className="type-page-title mt-1 text-2xl">{t("oversight.minister.title")}</h2>
        </div>
      </div>
      <div className="space-y-1 text-end text-xs text-muted">
        {r.footer.sampleData ? (
          <StatusChip
            icon={TriangleExclamation}
            label={t("oversight.minister.sample")}
            tone="warning"
          />
        ) : null}
        <p>
          {t("oversight.minister.period", {
            from: date(r.period.from),
            to: date(r.period.to),
          })}
        </p>
        <p>
          {t("oversight.minister.issued", { date: date(r.issuedOn), time: time(r.workedOutAt) })}
        </p>
        {full && r.editions.length > 1 ? (
          <p>{t("oversight.minister.editions", { languages: editions(r.editions) })}</p>
        ) : null}
      </div>
    </header>
  );
}

function Sheet({
  r,
  session,
  page,
  children,
}: {
  r: MinisterReport;
  session: OversightSession;
  page: number;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  return (
    <article className="report-sheet mx-auto flex w-full max-w-[60rem] flex-col gap-6 rounded-surface bg-surface p-5 shadow-surface sm:p-10">
      <PageHead full={page === 1} r={r} session={session} />
      {children}
      <footer className="mt-auto flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-separator pt-3 text-xs text-muted">
        <span>{t("oversight.minister.foot", { floor: n(r.footer.floor) })}</span>
        <span>{t("oversight.minister.page", { page: n(page), pages: n(2) })}</span>
      </footer>
    </article>
  );
}

/*
 * The table cells that draw more than a word are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and formats where it is drawn.
 */

type Visit = MinisterReport["inspections"]["onIssueDay"][number];

const visitTimeOf = (v: Visit) => <span dir="ltr">{v.time}</span>;
const visitInspectorOf = (v: Visit) => <PersonLine person={v.inspector} />;

function VisitStatusCell({ row }: { row: Visit }) {
  const findings = useFindingsText();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <VisitChip status={row.status} />
      {row.findings ? <span className="text-xs text-muted">{findings(row.findings)}</span> : null}
    </span>
  );
}
const visitStatusOf = (v: Visit) => <VisitStatusCell row={v} />;

function PageOne({ r, session }: { r: MinisterReport; session: OversightSession }) {
  const { t, td, text, band } = useI18n();
  const { n, pct, day, date } = useFmt();
  const names = useNames();

  const headline = (item: MinisterReport["headlines"][number]) => {
    const p = item.params;
    const values: Record<string, string | number> = { ...p };
    if (typeof p.date === "string") values.date = day(p.date);
    if (typeof p.officeId === "string") values.office = names.office(p.officeId);
    if (typeof p.sport === "string") values.sport = td(`oversight.sport.${p.sport}`, p.sport);
    if (typeof p.athletes === "number") values.athletes = n(p.athletes);
    return td(`oversight.brief.${item.kind}.text`, "", values);
  };

  type OfficeBands = MinisterReport["bandsByOffice"][number] & { id: string };
  const bandSum = r.bands.meets + r.bands.improving + r.bands.below + r.bands.provisional;
  const officeRows: OfficeBands[] = [
    ...r.bandsByOffice.map((o) => ({ ...o, id: o.officeId })),
    {
      id: "all",
      officeId: "",
      meets: r.bands.meets,
      improving: r.bands.improving,
      below: r.bands.below,
      provisional: r.bands.provisional,
      // Academies of the register that are in no band: the difference of two public totals.
      notScored: r.headline.academies - bandSum,
      academies: r.headline.academies,
    },
  ];
  const num = (id: keyof OfficeBands & string, header: string): SummaryColumn<OfficeBands> => ({
    id,
    header,
    align: "end",
    cell: (o) => n(o[id] as number),
  });
  const officeColumns: SummaryColumn<OfficeBands>[] = [
    {
      id: "office",
      header: t("oversight.safeguarding.col.office"),
      cell: (o) => (o.officeId ? names.office(o.officeId) : t("oversight.minister.all")),
    },
    num("meets", band("meets")),
    num("improving", band("improving")),
    num("below", band("below")),
    num("provisional", band("provisional")),
    num("notScored", t("oversight.minister.col.notScored")),
    num("academies", t("oversight.minister.col.academies")),
  ];

  const visitColumns: SummaryColumn<Visit>[] = [
    { id: "time", header: t("oversight.minister.col.time"), cell: visitTimeOf },
    {
      id: "academy",
      header: t("oversight.drawer.academy.label"),
      cell: (v) => text(v.academy.name),
    },
    {
      id: "kind",
      header: t("oversight.minister.col.kind"),
      cell: (v) => t(`oversight.visit.kind.${v.kind}`),
    },
    { id: "inspector", header: t("oversight.minister.col.inspector"), cell: visitInspectorOf },
    { id: "status", header: t("oversight.minister.col.status"), cell: visitStatusOf },
  ];

  return (
    <Sheet page={1} r={r} session={session}>
      <Stats columns={5}>
        <Stat label={t("oversight.minister.kpi.academies")} value={n(r.headline.academies)} />
        <Stat label={t("oversight.overview.kpi.licensed")} value={n(r.headline.licensed)} />
        <Stat
          label={t("oversight.minister.kpi.athletes")}
          value={<CountValue value={r.headline.athletes} />}
        />
        <Stat label={t("oversight.overview.kpi.staff")} value={pct(r.headline.staffVerifiedPct)} />
        <Stat label={t("oversight.overview.kpi.median")} value={n(r.headline.medianScore)} />
      </Stats>

      <Sec title={t("oversight.minister.headlines", { count: r.headlines.length })}>
        <ol className="list-decimal space-y-1.5 ps-5 text-[0.95rem] font-medium">
          {r.headlines.map((h) => (
            <li key={h.id}>{headline(h)}</li>
          ))}
        </ol>
      </Sec>

      <Sec
        aside={t("oversight.minister.bands.aside", {
          scored: n(r.bands.scored),
          provisional: n(r.bands.provisional),
        })}
        title={t("oversight.minister.bands.title")}
      >
        <BandsBar mix={r.bands} />
      </Sec>

      <Sec
        aside={t("oversight.minister.bandsByOffice.aside", {
          scored: n(r.bands.scored),
          provisional: n(r.bands.provisional),
          notScored: n(r.headline.academies - bandSum),
        })}
        title={t("oversight.minister.bandsByOffice.title")}
      >
        <SummaryTable
          caption={t("oversight.minister.bandsByOffice.title")}
          columns={officeColumns}
          getRowId={(o) => o.id}
          minWidth={620}
          rows={officeRows}
        />
        <p className="text-xs text-muted">
          {t("oversight.minister.bandsNote", {
            byGate: n(r.bands.belowByGate),
            below: n(r.bands.below),
          })}
        </p>
      </Sec>

      <div className="grid gap-6 md:grid-cols-2 print:grid-cols-2">
        <Sec
          aside={t("oversight.minister.expiring.aside", { count: n(r.expiring.total) })}
          title={t("oversight.overview.expiring")}
        >
          <ul className="grid grid-cols-2 gap-2 text-sm">
            {r.expiring.buckets.map((b) => (
              <li
                key={b.to}
                className="flex items-baseline justify-between gap-2 rounded-control bg-surface-secondary px-3 py-2"
              >
                <span className="text-muted">
                  {t("oversight.overview.toDate", { date: day(b.to) })}
                </span>
                <b className="font-semibold">{n(b.count)}</b>
              </li>
            ))}
          </ul>
          {r.expiring.nearest ? (
            <p className="text-sm">
              {t("oversight.minister.expiring.nearest", {
                academy: text(r.expiring.nearest.academy.name),
                date: day(r.expiring.nearest.expires),
              })}{" "}
              {t(`oversight.renewal.${r.expiring.nearest.renewal}`)}
            </p>
          ) : null}
        </Sec>
        <Sec title={t("oversight.minister.licences.title")}>
          <dl className="space-y-2 text-sm">
            {(
              [
                [
                  t("oversight.overview.kpi.licensed"),
                  r.licences.licensed,
                  t("oversight.minister.licences.licensedHint", {
                    conditions: n(r.licences.withConditions),
                    expiring: n(r.licences.expiringIn30Days),
                  }),
                ],
                [
                  t("oversight.minister.licences.lapsed"),
                  r.licences.lapsed + r.licences.pausedOrSuspended,
                  t("oversight.minister.licences.lapsedHint", {
                    lapsed: n(r.licences.lapsed),
                    paused: n(r.licences.pausedOrSuspended),
                  }),
                ],
                [
                  t("oversight.minister.licences.applications"),
                  r.licences.applications,
                  t("oversight.minister.licences.applicationsHint"),
                ],
              ] as const
            ).map(([label, value, hint]) => (
              <div key={label} className="flex items-baseline justify-between gap-3">
                <dt>
                  {label} <span className="text-xs text-muted">· {hint}</span>
                </dt>
                <dd className="font-semibold">{n(value)}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted">
            {t("oversight.minister.licences.through", {
              academorix: n(r.licences.reportsThrough.academorix),
              portal: n(r.licences.reportsThrough.portal),
              imported: n(r.licences.reportsThrough.import),
            })}
          </p>
        </Sec>
      </div>

      <Sec title={t("oversight.overview.inspections")}>
        <Stats columns={3}>
          <Stat
            hint={t("oversight.minister.inspections.hint", {
              done: n(r.inspections.done),
              today: n(r.inspections.today),
              date: day(r.issuedOn),
              unannounced: n(r.inspections.unannounced),
            })}
            label={t("oversight.overview.inspectionsMonth")}
            value={n(r.inspections.thisMonth)}
          />
          <Stat
            hint={t("oversight.minister.findingsHint", {
              critical: n(r.inspections.openFindings.critical),
              major: n(r.inspections.openFindings.major),
              minor: n(r.inspections.openFindings.minor),
            })}
            label={t("oversight.minister.findings")}
            value={n(r.inspections.openFindings.total)}
          />
          <Stat
            hint={r.inspections.correctiveOverdue.byOffice
              .map((o) => `${names.office(o.officeId)} ${n(o.count)}`)
              .join(" · ")}
            label={t("oversight.overview.corrective")}
            value={n(r.inspections.correctiveOverdue.total)}
          />
        </Stats>
      </Sec>

      {r.inspections.onIssueDay.length ? (
        <Sec
          aside={t("oversight.minister.onDayAside", { count: r.inspections.onIssueDay.length })}
          title={t("oversight.minister.onDay", { date: date(r.issuedOn) })}
        >
          <SummaryTable
            caption={t("oversight.minister.onDay", { date: date(r.issuedOn) })}
            columns={visitColumns}
            getRowId={(v) => v.id}
            minWidth={620}
            rows={r.inspections.onIssueDay}
          />
        </Sec>
      ) : null}
    </Sheet>
  );
}

type Line = {
  id: string;
  label: string;
  athletes: Count;
  share: MinisterReport["participation"]["byAge"][number]["share"];
};

const lineAthletesOf = (l: Line) => <CountValue value={l.athletes} />;
const lineShareOf = (l: Line) => <RateValue value={l.share} />;

type SmallRow = { id: string; label: string; cells: readonly Count[]; total: Count };

function SmallAgeCell({ row, index }: { row: SmallRow; index: number }) {
  const cell = row.cells[index];
  return cell ? <CountValue value={cell} /> : null;
}
// Which age band a cell shows is the column's, so the cell is made for it once per column.
const smallAgeOf = (index: number) => (row: SmallRow) => <SmallAgeCell index={index} row={row} />;

const smallTotalOf = (row: SmallRow) => <CountValue value={row.total} />;

function PageTwo({ r, session }: { r: MinisterReport; session: OversightSession }) {
  const { t, td, text, format } = useI18n();
  const { n, pct, day, date } = useFmt();
  const names = useNames();
  const words = useCaseWords();
  const safety = useSafetyText();
  const p = r.participation;
  const s = r.safety;

  const lineColumns = (first: string): SummaryColumn<Line>[] => [
    { id: "label", header: first, cell: (l) => l.label },
    {
      id: "athletes",
      header: t("oversight.minister.col.athletes"),
      align: "end",
      cell: lineAthletesOf,
    },
    { id: "share", header: t("oversight.minister.col.share"), align: "end", cell: lineShareOf },
  ];
  const sportLines: Line[] = p.bySport.map((row) => ({
    id: row.sport ?? "more",
    label: row.sport
      ? td(`oversight.sport.${row.sport}`, row.sport)
      : t("oversight.overview.moreSports", { count: n(row.moreSports ?? 0) }),
    athletes: row.athletes,
    share: row.share,
  }));
  const groupLines: Line[] = [
    ...p.byAge.map((row) => ({
      id: row.band,
      label: td(`oversight.age.${row.band}`, row.band),
      athletes: row.athletes,
      share: row.share,
    })),
    {
      id: "girls",
      label: t("oversight.overview.girls"),
      athletes: p.byGender.girls,
      share: p.byGender.girlsShare,
    },
    {
      id: "boys",
      label: t("oversight.overview.boys"),
      athletes: p.byGender.boys,
      share: p.byGender.boysShare,
    },
  ];

  const small = p.girlsInSmallSports;
  const smallRows: SmallRow[] = [
    ...small.rows.map((row) => ({
      id: row.sport,
      label: td(`oversight.sport.${row.sport}`, row.sport),
      cells: row.cells,
      total: row.total,
    })),
    {
      id: "all",
      label: t("oversight.minister.girlsSmall.total"),
      cells: small.totals,
      total: small.total,
    },
  ];
  const smallColumns: SummaryColumn<SmallRow>[] = [
    { id: "sport", header: t("oversight.minister.col.sport"), cell: (row) => row.label },
    ...small.ageBands.map((b, i): SummaryColumn<SmallRow> => ({
      id: b,
      header: td(`oversight.age.${b}`, b),
      align: "end",
      cell: smallAgeOf(i),
    })),
    { id: "total", header: t("oversight.overview.girls"), align: "end", cell: smallTotalOf },
  ];

  const next = r.nextMonth;
  return (
    <Sheet page={2} r={r} session={session}>
      <div className="grid gap-6 md:grid-cols-2 print:grid-cols-2">
        <Sec aside={t("oversight.minister.bySportAside")} title={t("oversight.overview.bySport")}>
          <SummaryTable
            caption={t("oversight.overview.bySport")}
            columns={lineColumns(t("oversight.minister.col.sport"))}
            getRowId={(l) => l.id}
            minWidth={300}
            rows={sportLines}
          />
        </Sec>
        <Sec title={t("oversight.overview.byAge")}>
          <SummaryTable
            caption={t("oversight.overview.byAge")}
            columns={lineColumns(t("oversight.minister.col.group"))}
            getRowId={(l) => l.id}
            minWidth={300}
            rows={groupLines}
          />
        </Sec>
      </div>

      <Sec
        aside={t("oversight.minister.girlsSmall.aside")}
        title={t("oversight.minister.girlsSmall.title")}
      >
        <SummaryTable
          caption={t("oversight.minister.girlsSmall.title")}
          columns={smallColumns}
          getRowId={(row) => row.id}
          minWidth={620}
          rows={smallRows}
        />
        <p className="text-xs text-muted">
          {t("oversight.minister.girlsSmall.note", {
            underFloor: small.hidden.underFloor,
            secondary: small.hidden.secondary,
          })}
        </p>
      </Sec>

      <Sec
        aside={t("oversight.minister.safety.aside", { authority: session.authority.shortName })}
        title={t("oversight.minister.safety.title")}
      >
        <Stats columns={3}>
          <Stat
            hint={
              <>
                {t("oversight.incident.kind.injury")} <SafetyValue value={s.incidents.injury} />
                {" · "}
                {t("oversight.incident.kind.illness")} <SafetyValue value={s.incidents.illness} />
                {" · "}
                {t("oversight.incident.kind.behaviour")}{" "}
                <SafetyValue value={s.incidents.behaviour} />
                {" · "}
                {t("oversight.incident.kind.nearMiss")} <SafetyValue value={s.incidents.nearMiss} />
              </>
            }
            label={t("oversight.overview.incidents")}
            value={<SafetyValue value={s.incidents.total} />}
          />
          <Stat
            label={t("oversight.overview.signedOff")}
            value={<RateValue value={s.signedOffInTime} />}
          />
          <Stat
            hint={t("oversight.overview.ratioHint", { count: s.reportingAcademies })}
            label={t("oversight.minister.safety.ratio")}
            value={<RateValue value={s.sessionsWithinRatio} />}
          />
          <Stat
            hint={t("oversight.minister.safety.concernsHint")}
            label={t("oversight.safeguarding.kpi.concerns")}
            value={<SafetyValue value={s.concernsRaised30Days} />}
          />
          {/* Only where triage times are part of the authority's links. */}
          {s.triagedOnTime ? (
            <Stat
              hint={t("oversight.minister.safety.triageHint")}
              label={t("oversight.safeguarding.kpi.triage")}
              value={<RateValue value={s.triagedOnTime} />}
            />
          ) : null}
          <Stat
            hint={
              s.referrals.allWithinTime === null
                ? null
                : s.referrals.allWithinTime
                  ? t("oversight.overview.referralsHint")
                  : t("oversight.minister.safety.referralsLate")
            }
            label={t("oversight.overview.referrals")}
            value={<SafetyValue value={s.referrals.made} />}
          />
        </Stats>
        <p className="text-sm">
          {t("oversight.minister.safety.line", {
            withLead: n(s.academiesWithLead.withLead),
            total: n(s.academiesWithLead.of),
            training: pct(s.trainingCoveragePct),
          })}{" "}
          {s.emergencyAlerts.officeId
            ? t("oversight.minister.safety.alertsOffice", {
                office: names.office(s.emergencyAlerts.officeId),
                date: day(s.emergencyAlerts.on),
                count: safety(s.emergencyAlerts.count),
              })
            : t("oversight.minister.safety.alerts", {
                date: day(s.emergencyAlerts.on),
                count: safety(s.emergencyAlerts.count),
              })}
        </p>
      </Sec>

      <Sec title={t("oversight.minister.cases.title")}>
        <Stats columns={3}>
          <Stat
            hint={t("oversight.cases.byStep", {
              notice: n(r.cases.byStep.notice),
              warningCount: n(r.cases.byStep.warning),
              fine: n(r.cases.byStep.fine_reference),
              measure: n(r.cases.byStep.measure),
            })}
            label={t("oversight.minister.cases.open")}
            value={n(r.cases.open)}
          />
          <Stat
            hint={t("oversight.minister.cases.measuresHint", {
              pauses: n(r.cases.measuresInForce.pauses),
              suspensions: n(r.cases.measuresInForce.suspensions),
            })}
            label={t("oversight.cases.kpi.measures")}
            value={n(r.cases.measuresInForce.total)}
          />
          <Stat
            hint={
              r.cases.appeals.featured
                ? t("oversight.minister.cases.appealsHint", {
                    academy: text(r.cases.appeals.featured.academy.name),
                    date: day(r.cases.appeals.featured.decisionDue),
                  })
                : t("oversight.minister.cases.none")
            }
            label={t("oversight.cases.kpi.appeals")}
            value={n(r.cases.appeals.count)}
          />
        </Stats>
        {r.cases.onRegister ? (
          <p className="text-sm">
            {t("oversight.minister.cases.onRegister", {
              academy: text(r.cases.onRegister.academy.name),
              date: date(r.cases.onRegister.pausedUntil),
              standard: words.standard(r.cases.onRegister.standardKey),
            })}{" "}
            {r.cases.onRegister.appealInProgress
              ? t("oversight.minister.cases.onRegisterAppeal")
              : null}
          </p>
        ) : null}
      </Sec>

      <Sec title={t("oversight.minister.next.title")}>
        <ul className="space-y-1.5 text-sm">
          <li>
            <b className="font-semibold">
              {t("oversight.minister.next.pack", { version: next.pack.version })}
            </b>
            {": "}
            {t("oversight.minister.next.packBody", {
              change: td(`oversight.packChange.${next.pack.changeKey}`, ""),
              date: date(next.pack.inForceFrom),
              grace: n(next.pack.graceDays),
              academies: n(next.pack.academiesAffected),
            })}
          </li>
          <li>
            {t("oversight.brief.licences_expiring.text", {
              count: next.licences.expiring,
              date: day(next.licences.by),
              inReview: n(next.licences.inReview),
              notStarted: n(next.licences.notStarted),
            })}
          </li>
          <li>
            {t("oversight.minister.next.inspections", {
              planned: n(next.inspections.planned),
              month: format.date(`${next.inspections.month}-01`, { month: "long" }),
              followUps: n(next.inspections.followUps),
            })}
          </li>
        </ul>
      </Sec>

      <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        {(
          [
            ["oversight.minister.preparedBy", r.preparedBy],
            ["oversight.minister.checkedBy", r.checkedBy],
          ] as const
        ).map(([key, official]) => (
          <span key={key} className="inline-flex items-center gap-2">
            <PersonAvatar person={official} size="sm" />
            {t(key, { name: text(official.name) })}
          </span>
        ))}
      </div>
    </Sheet>
  );
}

function Pages({ r, session }: { r: MinisterReport; session: OversightSession }) {
  return (
    <>
      <PageOne r={r} session={session} />
      <PageTwo r={r} session={session} />
    </>
  );
}

export function MinisterReportScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const report = useMinisterReport();
  const exportRun = useExportRun("minister_monthly", t("oversight.minister.title"));
  const { mode, setMode } = useMode();
  const restore = useRef<(() => void) | null>(null);

  useEffect(() => () => restore.current?.(), []);

  // Paper is light: a dark screen switches to light for the print and back when it is done.
  const print = () => {
    const wasDark = mode === "dark";
    const back = () => {
      window.removeEventListener("afterprint", back);
      restore.current = null;
      if (wasDark) setMode("dark");
    };
    restore.current = back;
    window.addEventListener("afterprint", back);
    if (wasDark) setMode("light");
    // The theme is applied after the next paint; the dialogue opens once it has settled.
    window.setTimeout(() => window.print(), wasDark ? 450 : 0);
  };

  // The PDF is asked for first (the server records it and guards it); the print page opens once it is ready.
  const { printing, donePrinting } = exportRun;
  const printNow = useEffectEvent(() => print());
  useEffect(() => {
    if (!printing) return;
    donePrinting();
    printNow();
  }, [printing, donePrinting]);

  const header = (actions?: ReactNode) => (
    <SubPageHeader actions={actions} fallback="/reports" title={t("oversight.minister.title")} />
  );
  const back = header();

  if (!report.data) {
    if (report.isError && isApiError(report.error, "not_found"))
      return (
        <div className="space-y-4">
          {back}
          <EmptyState
            title={t("oversight.minister.notFound.title")}
            why={t("oversight.minister.notFound.body")}
          />
        </div>
      );
    if (report.isError)
      return <LoadError error={report.error} onRetry={() => void report.refetch()} />;
    return <Loading rows={10} />;
  }
  const r = report.data;

  return (
    <PageShell variant="list">
      {header(
        session.can.exportReports ? (
          <Button
            isPending={exportRun.isPending}
            size="sm"
            variant="primary"
            onPress={() => exportRun.start("pdf", { after: "print" })}
          >
            <Printer aria-hidden className="size-4" />
            {t("oversight.minister.print")}
          </Button>
        ) : undefined,
      )}
      {session.can.exportReports ? (
        <p className="text-xs text-muted">{t("oversight.minister.printNote")}</p>
      ) : null}
      <div className="space-y-6">
        <Pages r={r} session={session} />
      </div>
      <ExportStatusSheet run={exportRun} />
      {/* The copy that prints: outside the shell, so nothing but the two pages reaches paper. */}
      {createPortal(
        <div className="print-only">
          <Pages r={r} session={session} />
        </div>,
        document.body,
      )}
    </PageShell>
  );
}
