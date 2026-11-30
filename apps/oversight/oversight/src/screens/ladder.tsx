import type { EnforcementLadder, LadderRow } from "@academorix/oversight-api";
import { useEnforcementLadder } from "@academorix/oversight-api/react";
import { Check, CircleXmark } from "@gravity-ui/icons";

import { CaseStepChip, Ltr, OfficialLine } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { ErrorState } from "@/components/kit-console/error-state";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { Loading, Panel } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useSessionContext } from "@/functions/session.function";

/*
 * The enforcement ladder (design canvas, board CcEnforcementMap): how a case runs from a first
 * notice to closure, who acts and approves at each step, what the academy and the public see,
 * the authority's windows and limits, and what a case never holds. Every number is the server's
 * (the authority's pack); the wording comes from the catalogue with the authority's own terms.
 */

function useRows(ladder: EnforcementLadder) {
  const { t } = useI18n();
  const authority = useAuthorityWord();
  const s = ladder.settings;
  const values = (r: LadderRow): Record<string, string | number> => ({
    min: r.windowRange?.[0] ?? 0,
    max: r.windowRange?.[1] ?? 0,
    periods: (r.correctiveDays ?? []).join(", "),
    appeal: r.appealDays ?? 0,
    months: r.maxMonths ?? 0,
    days: r.windowDays ?? 0,
    size: 3,
    authority,
  });
  const columns: SummaryColumn<LadderRow>[] = [
    {
      id: "step",
      header: t("oversight.ladder.col.step"),
      cell: (r) => t(`oversight.ladder.row.${r.key}.name`),
    },
    {
      id: "acts",
      header: t("oversight.ladder.col.acts"),
      cell: (r) => t(`oversight.ladder.row.${r.key}.acts`, values(r)),
    },
    {
      id: "approves",
      header: t("oversight.ladder.col.approves"),
      cell: (r) =>
        r.key === "appeal"
          ? t("oversight.ladder.row.appeal.approves")
          : t(`oversight.ladder.second.${r.second}`, { authority }),
    },
    {
      id: "academy",
      header: t("oversight.ladder.col.academy"),
      cell: (r) => t(`oversight.ladder.row.${r.key}.academy`),
    },
    {
      id: "register",
      header: t("oversight.ladder.col.register"),
      cell: (r) => t(`oversight.ladder.row.${r.key}.register`),
    },
    {
      id: "window",
      header: t("oversight.ladder.col.window"),
      cell: (r) =>
        t(`oversight.ladder.row.${r.key}.window`, {
          ...values(r),
          // Appeal days of a measure row come from the settings, so a change of the profile moves them.
          appeal: r.appealDays ?? s.appealWindowDays.measure,
        }),
    },
  ];
  return columns;
}

function LadderTable({ ladder }: { ladder: EnforcementLadder }) {
  const { t } = useI18n();
  const columns = useRows(ladder);
  return (
    <SummaryTable
      caption={t("oversight.ladder.table")}
      columns={columns}
      getRowId={(r) => r.key}
      minWidth={1000}
      rows={ladder.rows}
    />
  );
}

function useAuthorityWord() {
  const { text } = useI18n();
  const session = useSessionContext();
  return text(session.authority.name);
}

function Settings({ ladder }: { ladder: EnforcementLadder }) {
  const { t, text, format } = useI18n();
  const { list } = useFmt();
  const authority = useAuthorityWord();
  const s = ladder.settings;
  const money = (minor: number, currency: string) => format.money({ amountMinor: minor, currency });
  const steps = list(
    s.secondApproverFor.map((k) =>
      k === "fine_reference"
        ? t("oversight.case.step.fine_reference")
        : t(`oversight.case.step.${k}`),
    ),
  );
  const rows: { label: string; value: string }[] = [
    {
      label: t("oversight.ladder.settings.appeal"),
      value: t("oversight.ladder.settings.appeal.value", {
        measureDays: s.appealWindowDays.measure,
        warningDays: s.appealWindowDays.warning,
        fineDays: s.appealWindowDays.fine,
      }),
    },
    {
      label: t("oversight.ladder.settings.decision"),
      value: t("oversight.ladder.settings.decision.value", { days: s.appealDecisionDays }),
    },
    {
      label: t("oversight.ladder.settings.late"),
      value: t("oversight.ladder.settings.late.value"),
    },
    {
      label: t("oversight.ladder.settings.pause"),
      value: t("oversight.ladder.settings.upTo", { months: s.measureMaxMonths.pause }),
    },
    {
      label: t("oversight.ladder.settings.suspension"),
      value: t("oversight.ladder.settings.upTo", { months: s.measureMaxMonths.suspension }),
    },
    {
      label: t("oversight.ladder.settings.ban"),
      value: t("oversight.ladder.settings.upTo", { months: s.measureMaxMonths.ban }),
    },
    ...(s.fineSchedule
      ? [
          {
            label: t("oversight.ladder.settings.fines"),
            value: t("oversight.ladder.settings.fines.value", {
              min: money(s.fineSchedule.minMinor, s.fineSchedule.currency),
              max: money(s.fineSchedule.maxMinor, s.fineSchedule.currency),
              multiplier: s.fineSchedule.repeatMultiplier,
              months: s.fineSchedule.repeatWithinMonths,
              cap: money(s.fineSchedule.capMinor, s.fineSchedule.currency),
            }),
          },
        ]
      : []),
    {
      label: t("oversight.ladder.settings.second"),
      value: t("oversight.ladder.settings.second.value", { steps }),
    },
    {
      label: t("oversight.ladder.settings.register"),
      value: t("oversight.ladder.settings.register.value"),
    },
  ];
  return (
    <Panel
      title={t("oversight.ladder.settings", {
        authority,
        version: ladder.packVersion,
      })}
    >
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-muted">{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted">{text(ladder.pack)}</p>
    </Panel>
  );
}

function Example({ ladder }: { ladder: EnforcementLadder }) {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const ex = ladder.example;
  const when = (iso: string) => `${date(iso)} ${time(iso)}`;
  return (
    <>
      <Panel title={t("oversight.ladder.twoOfficials")}>
        <div className="space-y-3 text-sm">
          {ex ? (
            <div className="space-y-2 rounded-control bg-surface-secondary p-3">
              <p className="font-semibold">
                <Ltr>{ex.caseId}</Ltr> · {text(ex.academy.name)}
              </p>
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <OfficialLine
                  official={ex.issued.by}
                  role={t("oversight.ladder.twoOfficials.issued", { when: when(ex.issued.at) })}
                />
                <OfficialLine
                  official={ex.approved.by}
                  role={t("oversight.ladder.twoOfficials.approved", {
                    when: when(ex.approved.at),
                  })}
                />
              </p>
            </div>
          ) : null}
          <p className="flex items-start gap-2">
            <Check aria-hidden className="mt-1 size-4 shrink-0 text-success" />
            <span>{t("oversight.ladder.twoOfficials.accepted")}</span>
          </p>
          <p className="flex items-start gap-2">
            <CircleXmark aria-hidden className="mt-1 size-4 shrink-0 text-danger" />
            <span>{t("oversight.ladder.twoOfficials.refused")}</span>
          </p>
          <p className="text-xs text-muted">
            <span className="font-semibold">{t("oversight.ladder.appendOnly")}</span>{" "}
            {t("oversight.ladder.appendOnly.body")}
          </p>
        </div>
      </Panel>
      <Panel title={t("oversight.ladder.register")}>
        <div className="space-y-4 text-sm">
          {ex ? (
            <div className="space-y-1.5">
              <p className="font-semibold">{t("oversight.ladder.register.safety")}</p>
              <ul className="space-y-1">
                <li>{t("oversight.ladder.register.approved", { when: when(ex.approved.at) })}</li>
                <li>{t("oversight.ladder.register.shown", { when: when(ex.onRegisterAt) })}</li>
                <li>
                  {t("oversight.ladder.register.windowEnds", { date: date(ex.appealWindowEndsOn) })}
                </li>
                {ex.decisionDue ? (
                  <li>{t("oversight.ladder.register.decision", { date: date(ex.decisionDue) })}</li>
                ) : null}
              </ul>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <p className="font-semibold">{t("oversight.ladder.register.other")}</p>
            <ul className="space-y-1">
              <li>{t("oversight.ladder.register.day0")}</li>
              <li>
                {t("oversight.ladder.register.dayWindow", {
                  days: ladder.settings.appealWindowDays.measure,
                })}
              </li>
              <li>
                {t("oversight.ladder.register.dayShown", {
                  days: ladder.settings.appealWindowDays.measure,
                })}
              </li>
            </ul>
          </div>
          <p>{t("oversight.ladder.register.never")}</p>
          <p className="text-xs text-muted">{t("oversight.ladder.register.bandOnly")}</p>
        </div>
      </Panel>
    </>
  );
}

function Now({ ladder }: { ladder: EnforcementLadder }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const s = ladder.summary;
  return (
    <Panel title={t("oversight.ladder.now")}>
      <KpiTiles
        label={t("oversight.ladder.now")}
        layout="grid"
        className="grid-cols-2 @min-[560px]:grid-cols-3"
      >
        <KpiTile label={t("oversight.case.step.notice")} value={n(s.byStep.notice)} />
        <KpiTile label={t("oversight.case.step.warning")} value={n(s.byStep.warning)} />
        <KpiTile
          label={t("oversight.case.step.fine_reference")}
          value={n(s.byStep.fine_reference)}
        />
        <KpiTile label={t("oversight.case.step.measure")} value={n(s.byStep.measure)} />
        <KpiTile label={t("oversight.cases.kpi.appeals")} value={n(s.appeals)} />
        <KpiTile label={t("oversight.cases.kpi.closed")} value={n(s.closedThisYear)} />
      </KpiTiles>
      <p className="mt-3 text-xs text-muted">
        {t("oversight.ladder.now.body", { open: n(s.open) })}
      </p>
    </Panel>
  );
}

function Markers() {
  const { t } = useI18n();
  return (
    <Panel title={t("oversight.ladder.markers")}>
      <ul className="flex flex-wrap gap-2">
        {(
          ["opened", "notice", "warning", "fine_reference", "measure", "appeal", "closed"] as const
        ).map((step) => (
          <li key={step}>
            <CaseStepChip step={step} />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">{t("oversight.ladder.markers.body")}</p>
    </Panel>
  );
}

function Holds() {
  const { t } = useI18n();
  const authority = useAuthorityWord();
  return (
    <div className="space-y-4">
      <Panel title={t("oversight.ladder.never")}>
        <ul className="list-disc space-y-2 ps-5 text-sm">
          <li>{t("oversight.ladder.never.child")}</li>
          <li>{t("oversight.ladder.never.medical")}</li>
          <li>{t("oversight.ladder.never.safeguarding")}</li>
          <li>{t("oversight.ladder.never.fine")}</li>
          <li>{t("oversight.ladder.never.outside", { authority })}</li>
        </ul>
      </Panel>
      <Panel title={t("oversight.ladder.lives")}>
        <dl className="space-y-3 text-sm">
          {(
            [
              ["oversight.ladder.lives.academy", "oversight.ladder.lives.academy.body"],
              ["oversight.ladder.lives.authority", "oversight.ladder.lives.authority.body"],
              ["oversight.ladder.lives.audit", "oversight.ladder.lives.audit.body"],
            ] as const
          ).map(([title, body]) => (
            <div key={title}>
              <dt className="font-medium">{t(title, { authority })}</dt>
              <dd className="text-muted">{t(body)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-muted">{t("oversight.ladder.lives.link")}</p>
      </Panel>
    </div>
  );
}

export function LadderScreen() {
  const { t, text } = useI18n();
  const query = useEnforcementLadder();
  const authority = useAuthorityWord();

  if (query.data === undefined) {
    if (query.isError)
      return (
        <PageShell variant="list">
          <SubPageHeader fallback="/cases" title={t("oversight.ladder.title")} />
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </PageShell>
      );
    return <Loading rows={8} />;
  }
  const ladder = query.data;
  return (
    <PageShell variant="list">
      <SubPageHeader
        actions={<ActionLink href="/cases">{t("oversight.nav.cases")}</ActionLink>}
        fallback="/cases"
        title={t("oversight.ladder.title")}
      />
      <PageHeader
        description={t("oversight.ladder.intro", { authority })}
        title={t("oversight.ladder.subtitle")}
      />
      <Panel
        aside={
          <span className="text-xs text-muted">
            {t("oversight.ladder.table.law", {
              pack: text(ladder.pack),
              measures: text(ladder.articles.measures),
              appeals: text(ladder.articles.appeals),
            })}
          </span>
        }
        title={t("oversight.ladder.table")}
      >
        <LadderTable ladder={ladder} />
        <div className="mt-4 space-y-2 text-sm">
          <p>
            <span className="font-semibold">{t("oversight.ladder.order")}</span>{" "}
            {t("oversight.ladder.order.body")}
          </p>
          <p className="text-muted">{t("oversight.ladder.academySees")}</p>
          <Notice kind="info" title={t("oversight.ladder.fourEyes")}>
            {t("oversight.ladder.fourEyes.body")}
          </Notice>
        </div>
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <Settings ladder={ladder} />
          <Example ladder={ladder} />
        </div>
        <div className="space-y-4">
          <Now ladder={ladder} />
          <Markers />
          <Holds />
        </div>
      </div>
    </PageShell>
  );
}
