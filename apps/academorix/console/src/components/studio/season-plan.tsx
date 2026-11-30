import { useAdminSeasons, useStudioPlans, useStudioTeams } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Chip, Link } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo } from "react";
import { useNavigate, useParams } from "react-router";

import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { EmptyState } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";

import {
  buildSeasonLoad,
  buildSeasonWeeks,
  phaseBands,
  placedFromSummaries,
  type SeasonPhase,
} from "./season-model";
import { SelectInput } from "./studio-kit";
import { StudioPage } from "./studio-page";
import { studioSectionHref } from "./studio-sections";

// Phase tones: theme tokens; the phase label carries the meaning, not the colour.
const PHASE_TONE: Record<SeasonPhase, string> = {
  pre_season: "bg-warning-soft",
  competition: "bg-accent-soft",
  transition: "bg-default",
};

/**
 * Route: /studio/season/:team (and /studio/season, the first team) — the season plan in the Studio
 * hub frame. The team is in the address, so a team record can link to its season plan.
 */
export function SeasonPlanRoute() {
  const { t } = useI18n();
  const { team } = useParams();
  const navigate = useNavigate();
  const teams = useStudioTeams();
  const known = (teams.data ?? []).find((x) => x.id === team);
  // A team in the address that is not one of the person's Studio teams (unknown, or out of reach)
  // shows the not-open state, never another team's plan.
  const unknownTeam = !!team && !!teams.data && !known;
  const first = teams.data?.[0];
  const teamId = unknownTeam ? undefined : (known?.id ?? first?.id);
  return (
    <StudioPage
      actions={
        teams.data?.length ? (
          <SelectInput
            className="w-56"
            label={t("console.studio.season.team")}
            options={teams.data.map((x) => ({ id: x.id as string, label: x.name }))}
            value={teamId ?? ""}
            onChange={(id) => void navigate(studioSectionHref("season", id))}
          />
        ) : undefined
      }
      description={t("console.studio.season.lead")}
      documentTitle={t("console.studio.season.title")}
      seasonTeamId={teamId ?? null}
      title={t("console.studio.season.title")}
    >
      {unknownTeam ? (
        <EmptyState
          action={
            first ? (
              <Link
                className="type-small font-semibold text-link"
                href={studioSectionHref("season", first.id)}
              >
                {t("console.studio.season.openTeam", { team: first.name })}
              </Link>
            ) : undefined
          }
          pictogram="session"
          title={t("console.studio.season.unknownTeam")}
          why={t("console.studio.season.unknownTeamWhy")}
        />
      ) : (
        <SeasonPlanBody teamId={teamId} />
      )}
    </StudioPage>
  );
}

function SeasonPlanBody({ teamId }: { teamId: Id<"team"> | undefined }) {
  const { t, locale } = useI18n();
  const teams = useStudioTeams();
  const seasons = useAdminSeasons();
  const plans = useStudioPlans(teamId);

  const season = useMemo(() => {
    const rows = seasons.data?.seasons ?? [];
    return (
      rows.find((r) => r.season.status === "active") ??
      rows.find((r) => r.season.status === "upcoming") ??
      null
    )?.season;
  }, [seasons.data]);

  // The list answer carries each plan's session start and load: no per-plan read.
  const placed = useMemo(() => placedFromSummaries(plans.data ?? []), [plans.data]);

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
      <section aria-label={t("console.studio.season.title")} className="flex flex-col gap-3">
        {season ? (
          <p className="type-small text-muted">
            {t("console.studio.season.description", { season: season.name })}
          </p>
        ) : null}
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
            {outside.length ? (
              <p className="type-small text-muted">
                {t("console.studio.season.outside", { count: outside.length })}
              </p>
            ) : null}
            {!placed.length ? (
              <p className="type-small text-muted">
                {t("console.studio.season.noPlans")}{" "}
                <Link className="underline" href="/studio">
                  {t("console.studio.season.openStudio")}
                </Link>
              </p>
            ) : null}
            <p className="sr-only">{t("console.studio.season.peak", { load: peak })}</p>
          </div>
        )}
      </section>
    </div>
  );
}
