import type { EventSummary } from "@academorix/api";
import { useTenantContext } from "@academorix/api/react";
import { MapPin } from "@gravity-ui/icons";

import { useT } from "@/components/i18n/i18n";

import { eventKindLabel, formatTimeRange } from "./format";
import { ProgrammeTab } from "./programme";
import { CancelledChip } from "./status";

/** One event in an agenda: programme tab, time, registry-worded kind, team, venue, RSVPs. */
export function EventRow({ item, compact = false }: { item: EventSummary; compact?: boolean }) {
  const t = useT();
  const overlay = useTenantContext().data?.tenant.sports;
  const { event, team, rsvp, branchName } = item;
  const cancelled = event.status === "cancelled";
  const kind = eventKindLabel(event.kind, event.sportKey, overlay, t);
  return (
    <div className="flex gap-3 py-2.5">
      <ProgrammeTab sportKey={event.sportKey} />
      {compact ? null : (
        <div className="type-data w-24 shrink-0 pt-0.5 type-small text-muted">
          {formatTimeRange(event.startsAt, event.endsAt)}
        </div>
      )}
      <div className="min-w-0 flex-1">
        {compact ? (
          <p className="type-data type-caption text-muted">
            {formatTimeRange(event.startsAt, event.endsAt)}
          </p>
        ) : null}
        <p className={cancelled ? "font-semibold text-muted line-through" : "font-semibold"}>
          {event.title}
        </p>
        <p className="type-small text-muted">
          <span className="font-medium text-foreground">{kind}</span> · {team.name}
          {event.opponent ? ` · ${t("console.eventRow.vs", { opponent: event.opponent })}` : ""}
        </p>
        <p className="type-small flex items-center gap-1 text-muted">
          <MapPin aria-hidden className="size-3 shrink-0" />
          <span className="truncate">
            {event.venue} · {branchName}
          </span>
        </p>
      </div>
      <div className="shrink-0 text-end">
        {cancelled ? (
          <CancelledChip />
        ) : (
          <p className="type-small text-muted">
            <span className="type-data font-semibold text-foreground">
              {rsvp.confirmed}/{rsvp.total}
            </span>{" "}
            going
            {rsvp.pending ? (
              <span className="block">
                <span className="type-data">{rsvp.pending}</span> {t("console.eventRow.pending")}
              </span>
            ) : null}
          </p>
        )}
      </div>
    </div>
  );
}
