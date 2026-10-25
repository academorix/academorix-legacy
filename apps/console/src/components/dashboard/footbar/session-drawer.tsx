import type { WearableSessionDetail } from "@academorix/api";
import { useEptsTimeline, useWearableSession } from "@academorix/api/react";
import type { Id, WearableActivity } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useState, type ReactNode } from "react";

import { useT } from "@/lib/i18n";

import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { formatDate, formatTime, formatTimeRange } from "../format";
import { ErrorNote, DetailSkeleton } from "../ui";
import { SplitsChart } from "./charts";
import { EptsChip } from "./chips";
import { EptsCostDrawer, EptsSection } from "./epts";
import { formatDuration, formatPercent } from "./units";
import { useUnitFormat } from "./use-units";

/*
 * One imported Footbar session (lg; a bottom sheet below 900px), page-local over
 * whatever opened it (the athlete profile's Footbar tab nests it over that drawer).
 * The drawer's one primary action is "Fetch match timeline (EPTS)" — only when the
 * server says `canFetchEpts`; otherwise the EPTS section states `eptsBlockedReason`.
 */

/** Catalog keys for the activity words — render with `t(ACTIVITY_LABEL[a])`. */
export const ACTIVITY_LABEL: Record<WearableActivity, AcademorixMessageKey> = {
  match: "console.development.footbar.session.activity.match",
  small_sided: "console.development.footbar.session.activity.smallSided",
  training: "console.development.footbar.session.activity.training",
  running: "console.development.footbar.session.activity.running",
};

export function WearableSessionDrawer({
  sessionId,
  onOpenChange,
}: {
  /** null = closed. */
  sessionId: Id<"wearableSession"> | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  // Keep the last id while the exit animation plays.
  const [shown, setShown] = useState(sessionId);
  if (sessionId && sessionId !== shown) setShown(sessionId);
  return (
    <OverlaySheet
      ariaLabel={t("console.development.footbar.session.title")}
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
  const t = useT();
  const q = useWearableSession(id);
  if (q.isError)
    return (
      <ResourceDrawer
        cancelLabel={t("console.development.footbar.session.close")}
        title={t("console.development.footbar.session.title")}
      >
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer
        cancelLabel={t("console.development.footbar.session.close")}
        title={t("console.development.footbar.session.title")}
      >
        <DetailSkeleton label={t("console.development.footbar.session.loading")} rows={6} />
      </ResourceDrawer>
    );
  return <SessionDetail session={q.data} />;
}

function SessionDetail({ session: s }: { session: WearableSessionDetail }) {
  const { formatDistance, formatSpeed } = useUnitFormat();
  const t = useT();
  const [costOpen, setCostOpen] = useState(false);
  const timeline = useEptsTimeline(s.id);
  const status = timeline.data?.status ?? s.epts?.status ?? null;
  const m = s.metrics;

  return (
    <>
      <ResourceDrawer
        cancelLabel={t("console.development.footbar.session.close")}
        meta={status ? <EptsChip status={status} /> : null}
        primary={
          s.canFetchEpts
            ? {
                label:
                  status === "ready"
                    ? t("console.development.footbar.session.fetchAgain")
                    : t("console.development.footbar.session.fetchEpts"),
                onPress: () => setCostOpen(true),
                isDisabled: status === "preparing",
              }
            : undefined
        }
        subtitle={
          <span className="tabular-nums">
            {s.athleteName} · {formatDate(s.startsAt)} · {formatTimeRange(s.startsAt, s.endsAt)} ·{" "}
            {t(ACTIVITY_LABEL[s.activity])}
          </span>
        }
        title={s.title}
      >
        <div className="space-y-6">
          <DrawerSection title={t("console.development.footbar.session.matchedTo")}>
            {s.matchedEvent ? (
              <p className="type-small">
                <span className="font-medium">{s.matchedEvent.title}</span>{" "}
                <span className="text-muted">
                  · {s.matchedEvent.teamName} · {formatDate(s.matchedEvent.startsAt)}{" "}
                  {formatTime(s.matchedEvent.startsAt)}
                </span>
              </p>
            ) : (
              <p className="type-small">
                <span className="font-medium">
                  {t("console.development.footbar.session.ownTraining")}
                </span>{" "}
                <span className="text-muted">
                  {t("console.development.footbar.session.ownTrainingNote")}
                </span>
              </p>
            )}
          </DrawerSection>

          <DrawerSection title={t("console.development.footbar.session.stats")}>
            <DrawerFacts
              items={[
                {
                  label: t("console.development.footbar.session.duration"),
                  value: <Num>{formatDuration(m.durationS)}</Num>,
                },
                {
                  label: t("console.development.footbar.session.playingTime"),
                  value: <Num>{formatDuration(m.playingTimeS)}</Num>,
                },
                {
                  label: t("console.development.footbar.session.distance"),
                  value: <Num>{formatDistance(m.distanceM)}</Num>,
                },
                {
                  label: t("console.development.footbar.session.hsrDistance"),
                  value: <Num>{formatDistance(m.hsrPlusM)}</Num>,
                },
                {
                  label: t("console.development.footbar.session.sprints"),
                  value: <Num>{m.sprintCount}</Num>,
                },
                {
                  label: t("console.development.footbar.session.maxSprintSpeed"),
                  value: <Num>{formatSpeed(m.maxSprintSpeedMps)}</Num>,
                },
                {
                  label: t("console.development.footbar.session.avgSprintSpeed"),
                  value: <Num>{formatSpeed(m.avgSprintSpeedMps)}</Num>,
                },
                {
                  label: t("console.development.footbar.session.timeTo18"),
                  value: (
                    <Num>{m.accelerationS === null ? "—" : `${m.accelerationS.toFixed(2)} s`}</Num>
                  ),
                },
                {
                  label: t("console.development.footbar.session.shots"),
                  value: <Num>{m.shotCount}</Num>,
                },
                {
                  label: t("console.development.footbar.session.maxShotSpeed"),
                  value: <Num>{formatSpeed(m.maxShotSpeedMps)}</Num>,
                },
                {
                  label: t("console.development.footbar.session.passes"),
                  value: <Num>{m.passCount}</Num>,
                },
                {
                  label: t("console.development.footbar.session.activity"),
                  value: <Num>{formatPercent(m.activityPct)}</Num>,
                },
                ...(m.rating !== null
                  ? [
                      {
                        label: t("console.development.footbar.session.rating"),
                        value: <Num>{`${m.rating.toFixed(1)} / 5`}</Num>,
                      },
                    ]
                  : []),
                ...(s.position
                  ? [
                      {
                        label: t("console.development.footbar.session.position"),
                        value: s.position,
                      },
                    ]
                  : []),
              ]}
            />
          </DrawerSection>

          <DrawerSection title={t("console.development.footbar.session.splits")}>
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
