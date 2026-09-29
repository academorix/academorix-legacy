import type { ConsentReportRow } from "@academorix/api";
import { useConsentReport } from "@academorix/api/react";
import {
  CONSENT_CENTER_KINDS,
  CONSENT_CENTER_LABELS,
  type ConsentCenterKind,
} from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { useMemo } from "react";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatWhen } from "./kit";

/*
 * Consent report (/health/consents): every active athlete × the five consent-center
 * purposes. Consent is opt-in — no decision means not granted. Guardians change consents
 * in the family app; the console only reports.
 */

function ConsentMark({ row, kind }: { row: ConsentReportRow; kind: ConsentCenterKind }) {
  const s = row.current[kind];
  const label = CONSENT_CENTER_LABELS[kind].label;
  return s.granted ? (
    <span
      className="inline-flex items-center gap-1 text-sm text-success"
      title={s.at ? `Granted by ${s.byName ?? "a guardian"} · ${formatWhen(s.at)}` : undefined}
    >
      <CircleCheck aria-hidden className="size-3.5" />
      <span>Granted</span>
      <span className="sr-only"> — {label}</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-sm text-muted">
      <CircleXmark aria-hidden className="size-3.5" />
      <span>{s.at ? "Withdrawn" : "Not given"}</span>
      <span className="sr-only"> — {label}</span>
    </span>
  );
}

const COLUMNS: readonly ResourceColumn<ConsentReportRow>[] = [
  {
    id: "athlete",
    header: "Athlete",
    isPrimary: true,
    sortable: true,
    minWidth: 180,
    value: (r) => r.athleteName,
    cell: (r) => <span className="font-semibold">{r.athleteName}</span>,
  },
  {
    id: "team",
    header: "Team",
    sortable: true,
    card: "subtitle",
    value: (r) => r.teamName ?? "",
    cell: (r) => r.teamName ?? <span className="text-muted">No team</span>,
  },
  ...CONSENT_CENTER_KINDS.map((k): ResourceColumn<ConsentReportRow> => ({
    id: k,
    header: CONSENT_CENTER_LABELS[k].label,
    sortable: true,
    card: "field",
    value: (r) => (r.current[k].granted ? "Granted" : "Not granted"),
    cell: (r) => <ConsentMark kind={k} row={r} />,
  })),
];

export function ConsentReportView() {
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
        description="What guardians have agreed to, per athlete. Consent is opt-in: no decision means not granted. Guardians change these in the family app; every change is recorded."
        module="M2"
        status="live"
        title="Consents"
      />
      <KpiStrip label="Consent totals">
        {CONSENT_CENTER_KINDS.map((k) => {
          const t = list.data?.totals[k];
          if (!t)
            return (
              <MetricKpi
                key={k}
                label={CONSENT_CENTER_LABELS[k].label}
                // Loading → skeleton; loaded without a total for this purpose → "—".
                value={list.data || list.isError ? null : undefined}
              />
            );
          const missing = t.total - t.granted;
          return (
            <MetricKpi
              key={k}
              detail={missing ? `${missing} not given` : "Everyone"}
              display={
                <>
                  {t.granted}
                  <span className="text-base text-muted"> / {t.total}</span>
                </>
              }
              label={CONSENT_CENTER_LABELS[k].label}
              value={t.granted}
            />
          );
        })}
      </KpiStrip>
      <p className="type-small text-muted">
        Media without photo or video consent is blurred automatically; marketing use also needs
        marketing consent.
      </p>
      <ResourceTable
        ariaLabel="Consents by athlete"
        columns={COLUMNS}
        csvFilename="consent-report"
        empty={{ title: "No active athletes" }}
        filters={[
          {
            id: "team",
            label: "Team",
            allLabel: "All teams",
            options: [
              ...teams.map((t) => ({ id: t, label: t })),
              { id: "__none", label: "No team" },
            ],
            match: (r, v) => (v === "__none" ? r.teamName === null : r.teamName === v),
          },
          {
            id: "missing",
            label: "Missing consent",
            allLabel: "Any",
            options: [
              { id: "__any", label: "Missing any consent" },
              ...CONSENT_CENTER_KINDS.map((k) => ({
                id: k,
                label: `Missing ${CONSENT_CENTER_LABELS[k].label.toLowerCase()}`,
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
        searchPlaceholder="Athlete or team"
      />
    </div>
  );
}
