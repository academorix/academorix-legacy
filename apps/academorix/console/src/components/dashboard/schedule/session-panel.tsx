import type { BoardSession, ScheduleBoard } from "@academorix/api";
import { Xmark } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";

import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { DisplayId } from "@/components/platform/records/display-id";
import { useIsTeamScoped } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { ShownOnWebsite } from "@/components/website/shown-on-website";

import { SessionFunding } from "../commerce/session-funding";
import { RecordPresence } from "../presence/record-presence";
import { colorOf } from "./agenda-board";
import { ConflictList } from "./move-dialog";
import { formatClockRange, formatDay } from "./time";
import { Mark } from "@/components/platform/mark";

/**
 * The selected session: facts, series, conflicts, the cancel entry point, its display id and
 * (for the academy workspace) its Activity — comments + history (spec 056 §14, §16).
 */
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
  const t = useT();
  const teamScoped = useIsTeamScoped();
  const tz = board.timeZone;
  const coaches = session.coachStaffIds
    .map((id) => board.coaches.find((c) => c.staffId === id)?.name)
    .filter(Boolean)
    .join(", ");
  return (
    <Card
      aria-label={t("console.ops.schedule.sessionOf", { team: session.teamName })}
      className="gap-3 p-4"
      role="region"
    >
      <div className="flex items-start gap-3">
        <Mark
          className="mt-1 h-10 w-1 shrink-0"
          style={{ background: colorOf(session.sportKey) }}
        />
        <div className="min-w-0 flex-1">
          <h2 className="type-h3 truncate">{session.teamName}</h2>
          <p className="type-small text-muted">{session.title}</p>
          <DisplayId className="mt-1" publicId={session.eventId} />
          {/* A trial session the published website lists (only trials can be chosen there). */}
          <ShownOnWebsite className="mt-1" id={session.eventId} kind="trial" />
          <RecordPresence className="mt-2" id={session.eventId} type="session" />
        </div>
        <Button
          isIconOnly
          aria-label={t("console.ops.schedule.panel.close")}
          size="sm"
          variant="ghost"
          onPress={onClose}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 type-small">
        <dt className="text-muted">{t("console.ops.schedule.panel.when")}</dt>
        <dd className="type-data">
          {formatDay(session.start, tz)} {formatClockRange(session.start, session.end, tz)}
        </dd>
        <dt className="text-muted">{t("console.ops.schedule.panel.where")}</dt>
        <dd>{session.venue}</dd>
        <dt className="text-muted">{t("console.ops.schedule.panel.coaches")}</dt>
        <dd>{coaches || t("console.ops.schedule.panel.noCoaches")}</dd>
        <dt className="text-muted">{t("console.ops.schedule.panel.repeats")}</dt>
        <dd>
          {session.series
            ? `${session.series.description}${session.series.isException ? ` ${t("console.ops.schedule.panel.changedOne")}` : ""}`
            : t("console.ops.schedule.panel.oneOff")}
        </dd>
        <dt className="text-muted">{t("console.ops.schedule.panel.rsvps")}</dt>
        <dd className="type-data">
          {t("console.ops.schedule.panel.rsvpCounts", {
            going: session.rsvp.confirmed,
            declined: session.rsvp.declined,
            pending: session.rsvp.pending,
          })}
        </dd>
        {session.status === "cancelled" ? (
          <>
            <dt className="text-muted">{t("console.ops.schedule.panel.status")}</dt>
            <dd className="text-danger">{t("console.ops.schedule.cancelled")}</dd>
          </>
        ) : null}
      </dl>
      <ConflictList conflicts={session.conflicts} />
      {teamScoped || session.status === "cancelled" ? null : (
        <SessionFunding eventId={session.eventId} startsAt={session.start} />
      )}
      {session.canEdit ? (
        <div className="flex flex-wrap gap-2">
          <p className="type-small w-full text-muted">{t("console.ops.schedule.panel.dragHint")}</p>
          <Button size="sm" variant="danger-soft" onPress={onCancel}>
            {t("console.ops.schedule.panel.cancel")}
          </Button>
        </div>
      ) : null}
      {teamScoped ? null : (
        <section aria-labelledby={`activity-${session.eventId}`} className="space-y-2 pt-2">
          <h3 className="type-label text-muted" id={`activity-${session.eventId}`}>
            {t("console.activity.title")}
          </h3>
          <ActivityPanel history="session" id={session.eventId} type="session" />
        </section>
      )}
    </Card>
  );
}
