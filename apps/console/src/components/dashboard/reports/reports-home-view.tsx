import type { ReportScheduleView } from "@academorix/api";
import {
  useRemoveSavedReport,
  useReportCatalog,
  useReportDigestPreview,
  useReportRecipients,
  useReportSchedules,
  useSaveReportSchedule,
  useSavedReports,
} from "@academorix/api/react";
import type { Id, ReportScheduleId, SavedReportId, ScheduleCadence } from "@academorix/domain";
import { ChartColumn, Clock, Envelope, Lock } from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { Bound } from "../commerce/kit";
import { ModuleChip, runWithToast } from "../crud";
import {
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
  useOverlayLayer,
} from "../drawer";
import { formatDate } from "../format";
import { PageShell, ViewSwitcher } from "../layout";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton } from "../ui";
import { useReportsCan } from "./kit";

/*
 * /reports — the catalog (finance reports locked for roles without `reports.finance`),
 * saved reports and scheduled email reports. /reports/schedules/new and /:id open the
 * schedule drawer; sending waits on the Resend adapter, so every schedule says so.
 */

type Tab = "reports" | "saved" | "schedules";

export function ReportsHomeView() {
  const can = useReportsCan();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab | null) ?? "reports";
  const catalog = useReportCatalog(can.view);

  if (!can.view)
    return (
      <PageShell title="Reports & exports" variant="list">
        <EmptyNote title="Your role can't see reports">Ask an owner or admin.</EmptyNote>
      </PageShell>
    );

  return (
    <PageShell
      actions={<ModuleChip module="M11" status="live" />}
      description="Every figure is worked out from the live records — registers, the ledger, enrolments and leads — when you open it."
      title="Reports & exports"
      variant="list"
    >
      <div className="space-y-6">
        <ViewSwitcher
          ariaLabel="Reports"
          options={[
            { id: "reports", label: "Reports" },
            { id: "saved", label: "Saved" },
            { id: "schedules", label: "Schedules" },
          ]}
          value={tab}
          onChange={(v) => {
            params.set("tab", v);
            setParams(params, { replace: true });
          }}
        />
        {tab === "reports" ? (
          catalog.isError ? (
            <ErrorNote error={catalog.error} onRetry={() => void catalog.refetch()} />
          ) : !catalog.data ? (
            <RowsSkeleton rows={6} />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <li>
                <ReportCard
                  description="Rate, trend, streaks, lateness, no-shows, RSVP vs actual and the drop-out risk list."
                  href="/attendance/analytics"
                  title="Attendance analytics"
                />
              </li>
              {catalog.data.reports
                .filter((r) => r.key !== "attendance")
                .map((r) => (
                  <li key={r.key}>
                    <ReportCard
                      description={r.description}
                      href={r.available ? `/reports/${r.key}` : null}
                      locked={r.reason}
                      title={r.title}
                    />
                  </li>
                ))}
              <li>
                <ReportCard
                  description="Revenue recognised, refunds, expenses and payroll per branch — from the ledger."
                  href={can.finance ? "/finance/overview" : null}
                  locked={can.finance ? null : "Finance reports are for owners, admins and finance"}
                  title="Profit & loss"
                />
              </li>
            </ul>
          )
        ) : tab === "saved" ? (
          <SavedList />
        ) : (
          <ScheduleList canSchedule={can.export} />
        )}
      </div>
    </PageShell>
  );
}

function ReportCard({
  title,
  description,
  href,
  locked,
}: {
  title: string;
  description: string;
  href: string | null;
  locked?: string | null;
}) {
  const body = (
    <Card className="h-full p-4 transition-colors hover:bg-surface-secondary">
      <div className="flex items-start gap-3">
        {locked ? (
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        ) : (
          <ChartColumn aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        )}
        <div className="min-w-0">
          <p className="font-semibold">{title}</p>
          <p className="type-small mt-1 text-muted">{locked ?? description}</p>
        </div>
      </div>
    </Card>
  );
  return href ? (
    <Link
      className="block h-full rounded-[var(--radius)] focus-visible:ring-2 focus-visible:ring-focus"
      to={href}
    >
      {body}
    </Link>
  ) : (
    <div aria-disabled className="h-full opacity-70">
      {body}
    </div>
  );
}

function SavedList() {
  const q = useSavedReports();
  const remove = useRemoveSavedReport();
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton rows={4} />;
  if (q.data.length === 0)
    return (
      <EmptyNote title="No saved reports yet">
        Open a report, set the filters and press Save.
      </EmptyNote>
    );
  return (
    <Panel bodyClassName="px-0 pb-0" title="Saved reports">
      <ul className="divide-y divide-separator">
        {q.data.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <Link
                className="font-semibold text-link underline-offset-4 hover:underline"
                to={
                  s.key === "attendance"
                    ? "/attendance/analytics"
                    : `/reports/${s.key}?saved=${s.id}`
                }
              >
                {s.name}
              </Link>
              <p className="type-small text-muted">
                {s.mine ? "Yours" : `By ${s.ownerName}`} · {s.shared ? "Shared" : "Only you"} ·
                saved {formatDate(s.createdAt.slice(0, 10))}
                {s.schedules ? ` · ${s.schedules} schedule${s.schedules === 1 ? "" : "s"}` : ""}
              </p>
            </div>
            <div className="flex gap-2">
              <Link
                className="type-small inline-flex items-center gap-1 text-link underline-offset-4 hover:underline"
                to={`/reports/schedules/new?saved=${s.id}`}
              >
                <Clock aria-hidden className="size-3.5" />
                Schedule
              </Link>
              {s.mine ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() =>
                    void runWithToast(
                      () => remove.mutateAsync({ id: s.id }),
                      "Saved report removed",
                    )
                  }
                >
                  Remove
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function ScheduleList({ canSchedule }: { canSchedule: boolean }) {
  const q = useReportSchedules();
  const navigate = useNavigate();
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton rows={4} />;
  return (
    <Panel
      action={
        canSchedule ? (
          <Button size="sm" onPress={() => void navigate("/reports/schedules/new")}>
            New schedule
          </Button>
        ) : undefined
      }
      bodyClassName="px-0 pb-0"
      description="Email delivery waits on the Resend adapter — schedules are saved and previewable, nothing is sent yet."
      title="Scheduled email reports"
    >
      {q.data.length === 0 ? (
        <EmptyNote title="No schedules yet" />
      ) : (
        <ul className="divide-y divide-separator">
          {q.data.map((s) => (
            <ScheduleRow key={s.id} s={s} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ScheduleRow({ s }: { s: ReportScheduleView }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <Link
          className="font-semibold text-link underline-offset-4 hover:underline"
          to={`/reports/schedules/${s.id}`}
        >
          {s.reportName}
        </Link>
        <p className="type-small text-muted">
          {s.summary} · to {s.recipients.map((r) => r.name).join(", ")}
          {s.attachCsv ? " · CSV attached" : ""}
        </p>
        {s.lastOutcome ? <p className="type-small text-warning">{s.lastOutcome}</p> : null}
      </div>
      <Chip color={s.active ? "success" : "default"} size="sm" variant="soft">
        <Chip.Label>
          {s.active && s.nextRunAt
            ? `Next ${new Date(s.nextRunAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}`
            : "Paused"}
        </Chip.Label>
      </Chip>
    </li>
  );
}

// --- schedule drawer ------------------------------------------------------------------------

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function ScheduleRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Report schedule" prev="/reports?tab=schedules" size="lg">
      <ScheduleDrawer id={id && id !== "new" ? (id as ReportScheduleId) : null} />
    </RouteDrawer>
  );
}

function ScheduleDrawer({ id }: { id: ReportScheduleId | null }) {
  const can = useReportsCan();
  const [params] = useSearchParams();
  const saved = useSavedReports();
  const schedules = useReportSchedules();
  const recipients = useReportRecipients(can.export);
  const save = useSaveReportSchedule();
  const existing = id ? schedules.data?.find((s) => s.id === id) : undefined;
  const [draft, setDraft] = useState<{
    savedReportId: string;
    cadence: ScheduleCadence;
    weekday: number;
    dayOfMonth: number;
    hour: number;
    recipientUserIds: string[];
    attachCsv: boolean;
    active: boolean;
  } | null>(null);
  const initial = {
    savedReportId: existing?.savedReportId ?? params.get("saved") ?? saved.data?.[0]?.id ?? "",
    cadence: existing?.cadence ?? "weekly",
    weekday: existing?.weekday ?? 1,
    dayOfMonth: existing?.dayOfMonth ?? 1,
    hour: existing?.hour ?? 7,
    recipientUserIds: [...(existing?.recipientUserIds ?? [])],
    attachCsv: existing?.attachCsv ?? false,
    active: existing?.active ?? true,
  };
  const d = draft ?? initial;
  /** Unsaved edits: closing (×, Cancel, Esc, backdrop) or navigating away asks first. */
  const isDirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(initial);
  const layer = useOverlayLayer();
  const set = (p: Partial<typeof d>) => setDraft({ ...d, ...p });
  const preview = useReportDigestPreview(existing ? existing.id : null);

  if (!can.export)
    return (
      <ResourceDrawer title="Schedule a report">
        <EmptyNote title="Your role can't schedule reports" />
      </ResourceDrawer>
    );
  if (saved.isPending || schedules.isPending)
    return (
      <ResourceDrawer title="Schedule a report">
        <RowsSkeleton />
      </ResourceDrawer>
    );
  if (id && !existing)
    return (
      <ResourceDrawer title="Schedule">
        <EmptyNote title="Schedule not found" />
      </ResourceDrawer>
    );
  if (!saved.data?.length)
    return (
      <ResourceDrawer title="Schedule a report">
        <EmptyNote title="Save a report first">
          A schedule sends a saved report — open one, set its filters and press Save.
        </EmptyNote>
      </ResourceDrawer>
    );

  const formId = "report-schedule-form";
  return (
    <ResourceDrawer
      primary={{
        label: existing ? "Save schedule" : "Create schedule",
        form: formId,
        isPending: save.isPending,
      }}
      subtitle="Sent from the academy's time zone. Email delivery waits on the Resend adapter."
      title={existing ? existing.reportName : "Schedule a report"}
    >
      <RouteOverlayForm
        className="space-y-6"
        id={formId}
        isDirty={isDirty}
        onSubmit={() => {
          void runWithToast(
            () =>
              save.mutateAsync({
                id: existing?.id,
                savedReportId: d.savedReportId as SavedReportId,
                cadence: d.cadence,
                weekday: d.weekday,
                dayOfMonth: d.dayOfMonth,
                hour: d.hour,
                recipientUserIds: d.recipientUserIds as Id<"user">[],
                attachCsv: d.attachCsv,
                active: d.active,
              }),
            existing ? "Schedule saved" : "Schedule created",
          ).then((ok) => {
            if (ok) layer.forceClose();
          });
        }}
      >
        <DrawerSection title="What and when">
          <div className="grid gap-3 sm:grid-cols-2">
            <Bound
              field={{
                name: "saved",
                label: "Saved report",
                kind: "select",
                options: saved.data.map((s) => ({ id: s.id, label: s.name })),
              }}
              value={d.savedReportId}
              onChange={(v) => set({ savedReportId: v as string })}
            />
            <Bound
              field={{
                name: "cadence",
                label: "How often",
                kind: "select",
                options: [
                  { id: "weekly", label: "Weekly" },
                  { id: "monthly", label: "Monthly" },
                ],
              }}
              value={d.cadence}
              onChange={(v) => set({ cadence: v as ScheduleCadence })}
            />
            {d.cadence === "weekly" ? (
              <Bound
                field={{
                  name: "weekday",
                  label: "Day",
                  kind: "select",
                  options: WEEKDAYS.map((w, i) => ({ id: String(i), label: w })),
                }}
                value={String(d.weekday)}
                onChange={(v) => set({ weekday: Number(v) })}
              />
            ) : (
              <Bound
                field={{
                  name: "dom",
                  label: "Day of the month (1–28)",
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
                label: "Hour",
                kind: "select",
                options: Array.from({ length: 24 }, (_, h) => ({
                  id: String(h),
                  label: `${String(h).padStart(2, "0")}:00`,
                })),
              }}
              value={String(d.hour)}
              onChange={(v) => set({ hour: Number(v) })}
            />
          </div>
        </DrawerSection>
        <DrawerSection title="Who gets it">
          <Bound
            field={{
              name: "recipients",
              label: "Recipients",
              kind: "multiselect",
              options: (recipients.data ?? []).map((r) => ({
                id: r.userId,
                label: `${r.name} · ${r.role.replace(/_/g, " ")}`,
              })),
            }}
            value={d.recipientUserIds}
            onChange={(v) => set({ recipientUserIds: v as string[] })}
          />
          <p className="type-small mt-2 text-muted">
            Only people whose role can open the report can receive it; finance reports go to owners,
            admins and finance only.
          </p>
          <div className="mt-3 grid gap-2">
            <Bound
              field={{ name: "csv", label: "Attach the table as CSV", kind: "switch" }}
              value={d.attachCsv}
              onChange={(v) => set({ attachCsv: Boolean(v) })}
            />
            <Bound
              field={{ name: "active", label: "Active", kind: "switch" }}
              value={d.active}
              onChange={(v) => set({ active: Boolean(v) })}
            />
          </div>
        </DrawerSection>
        {existing ? (
          <DrawerSection title="Preview of the next email">
            {preview.isError ? (
              <ErrorNote error={preview.error} />
            ) : !preview.data ? (
              <RowsSkeleton rows={3} />
            ) : (
              <div className="space-y-2 rounded-md border border-separator p-3 text-sm">
                <p className="inline-flex items-center gap-1.5 font-semibold">
                  <Envelope aria-hidden className="size-4" />
                  {preview.data.reportTitle}
                </p>
                <p className="type-small text-muted">{preview.data.scopeLabel}</p>
                <ul className="type-small grid grid-cols-2 gap-1">
                  {preview.data.highlights.map((h) => (
                    <li key={h.label}>
                      <span className="text-muted">{h.label}: </span>
                      <span className="type-data">{h.value}</span>
                    </li>
                  ))}
                </ul>
                <p className="type-small text-muted">
                  {preview.data.preview.rows.length} of {preview.data.totalRows} rows shown ·{" "}
                  {preview.data.csv
                    ? `CSV attached (${preview.data.csv.filename})`
                    : "no attachment"}{" "}
                  · not sent — waiting on the email provider
                </p>
              </div>
            )}
          </DrawerSection>
        ) : null}
      </RouteOverlayForm>
    </ResourceDrawer>
  );
}
