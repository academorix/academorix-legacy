import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import type { AdminAthleteRow, AthleteAssessment } from "@academorix/api";
import {
  useAdminAthletes,
  useAdminTeams,
  useAthleteAssessments,
  useAthleteGoals,
} from "@academorix/api/react";
import {
  skillProfile,
  sport,
  type Id,
  type SkillCategory,
  type SkillCategoryProfile,
  type SportKey,
} from "@academorix/domain";
import { Button } from "@heroui/react";
import { useMemo, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { moduleOn } from "@/functions/config.function";
import { useT } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn, type ResourceFilter } from "../crud";
import { DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { formatDate } from "../format";
import { FromTo } from "../from-to";
import { sportLabel } from "../sports-labels";
import { PageShell } from "../layout";
import { AssessmentKpis } from "./assessments-kpis";
import { AssessmentRecent } from "./assessments-recent";
import { Sparkline, TrendMark } from "./kit";
import { attributeBreakdown, gapToTarget, skillTargets } from "./skill-taxonomy-model";

/*
 * Development → Progress & skill cards, Assessments (plan §28–30, spec 051 task 3.2)
 *   /development/progress                 athletes → progress by skill category
 *   /development/progress/:athleteId      technical · tactical · physical · mental: current,
 *                                         previous, trend, history (drawer)
 *   /development/assessments              coverage figures, the latest assessments, athletes →
 *                                         assessment history (filter by team / sport; "Assess"
 *                                         opens the skill card)
 *   /development/assessments/:athleteId   every saved assessment, newest first, with the
 *                                         change per category against the one before (drawer);
 *                                         each opens on its own (assessment-detail.tsx)
 * Recording an assessment stays on the athlete's skill card (People › Athlete › Card).
 */

type Mode = "progress" | "assessments";

const name = (r: Pick<AdminAthleteRow, "athlete">) =>
  `${r.athlete.firstName} ${r.athlete.lastName}`;

/** Both pages list the athletes the caller can see; a row opens that athlete's drawer. */
function AthletesPage({ mode }: { mode: Mode }) {
  const t = useT();
  const q = useAdminAthletes();
  const teams = useAdminTeams();
  const navigate = useNavigate();
  const list = useResource({ noun: "athlete", plural: "athletes", module: "M11", list: q });
  const columns: readonly ResourceColumn<AdminAthleteRow>[] = [
    {
      id: "name",
      header: t("console.development.skills.col.athlete"),
      isPrimary: true,
      minWidth: 200,
      value: name,
    },
    {
      id: "teams",
      header: t("console.development.skills.col.teams"),
      value: (r) => r.teams.map((team) => team.name).join(", "),
    },
    {
      id: "age",
      header: t("console.development.skills.col.age"),
      align: "end",
      value: (r) => r.age,
    },
  ];
  // Team and sport narrow the table in the browser: the options are the academy's own teams and
  // the sports those teams play (read from the registry for their names).
  const teamRows = teams.data ?? [];
  const filters: readonly ResourceFilter<AdminAthleteRow>[] = [
    {
      id: "team",
      label: t("console.development.skills.col.teams"),
      allLabel: t("console.development.skills.allTeams"),
      options: teamRows.map((r) => ({ id: r.team.id, label: r.team.name })),
      match: (r, v) => r.teams.some((team) => team.id === v),
    },
    {
      id: "sport",
      label: t("console.development.skills.col.sport"),
      allLabel: t("console.development.skills.allSports"),
      options: [...new Set(teamRows.map((r) => r.team.sportKey))].map((k) => ({
        id: k,
        label: sportLabel(t, k),
      })),
      match: (r, v) => r.sports.includes(v as SportKey),
    },
  ];
  const title = mode === "progress" ? t("nav.item.progress") : t("nav.item.assessments");
  const table = (
    <PageState
      error={q.error}
      isPending={q.isPending}
      label={t("console.development.skills.loading")}
      onRetry={() => void q.refetch()}
      rows={6}
    >
      <ResourceTable
        ariaLabel={title}
        columns={columns}
        csvFilename={mode}
        empty={{
          title: t("console.development.skills.noAthletes"),
          description: t("console.development.skills.noAthletesWhy"),
        }}
        filters={filters}
        getRowId={(r) => r.athlete.id}
        // Recording stays on the athlete's skill card; whether the person may assess there is the server's answer.
        rowActions={
          mode === "assessments"
            ? [
                {
                  id: "assess",
                  label: t("console.development.assessments.assess"),
                  onAction: (r) => void navigate(`/people/athletes/${r.athlete.id}?tab=card`),
                },
              ]
            : []
        }
        onView={(r) => void navigate(r.athlete.id)}
        resource={list}
      />
    </PageState>
  );
  return (
    <PageShell
      description={t(`console.development.skills.${mode}.description`)}
      title={title}
      variant="list"
    >
      {mode === "assessments" ? (
        <div className="space-y-5">
          <AssessmentKpis />
          <AssessmentRecent />
          {table}
        </div>
      ) : (
        table
      )}
    </PageShell>
  );
}

export const ProgressView = () => <AthletesPage mode="progress" />;
export const AssessmentsView = () => <AthletesPage mode="assessments" />;

/** The latest assessment's time in a group, "" for an empty one. */
const latestAt = (rows: readonly AthleteAssessment[]) => rows.at(-1)?.assessedAt ?? "";

/** Assessments per sport, oldest first; the most recently assessed sport first. */
function bySport(assessments: readonly AthleteAssessment[]) {
  const groups = new Map<SportKey, AthleteAssessment[]>();
  for (const a of [...assessments].sort((x, y) => x.assessedAt.localeCompare(y.assessedAt)))
    groups.set(a.sportKey, [...(groups.get(a.sportKey) ?? []), a]);
  return [...groups].sort(([, a], [, b]) => latestAt(b).localeCompare(latestAt(a)));
}

const profileOf = (
  key: SportKey,
  rows: readonly AthleteAssessment[],
  targets: Readonly<Record<string, number>> = {},
) =>
  skillProfile(
    sport(key).attributeSet.attributes,
    rows.map((a) => ({ at: a.assessedAt, values: a.values })),
    targets,
  );

function AthleteDrawer({
  mode,
  children,
}: {
  mode: Mode;
  children: (groups: ReturnType<typeof bySport>, athleteId: Id<"athlete">) => ReactNode;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { athleteId } = useParams();
  const id = athleteId as Id<"athlete">;
  const q = useAthleteAssessments(id);
  const athletes = useAdminAthletes();
  const row = athletes.data?.find((r) => r.athlete.id === id);
  const title = row ? name(row) : t(`console.development.skills.${mode}.drawer`);
  const groups = useMemo(() => bySport(q.data ?? []), [q.data]);
  return (
    <RouteDrawer kind="skill" ariaLabel={t(`console.development.skills.${mode}.drawer`)} size="lg">
      <ResourceDrawer
        cancelLabel={t("console.development.skills.close")}
        subtitle={row?.teams.map((team) => team.name).join(", ")}
        title={title}
      >
        <PageState
          error={q.error}
          isPending={q.isPending}
          label={t("console.development.skills.loading")}
          onRetry={() => void q.refetch()}
        >
          {groups.length === 0 ? (
            <EmptyState
              title={t("console.development.skills.noAssessments")}
              why={t("console.development.skills.noAssessmentsWhy")}
            />
          ) : (
            <div className="space-y-6">{children(groups, id)}</div>
          )}
        </PageState>
        <div className="mt-6">
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void navigate(`/people/athletes/${id}?tab=card`)}
          >
            {t("console.development.skills.openCard")}
          </Button>
        </div>
      </ResourceDrawer>
    </RouteDrawer>
  );
}

export function CategoryRow({
  c,
  withTarget = false,
}: {
  c: SkillCategoryProfile;
  withTarget?: boolean;
}) {
  const t = useT();
  const gap = gapToTarget(c.current, c.target);
  const label = t(`console.development.skills.category.${c.category satisfies SkillCategory}`);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
      <span className="w-24 font-semibold">{label}</span>
      <span className="tabular-nums">
        {c.current === null ? (
          <span className="text-muted">{t("console.development.skills.notRated")}</span>
        ) : c.previous === null ? (
          c.current
        ) : (
          <FromTo
            from={c.previous}
            label={t("console.development.skills.to")}
            to={<span className="font-semibold">{c.current}</span>}
          />
        )}
      </span>
      <TrendMark direction={c.trend} showLabel />
      {withTarget && c.target !== null ? (
        <span className="type-small text-muted tabular-nums">
          {t("console.development.skills.target", { target: c.target })}
          {gap !== null
            ? ` · ${t(gap > 0 ? "console.development.skills.toGo" : "console.development.skills.reached", { gap: Math.abs(gap) })}`
            : ""}
        </span>
      ) : null}
      <Sparkline
        label={t("console.development.skills.overTime", { category: label })}
        lowerIsBetter={false}
        points={c.history.map((h) => ({ value: h.value }))}
        width={120}
        height={32}
      />
    </li>
  );
}

/** Every rated attribute under its category: current, change since the last assessment, target. */
function AttributeList({
  sportKey,
  rows,
  targets,
}: {
  sportKey: SportKey;
  rows: readonly AthleteAssessment[];
  targets: Readonly<Record<string, number>>;
}) {
  const t = useT();
  const groups = attributeBreakdown(sport(sportKey).attributeSet.attributes, rows, targets).filter(
    (g) => g.rows.some((r) => r.current !== null),
  );
  return (
    <div className="mt-3 space-y-3">
      {groups.map((g) => (
        <section
          key={g.category}
          aria-label={t(`console.development.skills.category.${g.category}`)}
        >
          <h4 className="type-small font-semibold text-muted">
            {t(`console.development.skills.category.${g.category}`)}
          </h4>
          <ul className="divide-y divide-border">
            {g.rows
              .filter((r) => r.current !== null)
              .map((r) => (
                <li
                  key={r.key}
                  className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-1"
                >
                  <span className="min-w-28 flex-1">{r.label}</span>
                  <span className="tabular-nums font-semibold">{r.current}</span>
                  <TrendMark direction={r.trend} showLabel />
                  {r.change !== null && r.change !== 0 ? (
                    <span className="type-small text-muted tabular-nums">
                      {r.change > 0 ? `+${r.change}` : r.change}
                    </span>
                  ) : null}
                  {r.target !== null ? (
                    <span className="type-small text-muted tabular-nums">
                      {t("console.development.skills.target", { target: r.target })}
                    </span>
                  ) : null}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function AthleteProgressRoute() {
  const t = useT();
  const { athleteId } = useParams();
  // The server's goal targets (hidden for a young athlete's family): never invented here.
  // Goal targets only while the goals module is on (the server refuses it while off).
  const goals = useAthleteGoals(moduleOn("goals") ? (athleteId as Id<"athlete">) : null);
  const targets = skillTargets(goals.data?.current ?? []);
  return (
    <AthleteDrawer mode="progress">
      {(groups) =>
        groups.map(([key, rows]) => (
          <DrawerSection
            key={key}
            title={t("console.development.skills.sportSection", {
              sport: sportLabel(t, key),
              date: formatDate(latestAt(rows).slice(0, 10)),
            })}
          >
            <ul className="divide-y divide-border">
              {profileOf(key, rows, targets).map((c) => (
                <CategoryRow key={c.category} c={c} withTarget />
              ))}
            </ul>
            <details className="mt-2">
              <summary className="type-small min-h-11 cursor-pointer py-2 font-semibold">
                {t("console.development.skills.attributes")}
              </summary>
              <AttributeList sportKey={key} rows={rows} targets={targets} />
            </details>
          </DrawerSection>
        ))
      }
    </AthleteDrawer>
  );
}

export function AthleteAssessmentsRoute() {
  const t = useT();
  const { athleteId } = useParams();
  return (
    <AthleteDrawer mode="assessments">
      {(groups) =>
        groups.flatMap(([key, rows]) => [
          // The sport's card over every assessment: current, previous, trend and the line over time.
          ...(rows.length > 1
            ? [
                <DrawerSection
                  key={`${key}:trend`}
                  title={t("console.development.assessments.trend", {
                    sport: sportLabel(t, key),
                    count: rows.length,
                  })}
                >
                  <ul className="divide-y divide-border">
                    {profileOf(key, rows).map((c) => (
                      <CategoryRow key={c.category} c={c} />
                    ))}
                  </ul>
                </DrawerSection>,
              ]
            : []),
          ...rows
            .map((a, i) => ({ a, prev: rows[i - 1] }))
            .reverse()
            .map(({ a, prev }) => (
              <DrawerSection
                key={a.id}
                action={
                  <Link
                    aria-label={t("console.development.assessment.openLabel", {
                      date: formatDate(a.assessedAt.slice(0, 10)),
                    })}
                    className="inline-flex min-h-11 items-center px-1 type-small font-semibold underline-offset-4 hover:underline sm:min-h-9"
                    to={`/development/assessments/${athleteId ?? ""}/${a.id}`}
                  >
                    {t("console.development.assessment.open")}
                  </Link>
                }
                title={`${formatDate(a.assessedAt.slice(0, 10))} · ${sportLabel(t, key)}`}
              >
                <p className="type-small text-muted">
                  {t("console.development.skills.assessedBy", { name: a.assessedByName })}
                  {a.seasonName ? ` · ${a.seasonName}` : ""}
                </p>
                {/* Current vs previous per category: this assessment against the one before. */}
                <ul className="divide-y divide-border">
                  {profileOf(key, prev ? [prev, a] : [a]).map((c) => (
                    <CategoryRow key={c.category} c={c} />
                  ))}
                </ul>
                {a.note ? <p className="type-small">{a.note}</p> : null}
              </DrawerSection>
            )),
        ])
      }
    </AthleteDrawer>
  );
}
