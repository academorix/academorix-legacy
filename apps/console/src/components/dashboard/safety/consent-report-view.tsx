import type { ConsentReportRow } from "@academorix/api";
import { useConsentReport } from "@academorix/api/react";
import { CONSENT_CENTER_KINDS, type ConsentCenterKind } from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { useMemo } from "react";

import { useT } from "@/lib/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatWhen, useSafetyLabels } from "./kit";
import { useAllOfLevel } from "@academorix/tenancy";

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useSafetyLabels>;

/*
 * Consent report (/health/consents): every active athlete × the five consent-center
 * purposes. Consent is opt-in — no decision means not granted. Guardians change consents
 * in the family app; the console only reports.
 */

function ConsentMark({ row, kind }: { row: ConsentReportRow; kind: ConsentCenterKind }) {
  const t = useT();
  const labels = useSafetyLabels();
  const s = row.current[kind];
  const label = labels.consentKind(kind);
  return s.granted ? (
    <span
      className="inline-flex items-center gap-1 type-small text-success"
      title={
        s.at
          ? `${t("console.care.safety.consentReport.grantedBy", {
              name: s.byName ?? t("console.care.safety.consentReport.aGuardian"),
            })} · ${formatWhen(s.at)}`
          : undefined
      }
    >
      <CircleCheck aria-hidden className="size-3.5" />
      <span>{t("console.care.safety.consentReport.granted")}</span>
      <span className="sr-only"> — {label}</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 type-small text-muted">
      <CircleXmark aria-hidden className="size-3.5" />
      <span>
        {s.at
          ? t("console.care.safety.consentReport.withdrawn")
          : t("console.care.safety.consentReport.notGiven")}
      </span>
      <span className="sr-only"> — {label}</span>
    </span>
  );
}

const columns = (t: Translate, labels: Labels): readonly ResourceColumn<ConsentReportRow>[] => [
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
  ...CONSENT_CENTER_KINDS.map((k): ResourceColumn<ConsentReportRow> => ({
    id: k,
    header: labels.consentKind(k),
    sortable: true,
    card: "field",
    value: (r) =>
      r.current[k].granted
        ? t("console.care.safety.consentReport.granted")
        : t("console.care.safety.consentReport.notGranted"),
    cell: (r) => <ConsentMark kind={k} row={r} />,
  })),
];

export function ConsentReportView() {
  const tr = useT();
  const allOf = useAllOfLevel();
  const labels = useSafetyLabels();
  const cols = useMemo(() => columns(tr, labels), [tr, labels]);
  const list = useConsentReport();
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
        {CONSENT_CENTER_KINDS.map((k) => {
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
              ...CONSENT_CENTER_KINDS.map((k) => ({
                id: k,
                label: tr("console.care.safety.consentReport.missingKind", {
                  kind: labels.consentKind(k).toLowerCase(),
                }),
              })),
            ],
            match: (r, v) =>
              v === "__any"
                ? CONSENT_CENTER_KINDS.some((k) => !r.current[k].granted)
                : !r.current[v as ConsentCenterKind].granted,
          },
        ]}
        getRowId={(r) => r.athleteId}
        initialSort={{ column: "athlete", direction: "ascending" }}
        resource={report}
        searchPlaceholder={tr("console.care.safety.consentReport.searchPlaceholder")}
      />
    </div>
  );
}
