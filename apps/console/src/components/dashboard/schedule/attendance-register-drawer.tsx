import type { EventSummary } from "@academorix/api";
import {
  useAttendance,
  useRejectAttendance,
  useSaveAttendance,
  useTeam,
} from "@academorix/api/react";
import { fullName, type AttendanceMark, type AttendanceStatus } from "@academorix/domain";
import { Button, Input, TextField } from "@heroui/react";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { clsx } from "clsx";
import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";

import { SummariseChip, useAssistantContext } from "../assistant";
import { errorText } from "../commerce/kit";
import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { ReasonDialog } from "../reason-dialog";
import { formatShortDate, formatTime, formatTimeRange } from "../format";
import { useHolds } from "@/lib/access";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * An attendance register for one session: the team's roster, one status per athlete,
 * "Save draft" or "Submit". Coaches take attendance for their own teams only (the server
 * checks `attendance.take` with the own-teams condition).
 */

const STATUSES = [
  {
    id: "present",
    label: "console.ops.schedule.attendance.present",
    short: "console.ops.schedule.attendance.presentShort",
  },
  {
    id: "late",
    label: "console.ops.schedule.attendance.late",
    short: "console.ops.schedule.attendance.lateShort",
  },
  {
    id: "absent",
    label: "console.ops.schedule.attendance.absent",
    short: "console.ops.schedule.attendance.absentShort",
  },
  {
    id: "excused",
    label: "console.ops.schedule.attendance.excused",
    short: "console.ops.schedule.attendance.excusedShort",
  },
] as const satisfies readonly { id: AttendanceStatus; label: string; short: string }[];

/** The server opens a register 30 minutes before the start (`OPENS_BEFORE_MS`, attendance/api.ts). */
const OPENS_BEFORE_MS = 30 * 60_000;
const needsReason = (s: AttendanceStatus | undefined) => s === "absent" || s === "excused";

export function AttendanceRegisterDrawer({
  session,
  onClose,
}: {
  session: EventSummary | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.ops.schedule.attendance.register")}
      isOpen={session !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {session ? <Register session={session} /> : null}
    </OverlaySheet>
  );
}

function sameMarks<V>(a: Record<string, V>, b: Record<string, V>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

function Register({ session }: { session: EventSummary }) {
  const t = useT();
  const sheet = useAttendance(session.event.id);
  const team = useTeam(session.team.id);
  const save = useSaveAttendance();
  const reject = useRejectAttendance();
  const [sendingBack, setSendingBack] = useState(false);
  // Conditions allowed: a coach takes his own teams' registers (the server checks the team).
  const canTake = useHolds()("attendance.take");
  const layer = useOverlayLayer();
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  /** The marks as last loaded or saved — unsaved edits are a difference from these. */
  const [baseline, setBaseline] = useState<Record<string, AttendanceStatus>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [baseNotes, setBaseNotes] = useState<Record<string, string>>({});
  useAssistantContext({
    kind: "register",
    recordId: session.event.id,
    label: `${session.team.name} · ${formatShortDate(session.event.startsAt)}`,
  });

  useEffect(() => {
    if (!sheet.data) return;
    // A suggested "absent" (no RSVP reply) is not a mark: the coach marks it, or "Mark the rest present".
    const loaded = Object.fromEntries(
      sheet.data.marks
        .filter((m) => !(m.prefilled && m.status === "absent"))
        .map((m) => [m.athleteId, m.status]),
    );
    const loadedNotes = Object.fromEntries(
      sheet.data.marks.filter((m) => m.note).map((m) => [m.athleteId, m.note!]),
    );
    setMarks(loaded);
    setBaseline(loaded);
    setNotes(loadedNotes);
    setBaseNotes(loadedNotes);
  }, [sheet.data]);

  // Closing (×, Esc, backdrop) with unsaved marks asks "Discard unsaved changes?" first.
  const isDirty = !sameMarks(marks, baseline) || !sameMarks(notes, baseNotes);
  const { setDirty } = layer;
  useEffect(() => setDirty(isDirty), [isDirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  const roster = team.data?.roster ?? [];
  const submitted = sheet.data?.state === "submitted" || sheet.data?.state === "confirmed";
  const done = roster.filter((r) => marks[r.athlete.id]).length;
  // The server decides who may send a register back (head coach / manager), only from submitted.
  const canSendBack = sheet.data?.state === "submitted" && sheet.data.canConfirm === true;
  const sentBackNote = sheet.data?.state === "draft" ? (sheet.data.rejectReason ?? null) : null;
  // Before the window the register is read-only (the server refuses saves until then).
  const opensAt = Date.parse(session.event.startsAt) - OPENS_BEFORE_MS;
  const notOpen = opensAt > Date.now();
  const readOnly = submitted || !canTake || notOpen;

  const write = (submit: boolean) => {
    if (!sheet.data) return;
    const out: AttendanceMark[] = roster
      .filter((r) => marks[r.athlete.id])
      .map((r) => ({
        athleteId: r.athlete.id,
        status: marks[r.athlete.id]!,
        method: "manual",
        note: needsReason(marks[r.athlete.id]) ? notes[r.athlete.id]?.trim() || null : null,
      }));
    const sent = { ...marks };
    const sentNotes = { ...notes };
    save.mutate(
      {
        idempotencyKey: crypto.randomUUID(),
        eventId: session.event.id,
        marks: out,
        version: sheet.data.version,
        submit,
      },
      {
        onSuccess: (next) => {
          notify.success(
            submit
              ? t("console.ops.schedule.attendance.submitted")
              : t("console.ops.schedule.attendance.draftSaved"),
          );
          // Marks for athletes who left the roster since it was opened are skipped (CXF-010).
          if (next.skipped?.length) {
            const names = next.skipped.map((id) => {
              const r = roster.find((x) => x.athlete.id === id);
              return r ? fullName(r.athlete) : id;
            });
            notify.warning(
              t("console.ops.schedule.attendance.skipped", { names: names.join(", ") }),
            );
            void team.refetch();
          }
          setBaseline(sent);
          setBaseNotes(sentNotes);
          if (submit) layer.forceClose();
        },
        onError: (e) => notify.danger(errorText(e)),
      },
    );
  };

  const error = sheet.error ?? team.error;
  return (
    <ResourceDrawer
      meta={<SummariseChip prompt={t("console.ops.schedule.attendance.summarise")} />}
      primary={
        canTake
          ? {
              label: t("console.ops.schedule.attendance.submit"),
              onPress: () => write(true),
              isPending: save.isPending,
              isDisabled: readOnly || !roster.length || done < roster.length,
            }
          : undefined
      }
      secondary={[
        ...(canTake
          ? [
              {
                label: t("console.ops.schedule.attendance.saveDraft"),
                onPress: () => write(false),
                isDisabled: readOnly || save.isPending,
              },
            ]
          : []),
        ...(canSendBack
          ? [
              {
                label: t("console.ops.schedule.attendance.sendBack"),
                variant: "danger-soft" as const,
                onPress: () => setSendingBack(true),
              },
            ]
          : []),
      ]}
      subtitle={`${formatShortDate(session.event.startsAt)} · ${formatTimeRange(session.event.startsAt, session.event.endsAt)} · ${t("console.ops.schedule.attendance.marked", { done, total: roster.length })}`}
      title={t("console.ops.schedule.attendance.title", { team: session.team.name })}
    >
      {error ? (
        <ErrorNote
          error={error}
          onRetry={() => {
            void sheet.refetch();
            void team.refetch();
          }}
        />
      ) : !sheet.data || !team.data ? (
        <RowsSkeleton label={t("console.ops.schedule.attendance.loading")} rows={6} />
      ) : (
        <div className="space-y-3">
          {sentBackNote ? (
            <p
              className="type-small rounded-md bg-danger-soft px-3 py-2 text-danger-soft-foreground"
              role="status"
            >
              {t("console.ops.schedule.attendance.needsCorrection", { reason: sentBackNote })}
            </p>
          ) : null}
          {submitted ? (
            <p className="type-small rounded-md bg-surface-secondary px-3 py-2">
              {t("console.ops.schedule.attendance.locked")}
            </p>
          ) : notOpen && canTake ? (
            <p className="type-small rounded-md bg-surface-secondary px-3 py-2" role="status">
              {t("console.ops.schedule.attendance.opensAt", {
                time: formatTime(new Date(opensAt).toISOString()),
              })}
            </p>
          ) : canTake ? (
            <Button
              className="min-h-11 sm:min-h-9"
              size="sm"
              variant="secondary"
              onPress={() =>
                setMarks((m) => ({
                  ...Object.fromEntries(roster.map((r) => [r.athlete.id, "present" as const])),
                  ...m,
                }))
              }
              isDisabled={done === roster.length}
            >
              {t("console.ops.schedule.attendance.markRest")}
            </Button>
          ) : null}
          {roster.length === 0 ? (
            <EmptyState
              className="py-6"
              pictogram="athlete"
              title={t("console.ops.schedule.attendance.emptyRoster")}
              why={t("console.ops.schedule.attendance.emptyRosterWhy")}
            />
          ) : (
            <ul
              className="divide-y divide-separator"
              aria-label={t("console.ops.schedule.attendance.athletes")}
            >
              {roster.map((r) => {
                const name = fullName(r.athlete);
                const status = marks[r.athlete.id];
                return (
                  <li
                    key={r.athlete.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <span className="min-w-0 truncate font-medium">{name}</span>
                    <div
                      aria-label={t("console.ops.schedule.attendance.for", { name })}
                      className="flex gap-1"
                      role="group"
                    >
                      {STATUSES.map((s) => {
                        const on = status === s.id;
                        return (
                          <button
                            key={s.id}
                            aria-label={`${t(s.label)}: ${name}`}
                            aria-pressed={on}
                            className={clsx(
                              "grid size-11 place-items-center rounded-md border text-sm font-semibold focus-visible:outline-2 focus-visible:outline-focus sm:size-9",
                              on
                                ? "border-(--mark) bg-surface-secondary"
                                : "border-separator text-muted hover:bg-surface-secondary",
                              readOnly && "opacity-60",
                            )}
                            disabled={readOnly}
                            title={t(s.label)}
                            type="button"
                            onClick={() => setMarks((m) => ({ ...m, [r.athlete.id]: s.id }))}
                          >
                            {t(s.short)}
                          </button>
                        );
                      })}
                    </div>
                    {needsReason(status) ? (
                      <TextField
                        aria-label={t("console.ops.schedule.attendance.reasonFor", { name })}
                        className="w-full"
                        isDisabled={readOnly}
                        maxLength={280}
                        value={notes[r.athlete.id] ?? ""}
                        onChange={(v) => setNotes((n) => ({ ...n, [r.athlete.id]: v }))}
                      >
                        <Input placeholder={t("console.ops.schedule.attendance.reason")} />
                      </TextField>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      <ReasonDialog
        body={t("console.ops.schedule.attendance.sendBackBody")}
        confirmLabel={t("console.ops.schedule.attendance.sendBack")}
        isOpen={sendingBack}
        reasonLabel={t("console.ops.schedule.attendance.sendBackReason")}
        title={t("console.ops.schedule.attendance.sendBackTitle")}
        onConfirm={async (reason) => {
          await reject.mutateAsync({
            idempotencyKey: crypto.randomUUID(),
            eventId: session.event.id,
            reason,
          });
          notify.success(t("console.ops.schedule.attendance.sentBack"));
        }}
        onOpenChange={setSendingBack}
      />
    </ResourceDrawer>
  );
}
