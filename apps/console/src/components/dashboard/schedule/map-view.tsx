import type { BoardSession, ScheduleBoard } from "@academorix/api";
import { resourceAncestors } from "@academorix/domain";
import { clsx } from "clsx";
import { useMemo } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/lib/i18n";

import { LazyVenueMap, type VenuePin } from "../map";
import { colorOf, SessionMarks } from "./agenda-board";
import { formatClockRange, formatDay } from "./time";
import { Mark } from "@/components/platform/mark";

/*
 * Schedule → Map: every venue with a location as a pin (the pin shows its session count
 * in the visible range); the selected venue's sessions in a side list; a session opens
 * the session drawer, like everywhere else on the canvas.
 */

/** The venue (top-level resource) each session books, by resource id. */
function venueOf(board: ScheduleBoard, resourceId: string): string | null {
  const chain = [resourceId, ...resourceAncestors(resourceId as never, board.resources)];
  const venue = chain
    .map((id) => board.resources.find((r) => r.id === id))
    .find((r) => r?.kind === "venue");
  return venue?.id ?? null;
}

export function sessionsByVenue(board: ScheduleBoard, sessions: readonly BoardSession[]) {
  const m = new Map<string, BoardSession[]>();
  for (const s of sessions) {
    const venues = new Set(s.resourceIds.map((r) => venueOf(board, r)).filter(Boolean) as string[]);
    for (const v of venues) m.set(v, [...(m.get(v) ?? []), s]);
  }
  for (const list of m.values()) list.sort((a, b) => a.start.localeCompare(b.start));
  return m;
}

export function MapView({
  board,
  sessions,
  venueId,
  onVenue,
  selectedId,
  onSelect,
}: {
  board: ScheduleBoard;
  sessions: readonly BoardSession[];
  venueId: string | null;
  onVenue: (id: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const byVenue = useMemo(() => sessionsByVenue(board, sessions), [board, sessions]);
  const branchCity = (scopeId: string) => board.branches.find((b) => b.scopeId === scopeId)?.name;
  const pins = useMemo<VenuePin[]>(
    () =>
      board.resources
        .filter((r) => r.kind === "venue" && r.location)
        .map((r) => ({
          id: r.id,
          name: r.name,
          location: r.location!,
          kind: "branch" as const,
          count: byVenue.get(r.id)?.length ?? 0,
          detail: t("console.ops.schedule.map.inView", { count: byVenue.get(r.id)?.length ?? 0 }),
        })),
    [board.resources, byVenue, t],
  );
  const current = venueId ?? pins[0]?.id ?? null;
  const venue = board.resources.find((r) => r.id === current);
  const list = current ? (byVenue.get(current) ?? []) : [];
  const tz = board.timeZone;
  const unmapped = board.resources.filter((r) => r.kind === "venue" && !r.location).length;

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row" data-slot="schedule-map">
      <div className="h-[45%] min-h-56 min-w-0 md:h-full md:flex-1">
        <LazyVenueMap
          ariaLabel={t("console.ops.schedule.map.venues")}
          pins={pins}
          selectedId={current}
          onSelect={onVenue}
        />
      </div>
      <section
        aria-label={
          venue
            ? t("console.ops.schedule.map.sessionsAt", { venue: venue.name })
            : t("console.ops.schedule.map.sessions")
        }
        className="flex min-h-0 flex-1 flex-col border-t border-separator md:w-80 md:flex-none md:border-t-0 md:border-s"
      >
        <header className="border-b border-separator px-4 py-3">
          <h2 className="type-h3 truncate">
            {venue?.name ?? t("console.ops.schedule.map.pickVenue")}
          </h2>
          <p className="type-small text-muted">
            {venue
              ? `${branchCity(venue.branchScopeId) ?? ""} · ${t("console.ops.schedule.map.inView", { count: list.length })}`
              : " "}
            {unmapped ? ` · ${t("console.ops.schedule.map.unmapped", { count: unmapped })}` : ""}
          </p>
        </header>
        <ul className="min-h-0 flex-1 divide-y divide-separator overflow-y-auto">
          {list.length === 0 ? (
            <li>
              <EmptyState
                className="px-4 py-6"
                pictogram="venue"
                title={t("console.ops.schedule.map.emptyHere")}
                why={t("console.ops.schedule.map.emptyHereWhy")}
              />
            </li>
          ) : (
            list.map((s) => (
              <li key={s.eventId}>
                <button
                  aria-pressed={selectedId === s.eventId}
                  className={clsx(
                    "flex w-full items-start gap-3 px-4 py-2.5 text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
                    selectedId === s.eventId && "bg-surface-secondary",
                    s.status === "cancelled" && "opacity-60",
                  )}
                  data-session-id={s.eventId}
                  type="button"
                  onClick={() => onSelect(s.eventId)}
                >
                  <Mark
                    className="mt-1 h-8 w-1 shrink-0"
                    style={{ background: colorOf(s.sportKey) }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate type-small font-medium">{s.teamName}</span>
                    <span className="type-small block truncate text-muted">
                      <span className="type-data">
                        {formatDay(s.start, tz)} {formatClockRange(s.start, s.end, tz)}
                      </span>{" "}
                      · {s.venue}
                    </span>
                  </span>
                  <SessionMarks session={s} />
                </button>
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  );
}
