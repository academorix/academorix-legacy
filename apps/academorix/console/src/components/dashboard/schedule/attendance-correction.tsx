import { useCorrectAttendanceMark } from "@academorix/api/react";
import type { AttendanceStatus } from "@academorix/domain";
import { Input, Label, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { Notice } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { SelectedMark } from "@/components/platform/selected-mark";
import { useT } from "@/components/i18n/i18n";

import { ReasonDialog } from "../reason-dialog";

/*
 * Correct one mark on a submitted or confirmed register. The server decides who may
 * (`AttendanceSheet.canCorrect`, which the drawer reads before it offers this); a reason is
 * required and audited. The dialog shows the mark before and after, in words and an arrow,
 * so the change is clear before it is confirmed.
 */

export const CORRECTION_STATUSES = [
  { id: "present", label: "console.ops.schedule.attendance.present" },
  { id: "late", label: "console.ops.schedule.attendance.late" },
  { id: "absent", label: "console.ops.schedule.attendance.absent" },
  { id: "excused", label: "console.ops.schedule.attendance.excused" },
] as const satisfies readonly { id: AttendanceStatus; label: string }[];

export interface CorrectionTarget {
  athleteId: string;
  name: string;
  status: AttendanceStatus;
}

const statusKey = (s: AttendanceStatus) =>
  CORRECTION_STATUSES.find((x) => x.id === s)?.label ?? CORRECTION_STATUSES[0].label;

export function AttendanceCorrectionDialog({
  eventId,
  target,
  onClose,
}: {
  eventId: string;
  target: CorrectionTarget | null;
  onClose: () => void;
}) {
  const t = useT();
  const correct = useCorrectAttendanceMark();
  const [next, setNext] = useState<AttendanceStatus | null>(null);
  const [minutes, setMinutes] = useState("");

  // A new mark to correct starts clean (adjusted while rendering, not in an effect).
  const [seenTarget, setSeenTarget] = useState(target);
  if (seenTarget !== target) {
    setSeenTarget(target);
    setNext(null);
    setMinutes("");
  }

  if (!target) return null;
  const before = t(statusKey(target.status));
  const after = next ? t(statusKey(next)) : null;

  return (
    <ReasonDialog
      body={t("console.ops.schedule.attendance.correct.body", { name: target.name })}
      confirmLabel={t("console.ops.schedule.attendance.correct.confirm")}
      extra={
        <div className="space-y-3">
          <div
            aria-label={t("console.ops.schedule.attendance.correct.pick", { name: target.name })}
            className="flex flex-wrap gap-2"
            role="group"
          >
            {CORRECTION_STATUSES.filter((s) => s.id !== target.status).map((s) => (
              <button
                key={s.id}
                aria-pressed={next === s.id}
                className={clsx(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-control border px-3 type-small font-semibold focus-visible:outline-2 focus-visible:outline-focus sm:min-h-9",
                  next === s.id
                    ? "border-(--lit-edge) bg-accent-soft text-accent-soft-foreground"
                    : "border-separator text-muted hover:bg-surface-row-hover",
                )}
                type="button"
                onClick={() => setNext(s.id)}
              >
                {t(s.label)}
                {/* The tint is not a contrast edge: the chosen status also shows its tick. */}
                <SelectedMark shown={next === s.id} />
              </button>
            ))}
          </div>
          {next === "late" ? (
            <TextField className="w-full" value={minutes} onChange={setMinutes}>
              <Label>{t("console.ops.schedule.attendance.correct.minutesLate")}</Label>
              <Input inputMode="numeric" />
            </TextField>
          ) : null}
          <Notice kind="info" role="status">
            {after
              ? t("console.ops.schedule.attendance.correct.change", { before, after })
              : t("console.ops.schedule.attendance.correct.pickHint", { before })}
          </Notice>
        </div>
      }
      isOpen
      reasonHint={t("console.ops.schedule.attendance.correct.reasonHint")}
      reasonLabel={t("console.ops.schedule.attendance.correct.reason")}
      requiredMessage={t("console.ops.schedule.attendance.correct.reasonRequired")}
      title={t("console.ops.schedule.attendance.correct.title", { name: target.name })}
      tone="default"
      onConfirm={async (reason) => {
        if (!next) throw new Error(t("console.ops.schedule.attendance.correct.pickRequired"));
        if (reason.length < 3 || reason.length > 280)
          throw new Error(t("console.ops.schedule.attendance.correct.reasonLength"));
        const late = next === "late" ? Number.parseInt(minutes, 10) : Number.NaN;
        await correct.mutateAsync({
          idempotencyKey: crypto.randomUUID(),
          eventId: eventId as never,
          athleteId: target.athleteId as never,
          status: next,
          minutesLate: Number.isFinite(late) && late > 0 ? late : null,
          reason,
        });
        notify.success(t("console.ops.schedule.attendance.correct.done", { name: target.name }));
      }}
      onOpenChange={(o) => !o && onClose()}
    />
  );
}
