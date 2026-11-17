import type { ConsentReportRow } from "@academorix/api";
import { useConsentReport, useSetConsent } from "@academorix/api/react";
import { CONSENT_CENTER_KINDS, type ConsentCenterKind } from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { useMemo, useState } from "react";

import { useActionRunner, useDeclareActions, type ActionDef } from "@/components/platform/actions";
import { notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/lib/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { EnumCombobox } from "../pickers";
import { ReasonDialog } from "../reason-dialog";
import { useSafetyLabels } from "./kit";
import { CONSENT_WITHDRAW_COST, consentWord, withdrawableKinds } from "./safeguarding-model";
import { useAllOfLevel } from "@academorix/tenancy";

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useSafetyLabels>;

/*
 * Consent report (/health/consents): every active athlete × the five consent-center
 * purposes. Consent is opt-in — no decision means not granted. Guardians give consents in the
 * family app; staff can withdraw one here, through the action system, with a reason.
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
  ...CONSENT_CENTER_KINDS.map((k): ResourceColumn<ConsentReportRow> => ({
    id: k,
    header: labels.consentKind(k),
    sortable: true,
    card: "field",
    value: (r) =>
      r.current[k].granted
        ? t("console.care.safety.consentReport.granted")
        : t("console.care.safety.consentReport.notGranted"),
    cell: (r) => <ConsentMark kind={k} row={r} when={when} />,
  })),
];

export function ConsentReportView() {
  const tr = useT();
  const allOf = useAllOfLevel();
  const labels = useSafetyLabels();
  const { format } = useI18n();
  const cols = useMemo(
    () => columns(tr, labels, (iso) => format.date(iso, "long")),
    [tr, labels, format],
  );
  // Withdrawing a consent goes through the action system (R1-11): it reaches the coaches and the
  // media team at once, so its dialog says so and asks why. The server decides who may do it.
  const setConsent = useSetConsent();
  const runner = useActionRunner();
  const [withdrawing, setWithdrawing] = useState<ConsentReportRow | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const withdrawable = withdrawing
    ? withdrawableKinds(withdrawing.current, CONSENT_CENTER_KINDS)
    : [];
  const actionDefs: ActionDef<ConsentReportRow>[] = [
    {
      id: "withdraw-consent",
      label: tr("console.care.safety.consentReport.withdraw"),
      description: tr("console.care.safety.consentReport.withdrawWhy"),
      needs: "one",
      cost: CONSENT_WITHDRAW_COST,
      spots: ["row"],
      collects: true,
      tone: "danger",
      appliesTo: (r) => withdrawableKinds(r.current, CONSENT_CENTER_KINDS).length > 0,
      run: ([r]) => {
        setKind(null);
        setWithdrawing(r ?? null);
      },
    },
  ];
  useDeclareActions(tr("console.care.safety.consentReport.byAthlete"), actionDefs, runner);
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
      <ReasonDialog
        body={tr("console.care.safety.consentReport.withdrawBody", {
          name: withdrawing?.athleteName ?? "",
        })}
        confirmLabel={tr("console.care.safety.consentReport.withdraw")}
        extra={
          <EnumCombobox
            label={tr("console.care.safety.consentReport.withdrawKind")}
            options={withdrawable.map((k) => ({ id: k, label: labels.consentKind(k) }))}
            value={kind}
            onChange={setKind}
          />
        }
        isOpen={withdrawing !== null}
        reasonLabel={tr("console.care.safety.consentReport.withdrawReason")}
        title={tr("console.care.safety.consentReport.withdrawTitle", {
          name: withdrawing?.athleteName ?? "",
        })}
        onConfirm={async (note) => {
          if (!withdrawing) return;
          if (!kind) throw new Error(tr("console.care.safety.consentReport.withdrawPick"));
          await setConsent.mutateAsync({
            athleteId: withdrawing.athleteId,
            kind: kind as ConsentCenterKind,
            granted: false,
            note,
          });
          notify.success(
            tr("console.care.safety.consentReport.withdrawnToast", {
              kind: labels.consentKind(kind as ConsentCenterKind),
              name: withdrawing.athleteName,
            }),
          );
        }}
        onOpenChange={(o) => !o && setWithdrawing(null)}
      />
      <ResourceTable
        ariaLabel={tr("console.care.safety.consentReport.byAthlete")}
        actions={{ defs: actionDefs, runner }}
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
      {runner.host}
    </div>
  );
}
