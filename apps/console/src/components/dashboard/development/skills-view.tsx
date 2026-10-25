import { EmptyState } from "@/components/platform/empty-state";
import type { AdminAthleteRow, AthleteAssessment } from "@academorix/api";
import { useAdminAthletes, useAthleteAssessments } from "@academorix/api/react";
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
import { useNavigate, useParams } from "react-router";

import { sportName, useT } from "@/lib/i18n";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { formatDate } from "../format";
import { FromTo } from "../from-to";
import { PageShell } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { Sparkline, TrendMark } from "./kit";

/*
 * Development → Progress & skill cards, Assessments (plan §28–30, spec 051 task 3.2)
 *   /development/progress                 athletes → progress by skill category
 *   /development/progress/:athleteId      technical · tactical · physical · mental: current,
 *                                         previous, trend, history (drawer)
 *   /development/assessments              athletes → assessment history
 *   /development/assessments/:athleteId   every saved assessment, newest first, with the
 *                                         change per category against the one before (drawer)
 * Recording an assessment stays on the athlete's skill card (People › Athlete › Card).
 */

type Mode = "progress" | "assessments";

const name = (r: Pick<AdminAthleteRow, "athlete">) =>
  `${r.athlete.firstName} ${r.athlete.lastName}`;

/** Both pages list the athletes the caller can see; a row opens that athlete's drawer. */
function AthletesPage({ mode }: { mode: Mode }) {
  const t = useT();
  const q = useAdminAthletes();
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
  const title = mode === "progress" ? t("nav.item.progress") : t("nav.item.assessments");
  return (
    <PageShell
      description={t(`console.development.skills.${mode}.description`)}
      title={title}
      variant="list"
    >
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <RowsSkeleton label={t("console.development.skills.loading")} rows={6} />
      ) : (
        <ResourceTable
          ariaLabel={title}
          columns={columns}
          csvFilename={mode}
          empty={{
            title: t("console.development.skills.noAthletes"),
            description: t("console.development.skills.noAthletesWhy"),
          }}
          getRowId={(r) => r.athlete.id}
          onView={(r) => void navigate(r.athlete.id)}
          resource={list}
          selectable={false}
        />
      )}
    </PageShell>
  );
}

export const ProgressView = () => <AthletesPage mode="progress" />;
export const AssessmentsView = () => <AthletesPage mode="assessments" />;

/** Assessments per sport, oldest first; the most recently assessed sport first. */
function bySport(assessments: readonly AthleteAssessment[]) {
  const groups = new Map<SportKey, AthleteAssessment[]>();
  for (const a of [...assessments].sort((x, y) => x.assessedAt.localeCompare(y.assessedAt)))
    groups.set(a.sportKey, [...(groups.get(a.sportKey) ?? []), a]);
  return [...groups].sort(([, a], [, b]) =>
    b.at(-1)!.assessedAt.localeCompare(a.at(-1)!.assessedAt),
  );
}

const profileOf = (key: SportKey, rows: readonly AthleteAssessment[]) =>
  skillProfile(
    sport(key).attributeSet.attributes,
    rows.map((a) => ({ at: a.assessedAt, values: a.values })),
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
    <RouteDrawer ariaLabel={t(`console.development.skills.${mode}.drawer`)} size="lg">
      <ResourceDrawer
        cancelLabel={t("console.development.skills.close")}
        subtitle={row?.teams.map((team) => team.name).join(", ")}
        title={title}
      >
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isPending ? (
          <RowsSkeleton label={t("console.development.skills.loading")} rows={4} />
        ) : groups.length === 0 ? (
          <EmptyState
            title={t("console.development.skills.noAssessments")}
            why={t("console.development.skills.noAssessmentsWhy")}
          />
        ) : (
          <div className="space-y-6">{children(groups, id)}</div>
        )}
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

function CategoryRow({ c }: { c: SkillCategoryProfile }) {
  const t = useT();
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

export function AthleteProgressRoute() {
  const t = useT();
  return (
    <AthleteDrawer mode="progress">
      {(groups) =>
        groups.map(([key, rows]) => (
          <DrawerSection
            key={key}
            title={t("console.development.skills.sportSection", {
              sport: sportName(key),
              date: formatDate(rows.at(-1)!.assessedAt.slice(0, 10)),
            })}
          >
            <ul className="divide-y divide-border">
              {profileOf(key, rows).map((c) => (
                <CategoryRow key={c.category} c={c} />
              ))}
            </ul>
          </DrawerSection>
        ))
      }
    </AthleteDrawer>
  );
}

export function AthleteAssessmentsRoute() {
  const t = useT();
  return (
    <AthleteDrawer mode="assessments">
      {(groups) =>
        groups.flatMap(([key, rows]) =>
          rows
            .map((a, i) => ({ a, prev: rows[i - 1] }))
            .reverse()
            .map(({ a, prev }) => (
              <DrawerSection
                key={a.id}
                title={`${formatDate(a.assessedAt.slice(0, 10))} · ${sportName(key)}`}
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
        )
      }
    </AthleteDrawer>
  );
}
