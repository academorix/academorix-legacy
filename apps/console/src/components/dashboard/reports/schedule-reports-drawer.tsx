import { EmptyState } from "@/components/platform/empty-state";
import {
  useReportCatalog,
  useReportRecipients,
  useReportSchedules,
  useSaveReportSchedule,
  useSavedReports,
} from "@academorix/api/react";
import {
  MAX_SCHEDULE_RECIPIENTS,
  type Id,
  type ReportScheduleId,
  type SavedReportId,
  type ScheduleCadence,
} from "@academorix/domain";
import { useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router";

import { useI18n } from "@/components/i18n/i18n";

import { Bound } from "../commerce/kit";
import { ConfirmDialog, runWithToast } from "../crud";
import {
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
  useOverlayLayer,
} from "../drawer";
import { useRoleLabel } from "../settings/custom-roles-card";
import { RowsSkeleton } from "../ui";
import { useReportsCan } from "./kit";
import { ScheduleDigestPreview } from "./schedule-reports-preview";
import {
  blocker,
  draftOf,
  hourText,
  isDirty,
  reachesNewPeople,
  weekdayNames,
  type Blocker,
  type ScheduleDraft,
} from "./schedule-reports-model";

/*
 * /reports/schedules/new and /reports/schedules/:id (R1-76): one schedule in a route drawer. What
 * and when (the saved report, the cadence, the day and the whole hour in the academy's time zone),
 * who gets it (people whose role can open the report), and for an existing one a preview of the
 * next email. Saving stays disabled, with the reason beside it, until the schedule can be saved;
 * the server checks every rule again, and each recipient's access again at send time.
 */

export function ScheduleRoute() {
  const { t } = useI18n();
  const { id } = useParams();
  return (
    <RouteDrawer
      ariaLabel={t("console.ops.reports.home.scheduleLabel")}
      kind="report-schedule"
      prev="/reports?tab=schedules"
      size="lg"
    >
      <ScheduleDrawer id={id && id !== "new" ? (id as ReportScheduleId) : null} />
    </RouteDrawer>
  );
}

function ScheduleDrawer({ id }: { id: ReportScheduleId | null }) {
  const { t, formatLocale } = useI18n();
  const can = useReportsCan();
  const roleLabel = useRoleLabel();
  const [params] = useSearchParams();
  const saved = useSavedReports(can.schedule);
  const schedules = useReportSchedules(can.schedule);
  const recipients = useReportRecipients(can.schedule);
  const catalog = useReportCatalog(can.view);
  const save = useSaveReportSchedule();
  const layer = useOverlayLayer();
  const existing = id ? schedules.data?.find((s) => s.id === id) : undefined;
  const weekdays = useMemo(() => weekdayNames(formatLocale), [formatLocale]);
  const [edited, setDraft] = useState<ScheduleDraft | null>(null);
  // Saving that starts emailing people waits here for the person's yes (ui.md "Reaches people").
  const [asking, setAsking] = useState(false);

  const title = t("console.ops.reports.home.scheduleTitle");
  if (!can.loaded || (can.schedule && (saved.isPending || schedules.isPending)))
    return (
      <ResourceDrawer title={title}>
        <RowsSkeleton />
      </ResourceDrawer>
    );
  if (!can.schedule)
    return (
      <ResourceDrawer title={title}>
        <EmptyState
          title={t("console.ops.reports.home.noScheduleAccess")}
          why={t("console.ops.reports.home.noScheduleAccessWhy")}
        />
      </ResourceDrawer>
    );
  if (id && !existing)
    return (
      <ResourceDrawer title={t("console.ops.reports.view.schedule")}>
        <EmptyState
          title={t("console.ops.reports.home.scheduleNotFound")}
          why={t("console.ops.reports.home.scheduleNotFoundWhy")}
        />
      </ResourceDrawer>
    );
  if (!saved.data?.length)
    return (
      <ResourceDrawer title={title}>
        <EmptyState
          title={t("console.ops.reports.home.saveFirst")}
          why={t("console.ops.reports.home.saveFirstHint")}
        />
      </ResourceDrawer>
    );

  // The report asked for in the address, if it is one of the caller's saved reports: never a silent default.
  const asked = params.get("saved");
  const initial = draftOf(existing, saved.data.some((s) => s.id === asked) ? asked : null);
  const d = edited ?? initial;
  /** Unsaved edits: closing (×, Cancel, Esc, backdrop) or navigating away asks first. */
  const dirty = edited !== null && isDirty(edited, initial);
  const set = (p: Partial<ScheduleDraft>) => setDraft({ ...d, ...p });
  const stop = blocker(d, MAX_SCHEDULE_RECIPIENTS);
  const reasons: Record<Blocker, string> = {
    report: t("console.ops.reports.schedule.blocked.report"),
    weekday: t("console.ops.reports.schedule.blocked.weekday"),
    dayOfMonth: t("console.ops.reports.schedule.blocked.dayOfMonth"),
    hour: t("console.ops.reports.schedule.blocked.hour"),
    recipients: t("console.ops.reports.schedule.blocked.recipients"),
    tooManyRecipients: t("console.ops.reports.schedule.blocked.tooMany", {
      count: MAX_SCHEDULE_RECIPIENTS,
    }),
    duplicateRecipient: t("console.ops.reports.schedule.blocked.duplicate"),
  };
  // The academy's time zone: the schedule's own once saved, the catalogue's for a new one.
  const timeZone = existing?.timeZone ?? catalog.data?.timeZone;
  const firstRecipient = existing?.recipients[0]?.name;

  // Who gets the email from the next run, named in the confirmation: the people picked.
  const known = new Map<string, string>([
    ...(existing?.recipients ?? []).map((r) => [r.userId, r.name] as const),
    ...(recipients.data ?? []).map((r) => [r.userId, r.name] as const),
  ]);
  const reached = new Intl.ListFormat(formatLocale, { type: "conjunction" }).format(
    d.recipientUserIds.map((rid) => known.get(rid)).filter((n): n is string => Boolean(n)),
  );
  const reportName =
    existing?.reportName ?? saved.data.find((s) => s.id === d.savedReportId)?.name ?? "";
  const asks = reachesNewPeople(d, existing);
  const confirmCopy: Record<"create" | "resume" | "widen", { title: string; label: string }> = {
    create: {
      title: t("console.ops.reports.schedule.createTitle", { name: reportName }),
      label: t("console.ops.reports.home.createSchedule"),
    },
    resume: {
      title: t("console.ops.reports.schedule.resumeTitle", { name: reportName }),
      label: t("console.ops.reports.schedule.resume"),
    },
    widen: {
      title: t("console.ops.reports.schedule.widenTitle", { name: reportName }),
      label: t("console.ops.reports.home.saveSchedule"),
    },
  };
  const confirmSpec =
    asking && asks
      ? {
          title: confirmCopy[asks].title,
          body: t("console.ops.reports.schedule.resumeBody", {
            count: d.recipientUserIds.length,
            names: reached,
          }),
          confirmLabel: confirmCopy[asks].label,
          tone: "default" as const,
        }
      : null;

  const submit = () =>
    runWithToast(
      () =>
        save.mutateAsync({
          id: existing?.id,
          savedReportId: d.savedReportId as SavedReportId,
          cadence: d.cadence as ScheduleCadence,
          weekday: d.weekday,
          dayOfMonth: d.dayOfMonth,
          hour: d.hour,
          recipientUserIds: d.recipientUserIds as Id<"user">[],
          attachCsv: d.attachCsv,
          active: d.active,
        }),
      existing
        ? t("console.ops.reports.home.scheduleSaved")
        : t("console.ops.reports.home.scheduleCreated"),
    ).then((ok) => {
      if (ok) layer.forceClose();
    });

  const formId = "report-schedule-form";
  return (
    <ResourceDrawer
      primary={{
        label: existing
          ? t("console.ops.reports.home.saveSchedule")
          : t("console.ops.reports.home.createSchedule"),
        form: formId,
        isDisabled: stop !== null,
        isPending: save.isPending,
      }}
      subtitle={t("console.ops.reports.schedule.subtitle")}
      title={existing ? existing.reportName : title}
    >
      <RouteOverlayForm
        className="space-y-6"
        id={formId}
        isDirty={dirty}
        onSubmit={() => {
          if (stop) return;
          if (asks) setAsking(true);
          else void submit();
        }}
      >
        <DrawerSection title={t("console.ops.reports.home.whatWhen")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Bound
              field={{
                name: "saved",
                label: t("console.ops.reports.home.savedReport"),
                kind: "select",
                required: true,
                options: [
                  { id: "", label: t("console.ops.reports.schedule.pickReport") },
                  ...saved.data.map((s) => ({ id: s.id, label: s.name })),
                ],
              }}
              value={d.savedReportId}
              onChange={(v) => set({ savedReportId: v as string })}
            />
            <Bound
              field={{
                name: "cadence",
                label: t("console.ops.reports.home.howOften"),
                kind: "select",
                options: [
                  { id: "weekly", label: t("console.ops.reports.home.weekly") },
                  { id: "monthly", label: t("console.ops.reports.home.monthly") },
                ],
              }}
              value={d.cadence}
              onChange={(v) => set({ cadence: v as ScheduleCadence })}
            />
            {d.cadence === "weekly" ? (
              <Bound
                field={{
                  name: "weekday",
                  label: t("console.ops.reports.home.day"),
                  kind: "select",
                  options: weekdays.map((w, i) => ({ id: String(i), label: w })),
                }}
                value={String(d.weekday)}
                onChange={(v) => set({ weekday: Number(v) })}
              />
            ) : (
              <Bound
                field={{
                  name: "dom",
                  label: t("console.ops.reports.home.dayOfMonth"),
                  kind: "number",
                  min: 1,
                  max: 28,
                }}
                value={d.dayOfMonth}
                onChange={(v) => set({ dayOfMonth: Number(v) })}
              />
            )}
            <Bound
              field={{
                name: "hour",
                label: t("console.ops.reports.home.hour"),
                description: timeZone
                  ? t("console.ops.reports.schedule.timeZone", { zone: timeZone })
                  : t("console.ops.reports.schedule.timeZoneAcademy"),
                kind: "select",
                options: Array.from({ length: 24 }, (_, h) => ({
                  id: String(h),
                  label: hourText(h, formatLocale),
                })),
              }}
              value={String(d.hour)}
              onChange={(v) => set({ hour: Number(v) })}
            />
          </div>
        </DrawerSection>
        <DrawerSection title={t("console.ops.reports.home.whoGets")}>
          <Bound
            field={{
              name: "recipients",
              label: t("console.ops.reports.home.recipients"),
              kind: "multiselect",
              options: (recipients.data ?? []).map((r) => ({
                id: r.userId,
                label: `${r.name} · ${roleLabel(r.role)}`,
              })),
            }}
            value={d.recipientUserIds}
            onChange={(v) => set({ recipientUserIds: v as string[] })}
          />
          <p className="type-small mt-2 text-muted">
            {t("console.ops.reports.home.recipientsHint")}
          </p>
          <div className="mt-3 grid gap-2">
            <Bound
              field={{
                name: "csv",
                label: t("console.ops.reports.home.attachCsv"),
                kind: "switch",
              }}
              value={d.attachCsv}
              onChange={(v) => set({ attachCsv: Boolean(v) })}
            />
            <Bound
              field={{
                name: "active",
                label: t("console.ops.reports.home.active"),
                kind: "switch",
              }}
              value={d.active}
              onChange={(v) => set({ active: Boolean(v) })}
            />
          </div>
        </DrawerSection>
        {stop ? (
          <p className="type-small text-muted" role="status">
            {reasons[stop]}
          </p>
        ) : null}
        {existing ? (
          <DrawerSection title={t("console.ops.reports.home.previewTitle")}>
            <ScheduleDigestPreview recipientName={firstRecipient} scheduleId={existing.id} />
          </DrawerSection>
        ) : null}
      </RouteOverlayForm>
      <ConfirmDialog
        isOpen={confirmSpec !== null}
        spec={confirmSpec}
        onConfirm={submit}
        onOpenChange={(open) => {
          if (!open) setAsking(false);
        }}
      />
    </ResourceDrawer>
  );
}
