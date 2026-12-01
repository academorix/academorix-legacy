import type { EventSummary } from "@academorix/api";
import {
  useAttendance,
  useLockAttendance,
  useRejectAttendance,
  useSaveAttendance,
  useTeam,
} from "@academorix/api/react";
import { fullName, type AttendanceMark, type AttendanceStatus } from "@academorix/domain";
import { Button } from "@heroui/react";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { clsx } from "clsx";
import { useEffect, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { SummariseChip, useAssistantContext } from "../assistant";
import { errorText } from "../commerce/kit";
import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { ReasonDialog } from "../reason-dialog";
import { formatShortDate, formatTimeRange } from "../format";
import { useHolds } from "@/functions/access.function";
import { ErrorNote, RowsSkeleton } from "../ui";
import { Notice } from "@/components/platform";
import { SessionMedicalCardSheet, type MedicalCardTarget } from "../care/session-medical-card";
import { AttendanceCorrectionDialog, type CorrectionTarget } from "./attendance-correction";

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

function sameMarks(
  a: Record<string, AttendanceStatus>,
  b: Record<string, AttendanceStatus>,
): boolean {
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
  const lock = useLockAttendance();
  const [sendingBack, setSendingBack] = useState(false);
  const [correcting, setCorrecting] = useState<CorrectionTarget | null>(null);
  // Conditions allowed: a coach takes his own teams' registers (the server checks the team).
  const holds = useHolds();
  const canTake = holds("attendance.take");
  // The coach on duty may open a child's medical card from here; the server decides (assigned to
  // this session, 30 minutes either side) and locks it otherwise.
  const canOpenCard = holds("medical.card.read");
  const [card, setCard] = useState<MedicalCardTarget | null>(null);
  const layer = useOverlayLayer();
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  /** The marks as last loaded or saved — unsaved edits are a difference from these. */
  const [baseline, setBaseline] = useState<Record<string, AttendanceStatus>>({});
  useAssistantContext({
    kind: "register",
    recordId: session.event.id,
    label: `${session.team.name} · ${formatShortDate(session.event.startsAt)}`,
  });

  // A loaded (or reloaded) sheet replaces the marks (adjusted while rendering, not in an effect).
  // Starts empty, like the marks: a sheet already cached when the drawer opens still loads them.
  const [seenSheet, setSeenSheet] = useState<typeof sheet.data>(undefined);
  if (sheet.data && seenSheet !== sheet.data) {
    setSeenSheet(sheet.data);
    const loaded = Object.fromEntries(sheet.data.marks.map((m) => [m.athleteId, m.status]));
    setMarks(loaded);
    setBaseline(loaded);
  }

  // Closing (×, Esc, backdrop) with unsaved marks asks "Discard unsaved changes?" first.
  const isDirty = !sameMarks(marks, baseline);
  const { setDirty } = layer;
  useEffect(() => setDirty(isDirty), [isDirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  const roster = team.data?.roster ?? [];
  const submitted = sheet.data?.state === "submitted" || sheet.data?.state === "confirmed";
  const done = roster.filter((r) => marks[r.athlete.id]).length;
  // The server decides who may send a register back (head coach / manager), only from submitted.
  const canSendBack = sheet.data?.state === "submitted" && sheet.data.canConfirm === true;
  // The server decides who may confirm + lock, and who may correct a mark after submit.
  const canLock = sheet.data?.state === "submitted" && sheet.data.canConfirm === true;
  const canCorrect = submitted && sheet.data?.canCorrect === true;
  const sentBackNote = sheet.data?.state === "draft" ? (sheet.data.rejectReason ?? null) : null;

  const write = (submit: boolean) => {
    if (!sheet.data) return;
    const out: AttendanceMark[] = roster
      .filter((r) => marks[r.athlete.id])
      .map((r) => ({
        athleteId: r.athlete.id,
        status: marks[r.athlete.id]!,
        method: "manual",
        note: null,
      }));
    const sent = { ...marks };
    save.mutate(
      {
        idempotencyKey: crypto.randomUUID(),
        eventId: session.event.id,
        marks: out,
        version: sheet.data.version,
        submit,
      },
      {
        onSuccess: () => {
          notify.success(
            submit
              ? t("console.ops.schedule.attendance.submitted")
              : t("console.ops.schedule.attendance.draftSaved"),
          );
          setBaseline(sent);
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
              isDisabled: submitted || !roster.length || done < roster.length,
            }
          : undefined
      }
      secondary={[
        ...(canTake
          ? [
              {
                label: t("console.ops.schedule.attendance.saveDraft"),
                onPress: () => write(false),
                isDisabled: submitted || save.isPending,
              },
            ]
          : []),
        ...(canLock
          ? [
              {
                label: t("console.ops.schedule.attendance.lock"),
                isDisabled: lock.isPending,
                onPress: () =>
                  lock.mutate(
                    { idempotencyKey: crypto.randomUUID(), eventId: session.event.id },
                    {
                      onSuccess: () => notify.success(t("console.ops.schedule.attendance.locked2")),
                      onError: (e) => notify.danger(errorText(e)),
                    },
                  ),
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
            <Notice kind="danger" role="status">
              {t("console.ops.schedule.attendance.needsCorrection", { reason: sentBackNote })}
            </Notice>
          ) : null}
          {submitted ? (
            <Notice kind="info">
              {canCorrect
                ? t("console.ops.schedule.attendance.lockedCorrectable")
                : t("console.ops.schedule.attendance.locked")}
            </Notice>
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
                        const on = marks[r.athlete.id] === s.id;
                        return (
                          <button
                            key={s.id}
                            aria-label={`${t(s.label)}: ${name}`}
                            aria-pressed={on}
                            className={clsx(
                              "grid size-11 place-items-center rounded-control border type-small focus-visible:outline-2 focus-visible:outline-focus sm:size-9",
                              on
                                ? "border-(--lit-edge) bg-accent-soft font-semibold! text-accent-soft-foreground"
                                : "border-separator text-muted hover:bg-surface-row-hover",
                              (submitted || !canTake) && "opacity-60",
                            )}
                            disabled={submitted || !canTake}
                            title={t(s.label)}
                            type="button"
                            onClick={() => setMarks((m) => ({ ...m, [r.athlete.id]: s.id }))}
                          >
                            {t(s.short)}
                          </button>
                        );
                      })}
                    </div>
                    {canOpenCard ? (
                      <Button
                        aria-label={t("console.ops.schedule.attendance.medicalCard.open", { name })}
                        className="min-h-11 sm:min-h-9"
                        size="sm"
                        variant="tertiary"
                        onPress={() =>
                          setCard({ eventId: session.event.id, athleteId: r.athlete.id, name })
                        }
                      >
                        {t("console.ops.schedule.attendance.medicalCard.action")}
                      </Button>
                    ) : null}
                    {canCorrect && marks[r.athlete.id] ? (
                      <Button
                        aria-label={t("console.ops.schedule.attendance.correct.open", { name })}
                        className="min-h-11 sm:min-h-9"
                        size="sm"
                        variant="tertiary"
                        onPress={() =>
                          setCorrecting({
                            athleteId: r.athlete.id,
                            name,
                            status: marks[r.athlete.id]!,
                          })
                        }
                      >
                        {t("console.ops.schedule.attendance.correct.action")}
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      <SessionMedicalCardSheet target={card} onClose={() => setCard(null)} />
      <AttendanceCorrectionDialog
        eventId={session.event.id}
        target={correcting}
        onClose={() => setCorrecting(null)}
      />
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
