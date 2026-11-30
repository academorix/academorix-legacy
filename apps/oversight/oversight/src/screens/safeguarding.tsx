import type {
  AcademyWithoutLead,
  OversightSession,
  SafeguardingAcademyRow,
  SafeguardingFigures,
  SafeguardingLeadState,
  SafeguardingView,
  TriageOverdue,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useIntentKey,
  useRequestSafeguardingLead,
  useSafeguarding,
} from "@academorix/oversight-api/react";
import { Check, CircleExclamation, Clock, Lock, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";

import { EmptyState } from "@/components/kit-console/empty-state";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { EntityLink } from "@/components/entity-link/entity-link";
import { ExportMenu } from "@/components/export-menu/export-menu";
import { LeadContactSheet } from "@/components/lead-contact-sheet/lead-contact-sheet";
import {
  AsOfLine,
  BandChip,
  CountValue,
  LicenceChip,
  Panel,
  QueryState,
  RateValue,
  SafetyValue,
  usePrivacyText,
  useSafetyText,
} from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { ALL, ScopePicker } from "@/components/map-filters/map-filters";
import { Notice } from "@/components/notice/notice";
import { Picker } from "@/components/picker/picker";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { ActionLink } from "@/components/pressable/pressable";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";

/*
 * Safeguarding (design canvas, boards CcSafeguarding and CcStates "No access"): counts and times
 * only. Every figure is printed as the server sent it: exact from the level of an office up,
 * banded below it. The figures by academy arrive for the safeguarding role alone; anyone else
 * gets the plain state that says who they are for and what can be seen instead.
 */

type Sort = "overdue" | "concerns" | "training";
const SORTS: readonly Sort[] = ["overdue", "concerns", "training"];

function useTarget() {
  const { t } = useI18n();
  return (hours: number) =>
    hours >= 168
      ? t("oversight.safeguarding.target.days", { days: Math.round(hours / 24) })
      : t("oversight.safeguarding.target.hours", { hours });
}

function Figures({
  k,
  overdue,
}: {
  k: SafeguardingView["kpis"];
  overdue: SafeguardingView["overdue"];
}) {
  // The longest wait among the triages the server lists as past their time.
  const worst = overdue.length ? Math.max(...overdue.map((o) => o.hoursOver)) : 0;
  const { t } = useI18n();
  const { n, pct } = useFmt();
  const safety = useSafetyText();
  return (
    <KpiTiles label={t("oversight.safeguarding.figures")}>
      <KpiTile
        hint={t("oversight.safeguarding.kpi.concernsHint")}
        label={t("oversight.safeguarding.kpi.concerns")}
        value={<SafetyValue value={k.concernsRaised30Days} />}
      />
      {/* Triage times arrive only where they are part of the authority's links. */}
      {k.triage ? (
        <KpiTile
          hint={t("oversight.safeguarding.kpi.triageHint", {
            onTime: safety(k.triage.onTime),
            of: safety(k.triage.of),
          })}
          label={t("oversight.safeguarding.kpi.triage")}
          value={<RateValue value={k.triage.rate} />}
        />
      ) : null}
      {k.triageOverdueNow ? (
        <KpiTile
          hint={
            worst
              ? t("oversight.safeguarding.kpi.overdueHint", { hours: worst })
              : k.triageOverdueNow.kind === "exact" && k.triageOverdueNow.n === 0
                ? t("oversight.safeguarding.kpi.overdueNone")
                : undefined
          }
          label={t("oversight.safeguarding.kpi.overdue")}
          value={<SafetyValue value={k.triageOverdueNow} />}
        />
      ) : null}
      <KpiTile
        hint={
          k.referralsAllWithinTime === null
            ? t("oversight.safeguarding.kpi.concernsHint")
            : k.referralsAllWithinTime
              ? t("oversight.safeguarding.kpi.referralsInTime")
              : t("oversight.safeguarding.kpi.referralsLate")
        }
        label={t("oversight.safeguarding.kpi.referrals")}
        value={<SafetyValue value={k.referrals30Days} />}
      />
      <KpiTile
        hint={t("oversight.safeguarding.kpi.leadHint", {
          total: n(k.namedLead.of),
          without: n(k.namedLead.of - k.namedLead.withLead),
        })}
        label={t("oversight.safeguarding.kpi.lead")}
        value={n(k.namedLead.withLead)}
      />
      <KpiTile
        hint={t("oversight.safeguarding.kpi.trainingHint")}
        label={t("oversight.safeguarding.kpi.training")}
        value={pct(k.training.pct)}
      />
    </KpiTiles>
  );
}

/** A triage past its time: named to the safeguarding role, a bare alert to everyone else. */
function Overdue({
  item,
  restrictedTo,
}: {
  item: TriageOverdue;
  restrictedTo: SafeguardingView["restrictedTo"];
}) {
  const { t, text, inSentence } = useI18n();
  const { time } = useFmt();
  const routeSheet = useRouteSheet();
  const contacting = routeSheet.sheet?.name === "lead-contact" && routeSheet.sheet.ref === item.id;
  const detail = t("oversight.safeguarding.overdue.detail", {
    raised: time(item.raisedAt),
    severity: inSentence(t(`oversight.safeguarding.severity.${item.severity}`)),
    due: time(item.dueAt),
    hours: item.hoursOver,
  });
  if (item.academy)
    return (
      <Notice
        kind="danger"
        role="alert"
        title={
          <EntityLink entity={{ kind: "academy", id: item.academy.id }}>
            {t("oversight.safeguarding.overdue.title", { academy: text(item.academy.name) })}
          </EntityLink>
        }
      >
        <bdi>{detail}</bdi>
        <span className="mt-2 flex flex-wrap items-center gap-2">
          {item.leadContact ? (
            <StatusChip
              icon={Check}
              label={t("oversight.safeguarding.contact.contacted", {
                time: item.leadContact.at,
              })}
              tone="success"
            />
          ) : (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => routeSheet.open("lead-contact", null, item.id)}
            >
              {t("oversight.safeguarding.contact.open")}
            </Button>
          )}
        </span>
        {contacting ? <LeadContactSheet item={item} onClose={routeSheet.close} /> : null}
      </Notice>
    );
  return (
    <Notice kind="danger" role="alert" title={t("oversight.safeguarding.overdue.restrictedTitle")}>
      {restrictedTo
        ? t("oversight.safeguarding.overdue.restrictedBody", { name: text(restrictedTo.name) })
        : t("oversight.safeguarding.overdue.restrictedNoName")}
    </Notice>
  );
}

type OfficeLine = SafeguardingFigures & { id: string; officeId: string | null; academies: number };

function OfficeCell({ row: r }: { row: OfficeLine }) {
  const { t } = useI18n();
  const names = useNames();
  return (
    <span className="block space-y-0.5">
      {r.officeId ? (
        <EntityLink className="font-semibold" entity={{ kind: "office", id: r.officeId }}>
          {names.office(r.officeId)}
        </EntityLink>
      ) : (
        <span className="font-semibold">{t("oversight.safeguarding.allOffices")}</span>
      )}
      <span className="block text-xs font-normal text-muted">
        {t("oversight.safeguarding.academies", { count: r.academies })}
      </span>
    </span>
  );
}
const officeOf = (r: OfficeLine) => <OfficeCell row={r} />;
const officeConcernsOf = (r: OfficeLine) => <SafetyValue value={r.concernsRaised30Days} />;

function OfficeTriage({ row: r }: { row: OfficeLine }) {
  const { t } = useI18n();
  const safety = useSafetyText();
  return r.triage ? (
    <>
      <RateValue value={r.triage.rate} />{" "}
      <span className="text-xs text-muted">
        {t("oversight.safeguarding.ofBase", { of: safety(r.triage.of) })}
      </span>
    </>
  ) : null;
}
const officeTriageOf = (r: OfficeLine) => <OfficeTriage row={r} />;
const officeOverdueOf = (r: OfficeLine) =>
  r.triageOverdueNow ? <SafetyValue value={r.triageOverdueNow} /> : null;
const officeReferralsOf = (r: OfficeLine) => <SafetyValue value={r.referrals30Days} />;

function ByOffice({ view }: { view: SafeguardingView }) {
  const { t } = useI18n();
  const { n, pct } = useFmt();
  const rows: OfficeLine[] = view.byOffice.map((r) => ({ ...r, id: r.officeId }));
  // The line of everything in view is the head's own figures, never a sum made here.
  if (rows.length > 1)
    rows.push({ ...view.kpis, id: "all", officeId: null, academies: view.kpis.namedLead.of });
  const shared = view.triageTimes === "shared";
  const every: (SummaryColumn<OfficeLine> & { triage?: boolean })[] = [
    {
      id: "office",
      header: t("oversight.safeguarding.col.office"),
      cell: officeOf,
    },
    {
      id: "concerns",
      header: t("oversight.safeguarding.col.concerns"),
      align: "end",
      cell: officeConcernsOf,
    },
    {
      id: "triage",
      triage: true,
      header: t("oversight.safeguarding.col.triage"),
      align: "end",
      cell: officeTriageOf,
    },
    {
      id: "overdue",
      triage: true,
      header: t("oversight.safeguarding.col.overdue"),
      align: "end",
      cell: officeOverdueOf,
    },
    {
      id: "referrals",
      header: t("oversight.safeguarding.col.referrals"),
      align: "end",
      cell: officeReferralsOf,
    },
    {
      id: "lead",
      header: t("oversight.safeguarding.col.lead"),
      align: "end",
      cell: (r) =>
        t("oversight.safeguarding.xOfY", { x: n(r.namedLead.withLead), y: n(r.namedLead.of) }),
    },
    {
      id: "training",
      header: t("oversight.safeguarding.col.training"),
      align: "end",
      cell: (r) => pct(r.training.pct),
    },
  ];
  // Where triage times are not shared there is no column for them, not an empty one.
  const columns: SummaryColumn<OfficeLine>[] = every.filter((c) => shared || !c.triage);
  return (
    <Panel aside={<AsOfLine at={view.asOf.at} />} title={t("oversight.safeguarding.byOffice")}>
      {rows.length ? (
        <SummaryTable
          caption={t("oversight.safeguarding.byOffice")}
          columns={columns}
          getRowId={(r) => r.id}
          minWidth={shared ? 860 : 640}
          rows={rows}
        />
      ) : (
        <p className="text-sm text-muted">{t("oversight.safeguarding.belowOffice")}</p>
      )}
    </Panel>
  );
}

const LEAD: Record<
  SafeguardingLeadState,
  { tone: "success" | "warning" | "danger"; icon: typeof Check }
> = {
  lead_and_deputy: { tone: "success", icon: Check },
  lead_only: { tone: "warning", icon: CircleExclamation },
  none: { tone: "danger", icon: Xmark },
};

function Place({
  areaId,
  officeId,
  children,
}: {
  areaId: string;
  officeId: string;
  children?: ReactNode;
}) {
  const names = useNames();
  return (
    <span className="block text-xs font-normal text-muted">
      {names.area(areaId)} · {names.office(officeId)}
      {children}
    </span>
  );
}

function AcademyCell({ row: r }: { row: SafeguardingAcademyRow }) {
  const { t, text } = useI18n();
  const privacy = usePrivacyText();
  return (
    <span className="block space-y-0.5">
      <EntityLink className="font-semibold" entity={{ kind: "academy", id: r.academy.id }}>
        {text(r.academy.name)}
      </EntityLink>
      <Place areaId={r.areaId} officeId={r.officeId}>
        {r.athletes
          ? ` · ${t("oversight.safeguarding.row.athletes", { count: privacy.count(r.athletes) })}`
          : null}
      </Place>
    </span>
  );
}
const academyOf = (r: SafeguardingAcademyRow) => <AcademyCell row={r} />;

function AcademyTriage({ row: r }: { row: SafeguardingAcademyRow }) {
  const { t } = useI18n();
  const { n } = useFmt();
  return !r.triage12Months ? null : r.triage12Months.of === 0 ? (
    <span className="text-muted">{t("oversight.safeguarding.row.noBase")}</span>
  ) : (
    t("oversight.safeguarding.xOfY", {
      x: n(r.triage12Months.onTime),
      y: n(r.triage12Months.of),
    })
  );
}
const academyTriageOf = (r: SafeguardingAcademyRow) => <AcademyTriage row={r} />;

function AcademyOverdue({ row: r }: { row: SafeguardingAcademyRow }) {
  const { t } = useI18n();
  const { n, time } = useFmt();
  return r.overdueNow === null ? null : r.overdueNow > 0 ? (
    <span className="flex flex-col items-start gap-1">
      <StatusChip
        icon={Clock}
        label={t("oversight.safeguarding.row.overdue", { count: n(r.overdueNow) })}
        tone="danger"
      />
      {r.overdue ? (
        <span className="text-xs text-muted">
          {t("oversight.safeguarding.row.overdueDetail", {
            due: time(r.overdue.dueAt),
            hours: r.overdue.hoursOver,
          })}
        </span>
      ) : null}
    </span>
  ) : (
    n(0)
  );
}
const academyOverdueOf = (r: SafeguardingAcademyRow) => <AcademyOverdue row={r} />;

function AcademyLead({ row: r }: { row: SafeguardingAcademyRow }) {
  const { t } = useI18n();
  return (
    <StatusChip
      icon={LEAD[r.lead].icon}
      label={t(`oversight.safeguarding.lead.${r.lead}`)}
      tone={LEAD[r.lead].tone}
    />
  );
}
const academyLeadOf = (r: SafeguardingAcademyRow) => <AcademyLead row={r} />;

function AcademyTraining({ row: r }: { row: SafeguardingAcademyRow }) {
  const { t } = useI18n();
  const { pct } = useFmt();
  return r.trainingPct === null ? (
    <span className="text-muted">{t("oversight.safeguarding.noStaff")}</span>
  ) : (
    pct(r.trainingPct)
  );
}
const academyTrainingOf = (r: SafeguardingAcademyRow) => <AcademyTraining row={r} />;

function ByAcademyTable({
  scope,
  shared,
}: {
  scope: string | undefined;
  /** Triage times are part of the authority's links. */
  shared: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const sorts = shared ? SORTS : SORTS.filter((s) => s !== "overdue");
  const [chosen, setSort] = useState<Sort | null>(null);
  // Without triage times the server's order is "most concerns first".
  const sort = chosen && sorts.includes(chosen) ? chosen : shared ? "overdue" : "concerns";
  // The server orders and pages the academies; a changed order or office starts at the first page.
  const { state, paging } = useCursorList(
    "safeguarding",
    "listSafeguardingAcademies",
    { ...(scope ? { scope } : {}), sort },
    { tableId: "safeguarding-academies", getId: (r) => r.academy.id },
  );
  const every: (SummaryColumn<SafeguardingAcademyRow> & { triage?: boolean })[] = [
    {
      id: "academy",
      header: t("oversight.safeguarding.col.academy"),
      cell: academyOf,
    },
    {
      id: "concerns",
      header: t("oversight.safeguarding.col.concerns"),
      align: "end",
      cell: (r) => n(r.concerns30Days),
    },
    {
      id: "triage",
      triage: true,
      header: t("oversight.safeguarding.col.triage"),
      align: "end",
      cell: academyTriageOf,
    },
    {
      id: "overdue",
      triage: true,
      header: t("oversight.safeguarding.col.overdue"),
      cell: academyOverdueOf,
    },
    {
      id: "referrals",
      header: t("oversight.safeguarding.col.referrals"),
      align: "end",
      cell: (r) => n(r.referrals30Days),
    },
    {
      id: "lead",
      header: t("oversight.safeguarding.col.lead"),
      cell: academyLeadOf,
    },
    {
      id: "training",
      header: t("oversight.safeguarding.col.training"),
      align: "end",
      cell: academyTrainingOf,
    },
  ];
  const columns: SummaryColumn<SafeguardingAcademyRow>[] = every.filter((c) => shared || !c.triage);
  return (
    <div className="space-y-3">
      <Picker
        className="w-56"
        label={t("oversight.safeguarding.sort.label")}
        options={sorts.map((s) => ({ id: s, label: t(`oversight.safeguarding.sort.${s}`) }))}
        value={sort}
        onChange={(id) => setSort(sorts.find((s) => s === id) ?? null)}
      />
      <QueryState query={state} rows={5}>
        {(rows) => (
          <SummaryTable
            caption={t("oversight.safeguarding.byAcademy")}
            columns={columns}
            getRowId={(r) => r.academy.id}
            minWidth={shared ? 920 : 720}
            paging={paging}
            rows={rows}
          />
        )}
      </QueryState>
      <p className="text-xs text-muted">
        {t("oversight.safeguarding.byAcademyFoot", {
          shown: n(paging.loaded),
          total: n(paging.total ?? paging.loaded),
        })}
      </p>
    </div>
  );
}

function WithoutLead({ view }: { view: SafeguardingView }) {
  const { t, text, band, inSentence } = useI18n();
  const { n, date, day } = useFmt();
  const ask = useRequestSafeguardingLead();
  // One intent while the list is open (a success renews it): a retry after a lost answer replays
  // the first ask instead of asking the academy twice.
  const intent = useIntentKey();
  const [asking, setAsking] = useState<string | null>(null);
  const w = view.withoutLead;

  const send = (row: AcademyWithoutLead) => {
    setAsking(row.academy.id);
    ask.mutate(
      { academyId: row.academy.id },
      {
        intentKey: intent,
        onSuccess: () =>
          notify.success(t("oversight.safeguarding.ask.done", { academy: text(row.academy.name) })),
        onError: (error) => {
          const reason = isApiError(error, "failed_precondition")
            ? error.reason
            : isApiError(error, "permission_denied")
              ? "permission_denied"
              : undefined;
          notify.error(
            reason === "already_asked" ||
              reason === "lead_already_named" ||
              reason === "permission_denied"
              ? t(`oversight.safeguarding.ask.error.${reason}`)
              : t("oversight.safeguarding.ask.error.generic"),
          );
        },
        onSettled: () => setAsking(null),
      },
    );
  };

  return (
    <Panel
      aside={<span className="text-sm font-semibold">{n(w.total)}</span>}
      title={t("oversight.safeguarding.withoutLead.title")}
    >
      {w.total === 0 ? (
        <p className="text-sm text-muted">{t("oversight.safeguarding.withoutLead.none")}</p>
      ) : (
        <div className="space-y-3">
          <ul className="divide-y divide-separator">
            {w.items.map((row) => (
              <li
                key={row.academy.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0"
              >
                <div className="min-w-0 space-y-1">
                  <EntityLink
                    className="font-semibold"
                    entity={{ kind: "academy", id: row.academy.id }}
                  >
                    {text(row.academy.name)}
                  </EntityLink>
                  <Place areaId={row.areaId} officeId={row.officeId}>
                    {row.athletes ? (
                      <>
                        {" · "}
                        <CountValue value={row.athletes} /> {t("oversight.map.athletes")}
                      </>
                    ) : null}
                    {row.appliedOn
                      ? ` · ${t("oversight.safeguarding.withoutLead.applied", { date: day(row.appliedOn) })}`
                      : null}
                  </Place>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <LicenceChip status={row.licenceStatus} />
                    {row.band !== "none" ? <BandChip band={row.band} /> : null}
                  </div>
                </div>
                {row.asked ? (
                  <div className="flex flex-col items-end gap-1 text-end">
                    <StatusChip
                      icon={Check}
                      label={t("oversight.safeguarding.withoutLead.asked")}
                      tone="success"
                    />
                    <span className="text-xs text-muted">
                      {t("oversight.safeguarding.withoutLead.askedLine", {
                        on: date(row.asked.on),
                        name: text(row.asked.by.name),
                        due: date(row.asked.dueOn),
                      })}
                    </span>
                  </div>
                ) : row.canAsk ? (
                  <Button
                    aria-label={t("oversight.safeguarding.withoutLead.askLabel", {
                      academy: text(row.academy.name),
                    })}
                    isPending={asking === row.academy.id}
                    size="sm"
                    variant="secondary"
                    onPress={() => send(row)}
                  >
                    {t("oversight.safeguarding.withoutLead.ask")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          {w.more.total > 0 ? (
            <p className="text-sm">
              <span className="font-semibold">
                {t("oversight.safeguarding.withoutLead.more", { count: n(w.more.total) })}
              </span>
              {w.more.applicants !== undefined && w.more.provisional !== undefined ? (
                <span className="text-muted">
                  {" · "}
                  {t("oversight.safeguarding.withoutLead.moreSplit", {
                    applicants: n(w.more.applicants),
                    provisional: n(w.more.provisional),
                    band: inSentence(band("provisional")),
                  })}
                </span>
              ) : null}
            </p>
          ) : null}
          {view.can.askForLead ? (
            <p className="text-xs text-muted">
              {t("oversight.safeguarding.withoutLead.foot", { days: w.dueInDays })}
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

/**
 * Where triage times are not part of the authority's links (board CcSafeguardingModes): the
 * page says so in the place the times would be, and shows no empty figure for them.
 */
function TriageNotShared({ authority }: { authority: string }) {
  const { t } = useI18n();
  return (
    <Panel
      aside={
        <StatusChip
          icon={Lock}
          label={t("oversight.safeguarding.triageTimes.notShared", { authority })}
          tone="default"
        />
      }
      title={t("oversight.safeguarding.triageTimes.title")}
    >
      <p className="max-w-prose text-sm text-muted">
        {t("oversight.safeguarding.triageTimes.body")}
      </p>
    </Panel>
  );
}

function BySeverity({ view }: { view: SafeguardingView }) {
  const { t } = useI18n();
  const target = useTarget();
  const safety = useSafetyText();
  if (!view.bySeverity.length) return null;
  return (
    <Panel
      aside={
        <span className="text-xs text-muted">{t("oversight.safeguarding.bySeverityAside")}</span>
      }
      title={t("oversight.safeguarding.bySeverity")}
    >
      <ul className="divide-y divide-separator text-sm">
        {view.bySeverity.map((row) => (
          <li
            key={row.severity}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0"
          >
            <span>
              {t("oversight.safeguarding.bySeverityRow", {
                severity: t(`oversight.safeguarding.severity.${row.severity}`),
                target: target(row.targetHours),
              })}
            </span>
            <span className="whitespace-nowrap">
              <b className="font-semibold">
                <RateValue value={row.rate} />
              </b>{" "}
              <span className="text-xs text-muted">
                {t("oversight.safeguarding.ofBase", { of: safety(row.of) })}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">{t("oversight.safeguarding.bySeverityFoot")}</p>
    </Panel>
  );
}

export function SafeguardingScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, pct, date, time } = useFmt();
  const names = useNames();
  const safety = useSafetyText();
  const privacyWords = usePrivacyText();
  const [params, setParams] = useSearchParams();
  const scope = params.get("scope") ?? undefined;
  const view = useSafeguarding(scope);
  const officeTable = useRef<HTMLDivElement>(null);
  // "See the figures by office" lands on a table that is usually already on screen: the table
  // takes focus and its frame shows it for a moment, so the press visibly did something.
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    if (!landed) return;
    const id = setTimeout(() => setLanded(false), 1800);
    return () => clearTimeout(id);
  }, [landed]);
  // Counts and times only, as the table by office prints them: no academy, no person, no case.
  const exportSafeguarding = view.data
    ? () => {
        const d = view.data!;
        const shared = d.triageTimes === "shared";
        const line = (label: string, r: SafeguardingFigures & { academies: number }) => [
          label,
          n(r.academies),
          safety(r.concernsRaised30Days),
          ...(shared
            ? [
                r.triage ? privacyWords.rate(r.triage.rate) : "",
                r.triage ? safety(r.triage.of) : "",
                r.triageOverdueNow ? safety(r.triageOverdueNow) : "",
              ]
            : []),
          safety(r.referrals30Days),
          `${n(r.namedLead.withLead)} / ${n(r.namedLead.of)}`,
          pct(r.training.pct),
          `${date(d.asOf.at)} ${time(d.asOf.at)}`,
        ];
        return {
          head: [
            t("oversight.safeguarding.col.office"),
            t("oversight.export.col.academies"),
            t("oversight.safeguarding.col.concerns"),
            ...(shared
              ? [
                  t("oversight.safeguarding.col.triage"),
                  t("oversight.export.col.triageBase"),
                  t("oversight.safeguarding.col.overdue"),
                ]
              : []),
            t("oversight.safeguarding.col.referrals"),
            t("oversight.safeguarding.col.lead"),
            t("oversight.safeguarding.col.training"),
            t("oversight.export.col.asOf"),
          ],
          rows: [
            ...d.byOffice.map((r) => line(names.office(r.officeId), r)),
            ...(d.byOffice.length > 1
              ? [
                  line(t("oversight.safeguarding.allOffices"), {
                    ...d.kpis,
                    academies: d.kpis.namedLead.of,
                  }),
                ]
              : []),
          ],
        };
      }
    : null;

  const setScope = (next: string) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        if (next === ALL) out.delete("scope");
        else out.set("scope", next);
        return out;
      },
      { replace: true },
    );

  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <ActionLink href="/safeguarding/referral">
              {t("oversight.referral.link", { authority: session.authority.shortName })}
            </ActionLink>
            <ScopePicker session={session} value={scope ?? ALL} onChange={setScope} />
            <ExportMenu
              build={exportSafeguarding}
              filters={scope ? { scope } : undefined}
              session={session}
              surface="safeguarding"
            />
          </div>
        }
        description={
          <>
            {/* The privacy line is part of the page head: the one notice below is the alert. */}
            <p>
              {t("oversight.safeguarding.noticeTitle")}{" "}
              {t("oversight.safeguarding.noticeBody", { authority: session.authority.shortName })}
            </p>
            {view.data ? (
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                <span>
                  {t("oversight.safeguarding.subtitle", {
                    authority: text(session.authority.name),
                    scope: view.data.scope
                      ? names.scope(view.data.scope)
                      : t("oversight.scope.all"),
                    from: date(view.data.period.from),
                    to: date(view.data.period.to),
                  })}
                </span>
                <AsOfLine at={view.data.asOf.at} />
              </p>
            ) : null}
          </>
        }
        title={t("oversight.nav.safeguarding")}
      />

      <QueryState query={view} rows={8}>
        {(d) => (
          <>
            {d.overdue.map((item) => (
              <Overdue key={item.id} item={item} restrictedTo={d.restrictedTo} />
            ))}
            <Figures k={d.kpis} overdue={d.overdue} />
            <div
              ref={officeTable}
              className={`scroll-mt-24 rounded-surface outline-none transition-shadow ${landed ? "ring-2 ring-focus ring-offset-2 ring-offset-background" : ""}`}
              tabIndex={-1}
            >
              <ByOffice view={d} />
            </div>
            <Panel
              aside={
                <StatusChip
                  icon={Lock}
                  label={t("oversight.safeguarding.roleOnly")}
                  tone="default"
                />
              }
              title={t("oversight.safeguarding.byAcademy")}
            >
              {d.byAcademy ? (
                <ByAcademyTable scope={scope} shared={d.triageTimes === "shared"} />
              ) : (
                <EmptyState
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => {
                        officeTable.current?.scrollIntoView({ block: "start" });
                        officeTable.current?.focus({ preventScroll: true });
                        setLanded(true);
                      }}
                    >
                      {t("oversight.safeguarding.noAccess.action")}
                    </Button>
                  }
                  icon={<Lock aria-hidden className="size-5" />}
                  title={t("oversight.safeguarding.noAccess.title")}
                  why={
                    <>
                      {d.restrictedTo
                        ? t("oversight.safeguarding.noAccess.body", {
                            name: text(d.restrictedTo.name),
                          })
                        : t("oversight.safeguarding.noAccess.bodyNoName")}{" "}
                      {t("oversight.safeguarding.noAccess.note")}
                    </>
                  }
                />
              )}
            </Panel>
            <div className="grid gap-5 lg:grid-cols-2">
              <WithoutLead view={d} />
              {d.triageTimes === "shared" ? (
                <BySeverity view={d} />
              ) : (
                <TriageNotShared authority={session.authority.shortName} />
              )}
            </div>
          </>
        )}
      </QueryState>
    </PageShell>
  );
}
