import type { ConsentReportRow } from "@academorix/api";
import { useConsentReport } from "@academorix/api/react";
import type { ConsentCenterKind } from "@academorix/domain";
import { CircleCheck, CircleExclamation, CircleXmark } from "@gravity-ui/icons";
import { useMemo } from "react";

import { useI18n, useT } from "@/components/i18n/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { FamilyConsentReportSection } from "./family-consent-report";
import { useSafetyLabels } from "./kit";
import { consentInForce, consentWord } from "./safeguarding-model";
import { useAllOfLevel } from "@academorix/tenancy";

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useSafetyLabels>;

/*
 * Consent report (/health/consents): every active athlete × the consent-center purposes the
 * academy asks about (D3: the server's `visibleKinds`, only kinds whose feature is on; while it
 * loads or fails, none). Consent is opt-in — no decision means not granted. Guardians give
 * consents in the family app, and only a guardian (or the adult athlete) can change one: staff
 * read the report here and have no withdraw action (lead verdict Y4, the server refuses staff
 * changes). A yes given to an older wording reads "Ask again" (ACA-2158): it is not in force until
 * the person answers again, so it never counts as granted here, in the totals or in the
 * missing-consent filter.
 */

function ConsentMark({
  row,
  kind,
  when,
}: {
  row: ConsentReportRow;
  kind: ConsentCenterKind;
  /** A date in words: "12 September 2026". */
  when: (iso: string) => string;
}) {
  const t = useT();
  const labels = useSafetyLabels();
  const s = row.current[kind];
  const word = consentWord(s);
  const label = labels.consentKind(kind);
  const who = s.byName ?? t("console.care.safety.consentReport.aGuardian");
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      {word === "granted" ? (
        <span className="inline-flex items-center gap-1 type-small text-success">
          <CircleCheck aria-hidden className="size-3.5" />
          {t("console.care.safety.consentReport.granted")}
          <span className="sr-only"> — {label}</span>
        </span>
      ) : word === "askAgain" ? (
        <span className="inline-flex items-center gap-1 type-small text-warning">
          <CircleExclamation aria-hidden className="size-3.5" />
          {t("console.care.safety.consentReport.askAgain")}
          <span className="sr-only"> — {label}</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 type-small text-muted">
          <CircleXmark aria-hidden className="size-3.5" />
          {word === "withdrawn"
            ? t("console.care.safety.consentReport.withdrawn")
            : t("console.care.safety.consentReport.notGiven")}
          <span className="sr-only"> — {label}</span>
        </span>
      )}
      {s.at ? (
        <span className="type-small text-muted">
          {word === "granted"
            ? t("console.care.safety.consentReport.grantedOn", { name: who, date: when(s.at) })
            : word === "askAgain"
              ? t("console.care.safety.consentReport.askAgainOn", { name: who, date: when(s.at) })
              : t("console.care.safety.consentReport.withdrawnOn", { date: when(s.at) })}
        </span>
      ) : null}
    </span>
  );
}

const columns = (
  t: Translate,
  labels: Labels,
  when: (iso: string) => string,
  kinds: readonly ConsentCenterKind[],
): readonly ResourceColumn<ConsentReportRow>[] => [
  {
    id: "athlete",
    header: t("console.care.safety.consentReport.athlete"),
    isPrimary: true,
    sortable: true,
    minWidth: 180,
    value: (r) => r.athleteName,
    cell: (r) => <span className="font-semibold">{r.athleteName}</span>,
  },
  {
    id: "team",
    header: t("console.care.safety.consentReport.team"),
    sortable: true,
    card: "subtitle",
    value: (r) => r.teamName ?? "",
    cell: (r) =>
      r.teamName ?? (
        <span className="text-muted">{t("console.care.safety.consentReport.noTeam")}</span>
      ),
  },
  ...kinds.map((k): ResourceColumn<ConsentReportRow> => ({
    id: k,
    header: labels.consentKind(k),
    sortable: true,
    card: "field",
    value: (r) =>
      consentInForce(r.current[k])
        ? t("console.care.safety.consentReport.granted")
        : r.current[k].granted
          ? t("console.care.safety.consentReport.askAgain")
          : t("console.care.safety.consentReport.notGranted"),
    cell: (r) => <ConsentMark kind={k} row={r} when={when} />,
  })),
];

export function ConsentReportView() {
  const tr = useT();
  const allOf = useAllOfLevel();
  const labels = useSafetyLabels();
  const { format } = useI18n();
  const list = useConsentReport();
  const kinds = useMemo(() => list.data?.visibleKinds ?? [], [list.data]);
  const cols = useMemo(
    () => columns(tr, labels, (iso) => format.date(iso, "long"), kinds),
    [tr, labels, format, kinds],
  );
  const rowsQuery = useMemo(() => ({ ...list, data: list.data?.rows }), [list]);
  const report = useResource<ConsentReportRow>({
    noun: "athlete",
    plural: "athletes",
    module: "M2",
    list: rowsQuery,
  });
  const teams = useMemo(
    () =>
      [
        ...new Set((list.data?.rows ?? []).map((r) => r.teamName).filter((t): t is string => !!t)),
      ].sort(),
    [list.data],
  );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={list.data?.rows.length}
        description={tr("console.care.safety.consentReport.description")}
        module="M2"
        status="live"
        title={tr("console.care.safety.consentReport.title")}
      />
      <KpiStrip label={tr("console.care.safety.consentReport.totals")}>
        {kinds.map((k) => {
          const t = list.data?.totals[k];
          if (!t)
            return (
              <MetricKpi
                key={k}
                label={labels.consentKind(k)}
                // Loading → skeleton; loaded without a total for this purpose → "—".
                value={list.data || list.isError ? null : undefined}
              />
            );
          const missing = t.total - t.granted;
          return (
            <MetricKpi
              key={k}
              detail={
                missing
                  ? tr("console.care.safety.consentReport.notGivenCount", { count: missing })
                  : tr("console.care.safety.consentReport.everyone")
              }
              display={
                <>
                  {t.granted}
                  <span className="type-body text-muted"> / {t.total}</span>
                </>
              }
              label={labels.consentKind(k)}
              value={t.granted}
            />
          );
        })}
      </KpiStrip>
      <p className="type-small text-muted">{tr("console.care.safety.consentReport.mediaNote")}</p>
      <ResourceTable
        ariaLabel={tr("console.care.safety.consentReport.byAthlete")}
        columns={cols}
        csvFilename="consent-report"
        empty={{
          title: tr("console.care.safety.consentReport.empty"),
          description: tr("console.care.safety.consentReport.emptyWhy"),
        }}
        filters={[
          {
            id: "team",
            label: tr("console.care.safety.consentReport.team"),
            allLabel: allOf("team", tr("console.care.safety.consentReport.allTeams")),
            options: [
              ...teams.map((t) => ({ id: t, label: t })),
              { id: "__none", label: tr("console.care.safety.consentReport.noTeam") },
            ],
            match: (r, v) => (v === "__none" ? r.teamName === null : r.teamName === v),
          },
          {
            id: "missing",
            label: tr("console.care.safety.consentReport.missingConsent"),
            allLabel: tr("console.care.safety.consentReport.any"),
            options: [
              { id: "__any", label: tr("console.care.safety.consentReport.missingAny") },
              ...kinds.map((k) => ({
                id: k,
                label: tr("console.care.safety.consentReport.missingKind", {
                  kind: labels.consentKind(k).toLowerCase(),
                }),
              })),
            ],
            match: (r, v) =>
              v === "__any"
                ? kinds.some((k) => !consentInForce(r.current[k]))
                : !consentInForce(r.current[v as ConsentCenterKind]),
          },
        ]}
        getRowId={(r) => r.athleteId}
        initialSort={{ column: "athlete", direction: "ascending" }}
        resource={report}
        searchPlaceholder={tr("console.care.safety.consentReport.searchPlaceholder")}
      />
      {/* First-use family consent (owner decision 27 Nov 2026): per family, read-only. */}
      <FamilyConsentReportSection />
    </div>
  );
}
