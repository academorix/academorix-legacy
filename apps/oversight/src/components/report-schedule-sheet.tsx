import type {
  OversightSession,
  ReportFormat,
  ReportSchedule,
  ReportScheduleOptions,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useIntentKey,
  useReportScheduleOptions,
  useScheduleReport,
} from "@academorix/oversight-api/react";
import { Button, Checkbox } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";

import { ChoiceCards } from "@/components/fields";
import { Loading, LoadError, PersonAvatar } from "@/components/kit";
import { Notice } from "@/components/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay";
import { Picker } from "@/components/picker";
import { SwitchRow } from "@/components/settings/switch-row";
import { SuccessState } from "@/components/success-state";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { useEditionNames, useReportWords } from "@/components/report-words";

/*
 * Schedule a report (design canvas, board CcReports, "Schedule a report"): which report, how often
 * (every week on a day, or every month on a day from 1 to 28), at what time of the authority's day,
 * to which officials, in which format and with which language editions. A schedule is sent as a link
 * that needs sign-in to Oversight, so the recipients are officials who may open reports. The server
 * decides what is wrong (a field named by the refusal is marked beside it) and refuses a schedule
 * that is the same as one that exists; the first send's time is the server's answer. "Send the first copy
 * now" asks for a copy at once as well as at the schedule's times; what became of each message is under
 * "Sent reports". The form has one intent key, so a retry after a lost answer never schedules it twice.
 */

type Field = "reportId" | "schedule" | "recipientIds" | "format" | "editions";
const FIELDS: readonly Field[] = ["reportId", "schedule", "recipientIds", "format", "editions"];
const FORM_ID = "oversight-schedule-report";
const WEEKDAYS = ["1", "2", "3", "4", "5", "6", "7"] as const;
const DAYS = Array.from({ length: 28 }, (_, i) => String(i + 1));
const HOURS = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);

function Form({
  options,
  session,
  preset,
  mutation,
  onDirty,
  onDone,
}: {
  options: ReportScheduleOptions;
  session: OversightSession;
  preset: string | null;
  mutation: ReturnType<typeof useScheduleReport>;
  onDirty: (dirty: boolean) => void;
  onDone: (sentence: string, firstSend: string, sentNow: boolean) => void;
}) {
  const { t, td, text } = useI18n();
  const { n, day, time } = useFmt();
  const words = useReportWords();
  const editionName = useEditionNames();
  const intent = useIntentKey();

  const first = options.reports.find((r) => r.id === preset) ?? null;
  const [reportId, setReportId] = useState<string | null>(first?.id ?? null);
  const [every, setEvery] = useState<"week" | "month" | null>(null);
  const [weekday, setWeekday] = useState<string | null>(null);
  const [dayOfMonth, setDayOfMonth] = useState<string | null>(null);
  const [clock, setClock] = useState<string | null>("07:00");
  const [recipients, setRecipients] = useState<readonly string[]>(
    options.recipients.some((r) => r.id === session.official.id) ? [session.official.id] : [],
  );
  const [format, setFormat] = useState<ReportFormat | null>(null);
  const [editions, setEditions] = useState<readonly string[]>(options.editions.slice(0, 1));
  const [sendNow, setSendNow] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, true>>>({});
  const [refusal, setRefusal] = useState<string | null>(null);

  const report = options.reports.find((r) => r.id === reportId) ?? null;
  const formats = report?.formats ?? [];
  // A format the chosen report is not made in cannot stay chosen; a report made in one has it.
  const chosenFormat: ReportFormat | null =
    format && formats.includes(format) ? format : formats.length === 1 ? formats[0]! : null;

  const dirty =
    reportId !== (first?.id ?? null) ||
    every !== null ||
    weekday !== null ||
    dayOfMonth !== null ||
    clock !== "07:00" ||
    chosenFormat !== null ||
    recipients.length !== 1 ||
    editions.length !== 1 ||
    sendNow;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const toggle = (list: readonly string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  // Nothing is checked here: the server answers what is missing or wrong, field by field.
  const submit = () => {
    setFieldErrors({});
    setRefusal(null);
    const schedule =
      every === "month"
        ? { every: "month" as const, dayOfMonth: Number(dayOfMonth ?? 0), time: clock ?? "" }
        : { every: "week" as const, weekday: Number(weekday ?? 0), time: clock ?? "" };
    mutation.mutate(
      {
        reportId: reportId ?? "",
        schedule: (every ? schedule : { every: "" }) as ReportSchedule,
        recipientIds: recipients,
        format: chosenFormat ?? ("" as ReportFormat),
        editions,
        ...(sendNow ? { sendNow: true } : {}),
      },
      {
        intentKey: intent,
        onSuccess: (line) =>
          onDone(
            t("oversight.reportSchedule.done", { report: words.title(line.reportId) }),
            t("oversight.reports.when", { date: day(line.nextSend), time: time(line.nextSend) }),
            sendNow,
          ),
        onError: (error) => {
          if (isApiError(error, "invalid_argument") && error.details.length) {
            const next: Partial<Record<Field, true>> = {};
            for (const d of error.details) {
              const field = FIELDS.find((f) => f === d.field);
              if (field) next[field] = true;
            }
            setFieldErrors(next);
          } else if (isApiError(error, "failed_precondition") && error.reason)
            setRefusal(error.reason);
          else if (isApiError(error, "permission_denied")) setRefusal("permission_denied");
          else notify.error(t("oversight.reportSchedule.error.generic"));
        },
      },
    );
  };

  const reportOptions = useMemo(
    () => options.reports.map((r) => ({ id: r.id, label: words.title(r.id) })),
    [options.reports, words],
  );
  const scheduleError = fieldErrors.schedule
    ? t("oversight.reportSchedule.error.schedule")
    : undefined;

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
          options={HOURS.map((h) => ({ id: h, label: h }))}
          value={clock}
          onChange={setClock}
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("oversight.reportSchedule.recipients")}</legend>
        <p className="text-xs text-muted">
          {t("oversight.reportSchedule.recipients.hint", { max: n(options.maxRecipients) })}
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {options.recipients.map((o) => (
            <li key={o.id}>
              <Checkbox
                className="w-full"
                isSelected={recipients.includes(o.id)}
                variant="secondary"
                onChange={() => setRecipients((list) => toggle(list, o.id))}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span className="flex min-w-0 items-center gap-2 text-sm">
                    <PersonAvatar person={o} size="sm" />
                    <span className="min-w-0 truncate">{text(o.name)}</span>
                  </span>
                </Checkbox.Content>
              </Checkbox>
            </li>
          ))}
        </ul>
        {fieldErrors.recipientIds ? (
          <p className="text-sm text-danger" role="alert">
            {t("oversight.reportSchedule.error.recipientIds")}
          </p>
        ) : null}
      </fieldset>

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

      <SwitchRow
        hint={t("oversight.reportSchedule.sendNow.hint")}
        isSelected={sendNow}
        label={t("oversight.reportSchedule.sendNow")}
        onChange={setSendNow}
      />

      <p className="text-xs text-muted">{t("oversight.reportSchedule.note")}</p>
    </form>
  );
}

export function ReportScheduleSheet({
  session,
  reportId,
  onClose,
}: {
  session: OversightSession;
  /** The report the sheet was opened from, or `null` to choose one here. */
  reportId: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const options = useReportScheduleOptions();
  const mutation = useScheduleReport();
  const [formDirty, setFormDirty] = useState(false);
  // The last step: what was scheduled, as a sentence, and when the first send is.
  const [done, setDone] = useState<{
    sentence: string;
    firstSend: string;
    sentNow: boolean;
  } | null>(null);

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
              isDisabled={!options.data}
              isPending={mutation.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.reportSchedule.action")}
            </Button>
          </>
        )
      }
      title={t("oversight.reportSchedule.title")}
      onClose={onClose}
    >
      {done !== null ? (
        <SuccessState
          links={[
            { label: t("oversight.reportSchedule.seeList"), href: "/reports" },
            ...(done.sentNow
              ? [{ label: t("oversight.reportSchedule.seeSends"), href: "/reports?view=runs" }]
              : []),
          ]}
          next={t(
            done.sentNow
              ? "oversight.reportSchedule.doneNextNow"
              : "oversight.reportSchedule.doneNext",
            { when: done.firstSend },
          )}
          title={done.sentence}
          onFinish={onClose}
        />
      ) : options.data ? (
        <Form
          options={options.data}
          preset={reportId}
          session={session}
          mutation={mutation}
          onDirty={setFormDirty}
          onDone={(sentence, firstSend, sentNow) => setDone({ sentence, firstSend, sentNow })}
        />
      ) : options.isError ? (
        <LoadError onRetry={() => void options.refetch()} />
      ) : (
        <Loading rows={6} />
      )}
    </OverlaySheet>
  );
}
