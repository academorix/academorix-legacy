import type { InspectionKind, InspectionPlanOptions } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useInspectionPlanOptions,
  useIntentKey,
  usePlanInspection,
} from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";

import { Ltr, useCaseWords } from "@/components/case-kit";
import { ChoiceCards, ClockField, DayField } from "@/components/fields";
import { BandChip, LicenceChip, Loading, LoadError } from "@/components/kit";
import { useEditGuard } from "@/components/conflict-guard";
import { Notice } from "@/components/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay";
import { SuccessState } from "@/components/success-state";
import { AcademyPicker } from "@/components/academy-picker";
import { Picker } from "@/components/picker";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";
import { useTextRef } from "@/lib/text-ref";

/*
 * Plan an inspection (design canvas, board CcInspectionPlan): the academy, the branch, the kind
 * with what it means for the academy, the day and time, the inspector with their load, and the
 * checklist the visit takes. The server decides: a clash, an inspector on leave or a wrong field
 * comes back as a refusal and is shown beside its field. The tablet copy of a checklist holds
 * nothing about children.
 */

type Field = "branchId" | "kind" | "date" | "time" | "inspectorId";
const FIELDS: readonly Field[] = ["branchId", "kind", "date", "time", "inspectorId"];

const FORM_ID = "oversight-plan-inspection";

function Form({
  options,
  reload,
  plan,
  onDone,
  onDirty,
}: {
  options: InspectionPlanOptions;
  /** Asks the server for the academy's plan options again and answers their revision. */
  reload: () => Promise<string | undefined>;
  plan: ReturnType<typeof usePlanInspection>;
  /** The visit is planned: the sheet shows its last step, with this sentence as the heading. */
  onDone: (sentence: string) => void;
  /** Tells the sheet whether closing now would lose something the official entered. */
  onDirty: (dirty: boolean) => void;
}) {
  const { t, td, text } = useI18n();
  const { n, date, longDate } = useFmt();
  const names = useNames();
  const sentence = useTextRef();
  const words = useCaseWords();
  // One intent per open form (a retry replays the first attempt, so a visit is never planned
  // twice); the visit is planned against the plan as the person saw it (its revision), and a plan
  // that changed meanwhile is "This changed while you were editing", what was chosen kept.
  const intent = useIntentKey();
  const guard = useEditGuard({ revision: options.revision, reload, intent });

  const onlyBranch = options.branches.length === 1 ? options.branches[0]!.id : null;
  const [branchId, setBranchId] = useState<string | null>(onlyBranch);
  const [kind, setKind] = useState<InspectionKind | null>(null);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [inspectorId, setInspectorId] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, true>>>({});
  const [refusal, setRefusal] = useState<string | null>(null);

  const dirty =
    branchId !== onlyBranch || kind !== null || day !== "" || time !== "" || inspectorId !== null;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const branch = options.branches.find((b) => b.id === branchId);
  const chosenKind = options.kinds.find((k) => k.kind === kind);
  const inspector = options.inspectors.find((i) => i.inspector.id === inspectorId);
  const closed = branch?.closedOn.find((c) => c.date === day);
  const leave = inspector?.leave.find((l) => day && l.from <= day && day <= l.to);
  const sameDay = inspector && day ? inspector.visits.filter((v) => v.date === day).length : 0;
  const standing = options.standing;

  // Nothing is checked here: the server answers what is missing or wrong, field by field.
  const submit = () => {
    // A plan that moved on is loaded first: the notice above says so.
    if (guard.changed) return;
    setFieldErrors({});
    setRefusal(null);
    plan.mutate(
      {
        ...guard.field,
        academyId: options.academy.id,
        branchId: branchId ?? "",
        kind: kind ?? ("" as InspectionKind),
        date: day,
        time,
        inspectorId: inspectorId ?? "",
      },
      {
        intentKey: intent,
        onSuccess: (result) => {
          onDone(
            t("oversight.plan.done", {
              academy: text(options.academy.name),
              date: date(result.inspection.date),
              time: result.inspection.time,
            }),
          );
        },
        onError: (error) => {
          if (guard.failed(error)) return;
          if (isApiError(error, "invalid_argument") && error.details.length) {
            const next: Partial<Record<Field, true>> = {};
            for (const d of error.details) {
              const field = FIELDS.find((f) => f === d.field);
              if (field) next[field] = true;
            }
            setFieldErrors(next);
          } else if (isApiError(error, "failed_precondition") && error.reason) {
            setRefusal(error.reason);
          } else if (isApiError(error, "permission_denied")) {
            setRefusal("permission_denied");
          } else {
            notify.error(t("oversight.plan.error.generic"));
          }
        },
      },
    );
  };
  const inspectorRefusal = refusal === "inspector_busy" || refusal === "inspector_on_leave";

  return (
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
      <div className="flex flex-wrap items-center gap-2">
        <BandChip band={standing.band} score={standing.score} />
        <LicenceChip status={standing.licenceStatus} />
      </div>
      {standing.measure ? (
        <Notice kind="warning" role="note" title={words.measure(standing.measure)}>
          {t("oversight.plan.measure")}
          {standing.measure.caseId ? (
            <>
              {" "}
              <Ltr>{standing.measure.caseId}</Ltr>
            </>
          ) : null}
        </Notice>
      ) : null}
      {standing.risk?.length ? (
        <p className="text-sm text-muted">
          {t("oversight.plan.risk")}{" "}
          {standing.risk.map((r) => sentence("oversight.risk.", r)).join(" · ")}
        </p>
      ) : null}
      {refusal && !inspectorRefusal ? (
        <Notice
          kind="danger"
          role="alert"
          title={td(`oversight.plan.error.${refusal}`, t("oversight.plan.error.generic"))}
        />
      ) : null}

      <Picker
        isRequired
        description={
          branch
            ? [
                `${names.area(branch.areaId)} · ${names.office(branch.officeId)}`,
                branch.lastInspected
                  ? t("oversight.plan.lastVisit", { date: date(branch.lastInspected) })
                  : t("oversight.provisionalNote.never_inspected"),
                branch.planned
                  ? t("oversight.plan.alreadyPlanned", {
                      date: date(branch.planned.date),
                      time: branch.planned.time,
                    })
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
        errorMessage={fieldErrors.branchId ? t("oversight.plan.error.field.branchId") : undefined}
        isInvalid={Boolean(fieldErrors.branchId)}
        label={t("oversight.drawer.inspection.branch")}
        options={options.branches.map((b) => ({ id: b.id, label: text(b.name) }))}
        value={branchId}
        onChange={setBranchId}
      />

      <div className="space-y-2">
        <ChoiceCards
          label={t("oversight.plan.kind")}
          options={options.kinds.map((k) => ({
            id: k.kind,
            label: td(`oversight.visit.kind.${k.kind}`, k.kind),
            description: sentence("oversight.consequence.", {
              key: k.consequenceKey,
              params: { days: k.noticeWorkingDays ?? 0 },
            }),
          }))}
          value={kind}
          onChange={setKind}
        />
        {fieldErrors.kind ? (
          <p className="text-sm text-danger" role="alert">
            {t("oversight.plan.error.field.kind")}
          </p>
        ) : null}
        {chosenKind && !chosenKind.noticeToAcademy ? (
          <Notice kind="info" role="note" title={t("oversight.plan.noNotice.title")}>
            {t("oversight.plan.noNotice.body")}
          </Notice>
        ) : null}
        {kind === "follow_up" && options.openFindings.length ? (
          <div className="rounded-control bg-surface-secondary p-3 text-sm">
            <p className="font-semibold">{t("oversight.plan.recheck")}</p>
            <ul className="mt-1 space-y-0.5 text-muted">
              {options.openFindings.map((f) => (
                <li key={`${f.severity}-${f.raisedOn}`}>
                  {t(`oversight.finding.count.${f.severity}`, { count: f.count })} ·{" "}
                  {t("oversight.plan.raised", { date: date(f.raisedOn) })}
                  {f.caseId ? (
                    <>
                      {" · "}
                      <Ltr>{f.caseId}</Ltr>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <DayField
          isRequired
          errorMessage={fieldErrors.date ? t("oversight.plan.error.field.date") : undefined}
          label={t("oversight.plan.date")}
          onChange={setDay}
        />
        <ClockField
          isRequired
          description={t("oversight.plan.length", { minutes: n(options.visitMinutes) })}
          errorMessage={fieldErrors.time ? t("oversight.plan.error.field.time") : undefined}
          label={t("oversight.plan.time")}
          onChange={setTime}
        />
      </div>
      {closed ? (
        <Notice
          kind="warning"
          role="status"
          title={t("oversight.plan.closed.title", {
            date: longDate(closed.date),
            reason: td(`oversight.closure.${closed.reasonKey}`, closed.reasonKey),
          })}
        >
          {t("oversight.plan.closed.body")}
        </Notice>
      ) : null}

      <Picker
        isRequired
        description={
          inspector && !leave
            ? day
              ? t("oversight.plan.loadDay", { count: sameDay, month: n(inspector.visitsThisMonth) })
              : t("oversight.plan.loadMonth", { count: inspector.visitsThisMonth })
            : undefined
        }
        errorMessage={
          inspectorRefusal
            ? td(`oversight.plan.error.${refusal}`, t("oversight.plan.error.generic"))
            : fieldErrors.inspectorId
              ? t("oversight.plan.error.field.inspectorId")
              : undefined
        }
        isInvalid={inspectorRefusal || Boolean(fieldErrors.inspectorId)}
        label={t("oversight.drawer.inspection.inspector")}
        options={options.inspectors.map((i) => ({
          id: i.inspector.id,
          label: `${text(i.inspector.name)} · ${t("oversight.plan.loadMonth", { count: i.visitsThisMonth })}`,
        }))}
        value={inspectorId}
        onChange={(id) => {
          setInspectorId(id);
          if (inspectorRefusal) setRefusal(null);
        }}
      />
      {inspector && leave ? (
        <Notice
          kind="warning"
          role="status"
          title={t("oversight.plan.onLeave", {
            name: text(inspector.inspector.name),
            from: date(leave.from),
            to: date(leave.to),
          })}
        />
      ) : null}

      <div className="rounded-control bg-surface-secondary p-3 text-sm">
        <p className="font-semibold">
          {t("oversight.plan.checklist", {
            items: n(options.checklist.items),
            onFile: n(options.checklist.onFile),
          })}
        </p>
        <p className="mt-1 text-xs text-muted">
          {t("oversight.plan.checklistNote", {
            version: options.checklist.packVersion,
            onSite: n(options.checklist.onSite),
          })}
        </p>
      </div>
    </form>
  );
}

export function PlanInspectionSheet({
  academyId: preset,
  onClose,
  onFinished,
  finishNote,
}: {
  /** The academy the sheet was opened from, or `null` to choose one here. */
  academyId: string | null;
  onClose: () => void;
  /**
   * What Finish does when a visit was planned, in place of closing: a run of academies chosen in
   * the register goes on to the next one.
   */
  onFinished?: () => void;
  /** A line under the last step: what Finish opens next. */
  finishNote?: string;
}) {
  const { t, text } = useI18n();
  const [picked, setPicked] = useState<string | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  // The last step: what was planned, as a sentence. Nothing is left to lose once it shows.
  const [done, setDone] = useState<string | null>(null);
  const academyId = preset ?? picked;
  const options = useInspectionPlanOptions(academyId);
  const plan = usePlanInspection();

  return (
    <OverlaySheet
      dirty={done === null && (formDirty || picked !== null)}
      footer={
        done !== null ? (
          <Button size="sm" variant="primary" onPress={onFinished ?? onClose}>
            {t("oversight.success.finish")}
          </Button>
        ) : (
          <>
            <OverlayCancel>{t("oversight.plan.cancel")}</OverlayCancel>
            <Button
              form={FORM_ID}
              isDisabled={!options.data}
              isPending={plan.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.plan.action")}
            </Button>
          </>
        )
      }
      kicker={options.data ? text(options.data.academy.name) : undefined}
      title={t("oversight.plan.title")}
      onClose={onClose}
    >
      {done !== null ? (
        <SuccessState
          next={
            finishNote
              ? `${t("oversight.plan.doneNext")} ${finishNote}`
              : t("oversight.plan.doneNext")
          }
          title={done}
          onFinish={onFinished ?? onClose}
        />
      ) : (
        <>
          {preset ? null : (
            <AcademyPicker
              plannable
              isRequired
              label={t("oversight.drawer.academy.label")}
              selectedLabel={options.data ? text(options.data.academy.name) : undefined}
              value={picked}
              onChange={setPicked}
            />
          )}
          {academyId === null ? (
            <p className="text-sm text-muted">{t("oversight.plan.chooseAcademy")}</p>
          ) : options.data ? (
            <Form
              key={options.data.academy.id}
              options={options.data}
              plan={plan}
              reload={async () => (await options.refetch()).data?.revision}
              onDirty={setFormDirty}
              onDone={setDone}
            />
          ) : options.isError ? (
            <LoadError error={options.error} onRetry={() => void options.refetch()} />
          ) : (
            <Loading rows={6} />
          )}
        </>
      )}
    </OverlaySheet>
  );
}
