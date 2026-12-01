import type {
  OversightSession,
  ReportFormat,
  ReportRecipientInput,
  ReportSchedule,
  ReportScheduleOptions,
  ScheduledReport,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useIntentKey,
  useReports,
  useReportScheduleOptions,
  useScheduleReport,
  useUpdateReportSchedule,
} from "@academorix/oversight-api/react";
import { Button, Checkbox } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";

import { useEditGuard } from "@/components/conflict-guard/conflict-guard";
import { ChoiceCards } from "@/components/fields/fields";
import { Loading, LoadError } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { ReportRecipients } from "@/components/report-recipients/report-recipients";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { SwitchRow } from "@/components/settings/switch-row";
import { SuccessState } from "@/components/success-state/success-state";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import {
  errorsAfterRemoval,
  recipientErrors,
  recipientsToInput,
  sameRecipients,
  type RecipientErrors,
} from "@/functions/report-recipients.function";
import { useEditionNames, useReportWords } from "@/components/report-words/report-words";

/*
 * Schedule a report (design canvas, board CcReports, "Schedule a report"): which report, how often
 * (every week on a day, or every month on a day from 1 to 28), at what time of the authority's day,
 * to which officials, in which format and with which language editions. A schedule is sent as a link
 * that needs sign-in to Oversight, so the recipients are officials who may open reports. The server
 * decides what is wrong (a field named by the refusal is marked beside it) and refuses a schedule
 * that is the same as one that exists; the first send's time is the server's answer. "Send the first copy
 * now" asks for a copy at once as well as at the schedule's times; what became of each message is under
 * "Sent reports". The form has one intent key, so a retry after a lost answer never schedules it twice.
 *
 * Recipients are officials, everyone who holds a role, or a shared mailbox (`ReportRecipients`); the
 * server names the one it refuses and the row says why. The same sheet changes a schedule that exists
 * (`scheduleId`): the report stays, everything else is the form's, the revision it opened on goes back
 * with the save and "This changed while you were editing" (the shared guard) answers a stale one. The
 * first copy is the row's "Send it now", not a switch here.
 */

type Field = "reportId" | "schedule" | "format" | "editions";
const FIELDS: readonly Field[] = ["reportId", "schedule", "format", "editions"];
const NO_ERRORS: RecipientErrors = { list: false, at: new Set() };
const FORM_ID = "oversight-schedule-report";
const WEEKDAYS = ["1", "2", "3", "4", "5", "6", "7"] as const;
const DAYS = Array.from({ length: 28 }, (_, i) => String(i + 1));
const HOURS = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);

/** The schedule's own times as the form holds them: every, weekday, day of month, clock. */
function timesOf(schedule: ScheduledReport["schedule"] | null) {
  return {
    every: schedule?.every ?? null,
    weekday: schedule?.every === "week" ? String(schedule.weekday) : null,
    dayOfMonth: schedule?.every === "month" ? String(schedule.dayOfMonth) : null,
    clock: schedule?.time ?? "07:00",
  };
}

function Form({
  options,
  session,
  preset,
  existing,
  reload,
  create,
  update,
  onDirty,
  onDone,
}: {
  options: ReportScheduleOptions;
  session: OversightSession;
  preset: string | null;
  /** The schedule being changed, or `null` for a new one. */
  existing: ScheduledReport | null;
  reload: () => Promise<string | undefined>;
  create: ReturnType<typeof useScheduleReport>;
  update: ReturnType<typeof useUpdateReportSchedule>;
  onDirty: (dirty: boolean) => void;
  onDone: (sentence: string, firstSend: string, sentNow: boolean) => void;
}) {
  const { t, td } = useI18n();
  const { n, day, time } = useFmt();
  const words = useReportWords();
  const editionName = useEditionNames();
  const intent = useIntentKey();
  const guard = useEditGuard({ revision: existing?.revision, reload, intent });

  // The form works on the version it opened on: a later answer does not rewrite what was typed,
  // the guard is what says the schedule moved on (`existing.revision` is the live one).
  const [opened] = useState(existing);
  const first = options.reports.find((r) => r.id === (opened?.reportId ?? preset)) ?? null;
  const start = timesOf(opened?.schedule ?? null);
  const [startRecipients] = useState<readonly ReportRecipientInput[]>(() =>
    opened
      ? recipientsToInput(opened.recipients)
      : options.recipients.some((r) => r.id === session.official.id)
        ? [{ kind: "official", id: session.official.id }]
        : [],
  );
  const [startEditions] = useState<readonly string[]>(
    () => opened?.editions ?? options.editions.slice(0, 1),
  );
  const [reportId, setReportId] = useState<string | null>(first?.id ?? null);
  const [every, setEvery] = useState<"week" | "month" | null>(start.every);
  const [weekday, setWeekday] = useState<string | null>(start.weekday);
  const [dayOfMonth, setDayOfMonth] = useState<string | null>(start.dayOfMonth);
  const [clock, setClock] = useState<string | null>(start.clock);
  const [recipients, setRecipients] = useState<readonly ReportRecipientInput[]>(startRecipients);
  const [format, setFormat] = useState<ReportFormat | null>(opened?.format ?? null);
  const [editions, setEditions] = useState<readonly string[]>(startEditions);
  const [sendNow, setSendNow] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, true>>>({});
  const [recipientError, setRecipientError] = useState<RecipientErrors>(NO_ERRORS);
  const [refusal, setRefusal] = useState<string | null>(null);

  const report = options.reports.find((r) => r.id === reportId) ?? null;
  const formats = report?.formats ?? [];
  // A format the chosen report is not made in cannot stay chosen; a report made in one has it.
  const chosenFormat: ReportFormat | null =
    format && formats.includes(format) ? format : formats.length === 1 ? formats[0]! : null;

  const dirty =
    reportId !== (first?.id ?? null) ||
    every !== start.every ||
    weekday !== start.weekday ||
    dayOfMonth !== start.dayOfMonth ||
    clock !== start.clock ||
    chosenFormat !== (opened?.format ?? (formats.length === 1 ? formats[0]! : null)) ||
    !sameRecipients(recipients, startRecipients) ||
    editions.length !== startEditions.length ||
    editions.some((e) => !startEditions.includes(e)) ||
    sendNow;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const toggle = (list: readonly string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  // Nothing is checked here: the server answers what is missing or wrong, field by field.
  const submit = () => {
    if (guard.changed) return;
    setFieldErrors({});
    setRecipientError(NO_ERRORS);
    setRefusal(null);
    const schedule = (
      every === "month"
        ? { every: "month" as const, dayOfMonth: Number(dayOfMonth ?? 0), time: clock ?? "" }
        : every === "week"
          ? { every: "week" as const, weekday: Number(weekday ?? 0), time: clock ?? "" }
          : { every: "" }
    ) as ReportSchedule;
    const done = (line: ScheduledReport) => {
      guard.saved(line.revision);
      onDone(
        t(existing ? "oversight.reportSchedule.done.edit" : "oversight.reportSchedule.done", {
          report: words.title(line.reportId),
        }),
        t("oversight.reports.when", { date: day(line.nextSend), time: time(line.nextSend) }),
        !existing && sendNow,
      );
    };
    const failed = (error: unknown) => {
      if (guard.failed(error)) return;
      if (isApiError(error, "invalid_argument") && error.details.length) {
        const next: Partial<Record<Field, true>> = {};
        for (const d of error.details) {
          const field = FIELDS.find((f) => f === d.field);
          if (field) next[field] = true;
        }
        setFieldErrors(next);
        setRecipientError(recipientErrors(error.details.map((d) => d.field)));
      } else if (isApiError(error, "failed_precondition") && error.reason) setRefusal(error.reason);
      else if (isApiError(error, "permission_denied")) setRefusal("permission_denied");
      else notify.error(t("oversight.reportSchedule.error.generic"));
    };
    const common = {
      schedule,
      recipients,
      format: chosenFormat ?? ("" as ReportFormat),
      editions,
    };
    if (existing)
      update.mutate(
        { scheduleId: existing.id, ...common, ...guard.field },
        { intentKey: intent, onSuccess: done, onError: failed },
      );
    else
      create.mutate(
        { reportId: reportId ?? "", ...common, ...(sendNow ? { sendNow: true } : {}) },
        { intentKey: intent, onSuccess: done, onError: failed },
      );
  };

  const reportOptions = useMemo(
    () => options.reports.map((r) => ({ id: r.id, label: words.title(r.id) })),
    [options.reports, words],
  );
  const scheduleError = fieldErrors.schedule
    ? t("oversight.reportSchedule.error.schedule")
    : undefined;
  // A time that is not on the hour (a saved one) is still offered, so it can stay.
  const clocks = HOURS.includes(start.clock) ? HOURS : [...HOURS, start.clock].sort();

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
      {refusal ? (
        <Notice
          kind="danger"
          role="alert"
          title={td(
            `oversight.reportSchedule.error.${refusal}`,
            t("oversight.reportSchedule.error.generic"),
          )}
        />
      ) : null}

      {existing ? (
        <div className="space-y-1">
          <p className="text-sm font-medium">{t("oversight.reportSchedule.report")}</p>
          <p className="text-sm">{words.title(existing.reportId)}</p>
          <p className="text-xs text-muted">{t("oversight.reportSchedule.report.fixed")}</p>
        </div>
      ) : (
        <Picker
          isRequired
          errorMessage={
            fieldErrors.reportId ? t("oversight.reportSchedule.error.reportId") : undefined
          }
          isInvalid={Boolean(fieldErrors.reportId)}
          label={t("oversight.reportSchedule.report")}
          options={reportOptions}
          value={reportId}
          onChange={setReportId}
        />
      )}

      <div className="space-y-2">
        <ChoiceCards
          columns={2}
          label={t("oversight.reportSchedule.often")}
          options={[
            { id: "week", label: t("oversight.reportSchedule.often.week") },
            { id: "month", label: t("oversight.reportSchedule.often.month") },
          ]}
          value={every}
          onChange={setEvery}
        />
        {scheduleError ? (
          <p className="text-sm text-danger" role="alert">
            {scheduleError}
          </p>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {every === "month" ? (
          <Picker
            isRequired
            description={t("oversight.reportSchedule.dayOfMonth.hint")}
            isInvalid={Boolean(scheduleError)}
            label={t("oversight.reportSchedule.dayOfMonth")}
            options={DAYS.map((d) => ({ id: d, label: n(Number(d)) }))}
            value={dayOfMonth}
            onChange={setDayOfMonth}
          />
        ) : (
          <Picker
            isRequired
            isDisabled={every === null}
            isInvalid={Boolean(scheduleError)}
            label={t("oversight.reportSchedule.weekday")}
            options={WEEKDAYS.map((d) => ({ id: d, label: td(`oversight.weekday.${d}`, d) }))}
            value={weekday}
            onChange={setWeekday}
          />
        )}
        <Picker
          isRequired
          description={t("oversight.reportSchedule.time.hint", { zone: options.timeZone })}
          isInvalid={Boolean(scheduleError)}
          label={t("oversight.reportSchedule.time")}
          options={clocks.map((h) => ({ id: h, label: h }))}
          value={clock}
          onChange={setClock}
        />
      </div>

      <ReportRecipients
        errors={recipientError}
        options={options}
        value={recipients}
        onChange={setRecipients}
        onRemoved={(index) => setRecipientError((e) => errorsAfterRemoval(e, index))}
      />

      <div className="space-y-2">
        <ChoiceCards
          columns={3}
          label={t("oversight.reportSchedule.format")}
          options={formats.map((f) => ({ id: f, label: f.toUpperCase() }))}
          value={chosenFormat}
          onChange={setFormat}
        />
        {!report ? (
          <p className="text-xs text-muted">{t("oversight.reportSchedule.format.hint")}</p>
        ) : null}
        {fieldErrors.format ? (
          <p className="text-sm text-danger" role="alert">
            {t("oversight.reportSchedule.error.format")}
          </p>
        ) : null}
      </div>

      {options.editions.length > 1 ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("oversight.reportSchedule.editions")}</legend>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {options.editions.map((code) => (
              <li key={code}>
                <Checkbox
                  isSelected={editions.includes(code)}
                  variant="secondary"
                  onChange={() => setEditions((list) => toggle(list, code))}
                >
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span className="text-sm">{editionName([code])}</span>
                  </Checkbox.Content>
                </Checkbox>
              </li>
            ))}
          </ul>
          {fieldErrors.editions ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.reportSchedule.error.editions")}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      {existing ? null : (
        <SwitchRow
          hint={t("oversight.reportSchedule.sendNow.hint")}
          isSelected={sendNow}
          label={t("oversight.reportSchedule.sendNow")}
          onChange={setSendNow}
        />
      )}

      <p className="text-xs text-muted">{t("oversight.reportSchedule.note")}</p>
    </form>
  );
}

export function ReportScheduleSheet({
  session,
  reportId,
  scheduleId = null,
  onClose,
}: {
  session: OversightSession;
  /** The report the sheet was opened from, or `null` to choose one here. */
  reportId: string | null;
  /** The schedule to change; `null` makes a new one. */
  scheduleId?: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const options = useReportScheduleOptions();
  const reports = useReports();
  const create = useScheduleReport();
  const update = useUpdateReportSchedule();
  const [formDirty, setFormDirty] = useState(false);
  // The last step: what was scheduled, as a sentence, and when the first send is.
  const [done, setDone] = useState<{
    sentence: string;
    firstSend: string;
    sentNow: boolean;
  } | null>(null);
  const editing = scheduleId !== null;
  // The schedule as the catalogue last read it (the sheet works on the version it opened on).
  const line = editing ? (reports.data?.scheduled.find((s) => s.id === scheduleId) ?? null) : null;
  const ready = options.data !== undefined && (!editing || reports.data !== undefined);
  const gone = editing && reports.data !== undefined && line === null && done === null;
  const pending = editing ? update.isPending : create.isPending;
  // A refusal that named a wait is counted down for the write the sheet runs (edit or new) and it waits.
  const writeError = editing ? update.error : create.error;
  const wait = useRetryAfter(writeError);

  return (
    <OverlaySheet
      dirty={done === null && formDirty}
      footer={
        done !== null ? (
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.success.finish")}
          </Button>
        ) : (
          <>
            <OverlayCancel>{t("oversight.reportSchedule.cancel")}</OverlayCancel>
            <Button
              form={FORM_ID}
              isDisabled={!ready || gone || wait.waiting}
              isPending={pending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t(
                editing
                  ? "oversight.reportSchedule.action.edit"
                  : "oversight.reportSchedule.action",
              )}
            </Button>
          </>
        )
      }
      title={t(editing ? "oversight.reportSchedule.title.edit" : "oversight.reportSchedule.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={writeError} />
      {done !== null ? (
        <SuccessState
          links={[
            { label: t("oversight.reportSchedule.seeList"), href: "/reports" },
            ...(done.sentNow
              ? [{ label: t("oversight.reportSchedule.seeSends"), href: "/reports?view=runs" }]
              : []),
          ]}
          next={t(
            editing
              ? "oversight.reportSchedule.doneNext.edit"
              : done.sentNow
                ? "oversight.reportSchedule.doneNextNow"
                : "oversight.reportSchedule.doneNext",
            { when: done.firstSend },
          )}
          title={done.sentence}
          onFinish={onClose}
        />
      ) : gone ? (
        <Notice kind="info" role="note" title={t("oversight.reportSchedule.gone")} />
      ) : ready && options.data ? (
        <Form
          create={create}
          existing={line}
          options={options.data}
          preset={reportId}
          reload={async () =>
            (await reports.refetch()).data?.scheduled.find((s) => s.id === scheduleId)?.revision
          }
          session={session}
          update={update}
          onDirty={setFormDirty}
          onDone={(sentence, firstSend, sentNow) => setDone({ sentence, firstSend, sentNow })}
        />
      ) : options.isError || (editing && reports.isError) ? (
        <LoadError
          error={options.error ?? reports.error}
          onRetry={() => {
            void options.refetch();
            if (editing) void reports.refetch();
          }}
        />
      ) : (
        <Loading rows={6} />
      )}
    </OverlaySheet>
  );
}
