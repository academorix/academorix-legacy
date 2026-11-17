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
} from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useState } from "react";

import { useT } from "@/lib/i18n";

import { useMovePreview, useScheduleCommand } from "./data";
import { formatClockRange, formatDay } from "./time";
import { FromTo } from "../from-to";
import { ErrorNote } from "../ui";

/*
 * The commit step after a drag, a resize or "Cancel session": the server re-checks the
 * candidate (the Agenda's red drop was a local preview), a series occurrence asks for
 * the scope (this / this and following / all), warnings need "Move anyway", blocking
 * conflicts disable the primary. One idempotency key per dialog open, so a retry replays.
 * A move carries the session's version as the board showed it: if someone else moved or edited
 * the session since, the server answers `aborted`, nothing is written (families hear one time,
 * not two), the usual conflict notice shows and the board reloads.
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

const SCOPE_COPY = {
  this: {
    label: "console.ops.schedule.move.scopeThis",
    help: "console.ops.schedule.move.scopeThisHelp",
  },
  following: {
    label: "console.ops.schedule.move.scopeFollowing",
    help: "console.ops.schedule.move.scopeFollowingHelp",
  },
  all: {
    label: "console.ops.schedule.move.scopeAll",
    help: "console.ops.schedule.move.scopeAllHelp",
  },
} as const satisfies Record<EditScope, { label: string; help: string }>;

export function ConflictList({ conflicts }: { conflicts: readonly Conflict[] }) {
  const t = useT();
  if (!conflicts.length) return null;
  return (
    <ul className="space-y-1.5" aria-label={t("console.ops.schedule.move.conflicts")}>
      {conflicts.map((c, i) => (
        <li
          key={`${c.kind}-${i}`}
          className="flex items-start gap-2 rounded-surface px-2 py-1.5 type-small"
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
            <span className="sr-only">
              {c.severity === "block"
                ? `${t("console.ops.schedule.move.blocks")} `
                : `${t("console.ops.schedule.warningPrefix")} `}
            </span>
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
  onStale,
}: {
  pending: PendingChange | null;
  timeZone: string;
  onClose: () => void;
  /** The session changed under the editor: reload what the board shows. */
  onStale?: () => void;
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
              onStale={onStale}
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
  onStale,
}: {
  pending: PendingChange;
  timeZone: string;
  onClose: () => void;
  onStale?: () => void;
}) {
  const t = useT();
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
                expectedVersion: s.version,
              }
            : { eventId: s.eventId, scope, reason: reason.trim() },
        meta: { idempotencyKey: key },
        successNotification: false,
        errorNotification: false,
      });
      const r = res.data as unknown as SessionMoveResult;
      const n = r.changed.length + r.created.length + r.cancelled.length;
      notify.success(
        pending.kind === "move"
          ? n > 1
            ? t("console.ops.schedule.move.updatedMany", { count: n })
            : t("console.ops.schedule.move.moved")
          : n > 1
            ? t("console.ops.schedule.move.cancelledMany", { count: n })
            : t("console.ops.schedule.move.cancelledOne"),
      );
      onClose();
    } catch (e) {
      notify.apiError(e);
      // Someone changed this session first: this dialog's from / to is out of date.
      if ((e as { code?: string } | null)?.code === "aborted") {
        onStale?.();
        onClose();
      }
    }
  };

  const title =
    pending.kind === "move"
      ? t("console.ops.schedule.move.moveTitle")
      : t("console.ops.schedule.move.cancelTitle");
  return (
    <>
      <AlertDialog.Header>
        <AlertDialog.Icon
          status={blocked || pending.kind === "cancel" ? "danger" : warn ? "warning" : "accent"}
        />
        <AlertDialog.Heading>{title}</AlertDialog.Heading>
      </AlertDialog.Header>
      <AlertDialog.Body className="space-y-4">
        <div className="type-small">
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
            <ErrorNote error={preview.error} onRetry={() => void preview.refetch()} />
          ) : !p ? (
            <div aria-label={t("console.ops.schedule.move.checking")} className="space-y-2">
              <Skeleton className="h-8 w-full rounded-md" />
              <Skeleton className="h-8 w-2/3 rounded-md" />
            </div>
          ) : p.conflicts.length ? (
            <ConflictList conflicts={p.conflicts} />
          ) : (
            <p className="type-small text-success">{t("console.ops.schedule.move.noConflicts")}</p>
          )
        ) : (
          <TextField isRequired value={reason} onChange={setReason}>
            <Label>{t("console.ops.schedule.move.reason")}</Label>
            <TextArea placeholder={t("console.ops.schedule.move.reasonPlaceholder")} rows={2} />
          </TextField>
        )}

        {series ? (
          <RadioGroup value={scope} onChange={(v) => setScope(v as EditScope)}>
            <Label>
              {pending.kind === "move"
                ? t("console.ops.schedule.move.applyTo")
                : t("console.ops.schedule.move.cancelScope")}
            </Label>
            {(["this", "following", "all"] as const).map((k) => (
              <Radio key={k} value={k}>
                <Radio.Content>
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label>{t(SCOPE_COPY[k].label)}</Label>
                  <Description>{t(SCOPE_COPY[k].help)}</Description>
                </Radio.Content>
              </Radio>
            ))}
            {series.hasHistory ? (
              <Description>{t("console.ops.schedule.move.historyKept")}</Description>
            ) : null}
          </RadioGroup>
        ) : null}
      </AlertDialog.Body>
      <AlertDialog.Footer>
        <Button slot="close" variant="tertiary">
          {t("console.ops.schedule.move.keep")}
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
            ? t("console.ops.schedule.move.cancelTitle")
            : blocked
              ? t("console.ops.schedule.move.cantMove")
              : warn
                ? t("console.ops.schedule.move.moveAnyway")
                : t("console.ops.schedule.move.move")}
        </Button>
      </AlertDialog.Footer>
    </>
  );
}
