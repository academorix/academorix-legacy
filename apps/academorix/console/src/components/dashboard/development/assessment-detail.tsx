import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import {
  useAdminAthletes,
  useAdminTeams,
  useAthleteAssessments,
  useAthleteGoals,
} from "@academorix/api/react";
import type { AthleteAssessment } from "@academorix/api";
import { isId, sport, type Id } from "@academorix/domain";
import { ArrowDownRight, CirclePlus, Star, TargetDart } from "@gravity-ui/icons";
import { useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { formatDate } from "../format";
import { FromTo } from "../from-to";
import { sportLabel } from "../sports-labels";
import {
  assessmentRecommendations,
  categoryComparison,
  placeAssessment,
  scoreReadings,
  type AssessmentPlace,
  type Recommendation,
  type ScoreReading,
} from "./assessment-detail-model";
import { TrendMark } from "./kit";
import { skillTargets } from "./skill-taxonomy-model";
import { CategoryRow } from "./skills-view";

/*
 * Development → Assessments → one assessment (spec 051 plan §28)
 *   /development/assessments/:athleteId/:assessmentId
 * Overview (date, sport, team, season, assessor, place in the history), categories (current vs
 * previous vs target), scores per attribute, recommendations worked out from those numbers (each
 * says why), the coach's comment, and the sport's history with this one marked. Back returns to
 * the athlete's assessment history. Targets are the athlete's goal targets from the server
 * (hidden for a young athlete's family), never invented here.
 */

const day = (iso: string) => formatDate(iso.slice(0, 10));

export function AssessmentDetailRoute() {
  const t = useT();
  const navigate = useNavigate();
  const { athleteId, assessmentId } = useParams();
  // An address that names no athlete reads nothing and lands on "not found".
  const id = athleteId !== undefined && isId("athlete", athleteId) ? athleteId : null;
  const q = useAthleteAssessments(id);
  const goals = useAthleteGoals(id);
  const athletes = useAdminAthletes();
  const teams = useAdminTeams();
  const row = athletes.data?.find((r) => r.athlete.id === id);
  const place = useMemo(
    () => placeAssessment(q.data ?? [], assessmentId ?? ""),
    [q.data, assessmentId],
  );
  const current = goals.data?.current;
  const targets = useMemo(() => skillTargets(current ?? []), [current]);
  const athleteName = row ? `${row.athlete.firstName} ${row.athlete.lastName}` : null;
  const backTo = id ? `/development/assessments/${id}` : "/development/assessments";
  return (
    <RouteDrawer kind="skill" ariaLabel={t("console.development.assessment.drawer")} size="lg">
      <ResourceDrawer
        backLabel={t("console.development.assessment.back")}
        cancelLabel={t("console.development.skills.close")}
        subtitle={
          place
            ? `${day(place.assessment.assessedAt)} · ${sportLabel(t, place.assessment.sportKey)}`
            : undefined
        }
        title={athleteName ?? t("console.development.assessment.drawer")}
        onBack={() => void navigate(backTo)}
      >
        <PageState
          error={q.error}
          isPending={id !== null && q.isPending}
          label={t("console.development.skills.loading")}
          onRetry={() => void q.refetch()}
        >
          {place && id ? (
            <AssessmentBody
              athleteId={id}
              place={place}
              targets={targets}
              teamName={
                teams.data?.find((r) => r.team.id === place.assessment.teamId)?.team.name ?? null
              }
            />
          ) : (
            <EmptyState
              title={t("console.development.assessment.notFound")}
              why={t("console.development.assessment.notFoundWhy")}
            />
          )}
        </PageState>
      </ResourceDrawer>
    </RouteDrawer>
  );
}

function AssessmentBody({
  athleteId,
  place,
  targets,
  teamName,
}: {
  athleteId: Id<"athlete">;
  place: AssessmentPlace<AthleteAssessment>;
  targets: Readonly<Record<string, number>>;
  teamName: string | null;
}) {
  const t = useT();
  const { assessment: a, previous, history, position } = place;
  const groups = useMemo(
    () => scoreReadings(sport(a.sportKey).attributeSet.attributes, a, previous, targets),
    [a, previous, targets],
  );
  const categories = categoryComparison(groups, a.assessedAt, previous?.assessedAt ?? null);
  const recommendations = assessmentRecommendations(groups);
  const rated = groups.filter((g) => g.rows.some((r) => r.current !== null));
  return (
    <div className="space-y-6">
      <DrawerSection title={t("console.development.assessment.overview")}>
        <DrawerFacts
          items={[
            { label: t("console.development.assessment.date"), value: day(a.assessedAt) },
            { label: t("console.development.assessment.sport"), value: sportLabel(t, a.sportKey) },
            {
              label: t("console.development.assessment.team"),
              value: teamName ?? <span className="text-muted">—</span>,
            },
            {
              label: t("console.development.assessment.season"),
              value: a.seasonName ?? <span className="text-muted">—</span>,
            },
            { label: t("console.development.assessment.assessor"), value: a.assessedByName },
            {
              label: t("console.development.assessment.position"),
              value: t("console.development.assessment.positionValue", {
                position,
                total: history.length,
              }),
            },
          ]}
        />
      </DrawerSection>

      <DrawerSection title={t("console.development.assessment.categories")}>
        {previous ? null : (
          <p className="type-small text-muted">{t("console.development.assessment.first")}</p>
        )}
        <ul className="divide-y divide-separator">
          {categories.map((c) => (
            <CategoryRow key={c.category} c={c} withTarget />
          ))}
        </ul>
      </DrawerSection>

      <DrawerSection title={t("console.development.assessment.scores")}>
        {rated.length === 0 ? (
          <p className="type-small text-muted">{t("console.development.assessment.noScores")}</p>
        ) : (
          <div className="space-y-3">
            {rated.map((g) => (
              <section
                key={g.category}
                aria-label={t(`console.development.skills.category.${g.category}`)}
              >
                <h4 className="type-small font-semibold text-muted">
                  {t(`console.development.skills.category.${g.category}`)}
                </h4>
                <ul className="divide-y divide-separator">
                  {g.rows.map((r) => (
                    <ScoreRow key={r.key} r={r} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </DrawerSection>

      <DrawerSection title={t("console.development.assessment.recommendations")}>
        <p className="type-small text-muted">
          {t("console.development.assessment.recommendationsWhy")}
        </p>
        {recommendations.length === 0 ? (
          <p className="type-small">{t("console.development.assessment.noRecommendations")}</p>
        ) : (
          <ul className="space-y-2">
            {recommendations.map((rec) => (
              <RecommendationItem
                key={rec.kind === "rate_category" ? `${rec.kind}:${rec.category}` : rec.key}
                rec={rec}
              />
            ))}
          </ul>
        )}
      </DrawerSection>

      {a.note ? (
        <DrawerSection title={t("console.development.assessment.comment")}>
          <p className="type-small [overflow-wrap:anywhere]">{a.note}</p>
        </DrawerSection>
      ) : null}

      <DrawerSection title={t("console.development.assessment.history")}>
        <ol className="divide-y divide-separator">
          {[...history].reverse().map((h) => {
            const current = h.id === a.id;
            return (
              <li
                key={h.id}
                className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1"
              >
                <Link
                  aria-current={current ? "page" : undefined}
                  className="font-semibold underline-offset-4 hover:underline aria-[current=page]:text-foreground"
                  to={`/development/assessments/${athleteId}/${h.id}`}
                >
                  {day(h.assessedAt)}
                </Link>
                <span className="type-small text-muted">
                  {current ? `${t("console.development.assessment.thisOne")} · ` : ""}
                  {t("console.development.skills.assessedBy", { name: h.assessedByName })}
                  {` · ${t("console.development.assessment.changedCount", { count: h.changed.length })}`}
                </span>
              </li>
            );
          })}
        </ol>
      </DrawerSection>
    </div>
  );
}

/** One attribute: this rating (from the one before), its direction, change and target. */
function ScoreRow({ r }: { r: ScoreReading }) {
  const t = useT();
  return (
    <li className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-1">
      <span className="min-w-28 flex-1">{r.label}</span>
      <span className="tabular-nums">
        {r.current === null ? (
          <span className="text-muted">{t("console.development.skills.notRated")}</span>
        ) : r.previous === null ? (
          <span className="font-semibold">{r.current}</span>
        ) : (
          <FromTo
            from={r.previous}
            label={t("console.development.skills.to")}
            to={<span className="font-semibold">{r.current}</span>}
          />
        )}
      </span>
      <TrendMark direction={r.trend} showLabel />
      {r.target !== null ? (
        <span className="type-small text-muted tabular-nums">
          {t("console.development.skills.target", { target: r.target })}
          {r.gap !== null
            ? ` · ${t(r.gap > 0 ? "console.development.skills.toGo" : "console.development.skills.reached", { gap: Math.abs(r.gap) })}`
            : ""}
        </span>
      ) : null}
    </li>
  );
}

const REC_ICON: Record<Recommendation["kind"], { icon: typeof Star; className: string }> = {
  reverse_decline: { icon: ArrowDownRight, className: "text-danger" },
  close_gap: { icon: TargetDart, className: "text-muted" },
  rate_category: { icon: CirclePlus, className: "text-muted" },
  build_on_strength: { icon: Star, className: "text-success" },
};

/** A recommendation in words, with the figures behind it; the icon only repeats the kind. */
function RecommendationItem({ rec }: { rec: Recommendation }) {
  const t = useT();
  const { icon: Icon, className } = REC_ICON[rec.kind];
  const category = t(`console.development.skills.category.${rec.category}`);
  const text =
    rec.kind === "reverse_decline"
      ? t("console.development.assessment.rec.reverseDecline", {
          skill: rec.label,
          change: Math.abs(rec.change),
          previous: rec.previous,
          current: rec.current,
        })
      : rec.kind === "close_gap"
        ? t("console.development.assessment.rec.closeGap", {
            skill: rec.label,
            gap: rec.gap,
            target: rec.target,
            current: rec.current,
          })
        : rec.kind === "rate_category"
          ? t("console.development.assessment.rec.rateCategory", { category })
          : t("console.development.assessment.rec.buildOnStrength", {
              skill: rec.label,
              current: rec.current,
            });
  return (
    <li className="flex items-start gap-2 rounded-surface border border-separator bg-surface p-3">
      <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${className}`} />
      <span className="type-small">
        <span className="font-semibold">{category}</span>
        {" · "}
        {text}
      </span>
    </li>
  );
}
