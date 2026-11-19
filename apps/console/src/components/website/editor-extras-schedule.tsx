import { isApiError, type SiteEditorV2View } from "@academorix/api";
import {
  useCancelSiteSchedule,
  useIncludeInSiteSchedule,
  usePublishSiteV2,
  useRestoreSiteSchedule,
  useSetSiteSchedule,
  useSiteSchedule,
} from "@academorix/api/react";
import {
  SITE_SCHEDULE_MAX_DAYS,
  SITE_SCHEDULE_ZONE,
  siteChanges,
  siteScheduleInstant,
  siteScheduleProblem,
  siteScheduleWall,
  type SiteDocumentV2,
  type SiteLocale,
  type SiteScheduleWire,
} from "@academorix/domain";
import { Clock } from "@gravity-ui/icons";
import { Button, Label } from "@heroui/react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { ClockField, DayField, Notice, notify, StatusChip } from "@/components/platform";
import { useI18n, useT } from "@/lib/i18n";

import { ChangeList } from "./change-list";
import { PublishConfirm } from "./publish-confirm";
import { setPublishRefused } from "./publish-result";
import { usePublishRefusals } from "./use-publish-refusal";
import { changeLines } from "./publish-model";
import { publishOutcome } from "./website-model";
import { EditorSegment } from "./editor-bits";

/*
 * Scheduled publishing in the Website editor (canvas EditorSchedule). A schedule publishes the
 * draft as it was when scheduled; later changes wait unless the person includes them; cancelling
 * is undone from the toast. Times are chosen and shown in Dubai time (GST), whole minutes, 2
 * minutes to 90 days ahead (the server checks again). Owners and admins only, as Publish.
 *
 *   SchedulePublishDialog   the Publish dialog with "When: Now / At a set time", Date and Time
 *   ScheduleWhen            the same fields, for the editor's own Publish dialog to host
 *   ScheduleTopBarItems     "Scheduled · Mon 16 Nov, 08:00", Edit schedule, Cancel schedule
 *   ScheduleNotices         "Draft changed after scheduling" (Include them) and "didn't run"
 *   ScheduleActivity        the Activity rows: Scheduled the publish, Published on schedule
 */

// --- the dialog's open state, shared by the top bar items and the notices -------------------------

type When = "now" | "later";
let dialog: { open: boolean; when: When } = { open: false, when: "later" };
const subs = new Set<() => void>();
export function openScheduleDialog(when: When = "later"): void {
  dialog = { open: true, when };
  for (const f of subs) f();
}
function closeScheduleDialog(): void {
  dialog = { ...dialog, open: false };
  for (const f of subs) f();
}
function useScheduleDialog() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => dialog,
    () => dialog,
  );
}

// --- words ---------------------------------------------------------------------------------------

/** "Mon 16 Nov, 08:00" (short) or "Mon 16 Nov 2026, 08:00" (long), always in Dubai time. */
export function useScheduleTime() {
  // `formatLocale` carries the member's digits choice (Latin by default), never the bare language.
  const { formatLocale } = useI18n();
  return (iso: string, long = false) =>
    new Intl.DateTimeFormat(formatLocale, {
      timeZone: SITE_SCHEDULE_ZONE,
      weekday: "short",
      day: "numeric",
      month: "short",
      ...(long ? { year: "numeric" } : {}),
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(iso));
}

/** "08:00" in Dubai time. */
const wallTime = (iso: string) => siteScheduleWall(new Date(iso)).time;

/** Cancel the waiting schedule, with "Undo cancel" in the toast. */
function useCancelWithUndo() {
  const t = useT();
  const cancel = useCancelSiteSchedule();
  const restore = useRestoreSiteSchedule();
  return {
    pending: cancel.isPending,
    run: () =>
      cancel.mutate(
        {},
        {
          onSuccess: (view) => {
            const id = view.schedule?.id;
            notify.info(t("console.website.schedule.cancelled"), {
              action: id
                ? {
                    label: t("console.website.schedule.undoCancel"),
                    onPress: () => restore.mutate({ id }, { onError: (e) => notify.apiError(e) }),
                  }
                : undefined,
            });
          },
          onError: (e) => notify.apiError(e),
        },
      ),
  };
}

// --- the fields ----------------------------------------------------------------------------------

export interface ScheduleWhenValue {
  when: When;
  /** "YYYY-MM-DD" in Dubai. */
  date: string;
  /** "HH:MM" in Dubai. */
  time: string;
}

/** The first time offered: the next whole hour at least an hour away, in Dubai. */
export function defaultScheduleValue(now = new Date()): ScheduleWhenValue {
  const d = new Date(now.getTime() + 60 * 60_000);
  d.setUTCMinutes(0, 0, 0);
  d.setUTCHours(d.getUTCHours() + 1);
  return { when: "later", ...siteScheduleWall(d) };
}

/** Why the chosen time is refused, in the member's words, or null. */
export function useScheduleProblem(v: ScheduleWhenValue): string | null {
  const t = useT();
  if (v.when === "now") return null;
  const at = siteScheduleInstant(v.date, v.time);
  if (!at) return t("console.website.schedule.problem.choose");
  const p = siteScheduleProblem(at);
  if (!p) return null;
  if (p.includes("2 minutes")) return t("console.website.schedule.problem.soon");
  if (p.includes("90 days")) return t("console.website.schedule.problem.far");
  return t("console.website.schedule.problem.choose");
}

/** "When: Now / At a set time", then Date and Time and the Dubai line. */
export function ScheduleWhen({
  value,
  onChange,
}: {
  value: ScheduleWhenValue;
  onChange: (v: ScheduleWhenValue) => void;
}) {
  const t = useT();
  const problem = useScheduleProblem(value);
  // The days offered, taken once per mount (today to 90 days ahead, in Dubai).
  const [{ today, last }] = useState(() => {
    const now = Date.now();
    return {
      today: siteScheduleWall(new Date(now)).date,
      last: siteScheduleWall(new Date(now + SITE_SCHEDULE_MAX_DAYS * 86_400_000)).date,
    };
  });
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <Label>{t("console.website.schedule.when")}</Label>
        <EditorSegment<When>
          ariaLabel={t("console.website.schedule.when")}
          options={[
            { id: "now", label: t("console.website.schedule.now") },
            { id: "later", label: t("console.website.schedule.later") },
          ]}
          value={value.when}
          onChange={(when) => onChange({ ...value, when })}
        />
      </div>
      {value.when === "later" ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <DayField
              isInvalid={!!problem}
              label={t("console.website.schedule.date")}
              maxValue={last}
              minValue={today}
              value={value.date}
              onChange={(date) => onChange({ ...value, date })}
            />
            <ClockField
              isInvalid={!!problem}
              label={t("console.website.schedule.time")}
              value={value.time}
              onChange={(time) => onChange({ ...value, time })}
            />
          </div>
          {problem ? (
            <p className="type-small text-danger" role="alert">
              {problem}
            </p>
          ) : null}
          <p className="type-caption text-muted">{t("console.website.schedule.zone")}</p>
        </>
      ) : null}
    </div>
  );
}

// --- the dialog ----------------------------------------------------------------------------------

/**
 * The Publish dialog with a set time (board "Choose a time"): what changes, When, Date and Time,
 * "Schedule publish". Opened by "Edit schedule" (the waiting time filled in) and by "Publish now"
 * on a schedule that didn't run (When: Now). The editor's own Publish dialog hosts `ScheduleWhen`
 * for a first schedule.
 */
export function SchedulePublishDialog({
  doc,
  view,
  version,
  saved,
  lang,
  siteHost,
  onConflict,
  onConfirmBeta,
  onPublished,
}: {
  doc: SiteDocumentV2;
  view: SiteEditorV2View;
  version: number;
  /** Everything is saved, so `version` is current (a Beta confirmation waits for it). */
  saved: boolean;
  lang: SiteLocale;
  siteHost?: string | null;
  onConflict: () => void;
  /** Write the confirmation of the Beta languages the server named on the draft. */
  onConfirmBeta: (locales: SiteLocale[]) => void;
  onPublished: () => void;
}) {
  const t = useT();
  const refusals = usePublishRefusals({ doc, lang, version, saved, onConfirmBeta });
  const state = useScheduleDialog();
  const schedule = useSiteSchedule();
  const set = useSetSiteSchedule();
  const cancel = useCancelSiteSchedule();
  const publish = usePublishSiteV2();
  const waiting = schedule.data?.schedule?.status === "scheduled" ? schedule.data.schedule : null;
  const [value, setValue] = useState<ScheduleWhenValue>(defaultScheduleValue);
  const problem = useScheduleProblem(value);

  // Each opening starts from the waiting time (Edit schedule) or the next whole hour.
  useEffect(() => {
    if (!state.open) return;
    setValue(
      waiting
        ? { when: state.when, ...siteScheduleWall(new Date(waiting.runAt)) }
        : { ...defaultScheduleValue(), when: state.when },
    );
    // Only on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open]);

  const lines = changeLines(siteChanges(view.published, doc), view.published, doc);
  const count = lines.length;

  const run = async () => {
    if (value.when === "later") {
      const at = siteScheduleInstant(value.date, value.time);
      if (!at || problem) {
        notify.warning(problem ?? t("console.website.schedule.problem.choose"));
        throw new Error("schedule");
      }
    }
    return attempt(version);
  };

  const attempt = async (v: number): Promise<void> => {
    try {
      if (value.when === "now") {
        const r = await publish.mutateAsync({ version: v });
        const o = publishOutcome(r.result, (key, values) => t.dynamic(key, key, values));
        setPublishRefused(null);
        notify[o.tone](o.message);
        if (r.result.site === "ok" && waiting) await cancel.mutateAsync({});
        if (r.result.site === "ok" || r.result.brand === "ok") onPublished();
      } else {
        const at = siteScheduleInstant(value.date, value.time)!;
        const out = await set.mutateAsync({ runAt: at.toISOString(), version: v });
        setPublishRefused(null);
        notify.success(
          t("console.website.schedule.set", {
            when: out.schedule ? wallTime(out.schedule.runAt) : value.time,
          }),
        );
      }
    } catch (e) {
      if (isApiError(e, "aborted")) onConflict();
      // The refusal in words (and the Beta question); anything else is the generic error toast.
      else if (refusals.refuse(e, attempt)) return;
      else notify.apiError(e);
      throw e;
    }
  };

  return (
    <>
      <PublishConfirm
        isOpen={state.open}
        size="md"
        spec={
          state.open
            ? {
                title: t("console.website.publish.title"),
                subtitle: siteHost ?? undefined,
                body: (
                  <div className="grid gap-4">
                    <div className="grid gap-1.5">
                      <b className="type-small">{t("console.website.schedule.changes")}</b>
                      {lines.length ? (
                        <ChangeList
                          doc={doc}
                          lang={lang}
                          lines={lines}
                          published={view.published}
                        />
                      ) : (
                        <p className="type-small">{t("console.website.publish.nothing")}</p>
                      )}
                    </div>
                    <ScheduleWhen value={value} onChange={setValue} />
                  </div>
                ),
                footerNote: t("console.website.publish.audited"),
                cancelLabel: t("console.drawer.cancel"),
                confirmLabel:
                  value.when === "now"
                    ? t("console.website.schedule.publishNow", { count })
                    : t("console.website.schedule.schedulePublish"),
                tone: "accent",
                waiting: value.when === "later" && !!problem,
                waitingLabel: t("console.website.schedule.schedulePublish"),
              }
            : null
        }
        onConfirm={run}
        onOpenChange={(open) => (open ? openScheduleDialog(state.when) : closeScheduleDialog())}
      />
      {refusals.dialog}
    </>
  );
}

// --- the top bar ---------------------------------------------------------------------------------

/** "Scheduled · Mon 16 Nov, 08:00", Edit schedule and Cancel schedule (nothing when none waits). */
export function ScheduleTopBarItems() {
  const t = useT();
  const schedule = useSiteSchedule();
  const time = useScheduleTime();
  const cancel = useCancelWithUndo();
  const s = schedule.data?.schedule;
  if (!s || s.status !== "scheduled") return null;
  return (
    <span className="flex flex-wrap items-center gap-2" data-testid="schedule-top-bar">
      <StatusChip
        icon={Clock}
        label={t("console.website.schedule.chip", { when: time(s.runAt) })}
        tone="accent"
      />
      <Button size="sm" variant="ghost" onPress={() => openScheduleDialog("later")}>
        {t("console.website.schedule.edit")}
      </Button>
      <Button isPending={cancel.pending} size="sm" variant="tertiary" onPress={cancel.run}>
        {t("console.website.schedule.cancel")}
      </Button>
    </span>
  );
}

// --- notices -------------------------------------------------------------------------------------

/**
 * Under the top bar: the draft changed after scheduling ("You changed 2 things since scheduling.
 * They are not in the 08:00 publish." with Include them), and a schedule that didn't run ("At
 * 08:00 the website was offline, so nothing was published. Your draft is safe." with Publish
 * now). The second shows until a new schedule is set or the person publishes.
 */
export function ScheduleNotices({
  version,
  onConflict,
}: {
  /** The draft version the editor holds (Include them takes it). */
  version: number;
  onConflict: () => void;
}) {
  const t = useT();
  const schedule = useSiteSchedule();
  const include = useIncludeInSiteSchedule();
  const view = schedule.data;
  const s = view?.schedule;
  if (!view || !s) return null;

  if (s.status === "scheduled" && view.drift > 0)
    return (
      <Notice
        actions={
          <Button
            isPending={include.isPending}
            size="sm"
            variant="ghost"
            onPress={() =>
              include.mutate(
                { version },
                {
                  onSuccess: () => notify.success(t("console.website.schedule.included")),
                  onError: (e) => (isApiError(e, "aborted") ? onConflict() : notify.apiError(e)),
                },
              )
            }
          >
            {t("console.website.schedule.include")}
          </Button>
        }
        kind="warning"
        layout="banner"
        title={t("console.website.schedule.driftTitle")}
      >
        {t("console.website.schedule.drift", { count: view.drift, time: wallTime(s.runAt) })}{" "}
        <span className="text-muted">
          {t("console.website.schedule.driftKeeps", { when: wallTime(s.runAt) })}
        </span>
      </Notice>
    );

  if (s.status === "failed")
    return (
      <Notice
        actions={
          <Button size="sm" variant="ghost" onPress={() => openScheduleDialog("now")}>
            {t("console.website.schedule.publishNowAction")}
          </Button>
        }
        kind="danger"
        layout="banner"
        title={t("console.website.schedule.failedTitle")}
      >
        {s.failure === "offline"
          ? t("console.website.schedule.failedOffline", { time: wallTime(s.runAt) })
          : t("console.website.schedule.failedError", { time: wallTime(s.runAt) })}
        {s.emailed ? (
          <span className="block type-caption">{t("console.website.schedule.emailed")}</span>
        ) : null}
      </Notice>
    );

  return null;
}

// --- activity ------------------------------------------------------------------------------------

/** The Activity rows for scheduled publishing, newest first (board "It ran"). */
export function ScheduleActivity() {
  const t = useT();
  const schedule = useSiteSchedule();
  const time = useScheduleTime();
  const rows = (schedule.data?.history ?? []).flatMap(
    (s): { key: string; s: SiteScheduleWire; ran: boolean }[] =>
      s.ranAt
        ? [
            { key: `${s.id}:ran`, s, ran: true },
            { key: `${s.id}:set`, s, ran: false },
          ]
        : [{ key: `${s.id}:set`, s, ran: false }],
  );
  if (!rows.length) return null;
  return (
    <ul aria-label={t("console.website.schedule.activity")} className="m-0 list-none p-0">
      {rows.map(({ key, s, ran }) => (
        <li key={key} className="flex items-start gap-3 border-t border-separator py-2.5">
          {ran ? (
            <span
              aria-label={t("console.website.schedule.scheduleIcon")}
              className="grid size-8 shrink-0 place-items-center rounded-control bg-surface-tertiary"
              role="img"
            >
              <Clock aria-hidden className="size-4" />
            </span>
          ) : (
            <StaffAvatar
              className="size-8 shrink-0"
              name={s.setBy ?? t("console.website.schedule.someone")}
              role="admin"
              seed={s.setById}
              shape="circle"
              userId={s.setById}
            />
          )}
          <span className="grid min-w-0 flex-1 gap-1">
            <b className="type-small">
              {ran
                ? s.status === "published"
                  ? t("console.website.schedule.ranTitle")
                  : t("console.website.schedule.failedTitle")
                : t("console.website.schedule.setTitle")}
            </b>
            <span className="type-caption text-muted">
              {ran
                ? t("console.website.schedule.ranLine", {
                    when: time(s.runAt, true),
                    who: s.setBy ?? t("console.website.schedule.someone"),
                    count: s.changes,
                  })
                : time(s.setAt, true)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
