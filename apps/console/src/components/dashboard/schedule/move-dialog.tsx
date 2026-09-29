import { newIdempotencyKey, type BoardSession, type SessionMoveResult } from "@academorix/api";
import type { Conflict, EditScope, Id } from "@academorix/domain";
import { CircleExclamation, TriangleExclamation } from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Description,
  Label,
  Radio,
  RadioGroup,
  Skeleton,
  TextArea,
  TextField,
  toast,
} from "@heroui/react";
import { useState } from "react";

import { describeError } from "../refine/http-error";
import { useMovePreview, useScheduleCommand } from "./data";
import { formatClockRange, formatDay } from "./time";
import { FromTo } from "../from-to";

/*
 * The commit step after a drag, a resize or "Cancel session": the server re-checks the
 * candidate (the Agenda's red drop was a local preview), a series occurrence asks for
 * the scope (this / this and following / all), warnings need "Move anyway", blocking
 * conflicts disable the primary. One idempotency key per dialog open, so a retry replays.
 */

export type PendingChange =
  | {
      kind: "move";
      session: BoardSession;
      start: string;
      end: string;
      resourceIds?: readonly Id<"resource">[];
      coachStaffIds?: readonly Id<"staff">[];
    }
  | { kind: "cancel"; session: BoardSession };

const SCOPE_COPY: Record<EditScope, { label: string; help: string }> = {
  this: { label: "This session", help: "Only this date changes." },
  following: { label: "This and following", help: "From this date on; earlier sessions stay." },
  all: { label: "All sessions", help: "Every upcoming session in the series." },
};

export function ConflictList({ conflicts }: { conflicts: readonly Conflict[] }) {
  if (!conflicts.length) return null;
  return (
    <ul className="space-y-1.5" aria-label="Conflicts">
      {conflicts.map((c, i) => (
        <li
          key={`${c.kind}-${i}`}
          className="flex items-start gap-2 rounded-md px-2 py-1.5 text-sm"
          data-severity={c.severity}
          style={{
            background:
              c.severity === "block"
                ? "color-mix(in oklab, var(--color-danger) 12%, transparent)"
                : "color-mix(in oklab, var(--color-warning) 14%, transparent)",
          }}
        >
          {c.severity === "block" ? (
            <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
          ) : (
            <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          )}
          <span>
            <span className="sr-only">{c.severity === "block" ? "Blocks: " : "Warning: "}</span>
            {c.message}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ChangeDialog({
  pending,
  timeZone,
  onClose,
}: {
  pending: PendingChange | null;
  timeZone: string;
  onClose: () => void;
}) {
  return (
    <AlertDialog.Backdrop isOpen={pending !== null} onOpenChange={(o) => !o && onClose()}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[480px]">
          {pending ? (
            <ChangeBody
              key={`${pending.kind}-${pending.session.eventId}-${pending.kind === "move" ? pending.start : ""}`}
              pending={pending}
              timeZone={timeZone}
              onClose={onClose}
            />
          ) : null}
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

function ChangeBody({
  pending,
  timeZone,
  onClose,
}: {
  pending: PendingChange;
  timeZone: string;
  onClose: () => void;
}) {
  const s = pending.session;
  const [key] = useState(newIdempotencyKey);
  const [scope, setScope] = useState<EditScope>("this");
  const [reason, setReason] = useState("");
  const command = useScheduleCommand<SessionMoveResult>();
  const preview = useMovePreview(
    pending.kind === "move"
      ? {
          eventId: s.eventId,
          start: pending.start,
          end: pending.end,
          ...(pending.resourceIds ? { resourceIds: pending.resourceIds } : {}),
          ...(pending.coachStaffIds ? { coachStaffIds: pending.coachStaffIds } : {}),
        }
      : null,
  );
  const p = preview.data;
  const series = pending.kind === "move" ? p?.series : s.series ? { hasHistory: false } : null;
  const blocked = pending.kind === "move" && Boolean(p?.blocked);
  const warn = pending.kind === "move" && Boolean(p?.needsAcknowledgement);
  const busy = command.mutation.isPending;

  const submit = async () => {
    try {
      const res = await command.mutateAsync({
        url: pending.kind === "move" ? "schedule/move" : "schedule/cancel",
        method: "post",
        values:
          pending.kind === "move"
            ? {
                eventId: s.eventId,
                start: pending.start,
                end: pending.end,
                ...(pending.resourceIds ? { resourceIds: pending.resourceIds } : {}),
                ...(pending.coachStaffIds ? { coachStaffIds: pending.coachStaffIds } : {}),
                scope,
                acknowledgeWarnings: warn,
              }
            : { eventId: s.eventId, scope, reason: reason.trim() },
        meta: { idempotencyKey: key },
        successNotification: false,
        errorNotification: false,
      });
      const r = res.data as unknown as SessionMoveResult;
      const n = r.changed.length + r.created.length + r.cancelled.length;
      toast.success(
        pending.kind === "move"
          ? n > 1
            ? `${n} sessions updated`
            : "Session moved"
          : n > 1
            ? `${n} sessions cancelled — families are notified`
            : "Session cancelled — families are notified",
      );
      onClose();
    } catch (e) {
      toast.danger(describeError(e));
    }
  };

  const title = pending.kind === "move" ? "Move session" : "Cancel session";
  return (
    <>
      <AlertDialog.Header>
        <AlertDialog.Icon
          status={blocked || pending.kind === "cancel" ? "danger" : warn ? "warning" : "accent"}
        />
        <AlertDialog.Heading>{title}</AlertDialog.Heading>
      </AlertDialog.Header>
      <AlertDialog.Body className="space-y-4">
        <div className="text-sm">
          <p className="font-medium">
            {s.teamName} · {s.title}
          </p>
          <p className="type-data text-muted">
            {pending.kind === "move" ? (
              <FromTo
                from={`${formatDay(s.start, timeZone)} ${formatClockRange(s.start, s.end, timeZone)}`}
                to={
                  <span className="text-foreground">
                    {formatDay(pending.start, timeZone)}{" "}
                    {formatClockRange(pending.start, pending.end, timeZone)}
                  </span>
                }
              />
            ) : (
              <bdi>
                {formatDay(s.start, timeZone)} {formatClockRange(s.start, s.end, timeZone)}
              </bdi>
            )}
          </p>
        </div>

        {pending.kind === "move" ? (
          preview.isError ? (
            <p className="text-sm text-danger">{describeError(preview.error)}</p>
          ) : !p ? (
            <div aria-label="Checking for conflicts" className="space-y-2">
              <Skeleton className="h-8 w-full rounded-md" />
              <Skeleton className="h-8 w-2/3 rounded-md" />
            </div>
          ) : p.conflicts.length ? (
            <ConflictList conflicts={p.conflicts} />
          ) : (
            <p className="text-sm text-success">No conflicts — the venue and coaches are free.</p>
          )
        ) : (
          <TextField isRequired value={reason} onChange={setReason}>
            <Label>Reason for families</Label>
            <TextArea placeholder="Pitch maintenance — we'll add a make-up session" rows={2} />
          </TextField>
        )}

        {series ? (
          <RadioGroup value={scope} onChange={(v) => setScope(v as EditScope)}>
            <Label>{pending.kind === "move" ? "Apply the change to" : "Cancel"}</Label>
            {(["this", "following", "all"] as const).map((k) => (
              <Radio key={k} value={k}>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Radio.Content>
                  <Label>{SCOPE_COPY[k].label}</Label>
                  <Description>{SCOPE_COPY[k].help}</Description>
                </Radio.Content>
              </Radio>
            ))}
            {series.hasHistory ? (
              <Description>
                Sessions that already happened stay as they were — attendance is kept.
              </Description>
            ) : null}
          </RadioGroup>
        ) : null}
      </AlertDialog.Body>
      <AlertDialog.Footer>
        <Button slot="close" variant="tertiary">
          Keep as is
        </Button>
        <Button
          isDisabled={
            blocked ||
            (pending.kind === "move" && !p) ||
            (pending.kind === "cancel" && !reason.trim())
          }
          isPending={busy}
          variant={pending.kind === "cancel" || blocked ? "danger" : "primary"}
          onPress={() => void submit()}
        >
          {pending.kind === "cancel"
            ? "Cancel session"
            : blocked
              ? "Can't move here"
              : warn
                ? "Move anyway"
                : "Move"}
        </Button>
      </AlertDialog.Footer>
    </>
  );
}
