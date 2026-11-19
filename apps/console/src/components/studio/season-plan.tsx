import {
  studioKeys,
  useAdminSeasons,
  useApi,
  useStudioPlans,
  useStudioTeams,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { planTotals } from "@academorix/domain";
import { useQueries } from "@tanstack/react-query";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { ErrorNote, Panel, RowsSkeleton } from "@/components/dashboard/ui";
import { EmptyState } from "@/components/platform";
import { useI18n } from "@/lib/i18n";

import {
  buildSeasonLoad,
  buildSeasonWeeks,
  phaseBands,
  type PlacedPlan,
  type SeasonPhase,
} from "./season-model";
import { SelectInput } from "./studio-kit";

// Phase tones: theme tokens; the phase label carries the meaning, not the colour.
const PHASE_TONE: Record<SeasonPhase, string> = {
  pre_season: "bg-warning-soft",
  competition: "bg-accent-soft",
  transition: "bg-default",
};

export function SeasonPlanRoute() {
  const { t, locale } = useI18n();
  const api = useApi();
  const teams = useStudioTeams();
  const seasons = useAdminSeasons();
  const [teamPick, setTeamPick] = useState("");
  const teamId = (teamPick || teams.data?.[0]?.id || undefined) as Id<"team"> | undefined;
  const plans = useStudioPlans(teamId);

  const season = useMemo(() => {
    const rows = seasons.data?.seasons ?? [];
    return (
      rows.find((r) => r.season.status === "active") ??
      rows.find((r) => r.season.status === "upcoming") ??
      null
    )?.season;
  }, [seasons.data]);

  // Only plans with a session attached have a date; the detail read carries the session time.
  const attached = (plans.data ?? []).filter((p) => p.eventId);
  const details = useQueries({
    queries: attached.map((p) => ({
      queryKey: studioKeys.plan(p.id),
      queryFn: () => api.studioPlan(p.id),
    })),
  });
  const detailsLoading = details.some((d) => d.isLoading);

  const placed: PlacedPlan[] = useMemo(
    () =>
      details.flatMap((d) =>
        d.data?.session
          ? [
              {
                planId: d.data.id,
                title: d.data.title,
                startsAt: d.data.session.startsAt,
                minutes: d.data.session.minutes || planTotals(d.data).minutes,
                load: planTotals(d.data).load,
              },
            ]
          : [],
      ),
    [details],
  );

  const weeks = useMemo(
    () => (season ? buildSeasonWeeks(season.startsOn, season.endsOn) : []),
    [season],
  );
  const { rows, outside, peak } = useMemo(() => buildSeasonLoad(weeks, placed), [weeks, placed]);
  const bands = useMemo(() => phaseBands(weeks), [weeks]);

  const phaseLabel: Record<SeasonPhase, string> = {
    pre_season: t("console.studio.season.phase.preSeason"),
    competition: t("console.studio.season.phase.competition"),
    transition: t("console.studio.season.phase.transition"),
  };
  const dayFmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

  if (teams.isLoading || seasons.isLoading || plans.isLoading)
    return <RowsSkeleton label={t("console.studio.season.loading")} rows={6} />;
  const error = teams.error ?? seasons.error ?? plans.error;
  if (error) return <ErrorNote error={error} onRetry={() => void plans.refetch()} />;

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title={t("console.studio.season.title")}
        description={
          season ? t("console.studio.season.description", { season: season.name }) : undefined
        }
        action={
          <SelectInput
            label={t("console.studio.season.team")}
            value={teamId ?? ""}
            onChange={setTeamPick}
            options={(teams.data ?? []).map((x) => ({ id: x.id as string, label: x.name }))}
          />
        }
      >
        {!season || !weeks.length ? (
          <EmptyState
            title={t("console.studio.season.noSeason")}
            why={t("console.studio.season.noSeasonWhy")}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <ol
              aria-label={t("console.studio.season.phases")}
              className="flex overflow-hidden rounded-surface border border-border"
            >
              {bands.map((b) => (
                <li
                  key={b.from}
                  style={{ flexGrow: b.length }}
                  className={clsx("px-2 py-1 type-small font-semibold", PHASE_TONE[b.phase])}
                >
                  {phaseLabel[b.phase]} ·{" "}
                  {t("console.studio.season.weeksCount", { count: b.length })}
                </li>
              ))}
            </ol>
            <p className="type-small text-muted">{t("console.studio.season.loadNote")}</p>
            {detailsLoading ? (
              <RowsSkeleton label={t("console.studio.season.loading")} rows={3} />
            ) : (
              <ul className="flex flex-col gap-1">
                {rows.map((r) => (
                  <li
                    key={r.week.startsOn}
                    className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3 rounded-surface border border-border bg-surface p-2"
                  >
                    <div>
                      <p className="type-small font-semibold">
                        {t("console.studio.season.week", { n: r.week.index + 1 })}
                      </p>
                      <p className="type-small text-muted">
                        {dayFmt.format(new Date(`${r.week.startsOn}T00:00:00Z`))}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <div
                        role="img"
                        aria-label={t("console.studio.season.loadBar", {
                          load: r.load,
                          sessions: r.sessions,
                          minutes: r.minutes,
                        })}
                        className="h-2 rounded-full bg-default"
                      >
                        <div
                          className="h-2 rounded-full bg-accent"
                          style={{ width: `${Math.round(r.share * 100)}%` }}
                        />
                      </div>
                      <p className="mt-1 truncate type-small text-muted">
                        {r.plans.length
                          ? r.plans.map((p) => p.title).join(" · ")
                          : t("console.studio.season.noSessions")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Chip size="sm" variant="soft">
                        {phaseLabel[r.week.phase]}
                      </Chip>
                      <span className="type-small tabular-nums">
                        {t("console.studio.season.weekTotals", {
                          sessions: r.sessions,
                          load: r.load,
                        })}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {outside.length ? (
              <p className="type-small text-muted">
                {t("console.studio.season.outside", { count: outside.length })}
              </p>
            ) : null}
            {!placed.length && !detailsLoading ? (
              <p className="type-small text-muted">
                {t("console.studio.season.noPlans")}{" "}
                <Link className="underline" to="/studio">
                  {t("console.studio.season.openStudio")}
                </Link>
              </p>
            ) : null}
            <p className="sr-only">{t("console.studio.season.peak", { load: peak })}</p>
          </div>
        )}
      </Panel>
    </div>
  );
}
