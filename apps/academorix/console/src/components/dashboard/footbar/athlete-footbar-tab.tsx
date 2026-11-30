import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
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

import { useT } from "@/components/i18n/i18n";

import { TabHeader } from "../athletes/profile-kit";
import { DrawerFacts, DrawerSection } from "../drawer";
import { formatDate, formatShortDate, formatTime } from "../format";
import { ConnectionChip, EptsChip } from "./chips";
import { ACTIVITY_LABEL, WearableSessionDrawer } from "./session-drawer";
import { useUnitFormat } from "./use-units";
import { useNow } from "@/hooks/use-now";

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
  const t = useT();
  const status = useFootbarStatus(athleteId);
  return (
    <PageState
      error={status.error}
      isPending={!status.data}
      label={t("console.development.footbar.tab.loading")}
      rows={5}
      onRetry={() => void status.refetch()}
    >
      {status.data ? <FootbarTabBody athleteId={athleteId} v={status.data} /> : null}
    </PageState>
  );
}

function FootbarTabBody({
  athleteId,
  v,
}: {
  athleteId: Id<"athlete">;
  v: NonNullable<ReturnType<typeof useFootbarStatus>["data"]>;
}) {
  const openedAt = useNow();
  const { formatDistance, formatSpeed } = useUnitFormat();
  const t = useT();
  const sessions = useWearableSessions({ athleteId });
  const pending = useAttributeSuggestions({ athleteId, status: "pending" });
  const [open, setOpen] = useState<Id<"wearableSession"> | null>(null);

  const rows = sessions.data;
  const summary = useMemo(() => {
    if (!rows) return null;
    const since = openedAt - SIX_WEEKS_MS;
    return {
      season: totals(rows),
      recent: totals(rows.filter((r) => Date.parse(r.startsAt) >= since)),
    };
  }, [openedAt, rows]);

  const needsReconnect = v.status === "needs_reconnect";

  return (
    <div className="space-y-6">
      <TabHeader title="Footbar">{t("console.development.footbar.tab.intro")}</TabHeader>

      <DrawerSection title={t("console.development.footbar.tab.connection")}>
        <div className="space-y-3 rounded-surface border border-separator bg-surface p-3">
          <div className="flex flex-wrap items-center gap-2">
            <ConnectionChip status={v.status} />
            {v.connection?.lastSyncAt ? (
              <span className="type-small text-muted tabular-nums">
                {t("console.development.footbar.tab.lastSync", {
                  date: formatDate(v.connection.lastSyncAt),
                  time: formatTime(v.connection.lastSyncAt),
                })}
              </span>
            ) : null}
          </div>
          {needsReconnect ? (
            <p className="flex items-start gap-2 type-small text-warning" role="status">
              <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                <strong>{t("console.development.footbar.tab.reconnectNeeded")}</strong>{" "}
                {v.connection?.statusReason ?? t("console.development.footbar.tab.linkStopped")}{" "}
                {t("console.development.footbar.tab.reconsent")}
              </span>
            </p>
          ) : null}
          {v.connection ? (
            <p className="type-small text-muted">
              {t("console.development.footbar.tab.linked", {
                date: formatDate(v.connection.connectedAt),
                name: v.connection.connectedByName,
              })}
              {v.consent.granted && v.consent.byName
                ? v.consent.at
                  ? t("console.development.footbar.tab.consentedOn", {
                      name: v.consent.byName,
                      date: formatDate(v.consent.at),
                    })
                  : t("console.development.footbar.tab.consented", { name: v.consent.byName })
                : ""}
            </p>
          ) : (
            <p className="type-small flex items-start gap-2 text-muted">
              <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
              {v.blockedReason ?? t("console.development.footbar.tab.notConnected")}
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
            {t("console.development.footbar.tab.pendingSuggestions", {
              count: pending.data.length,
            })}
          </Link>
        </p>
      ) : null}

      <PageState
        error={sessions.error}
        isPending={!summary || !rows}
        label={t("console.development.footbar.tab.loadingSessions")}
        onRetry={() => void sessions.refetch()}
      >
        {summary && rows ? (
          <>
            <DrawerSection title={t("console.development.footbar.tab.totals")}>
              <DrawerFacts
                items={[
                  {
                    label: t("console.development.footbar.tab.season"),
                    value: (
                      <span className="tabular-nums">
                        {t("console.development.footbar.tab.totalsLine", {
                          sessions: summary.season.sessions,
                          distance: formatDistance(summary.season.distanceM),
                          sprints: summary.season.sprints,
                        })}
                      </span>
                    ),
                  },
                  {
                    label: t("console.development.footbar.tab.last6Weeks"),
                    value: (
                      <span className="tabular-nums">
                        {t("console.development.footbar.tab.totalsLine", {
                          sessions: summary.recent.sessions,
                          distance: formatDistance(summary.recent.distanceM),
                          sprints: summary.recent.sprints,
                        })}
                      </span>
                    ),
                  },
                  {
                    label: t("console.development.footbar.tab.hsr6Weeks"),
                    value: (
                      <span className="tabular-nums">
                        {formatDistance(summary.recent.hsrPlusM)}
                      </span>
                    ),
                  },
                  {
                    label: t("console.development.footbar.tab.topSprint"),
                    value: <span className="tabular-nums">{formatSpeed(summary.season.max)}</span>,
                  },
                ]}
              />
            </DrawerSection>

            <DrawerSection title={t("console.development.footbar.tab.recentSessions")}>
              {rows.length === 0 ? (
                <EmptyState
                  title={t("console.development.footbar.tab.emptyTitle")}
                  why={t("console.development.footbar.tab.emptyBody")}
                />
              ) : (
                <ul className="divide-y divide-separator overflow-hidden rounded-surface border border-separator">
                  {rows.slice(0, 20).map((r) => (
                    <li key={r.id}>
                      <button
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-start hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                        type="button"
                        onClick={() => setOpen(r.id)}
                      >
                        <span className="w-14 shrink-0 type-data text-muted tabular-nums">
                          {formatShortDate(r.startsAt)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate type-small font-medium">{r.title}</span>
                          <span className="type-small block truncate text-muted">
                            {t(ACTIVITY_LABEL[r.activity])} ·{" "}
                            {r.match.kind === "own_training"
                              ? t("console.development.footbar.session.ownTraining")
                              : r.matchLabel === r.title
                                ? t("console.development.footbar.tab.matched")
                                : r.matchLabel}
                          </span>
                        </span>
                        <EptsChip status={r.eptsStatus} />
                        <span className="hidden text-end type-data tabular-nums sm:block">
                          {formatDistance(r.distanceM)}
                          <span className="type-small block text-muted">
                            {t("console.development.footbar.tab.sprintsLine", {
                              count: r.sprintCount,
                              speed: formatSpeed(r.maxSprintSpeedMps),
                            })}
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
        ) : null}
      </PageState>

      <WearableSessionDrawer sessionId={open} onOpenChange={(o) => !o && setOpen(null)} />
    </div>
  );
}
