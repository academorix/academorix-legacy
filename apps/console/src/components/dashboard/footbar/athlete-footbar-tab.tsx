import type { WearableSessionRow } from "@academorix/api";
import {
  useAttributeSuggestions,
  useFootbarStatus,
  useWearableSessions,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { ChevronRight, CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { TabHeader } from "../athletes/profile-kit";
import { DrawerFacts, DrawerSection } from "../drawer";
import { formatDate, formatShortDate, formatTime } from "../format";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";
import { ConnectionChip, EptsChip } from "./chips";
import { ACTIVITY_LABEL, WearableSessionDrawer } from "./session-drawer";
import { formatDistance, formatSpeed } from "./units";

/*
 * The athlete profile's "Footbar" tab: connection status, season and 6-week totals, the
 * recent sessions (matched to a scheduled session / match, or "Own training"). A row
 * opens the session drawer (stats, 5-min splits, EPTS). Read-only — the academy lends
 * its trackers and players consent in the Footbar app, so nothing is connected here.
 */

const SIX_WEEKS_MS = 42 * 86_400_000;

function totals(rows: readonly WearableSessionRow[]) {
  let distanceM = 0;
  let hsrPlusM = 0;
  let sprints = 0;
  let max: number | null = null;
  for (const r of rows) {
    distanceM += r.distanceM;
    hsrPlusM += r.hsrPlusM ?? 0;
    sprints += r.sprintCount;
    if (r.maxSprintSpeedMps !== null) max = Math.max(max ?? 0, r.maxSprintSpeedMps);
  }
  return { sessions: rows.length, distanceM, hsrPlusM, sprints, max };
}

export function AthleteFootbarTab({ athleteId }: { athleteId: Id<"athlete"> }) {
  const status = useFootbarStatus(athleteId);
  const sessions = useWearableSessions({ athleteId });
  const pending = useAttributeSuggestions({ athleteId, status: "pending" });
  const [open, setOpen] = useState<Id<"wearableSession"> | null>(null);

  const rows = sessions.data;
  const summary = useMemo(() => {
    if (!rows) return null;
    const since = Date.now() - SIX_WEEKS_MS;
    return {
      season: totals(rows),
      recent: totals(rows.filter((r) => Date.parse(r.startsAt) >= since)),
    };
  }, [rows]);

  if (status.isError)
    return <ErrorNote error={status.error} onRetry={() => void status.refetch()} />;
  const v = status.data;
  if (!v) return <RowsSkeleton label="Loading Footbar" rows={5} />;

  const needsReconnect = v.status === "needs_reconnect";

  return (
    <div className="space-y-6">
      <TabHeader title="Footbar">
        Measured by the academy&apos;s Footbar trackers. Measured data never changes a rating on its
        own — a coach reviews every suggestion.
      </TabHeader>

      <DrawerSection title="Connection">
        <div className="space-y-3 rounded-md bg-surface-secondary p-3">
          <div className="flex flex-wrap items-center gap-2">
            <ConnectionChip status={v.status} />
            {v.connection?.lastSyncAt ? (
              <span className="type-small text-muted tabular-nums">
                Last sync {formatDate(v.connection.lastSyncAt)}{" "}
                {formatTime(v.connection.lastSyncAt)}
              </span>
            ) : null}
          </div>
          {needsReconnect ? (
            <p className="flex items-start gap-2 text-sm text-warning" role="status">
              <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                <strong>Reconnect needed.</strong>{" "}
                {v.connection?.statusReason ?? "Footbar stopped accepting this link."} New sessions
                won&apos;t arrive until the player consents again in the Footbar app.
              </span>
            </p>
          ) : null}
          {v.connection ? (
            <p className="type-small text-muted">
              Linked {formatDate(v.connection.connectedAt)} by {v.connection.connectedByName}
              {v.consent.granted && v.consent.byName
                ? ` · data sharing consented by ${v.consent.byName}${v.consent.at ? ` on ${formatDate(v.consent.at)}` : ""}`
                : ""}
            </p>
          ) : (
            <p className="type-small flex items-start gap-2 text-muted">
              <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
              {v.blockedReason ??
                "Not connected yet. The player gets a Footbar push to consent the first time they wear an academy tracker."}
            </p>
          )}
        </div>
      </DrawerSection>

      {pending.data?.length ? (
        <p className="type-small">
          <Link
            className="text-link underline-offset-2 hover:underline"
            to="/development/suggestions"
          >
            {pending.data.length} rating suggestion{pending.data.length === 1 ? "" : "s"} waiting
            for coach review
          </Link>
        </p>
      ) : null}

      {sessions.isError ? (
        <ErrorNote error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : !summary || !rows ? (
        <RowsSkeleton label="Loading sessions" rows={4} />
      ) : (
        <>
          <DrawerSection title="Totals">
            <DrawerFacts
              items={[
                {
                  label: "Season",
                  value: (
                    <span className="tabular-nums">
                      {summary.season.sessions} sessions ·{" "}
                      {formatDistance(summary.season.distanceM)} · {summary.season.sprints} sprints
                    </span>
                  ),
                },
                {
                  label: "Last 6 weeks",
                  value: (
                    <span className="tabular-nums">
                      {summary.recent.sessions} sessions ·{" "}
                      {formatDistance(summary.recent.distanceM)} · {summary.recent.sprints} sprints
                    </span>
                  ),
                },
                {
                  label: "HSR+ (6 weeks)",
                  value: (
                    <span className="tabular-nums">{formatDistance(summary.recent.hsrPlusM)}</span>
                  ),
                },
                {
                  label: "Top sprint (season)",
                  value: <span className="tabular-nums">{formatSpeed(summary.season.max)}</span>,
                },
              ]}
            />
          </DrawerSection>

          <DrawerSection title="Recent sessions">
            {rows.length === 0 ? (
              <EmptyNote title="No Footbar sessions yet">
                Sessions appear after the player wears an academy tracker and it syncs.
              </EmptyNote>
            ) : (
              <ul className="divide-y divide-separator overflow-hidden rounded-md border border-separator">
                {rows.slice(0, 20).map((r) => (
                  <li key={r.id}>
                    <button
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                      type="button"
                      onClick={() => setOpen(r.id)}
                    >
                      <span className="w-14 shrink-0 text-sm text-muted tabular-nums">
                        {formatShortDate(r.startsAt)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.title}</span>
                        <span className="type-small block truncate text-muted">
                          {ACTIVITY_LABEL[r.activity]} ·{" "}
                          {r.match.kind === "own_training"
                            ? "Own training"
                            : r.matchLabel === r.title
                              ? "Matched"
                              : r.matchLabel}
                        </span>
                      </span>
                      <EptsChip status={r.eptsStatus} />
                      <span className="hidden text-end text-sm tabular-nums sm:block">
                        {formatDistance(r.distanceM)}
                        <span className="type-small block text-muted">
                          {r.sprintCount} sprints · {formatSpeed(r.maxSprintSpeedMps)}
                        </span>
                      </span>
                      <ChevronRight
                        aria-hidden
                        className="size-4 shrink-0 text-muted rtl:-scale-x-100"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </DrawerSection>
        </>
      )}

      <WearableSessionDrawer sessionId={open} onOpenChange={(o) => !o && setOpen(null)} />
    </div>
  );
}
