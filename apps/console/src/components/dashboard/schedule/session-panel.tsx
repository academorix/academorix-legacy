import type { BoardSession, ScheduleBoard } from "@academorix/api";
import { Xmark } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";

import { colorOf } from "./agenda-board";
import { ConflictList } from "./move-dialog";
import { formatClockRange, formatDay } from "./time";

/** The selected session: facts, series, conflicts and the cancel entry point. */
export function SessionPanel({
  board,
  session,
  onClose,
  onCancel,
}: {
  board: ScheduleBoard;
  session: BoardSession;
  onClose: () => void;
  onCancel: () => void;
}) {
  const tz = board.timeZone;
  const coaches = session.coachStaffIds
    .map((id) => board.coaches.find((c) => c.staffId === id)?.name)
    .filter(Boolean)
    .join(", ");
  return (
    <Card aria-label={`${session.teamName} session`} className="gap-3 p-4" role="region">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="mt-1 h-10 w-1 shrink-0 rounded-full"
          style={{ background: colorOf(session.sportKey) }}
        />
        <div className="min-w-0 flex-1">
          <h2 className="type-h3 truncate">{session.teamName}</h2>
          <p className="text-sm text-muted">{session.title}</p>
        </div>
        <Button isIconOnly aria-label="Close" size="sm" variant="ghost" onPress={onClose}>
          <Xmark aria-hidden className="size-4" />
        </Button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">When</dt>
        <dd className="type-data">
          {formatDay(session.start, tz)} {formatClockRange(session.start, session.end, tz)}
        </dd>
        <dt className="text-muted">Where</dt>
        <dd>{session.venue}</dd>
        <dt className="text-muted">Coaches</dt>
        <dd>{coaches || "None assigned"}</dd>
        <dt className="text-muted">Repeats</dt>
        <dd>
          {session.series
            ? `${session.series.description}${session.series.isException ? " (this one changed)" : ""}`
            : "One-off"}
        </dd>
        <dt className="text-muted">RSVPs</dt>
        <dd className="type-data">
          {session.rsvp.confirmed} going · {session.rsvp.declined} not · {session.rsvp.pending}{" "}
          waiting
        </dd>
        {session.status === "cancelled" ? (
          <>
            <dt className="text-muted">Status</dt>
            <dd className="text-danger">Cancelled</dd>
          </>
        ) : null}
      </dl>
      <ConflictList conflicts={session.conflicts} />
      {session.canEdit ? (
        <div className="flex flex-wrap gap-2">
          <p className="type-small w-full text-muted">
            Drag the session to move it, or its bottom edge to change the length.
          </p>
          <Button size="sm" variant="danger-soft" onPress={onCancel}>
            Cancel session…
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
