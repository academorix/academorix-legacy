import { ClockField, DayField, StepProgress, type StepProgressStep } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import type { FileRef } from "@academorix/api";
import { useAdminAthletes, useReportIncident } from "@academorix/api/react";
import { fullName } from "@academorix/domain";
import { CircleInfo } from "@gravity-ui/icons";
import { useMemo, useState } from "react";

import { useT } from "@/components/i18n/i18n";
import { useOfferedIncidentKinds } from "@/functions/use-offered-incident-kinds";

import { Bound } from "../commerce/kit";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EntityCombobox, EnumCombobox } from "../pickers";
import {
  REPORT_STEPS,
  emptyReport,
  firstBlockedStep,
  followUps,
  isDirty,
  stepErrors,
  toDraft,
  type ReportError,
  type ReportStep,
  type ReportValues,
} from "./incident-report-model";
import { useSafetyLabels } from "./kit";

/*
 * Report an incident (R1-58, IncidentReportP1/P2): three steps in a drawer that rises as a sheet
 * on a phone (reports are written pitch-side). Each step says what is missing before Continue
 * moves on; the last step says who is told, then sends. No motion beyond the sheet and the success
 * toast. There is no offline queue: with no connection the report is not sent and the words stay
 * on the screen until the connection returns (the page says so).
 */

export function IncidentReportDrawer({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.care.safety.incidentReport.title")}
      isOpen={isOpen}
      kind="incident-report"
      size="md"
      onOpenChange={onOpenChange}
    >
      <ReportSteps />
    </OverlaySheet>
  );
}

function ReportSteps() {
  const t = useT();
  const layer = useOverlayLayer();
  const labels = useSafetyLabels();
  const athletes = useAdminAthletes();
  const report = useReportIncident();
  // ACA-2708: the kinds the academy has not switched off (injury, illness, other always).
  const kinds = useOfferedIncidentKinds();
  // One key per report: a retry after a failure is the same report, never a second one.
  const [key] = useState(() => crypto.randomUUID());
  const [start] = useState(() => emptyReport(new Date()));
  // The clock the rules read: set when a step is submitted, never during render.
  const [now, setNow] = useState(() => new Date());
  const [v, setV] = useState<ReportValues>(start);
  const [files, setFiles] = useState<FileRef[]>([]);
  const [uploading, setUploading] = useState(false);
  const [step, setStep] = useState<ReportStep>("who");
  const [shown, setShown] = useState<ReadonlySet<ReportStep>>(new Set());
  const set = <K extends keyof ReportValues>(k: K, value: ReportValues[K]) =>
    setV((x) => ({ ...x, [k]: value }));

  const errors = shown.has(step) ? stepErrors(step, v, now) : {};
  const say = (e: ReportError | undefined) =>
    e ? t.dynamic(`console.care.safety.incidentReport.error.${e}`, e) : undefined;
  const index = REPORT_STEPS.indexOf(step);
  const last = index === REPORT_STEPS.length - 1;

  const steps: StepProgressStep[] = REPORT_STEPS.map((s, i) => ({
    id: s,
    label: t.dynamic(`console.care.safety.incidentReport.step.${s}`, s),
    status: i < index ? "done" : i === index ? "current" : "upcoming",
  }));

  const kindOptions = useMemo(
    () => kinds.map((id) => ({ id, label: labels.incidentKind(id) })),
    [kinds, labels],
  );

  const submit = async () => {
    const at = new Date();
    setNow(at);
    setShown((s) => new Set(s).add(step));
    if (Object.keys(stepErrors(step, v, at)).length > 0) return;
    if (!last) {
      setStep(REPORT_STEPS[index + 1]!);
      return;
    }
    const blocked = firstBlockedStep(v, at);
    if (blocked) {
      setShown((s) => new Set(s).add(blocked));
      setStep(blocked);
      return;
    }
    const draft = toDraft(v, at);
    if (!draft || uploading) return;
    try {
      const sent = await report.mutateAsync({
        idempotencyKey: key,
        ...draft,
        athleteId: draft.athleteId as never,
        ...(files.length ? { attachmentFileIds: files.map((f) => f.id) } : {}),
      });
      notify.success(t("console.care.safety.incidentReport.sent"), {
        description: t("console.care.safety.incidentReport.sentDescriptionIfGuardian", {
          name: sent.athleteName,
        }),
      });
      layer.forceClose();
    } catch (e) {
      notify.apiError(e);
    }
  };

  const id = "incident-report-form";
  return (
    <ResourceDrawer
      primary={{
        label: last
          ? t("console.care.safety.incidentReport.send")
          : t("console.care.safety.incidentReport.next"),
        form: id,
        isPending: report.isPending,
        isDisabled: last && uploading,
      }}
      secondary={
        index > 0
          ? [
              {
                label: t("console.care.safety.incidentReport.back"),
                variant: "ghost",
                onPress: () => setStep(REPORT_STEPS[index - 1]!),
              },
            ]
          : undefined
      }
      subtitle={t("console.care.safety.incidentReport.subtitle")}
      title={t("console.care.safety.incidentReport.title")}
      toolbar={
        <div className="px-4 py-2 sm:px-6">
          <StepProgress
            ariaLabel={t("console.care.safety.incidentReport.steps")}
            labels={{
              done: t("console.care.safety.incidentReport.stepDone"),
              toFinish: t("console.care.safety.incidentReport.stepToFinish"),
            }}
            steps={steps}
          />
        </div>
      }
    >
      <OverlayForm
        className="space-y-4"
        id={id}
        isDirty={isDirty(v, start) || files.length > 0}
        onSubmit={submit}
      >
        {step === "who" ? (
          <>
            <EntityCombobox
              isRequired
              errorMessage={
                say(errors.athleteId) ??
                (athletes.isError
                  ? t("console.care.safety.incidentReport.athletesFailed")
                  : undefined)
              }
              isLoading={athletes.isPending}
              label={t("console.care.safety.incidentReport.athlete")}
              options={(athletes.data ?? []).map((a) => ({
                id: a.athlete.id,
                label: fullName(a.athlete),
                description: a.teams.map((team) => team.name).join(", "),
              }))}
              placeholder={t("console.care.safety.incidentReport.searchAthletes")}
              value={v.athleteId}
              onChange={(x) => set("athleteId", x)}
            />
            <EnumCombobox
              isRequired
              errorMessage={say(errors.kind)}
              label={t("console.care.safety.incidentReport.kind")}
              options={kindOptions}
              value={v.kind}
              onChange={(x) => set("kind", x as ReportValues["kind"])}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <DayField
                isRequired
                errorMessage={say(errors.when)}
                isInvalid={errors.when !== undefined}
                label={t("console.care.safety.incidentReport.day")}
                value={v.day}
                onChange={(x) => set("day", x)}
              />
              <ClockField
                isRequired
                isInvalid={errors.when !== undefined}
                label={t("console.care.safety.incidentReport.time")}
                value={v.time}
                onChange={(x) => set("time", x)}
              />
            </div>
            <Plain
              description={t("console.care.safety.incidentReport.locationHint")}
              label={t("console.care.safety.incidentReport.location")}
              value={v.location}
              onChange={(x) => set("location", x)}
            />
          </>
        ) : null}
        {step === "what" ? (
          <>
            <Plain
              multiline
              description={t("console.care.safety.incidentReport.descriptionHint")}
              error={say(errors.description)}
              label={t("console.care.safety.incidentReport.description")}
              required
              value={v.description}
              onChange={(x) => set("description", x)}
            />
            <Plain
              description={t("console.care.safety.incidentReport.bodyPartHint")}
              error={say(errors.bodyPart)}
              label={t("console.care.safety.incidentReport.bodyPart")}
              required={v.kind === "injury"}
              value={v.bodyPart}
              onChange={(x) => set("bodyPart", x)}
            />
            <Bound
              error={say(errors.suspectedConcussion)}
              field={{
                name: "suspectedConcussion",
                label: t("console.care.safety.incidentReport.concussion"),
                kind: "switch",
                description: t("console.care.safety.incidentReport.concussionHint"),
              }}
              value={v.suspectedConcussion}
              onChange={(x) => set("suspectedConcussion", Boolean(x))}
            />
          </>
        ) : null}
        {step === "care" ? (
          <>
            <Plain
              multiline
              description={t("console.care.safety.incidentReport.firstAidHint")}
              error={say(errors.firstAidGiven)}
              label={t("console.care.safety.incidentReport.firstAid")}
              required
              value={v.firstAidGiven}
              onChange={(x) => set("firstAidGiven", x)}
            />
            <Plain
              description={t("console.care.safety.incidentReport.outcomeHint")}
              label={t("console.care.safety.incidentReport.outcome")}
              value={v.outcome}
              onChange={(x) => set("outcome", x)}
            />
            <FileDropzone
              multiple
              accept={["image/*"]}
              description={t("console.care.safety.incidentReport.photosHint")}
              label={t("console.care.safety.incidentReport.photos")}
              maxFiles={5}
              purpose="incident_attachment"
              value={files}
              onBusyChange={setUploading}
              onChange={setFiles}
            />
            <div className="rounded-surface border border-separator bg-surface p-3">
              <p className="type-label mb-1 flex items-center gap-1.5 text-muted">
                <CircleInfo aria-hidden className="size-4" />
                {t("console.care.safety.incidentReport.followUpTitle")}
              </p>
              <ul className="list-disc space-y-1 ps-5 type-small">
                {followUps(v).map((f) => (
                  <li key={f}>
                    {t.dynamic(
                      // The console cannot see whether the athlete has a guardian on record: say "if".
                      `console.care.safety.incidentReport.followUp.${f === "guardian_sign_off" ? "guardian_sign_off_if_any" : f}`,
                      f,
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : null}
      </OverlayForm>
    </ResourceDrawer>
  );
}

/** The console's text field at the form size, with its hint and its message under it. */
function Plain({
  label,
  value,
  onChange,
  description,
  error,
  required,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  description?: string;
  error?: string;
  required?: boolean;
  multiline?: boolean;
}) {
  return (
    <Bound
      error={error}
      field={{
        name: label,
        label,
        kind: multiline ? "textarea" : "text",
        required,
        description,
      }}
      value={value}
      onChange={(x) => onChange(String(x ?? ""))}
    />
  );
}
