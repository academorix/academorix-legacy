import type { BoardSession, ScheduleBoard } from "@academorix/api";
import { resourceAncestors, sport } from "@academorix/domain";
import { clsx } from "clsx";
import { useEffect, useMemo, useState } from "react";

import type { WorkSurfaceOptions } from "@/components/platform/shell/work-surface";
import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";

import { LazyVenueMap, MapSurface, type VenuePin } from "../map";
import { colorOf, SessionMarks } from "./agenda-board";
import { formatClockRange, formatDay } from "./time";
import { Mark } from "@/components/platform/mark";
import { SessionPanel } from "./session-panel";

/*
 * Schedule → Map, on the shared map surface (UI standard W4 to W9): every venue with a location
 * is a pin (its count is the sessions in the visible range; a ring pulse marks a blocking
 * clash); the list twin at the start holds the venues and the chosen venue's sessions; a
 * session opens Details in the docked aside, never a drawer; Escape clears the choice.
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
  onClose,
  onCancel,
  views,
}: {
  board: ScheduleBoard;
  sessions: readonly BoardSession[];
  venueId: string | null;
  onVenue: (id: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Clears the chosen session. */
  onClose: () => void;
  onCancel: (s: BoardSession) => void;
  /** The schedule's own view switch, for the top bar (W3): `{ views, view, onView }`. */
  views?: WorkSurfaceOptions;
}) {
  const t = useT();
  const [hovered, setHovered] = useState<string | null>(null);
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
          attention: (byVenue.get(r.id) ?? []).some((s) =>
            s.conflicts.some((c) => c.severity === "block"),
          ),
          detail: t("console.ops.schedule.map.inView", { count: byVenue.get(r.id)?.length ?? 0 }),
        })),
    [board.resources, byVenue, t],
  );
  const current = venueId ?? pins[0]?.id ?? null;
  const venue = board.resources.find((r) => r.id === current);
  const list = current ? (byVenue.get(current) ?? []) : [];
  const tz = board.timeZone;
  const unmapped = board.resources.filter((r) => r.kind === "venue" && !r.location).length;
  const selected = sessions.find((s) => s.eventId === selectedId);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, onClose]);

  const listTwin = (
    <>
      <header className="border-b border-separator px-4 py-3">
        <h2 className="type-h3 truncate">{t("console.ops.schedule.map.venues")}</h2>
        <p className="type-small text-muted">
          {t("console.ops.schedule.map.venueCount", { count: pins.length })}
          {unmapped ? ` · ${t("console.ops.schedule.map.unmapped", { count: unmapped })}` : ""}
        </p>
      </header>
      <ul className="max-h-[40%] shrink-0 divide-y divide-separator overflow-y-auto border-b border-separator">
        {pins.map((p) => (
          <li key={p.id}>
            <button
              aria-pressed={current === p.id}
              className={clsx(
                "group flex w-full items-center gap-3 px-4 py-2 text-start hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
                current === p.id ? "bg-accent-soft" : hovered === p.id && "bg-surface-row-hover",
              )}
              type="button"
              onBlur={() => setHovered(null)}
              onClick={() => onVenue(p.id)}
              onFocus={() => setHovered(p.id)}
              onMouseEnter={() => setHovered(p.id)}
              onMouseLeave={() => setHovered(null)}
            >
              <span className="min-w-0 flex-1 truncate type-small font-medium! group-aria-pressed:font-semibold!">
                {p.name}
              </span>
              <span className="type-data text-muted">{p.count}</span>
            </button>
          </li>
        ))}
      </ul>
      <section
        aria-label={
          venue
            ? t("console.ops.schedule.map.sessionsAt", { venue: venue.name })
            : t("console.ops.schedule.map.sessions")
        }
        className="flex min-h-0 flex-1 flex-col"
      >
        <header className="border-b border-separator px-4 py-2">
          <h3 className="type-small truncate font-medium">
            {venue?.name ?? t("console.ops.schedule.map.pickVenue")}
          </h3>
          <p className="type-small text-muted">
            {venue
              ? `${branchCity(venue.branchScopeId) ?? ""} · ${t("console.ops.schedule.map.inView", { count: list.length })}`
              : " "}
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
                    "group flex w-full items-start gap-3 px-4 py-2.5 text-start hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
                    selectedId === s.eventId && "bg-surface-selected",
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
                    <span className="block truncate type-small font-medium! group-aria-pressed:font-semibold!">
                      {s.teamName}
                    </span>
                    <span className="type-small block truncate text-muted">
                      <span className="type-data">
                        {formatDay(s.start, tz)} {formatClockRange(s.start, s.end, tz)}
                      </span>{" "}
                      · {sport(s.sportKey).name} · {s.venue}
                    </span>
                  </span>
                  <SessionMarks session={s} />
                </button>
              </li>
            ))
          )}
        </ul>
      </section>
    </>
  );

  const details = selected ? (
    <div className="p-2">
      <SessionPanel
        board={board}
        session={selected}
        onCancel={() => onCancel(selected)}
        onClose={onClose}
      />
    </div>
  ) : (
    <div className="space-y-2 p-4">
      <h2 className="type-h3">{t("console.ops.schedule.map.legend")}</h2>
      <ul className="type-small space-y-1.5 text-muted">
        <li>{t("console.ops.schedule.map.legendCount")}</li>
        <li>{t("console.ops.schedule.map.legendPulse")}</li>
      </ul>
    </div>
  );

  return (
    <div className="h-full min-h-0" data-slot="schedule-map">
      <MapSurface
        aside={details}
        asideLabel={
          selected ? t("console.ops.schedule.sessionDetails") : t("console.ops.schedule.map.legend")
        }
        hasSelection={Boolean(selected)}
        kind="schedule"
        views={views}
        list={listTwin}
        listLabel={t("console.ops.schedule.map.venues")}
        toolbar={
          <span className="type-small truncate text-muted">
            {t("console.ops.schedule.map.inView", { count: sessions.length })}
          </span>
        }
      >
        <LazyVenueMap
          surface
          ariaLabel={t("console.ops.schedule.map.venues")}
          hoveredId={hovered}
          pins={pins}
          selectedId={current}
          onHover={setHovered}
          onSelect={onVenue}
        />
      </MapSurface>
    </div>
  );
}
