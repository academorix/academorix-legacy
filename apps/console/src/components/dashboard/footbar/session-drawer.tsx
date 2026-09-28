import type { WearableSessionDetail } from "@academorix/api";
import { useEptsTimeline, useWearableSession } from "@academorix/api/react";
import type { Id, WearableActivity } from "@academorix/domain";
import { useState, type ReactNode } from "react";

import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { formatDate, formatTime, formatTimeRange } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import { SplitsChart } from "./charts";
import { EptsChip } from "./chips";
import { EptsCostDrawer, EptsSection } from "./epts";
import { formatDistance, formatDuration, formatPercent, formatSpeed } from "./units";

/*
 * One imported Footbar session (lg; a bottom sheet below 900px), page-local over
 * whatever opened it (the athlete profile's Footbar tab nests it over that drawer).
 * The drawer's one primary action is "Fetch match timeline (EPTS)" — only when the
 * server says `canFetchEpts`; otherwise the EPTS section states `eptsBlockedReason`.
 */

export const ACTIVITY_LABEL: Record<WearableActivity, string> = {
  match: "Match",
  small_sided: "Small-sided game",
  training: "Training",
  running: "Running",
};

export function WearableSessionDrawer({
  sessionId,
  onOpenChange,
}: {
  /** null = closed. */
  sessionId: Id<"wearableSession"> | null;
  onOpenChange: (open: boolean) => void;
}) {
  // Keep the last id while the exit animation plays.
  const [shown, setShown] = useState(sessionId);
  if (sessionId && sessionId !== shown) setShown(sessionId);
  return (
    <OverlaySheet
      ariaLabel="Footbar session"
      isOpen={sessionId !== null}
      size="lg"
      onExited={() => setShown(null)}
      onOpenChange={onOpenChange}
    >
      {shown ? <SessionBody id={shown} /> : null}
    </OverlaySheet>
  );
}

function SessionBody({ id }: { id: Id<"wearableSession"> }) {
  const q = useWearableSession(id);
  if (q.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Footbar session">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer cancelLabel="Close" title="Footbar session">
        <RowsSkeleton label="Loading session" rows={6} />
      </ResourceDrawer>
    );
  return <SessionDetail session={q.data} />;
}

function SessionDetail({ session: s }: { session: WearableSessionDetail }) {
  const [costOpen, setCostOpen] = useState(false);
  const timeline = useEptsTimeline(s.id);
  const status = timeline.data?.status ?? s.epts?.status ?? null;
  const m = s.metrics;

  return (
    <>
      <ResourceDrawer
        cancelLabel="Close"
        meta={status ? <EptsChip status={status} /> : null}
        primary={
          s.canFetchEpts
            ? {
                label: status === "ready" ? "Fetch timeline again" : "Fetch match timeline (EPTS)",
                onPress: () => setCostOpen(true),
                isDisabled: status === "preparing",
              }
            : undefined
        }
        subtitle={
          <span className="tabular-nums">
            {s.athleteName} · {formatDate(s.startsAt)} · {formatTimeRange(s.startsAt, s.endsAt)} ·{" "}
            {ACTIVITY_LABEL[s.activity]}
          </span>
        }
        title={s.title}
      >
        <div className="space-y-6">
          <DrawerSection title="Matched to">
            {s.matchedEvent ? (
              <p className="text-sm">
                <span className="font-medium">{s.matchedEvent.title}</span>{" "}
                <span className="text-muted">
                  · {s.matchedEvent.teamName} ·{" "}
                  {formatDate(s.matchedEvent.startsAt)} {formatTime(s.matchedEvent.startsAt)}
                </span>
              </p>
            ) : (
              <p className="text-sm">
                <span className="font-medium">Own training</span>{" "}
                <span className="text-muted">
                  — no scheduled session or match overlapped this recording.
                </span>
              </p>
            )}
          </DrawerSection>

          <DrawerSection title="Stats">
            <DrawerFacts
              items={[
                { label: "Duration", value: <Num>{formatDuration(m.durationS)}</Num> },
                { label: "Playing time", value: <Num>{formatDuration(m.playingTimeS)}</Num> },
                { label: "Distance", value: <Num>{formatDistance(m.distanceM)}</Num> },
                { label: "HSR+ distance", value: <Num>{formatDistance(m.hsrPlusM)}</Num> },
                { label: "Sprints", value: <Num>{m.sprintCount}</Num> },
                { label: "Max sprint speed", value: <Num>{formatSpeed(m.maxSprintSpeedMps)}</Num> },
                { label: "Avg sprint speed", value: <Num>{formatSpeed(m.avgSprintSpeedMps)}</Num> },
                {
                  label: "Time to 18 km/h",
                  value: (
                    <Num>{m.accelerationS === null ? "—" : `${m.accelerationS.toFixed(2)} s`}</Num>
                  ),
                },
                { label: "Shots", value: <Num>{m.shotCount}</Num> },
                { label: "Max shot speed", value: <Num>{formatSpeed(m.maxShotSpeedMps)}</Num> },
                { label: "Passes", value: <Num>{m.passCount}</Num> },
                { label: "Activity", value: <Num>{formatPercent(m.activityPct)}</Num> },
                ...(m.rating !== null
                  ? [{ label: "Footbar rating", value: <Num>{`${m.rating.toFixed(1)} / 5`}</Num> }]
                  : []),
                ...(s.position ? [{ label: "Position", value: s.position }] : []),
              ]}
            />
          </DrawerSection>

          <DrawerSection title="Distance per 5 minutes">
            <SplitsChart splits={m.splits} />
          </DrawerSection>

          <EptsSection session={s} />
        </div>
      </ResourceDrawer>

      {s.canFetchEpts ? (
        <EptsCostDrawer
          isOpen={costOpen}
          sessionId={s.id}
          sessionTitle={s.title}
          onOpenChange={setCostOpen}
        />
      ) : null}
    </>
  );
}

function Num({ children }: { children: ReactNode }) {
  return <span className="tabular-nums">{children}</span>;
}
