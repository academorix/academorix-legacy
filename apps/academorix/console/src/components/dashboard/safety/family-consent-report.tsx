import type { FamilyConsentReportRow } from "@academorix/api";
import { useFamilyConsentReport } from "@academorix/api/react";
import { useMarkFallback } from "@academorix/i18n/react";
import { CircleCheck, CircleExclamation, CircleXmark, Lock, LockOpen } from "@gravity-ui/icons";
import { useMemo } from "react";

import { useI18n, useT } from "@/components/i18n/i18n";
import {
  FAMILY_CONSENT_STATE_ORDER,
  familyConsentOutstanding,
  familyConsentReportWord,
  familyConsentRowSearch,
} from "@/components/family-consent/family-consent-model";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";

type Translate = ReturnType<typeof useT>;
type Row = FamilyConsentReportRow;

/*
 * First-use family consent, per family (owner decision of 27 Nov 2026), on the consent report
 * page (/health/consents) for the roles that already read consents (the server's consent report
 * permission; no new one). Read-only: families answer in the app or the console, and staff have
 * no action here. One row per guardian: their state (given · ask again · not given), when and
 * where they answered, and per child whether video analysis, Academorix AI and wearables are on.
 * The state words come from the server (`state`, `unlocked`), never recomputed.
 */

function StateMark({ row, when }: { row: Row; when: (iso: string) => string }) {
  const t = useT();
  const mark = useMarkFallback();
  const { word, tone } = familyConsentReportWord(row.state);
  const Icon =
    tone === "success" ? CircleCheck : tone === "warning" ? CircleExclamation : CircleXmark;
  const color =
    tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-muted";
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <span className={`inline-flex items-center gap-1 type-small ${color}`}>
        <Icon aria-hidden className="size-3.5" />
        {t(`console.familyConsent.${word}`)}
      </span>
      {row.given ? (
        <span className="type-small text-muted">
          {t("console.familyConsent.givenOn", {
            date: when(row.given.at),
            version: row.given.version,
          })}
          {row.given.channel ? (
            <>
              {" · "}
              {mark(
                `familyConsent.given.channel.${row.given.channel}`,
                t(`familyConsent.given.channel.${row.given.channel}`),
              )}
            </>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

function ChildrenMarks({ row }: { row: Row }) {
  const t = useT();
  return (
    <ul className="space-y-0.5">
      {row.children.map((c) => (
        <li
          key={c.athleteId}
          className={`inline-flex items-center gap-1 type-small ${c.unlocked ? "" : "text-muted"}`}
        >
          {c.unlocked ? (
            <LockOpen aria-hidden className="size-3.5" />
          ) : (
            <Lock aria-hidden className="size-3.5" />
          )}
          {c.unlocked
            ? t("console.familyConsent.childOn", { name: c.athleteName })
            : t("console.familyConsent.childOff", { name: c.athleteName })}
        </li>
      ))}
    </ul>
  );
}

const columns = (t: Translate, when: (iso: string) => string): readonly ResourceColumn<Row>[] => [
  {
    id: "guardian",
    header: t("console.familyConsent.guardian"),
    isPrimary: true,
    sortable: true,
    minWidth: 180,
    value: (r) => r.guardianName,
    cell: (r) => <span className="font-semibold">{r.guardianName}</span>,
  },
  {
    id: "state",
    header: t("console.familyConsent.status"),
    sortable: true,
    card: "field",
    value: (r) => FAMILY_CONSENT_STATE_ORDER[r.state],
    cell: (r) => <StateMark row={r} when={when} />,
  },
  {
    id: "children",
    header: t("console.familyConsent.children"),
    card: "field",
    value: (r) => r.children.map((c) => c.athleteName).join(", "),
    cell: (r) => <ChildrenMarks row={r} />,
  },
];

export function FamilyConsentReportSection() {
  const t = useT();
  const { format } = useI18n();
  const cols = useMemo(() => columns(t, (iso) => format.date(iso, "long")), [t, format]);
  const report = useFamilyConsentReport();
  const rowsQuery = useMemo(() => ({ ...report, data: report.data?.rows }), [report]);
  const resource = useResource<Row>({ noun: "family", plural: "families", list: rowsQuery });
  const totals = report.data?.totals;
  const outstanding = totals ? familyConsentOutstanding(totals) : 0;

  return (
    <section
      aria-labelledby="family-consent-report-title"
      className="space-y-4"
      data-testid="family-consent-report"
    >
      <header className="space-y-1">
        <h2 className="type-h3" id="family-consent-report-title">
          {t("console.familyConsent.title")}
        </h2>
        <p className="type-small text-muted">{t("console.familyConsent.description")}</p>
        {report.data ? (
          <p className="type-caption text-muted">
            {t("console.familyConsent.version", { version: report.data.version })}
          </p>
        ) : null}
      </header>
      <KpiStrip label={t("console.familyConsent.totals")}>
        <MetricKpi
          detail={
            totals
              ? outstanding
                ? t("console.familyConsent.notGivenCount", { count: outstanding })
                : t("console.familyConsent.everyone")
              : undefined
          }
          display={
            totals ? (
              <>
                {totals.given}
                <span className="type-body text-muted"> / {totals.total}</span>
              </>
            ) : undefined
          }
          label={t("console.familyConsent.given")}
          value={totals ? totals.given : report.isError ? null : undefined}
        />
        <MetricKpi
          label={t("console.familyConsent.askAgain")}
          value={totals ? totals.askAgain : report.isError ? null : undefined}
        />
        <MetricKpi
          label={t("console.familyConsent.required")}
          value={totals ? totals.required : report.isError ? null : undefined}
        />
      </KpiStrip>
      <ResourceTable
        ariaLabel={t("console.familyConsent.byFamily")}
        columns={cols}
        csvFilename="family-consent-report"
        empty={{
          title: t("console.familyConsent.empty"),
          description: t("console.familyConsent.emptyWhy"),
        }}
        filters={[
          {
            id: "state",
            label: t("console.familyConsent.status"),
            allLabel: t("console.familyConsent.allStatuses"),
            options: [
              { id: "required", label: t("console.familyConsent.required") },
              { id: "ask_again", label: t("console.familyConsent.askAgain") },
              { id: "given", label: t("console.familyConsent.given") },
            ],
            match: (r, v) => r.state === v,
          },
        ]}
        getRowId={(r) => r.guardianUserId}
        initialSort={{ column: "state", direction: "ascending" }}
        resource={resource}
        search={familyConsentRowSearch}
        searchPlaceholder={t("console.familyConsent.search")}
      />
    </section>
  );
}
