import type {
  CaseMeasure,
  CaseView,
  IssueCaseStepKind,
  OversightSession,
  PendingAction,
} from "@academorix/oversight-api";
import { isApiError, isPendingApproval, toMinorUnits } from "@academorix/oversight-api";
import { useCase, useIntentKey, useIssueCaseStep } from "@academorix/oversight-api/react";
import { Button, FieldError, Input, Label, NumberField, TextField } from "@heroui/react";
import { useState } from "react";

import { ApprovalSent } from "@/components/approval-kit/approval-kit";
import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import { Ltr, useCaseWords } from "@/components/case-kit/case-kit";
import { useEditGuard } from "@/components/conflict-guard/conflict-guard";
import { ChoiceCards, CountedText, DayField } from "@/components/fields/fields";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { SuccessState } from "@/components/success-state/success-state";
import { Picker } from "@/components/picker/picker";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";

/*
 * Issue a step (design canvas, board CcCase "Issue a warning"): the step the ladder allows next,
 * what is wrong in the official's own words, the corrective period, what the academy receives,
 * and the second approver. Four eyes are the server's rule: it refuses a step whose approver is
 * the official who issues it, and the refusal is shown beside the field. The academy reads the
 * reason word for word, so it never carries a child's name.
 */

const FORM_ID = "oversight-issue-step";
const PERIODS = ["7", "14", "30"] as const;
const REASON_MAX = 500;
const APPROVER_REFUSALS = ["approver_required", "same_approver", "approver_not_allowed"];

const two = (n: number) => String(n).padStart(2, "0");
function addDays(day: string, days: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
}

export function IssueStepSheet({
  view,
  session,
  onIssued,
  onClose,
}: {
  view: CaseView;
  session: OversightSession;
  /** The step is issued: the sheet stays for its last step even when nothing more can be issued. */
  onIssued: () => void;
  onClose: () => void;
}) {
  const { t, td, text } = useI18n();
  const { n, longDate } = useFmt();
  const words = useCaseWords();
  const issue = useIssueCaseStep();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(issue.error);
  // One intent per open sheet: a retry after a lost answer replays the first attempt instead of
  // issuing the step twice. The step is issued on the case as the person saw it (its revision); a
  // case changed meanwhile is "This changed while you were editing", the text kept.
  const intent = useIntentKey();
  const record = useCase(view.id);
  const guard = useEditGuard({
    revision: view.revision,
    reload: async () => (await record.refetch()).data?.revision,
    intent,
  });
  // The step was held for approval: nothing was issued, the case is as it was.
  const [held, setHeld] = useState<PendingAction | null>(null);
  const currency = session.profile.fineCurrency;

  const onlyStep = view.nextSteps.length === 1 ? view.nextSteps[0]! : null;
  const [kind, setKind] = useState<IssueCaseStepKind | null>(onlyStep);
  // The last step: what was issued, as a sentence.
  const [done, setDone] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [period, setPeriod] = useState<(typeof PERIODS)[number] | null>(null);
  const [fineReference, setFineReference] = useState("");
  const [fineAmount, setFineAmount] = useState<number>(Number.NaN);
  const [measureKind, setMeasureKind] = useState<CaseMeasure["kind"] | null>(null);
  const [measureUntil, setMeasureUntil] = useState("");
  const [approverId, setApproverId] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<readonly string[]>([]);
  const [personFields, setPersonFields] = useState<readonly string[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);

  const stepWord = (k: IssueCaseStepKind) =>
    k === "close" ? t("oversight.issue.kind.close") : t(`oversight.case.step.${k}`);
  const corrective = kind === "notice" || kind === "warning";
  const needsApprover = kind !== null && view.approverNeededFor.includes(kind);
  const correctBy = corrective && period ? addDays(session.now.slice(0, 10), Number(period)) : null;
  // The window to appeal the step is the authority's own (its profile), never a number here.
  const windows = session.profile.appealWindowDays;
  const appealDays =
    kind === "warning"
      ? windows.warning
      : kind === "measure"
        ? windows.measure
        : kind === "fine_reference"
          ? windows.fine
          : null;
  const fieldError = (field: string) =>
    personFields.includes(field)
      ? t("oversight.person.refused")
      : fieldErrors.includes(field)
        ? td(`oversight.issue.error.field.${field}`, t("oversight.issue.error.generic"))
        : undefined;
  const approverRefusal = refusal !== null && APPROVER_REFUSALS.includes(refusal);

  // Nothing is checked here: the server answers what is missing, wrong or not allowed.
  const submit = () => {
    setFieldErrors([]);
    setPersonFields([]);
    setRefusal(null);
    issue.mutate(
      {
        caseId: view.id,
        kind: kind ?? ("" as IssueCaseStepKind),
        reason,
        ...guard.field,
        ...(corrective && period ? { correctivePeriodDays: Number(period) } : {}),
        ...(approverId ? { secondApproverId: approverId } : {}),
        ...(kind === "fine_reference"
          ? {
              fineReference: {
                reference: fineReference,
                amountMinor: toMinorUnits(fineAmount, currency),
              },
            }
          : {}),
        ...(kind === "measure"
          ? {
              measure: {
                kind: measureKind ?? ("" as CaseMeasure["kind"]),
                until: measureUntil,
              },
            }
          : {}),
      },
      {
        intentKey: intent,
        onSuccess: (answer) => {
          // A chain governs this step: it waits for its approvers and nothing is issued ("Sent for
          // approval", never "issued"). The page keeps the sheet up for the last step either way.
          if (isPendingApproval(answer)) setHeld(answer.approval);
          else setDone(t("oversight.issue.done", { step: kind ? stepWord(kind) : "" }));
          onIssued();
        },
        onError: (error) => {
          if (guard.failed(error)) return;
          if (isPersonRefusal(error)) setPersonFields(error.details.map((d) => d.field));
          else if (isApiError(error, "invalid_argument") && error.details.length)
            setFieldErrors(error.details.map((d) => d.field));
          else if (isApiError(error, "failed_precondition") && error.reason)
            setRefusal(error.reason);
          else if (isApiError(error, "permission_denied")) setRefusal("permission_denied");
          else notify.error(t("oversight.issue.error.generic"));
        },
      },
    );
  };

  return (
    <OverlaySheet
      dirty={
        done === null &&
        held === null &&
        (kind !== onlyStep ||
          reason !== "" ||
          period !== null ||
          fineReference !== "" ||
          !Number.isNaN(fineAmount) ||
          measureKind !== null ||
          measureUntil !== "" ||
          approverId !== null)
      }
      footer={
        done !== null || held !== null ? (
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.success.finish")}
          </Button>
        ) : (
          <>
            <OverlayCancel>{t("oversight.plan.cancel")}</OverlayCancel>
            <Button
              form={FORM_ID}
              isDisabled={guard.changed || wait.waiting}
              isPending={issue.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.issue.submit")}
            </Button>
          </>
        )
      }
      kicker={
        <>
          <Ltr>{view.id}</Ltr> · {text(view.academy.name)}
        </>
      }
      title={t("oversight.issue.action")}
      onClose={onClose}
    >
      {held !== null ? (
        <ApprovalSent approval={held} onFinish={onClose} />
      ) : done !== null ? (
        <SuccessState next={t("oversight.issue.doneNext")} title={done} onFinish={onClose} />
      ) : (
        <form
          noValidate
          className="space-y-5"
          id={FORM_ID}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {guard.notice}
          <RateLimitNotice error={issue.error} />
          {refusal && !approverRefusal ? (
            <Notice
              kind="danger"
              role="alert"
              title={td(`oversight.issue.error.${refusal}`, t("oversight.issue.error.generic"))}
            />
          ) : null}

          <div className="space-y-2">
            <ChoiceCards
              label={t("oversight.issue.kind.label")}
              options={view.nextSteps.map((k) => ({
                id: k,
                label: stepWord(k),
                description: t(`oversight.issue.kindHint.${k}`),
              }))}
              value={kind}
              onChange={(k) => {
                setKind(k);
                setRefusal(null);
              }}
            />
            {fieldError("kind") ? (
              <p className="text-sm text-danger" role="alert">
                {fieldError("kind")}
              </p>
            ) : null}
          </div>

          <CountedText
            counter={t("oversight.issue.counter", { count: n(reason.length), max: n(REASON_MAX) })}
            description={t("oversight.issue.reasonNote")}
            errorMessage={fieldError("reason")}
            label={t("oversight.issue.reason")}
            max={REASON_MAX}
            value={reason}
            onChange={setReason}
          />

          {corrective ? (
            <div className="space-y-2">
              <ChoiceCards
                columns={3}
                label={t("oversight.issue.period")}
                options={PERIODS.map((p) => ({
                  id: p,
                  label: t("oversight.issue.days", { days: Number(p) }),
                }))}
                value={period}
                onChange={setPeriod}
              />
              <p className="text-xs text-muted">
                {correctBy
                  ? t("oversight.issue.ends", { date: longDate(correctBy) })
                  : t("oversight.issue.periodDefault")}
              </p>
              {fieldError("correctivePeriodDays") ? (
                <p className="text-sm text-danger" role="alert">
                  {fieldError("correctivePeriodDays")}
                </p>
              ) : null}
            </div>
          ) : null}

          {kind === "fine_reference" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                fullWidth
                isRequired
                isInvalid={Boolean(fieldError("fineReference.reference"))}
                value={fineReference}
                onChange={setFineReference}
              >
                <Label>{t("oversight.issue.fineReference")}</Label>
                <Input className="text-base sm:text-sm" dir="ltr" />
                {fieldError("fineReference.reference") ? (
                  <FieldError>{fieldError("fineReference.reference")}</FieldError>
                ) : null}
              </TextField>
              <NumberField
                fullWidth
                isRequired
                isInvalid={Boolean(fieldError("fineReference.amountMinor"))}
                minValue={0}
                value={fineAmount}
                onChange={setFineAmount}
              >
                <Label>{t("oversight.issue.fineAmount", { currency })}</Label>
                <NumberField.Group>
                  <NumberField.Input className="w-full text-base sm:text-sm" />
                </NumberField.Group>
                {fieldError("fineReference.amountMinor") ? (
                  <FieldError>{fieldError("fineReference.amountMinor")}</FieldError>
                ) : null}
              </NumberField>
              <p className="text-xs text-muted sm:col-span-2">{t("oversight.issue.fineNote")}</p>
            </div>
          ) : null}

          {kind === "measure" ? (
            <div className="space-y-3">
              <ChoiceCards
                label={t("oversight.issue.measure")}
                options={[
                  {
                    id: "pause_new_members",
                    label: t("oversight.licence.status.paused"),
                    description: t("oversight.issue.measureHint.pause_new_members"),
                  },
                  {
                    id: "suspension",
                    label: t("oversight.licence.status.suspended"),
                    description: t("oversight.issue.measureHint.suspension"),
                  },
                ]}
                value={measureKind}
                onChange={setMeasureKind}
              />
              {fieldError("measure.kind") ? (
                <p className="text-sm text-danger" role="alert">
                  {fieldError("measure.kind")}
                </p>
              ) : null}
              <DayField
                isRequired
                errorMessage={fieldError("measure.until")}
                label={t("oversight.issue.measureUntil")}
                onChange={setMeasureUntil}
              />
            </div>
          ) : null}

          <section className="space-y-2 rounded-surface border border-separator p-3 text-sm">
            <h3 className="text-xs font-semibold text-muted">{t("oversight.issue.preview")}</h3>
            <div className="flex items-center gap-2.5">
              <AuthorityMark authority={session.authority} tone="brand" />
              <p className="font-semibold">
                {t("oversight.issue.previewFrom", {
                  step: kind ? stepWord(kind) : t("oversight.issue.previewStep"),
                  authority: text(session.authority.name),
                })}
              </p>
            </div>
            <p className="whitespace-pre-wrap">
              {reason.trim() ? (
                reason
              ) : (
                <span className="text-muted">{t("oversight.issue.previewEmpty")}</span>
              )}
            </p>
            <p className="text-xs text-muted">
              {[
                correctBy ? t("oversight.case.correctBy", { date: longDate(correctBy) }) : "",
                kind === "measure" && measureKind && measureUntil
                  ? words.measure({ kind: measureKind, until: measureUntil })
                  : "",
                words.standard(view.standard.key),
                view.legal.references[0] ? text(view.legal.references[0]) : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {appealDays !== null ? (
              <p className="text-xs text-muted">
                {t("oversight.issue.previewAppeal", {
                  days: appealDays,
                  date: longDate(addDays(session.now.slice(0, 10), appealDays)),
                })}
              </p>
            ) : null}
            <p className="text-xs text-muted">
              <Ltr>{view.id}</Ltr> · {t("oversight.issue.previewNote")}
            </p>
          </section>

          <Picker
            description={
              needsApprover
                ? view.approvers[0]
                  ? t("oversight.issue.approverSuch", { name: text(view.approvers[0].name) })
                  : t("oversight.issue.approverNeeded")
                : t("oversight.issue.approverOptional")
            }
            errorMessage={
              approverRefusal
                ? td(`oversight.issue.error.${refusal}`, t("oversight.issue.error.generic"))
                : undefined
            }
            isInvalid={approverRefusal}
            isOptional={!needsApprover}
            isRequired={needsApprover}
            label={t("oversight.issue.approver")}
            options={[
              {
                id: session.official.id,
                label: t("oversight.issue.you", { name: text(session.official.name) }),
              },
              ...view.approvers.map((o) => ({ id: o.id, label: text(o.name) })),
            ]}
            value={approverId}
            onChange={(id) => {
              setApproverId(id);
              if (approverRefusal) setRefusal(null);
            }}
          />
        </form>
      )}
    </OverlaySheet>
  );
}
