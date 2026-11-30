import type { OversightSession, ReferralClock, ReferralHandoff } from "@academorix/oversight-api";
import { useReferralHandoff } from "@academorix/oversight-api/react";
import { ArrowRight, Check, CircleXmark } from "@gravity-ui/icons";

import { Ltr } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { Panel, QueryState, SafetyValue } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { useFmt } from "@/functions/format.function";
import { useI18n, type OversightI18nValue } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";

type Translate = OversightI18nValue["t"];
type Names = ReturnType<typeof useNames>;
type OfficeRow = ReferralHandoff["byOffice"][number];

/*
 * The mandatory referral hand-off (design canvas, board CcReferralFlow): how a report travels
 * from the academy's lead to the body the law names, and what the authority learns of it. Counts
 * and times only: the clocks are the pack's, the counts are the server's, and the record shown
 * is a sample. Nothing here names a child, a case or a reporter.
 */

function Place({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <li className="min-w-0 space-y-2 rounded-surface bg-surface-secondary p-3 text-sm">
      <p className="font-semibold">{title}</p>
      {children}
    </li>
  );
}

function Step({ title, body }: { title: string; body: string }) {
  return (
    <p>
      <span className="block font-medium">{title}</span>
      <span className="block text-muted">{body}</span>
    </p>
  );
}

function Places({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const authority = text(session.authority.name);
  return (
    <Panel title={t("oversight.referral.places")}>
      <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Place title={t("oversight.referral.place.academy")}>
          <Step
            body={t("oversight.referral.place.academy.triage")}
            title={t("oversight.referral.place.academy.lead")}
          />
          <Step
            body={t("oversight.referral.place.academy.page")}
            title={t("oversight.referral.place.academy.moves")}
          />
        </Place>
        <Place
          title={t("oversight.referral.place.product", {
            region: text(session.profile.dataRegion.label),
          })}
        >
          <Step
            body={t("oversight.referral.place.product.checklistBody")}
            title={t("oversight.referral.place.product.checklist")}
          />
          <Step
            body={t("oversight.referral.place.product.recordBody")}
            title={t("oversight.referral.place.product.record")}
          />
        </Place>
        <Place title={t("oversight.referral.place.body")}>
          <Step
            body={t("oversight.referral.place.body.receivesBody")}
            title={t("oversight.referral.place.body.receives")}
          />
          <Step
            body={t("oversight.referral.place.body.referenceBody")}
            title={t("oversight.referral.place.body.reference")}
          />
        </Place>
        <Place title={t("oversight.referral.place.authority", { authority })}>
          <Step
            body={t("oversight.referral.place.authority.count")}
            title={t("oversight.safeguarding.kpi.referrals")}
          />
          <Step
            body={t("oversight.referral.place.authority.seenBody", {
              lead: t("oversight.role.safeguarding_lead"),
            })}
            title={t("oversight.referral.place.authority.seen")}
          />
        </Place>
      </ol>
      <div className="mt-4 space-y-2 text-sm">
        <p>
          <span className="font-semibold">{t("oversight.referral.direction")}</span>{" "}
          {t("oversight.referral.direction.body", { authority })}
        </p>
        <p>
          <span className="font-semibold">{t("oversight.referral.event")}</span>{" "}
          {t("oversight.referral.event.body")}
        </p>
      </div>
    </Panel>
  );
}

function Record({ view }: { view: ReferralHandoff }) {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const e = view.example;
  const severity = t(`oversight.safeguarding.severity.${e.severity}`);
  const when = (iso: string) => `${date(iso)} ${time(iso)}`;
  const rows: [string, React.ReactNode][] = [
    [t("oversight.referral.record.by"), t("oversight.referral.record.byValue")],
    [t("oversight.referral.record.when"), when(e.referredAt)],
    [t("oversight.referral.record.to"), text(e.to)],
    [t("oversight.referral.record.reference"), <Ltr key="ref">{e.reference}</Ltr>],
    ...(e.withinTime
      ? ([
          [
            t("oversight.referral.record.within"),
            t("oversight.referral.record.withinYes", {
              time: time(e.triagedAt),
              severity,
              hours: e.targetHours,
            }),
          ],
        ] as [string, React.ReactNode][])
      : []),
  ];
  return (
    <Panel title={t("oversight.referral.record")}>
      <p className="mb-3 text-xs text-muted">{t("oversight.referral.record.where")}</p>
      <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 space-y-1 rounded-control bg-surface-secondary p-3 text-sm">
        <p className="flex items-center gap-2 text-xs text-muted">
          <ArrowRight aria-hidden className="size-3.5 rtl:rotate-180" />
          {t("oversight.referral.record.leaves")}
        </p>
        <p dir="ltr" className="text-start font-mono text-xs">
          {t("oversight.referral.record.leavesValue", {
            code: e.academyCode,
            severity: e.severity,
          })}
        </p>
      </div>
    </Panel>
  );
}

/** The referrals-by-office table's columns. Module-level: its cells are not components defined during render. */
function seenColumns(t: Translate, names: Names): SummaryColumn<OfficeRow>[] {
  return [
    {
      id: "office",
      header: t("oversight.referral.seen.office"),
      cell: (r) => names.office(r.officeId),
    },
    {
      id: "referrals",
      header: t("oversight.referral.seen.referrals"),
      align: "end",
      cell: (r) => <SafetyValue value={r.referrals30Days} />,
    },
  ];
}

function Seen({ view, session }: { view: ReferralHandoff; session: OversightSession }) {
  const { t, text } = useI18n();
  const names = useNames();
  const authority = text(session.authority.name);
  const columns = seenColumns(t, names);
  return (
    <Panel title={t("oversight.referral.seen", { authority })}>
      <div className="mb-4">
        <p className="text-xs text-muted">{t("oversight.referral.seen.made")}</p>
        <p className="text-2xl type-figure">
          <SafetyValue value={view.referrals.made30Days} />
        </p>
        <p className="text-xs text-muted">
          {view.referrals.allWithinTime ? t("oversight.referral.seen.allWithin") : null}
        </p>
      </div>
      {view.byOffice.length ? (
        <SummaryTable
          caption={t("oversight.referral.seen", { authority })}
          columns={columns}
          getRowId={(r) => r.officeId}
          minWidth={320}
          rows={view.byOffice}
        />
      ) : null}
      <p className="mt-3 text-xs text-muted">
        {t("oversight.referral.seen.byAcademy", { minCount: session.profile.minCount })}
      </p>
    </Panel>
  );
}

function Clocks({ view, session }: { view: ReferralHandoff; session: OversightSession }) {
  const { t, text } = useI18n();
  const columns: SummaryColumn<ReferralClock>[] = [
    {
      id: "severity",
      header: t("oversight.referral.clocks.severity"),
      cell: (c) => t(`oversight.safeguarding.severity.${c.severity}`),
    },
    {
      id: "triage",
      header: t("oversight.referral.clocks.triage"),
      cell: (c) => t("oversight.referral.clocks.hours", { hours: c.triageHours }),
    },
    {
      id: "report",
      header: t("oversight.referral.clocks.report"),
      cell: (c) => t("oversight.referral.clocks.afterTriage", { hours: c.referralHours }),
    },
  ];
  return (
    <Panel title={t("oversight.referral.clocks")}>
      <SummaryTable
        caption={t("oversight.referral.clocks")}
        columns={columns}
        getRowId={(c) => c.severity}
        minWidth={420}
        rows={view.clocks}
      />
      <p className="mt-3 text-xs text-muted">
        {t("oversight.referral.clocks.note", {
          authority: text(session.authority.name),
          version: "3",
        })}
      </p>
    </Panel>
  );
}

function Never({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  return (
    <Panel title={t("oversight.referral.never", { authority: text(session.authority.name) })}>
      <ul className="space-y-2 text-sm">
        {(["case", "child", "people", "said", "reference", "caseId"] as const).map((k) => (
          <li key={k} className="flex items-start gap-2">
            <CircleXmark aria-hidden className="mt-1 size-4 shrink-0 text-danger" />
            <span>{t(`oversight.referral.never.${k}`)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-start gap-2 text-xs text-muted">
        <Check aria-hidden className="mt-1 size-3.5 shrink-0" />
        {t("oversight.referral.same.body", { authority: text(session.authority.name) })}
      </p>
    </Panel>
  );
}

function Hard({ view, session }: { view: ReferralHandoff; session: OversightSession }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const authority = text(session.authority.name);
  const number = session.profile.emergencyNumbers[0]?.number ?? "";
  const late = view.referrals.late;
  return (
    <Panel title={t("oversight.referral.hard")}>
      <div className="grid gap-4 text-sm lg:grid-cols-2">
        <div className="space-y-2">
          <p className="font-semibold">{t("oversight.referral.hard.late")}</p>
          <p>{t("oversight.referral.hard.lateBody")}</p>
          {late && late.kind === "exact" && late.n > 0 ? (
            <Notice
              kind="warning"
              title={t("oversight.referral.hard.lateNow", { count: n(late.n) })}
            />
          ) : null}
          <p className="text-muted">{t("oversight.referral.hard.lateFeeds")}</p>
        </div>
        <div className="space-y-2">
          <p className="font-semibold">{t("oversight.referral.hard.immediate")}</p>
          <p>{t("oversight.referral.hard.immediateBody")}</p>
          <p>{t("oversight.referral.hard.immediateEmergency", { number })}</p>
          <p>
            {t("oversight.referral.hard.immediateEscalation", { minutes: view.escalationMinutes })}
          </p>
          <p className="text-muted">{t("oversight.referral.hard.immediateRecorded")}</p>
          <p className="text-muted">{t("oversight.referral.hard.immediateSeen", { authority })}</p>
        </div>
      </div>
    </Panel>
  );
}

export function ReferralScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const query = useReferralHandoff();
  const authority = text(session.authority.name);
  return (
    <PageShell variant="list">
      <SubPageHeader fallback="/safeguarding" title={t("oversight.nav.safeguarding")} />
      <PageHeader
        description={t("oversight.referral.subtitle", { authority })}
        title={t("oversight.referral.title")}
      />
      <QueryState query={query} rows={10}>
        {(view) => (
          <>
            <Places session={session} />
            <div className="grid gap-4 xl:grid-cols-2">
              <Record view={view} />
              <Seen session={session} view={view} />
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <Clocks session={session} view={view} />
              <Never session={session} />
            </div>
            <Hard session={session} view={view} />
            <p className="text-xs text-muted">
              {t("oversight.referral.neverAChild", { authority })}
            </p>
          </>
        )}
      </QueryState>
    </PageShell>
  );
}
