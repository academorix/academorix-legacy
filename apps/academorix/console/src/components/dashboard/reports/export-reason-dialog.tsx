/**
 * @file export-reason-dialog.tsx
 * @description Purpose: the two pieces of board ReportView (canvas console-direction) that guard a
 * report export (ACA-3228): "Export 412 athlete rows?" with "Why do you need it?" before a file that
 * names people, and "This would be 18,400 rows" when a run is past the 10,000-row stop.
 * Boundary: presentation; the reports service checks the reason, asks for the passkey (the console's
 * "Confirm it's you" opens on `step_up_required` and sends the export again) and refuses past the stop.
 * Words: locale namespace `reports.export` (read under `console.reportsExport`).
 * Governing contract: Linear ACA-3228; ./export-reason-model.ts.
 */
import type { ExportReportInput } from "@academorix/api";
import {
  REPORT_EXPORT_NOTE_MAX,
  REPORT_EXPORT_REASONS,
  type ReportExportReasonKind,
  type ReportKey,
} from "@academorix/domain";
import { Funnel, Lock } from "@gravity-ui/icons";
import {
  Alert,
  Button,
  FieldError,
  Label,
  Radio,
  RadioGroup,
  TextArea,
  TextField,
} from "@heroui/react";
import { useId, useState } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { useI18n } from "@/components/i18n/i18n";

import { DecisionDialog } from "../crud";
import { namedPeople, reasonToSend, type NamedPeople } from "./export-reason-model";

const TITLE = {
  athlete: "console.reportsExport.dialog.title.athlete",
  coach: "console.reportsExport.dialog.title.coach",
  payer: "console.reportsExport.dialog.title.payer",
} as const satisfies Record<NamedPeople, string>;

const NAMES = {
  athlete: "console.reportsExport.dialog.names.athlete",
  coach: "console.reportsExport.dialog.names.coach",
  payer: "console.reportsExport.dialog.names.payer",
} as const satisfies Record<NamedPeople, string>;

const REASON = {
  family_letters: "console.reportsExport.reason.family_letters",
  coach_planning: "console.reportsExport.reason.coach_planning",
  guardian_request: "console.reportsExport.reason.guardian_request",
  other: "console.reportsExport.reason.other",
} as const satisfies Record<ReportExportReasonKind, string>;

export interface ExportReasonDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  reportKey: ReportKey;
  groupBy?: string | null;
  /** The rows the file will hold, when the page has the run. */
  rows?: number;
  /** The report's title and its filter line ("Attendance", "All branches · 1 Sep to 14 Nov"). */
  report: string;
  scope?: string;
  /** Sends the export with the reason; resolve to close, throw to keep it open with the error. */
  onExport: (reason: NonNullable<ExportReportInput["reason"]>) => Promise<unknown>;
}

/** "Export 412 athlete rows?": who the rows name, why the member needs it, then the passkey. */
export function ExportReasonDialog(props: ExportReasonDialogProps) {
  const { t } = useI18n();
  const id = useId();
  const [kind, setKind] = useState<ReportExportReasonKind | null>(null);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  // Each opening starts with nothing chosen (adjusted while rendering, not in an effect).
  const [wasOpen, setWasOpen] = useState(props.isOpen);
  if (wasOpen !== props.isOpen) {
    setWasOpen(props.isOpen);
    if (props.isOpen) {
      setKind(null);
      setNote("");
      setTried(false);
    }
  }
  const check = reasonToSend(kind, note);
  const people = namedPeople(props.reportKey, props.groupBy);
  const count = props.rows;
  const what = props.scope
    ? t("console.reportsExport.dialog.what", { report: props.report, scope: props.scope })
    : t("console.reportsExport.dialog.whatNoScope", { report: props.report });

  return (
    <DecisionDialog
      cancelLabel={t("console.reportsExport.dialog.cancel")}
      confirmLabel={
        count === undefined
          ? t("console.reportsExport.dialog.confirmNoCount")
          : t("console.reportsExport.dialog.confirm", { count })
      }
      extra={
        <div className="space-y-3">
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>{`${t(NAMES[people])} ${what}`}</Alert.Description>
            </Alert.Content>
          </Alert>
          <RadioGroup
            aria-labelledby={`${id}-why`}
            value={kind ?? ""}
            onChange={(v) => setKind(REPORT_EXPORT_REASONS.find((r) => r.id === v)?.id ?? null)}
          >
            <Label id={`${id}-why`}>{t("console.reportsExport.dialog.why")}</Label>
            {REPORT_EXPORT_REASONS.map((r) => (
              <Radio key={r.id} value={r.id}>
                <Radio.Content className="min-h-11 sm:min-h-8">
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label>{t(REASON[r.id])}</Label>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
          {kind === "other" ? (
            <TextField
              className="w-full"
              isInvalid={tried && !check.ok}
              isRequired
              name="export-reason"
              value={note}
              onChange={setNote}
            >
              <Label>{t("console.reportsExport.dialog.noteLabel")}</Label>
              <TextArea className="w-full" maxLength={REPORT_EXPORT_NOTE_MAX} rows={3} />
              <FieldError>{t("console.reportsExport.dialog.noteRequired")}</FieldError>
            </TextField>
          ) : null}
          <p className="type-small m-0 text-muted">{t("console.reportsExport.dialog.kept")}</p>
          <p className="type-small m-0 flex items-start gap-2 text-muted">
            <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
            {t("console.reportsExport.dialog.passkey")}
          </p>
        </div>
      }
      isOpen={props.isOpen}
      neutralVariant="primary"
      tall
      title={
        count === undefined
          ? t("console.reportsExport.dialog.titleNoCount")
          : t(TITLE[people], { count })
      }
      tone="default"
      width={460}
      onConfirm={async () => {
        setTried(true);
        if (!check.ok)
          throw new Error(
            check.problem === "choose"
              ? t("console.reportsExport.dialog.chooseReason")
              : check.problem === "too_long"
                ? t("console.reportsExport.dialog.noteTooLong", { max: REPORT_EXPORT_NOTE_MAX })
                : t("console.reportsExport.dialog.noteRequired"),
          );
        return props.onExport(check.reason);
      }}
      onOpenChange={props.onOpenChange}
    />
  );
}

/**
 * "This would be 18,400 rows": a run past the stop, in place of the chart and the table. `onGroupByTeam`
 * is offered when the rows are people and a coarser breakdown is one press away.
 */
export function ReportTooMuchData({
  rows,
  limit,
  onGroupByTeam,
}: {
  rows: number | null;
  limit: number;
  onGroupByTeam?: () => void;
}) {
  const { t, format } = useI18n();
  return (
    <EmptyState
      action={
        onGroupByTeam ? (
          <Button size="sm" variant="secondary" onPress={onGroupByTeam}>
            {t("console.reportsExport.tooMuch.groupByTeam")}
          </Button>
        ) : undefined
      }
      icon={<Funnel aria-hidden className="size-6 text-warning" />}
      title={
        rows === null
          ? t("console.reportsExport.tooMuch.titleNoCount")
          : t("console.reportsExport.tooMuch.title", { rows: format.number(rows) })
      }
      why={t("console.reportsExport.tooMuch.why", { limit: format.number(limit) })}
    />
  );
}
