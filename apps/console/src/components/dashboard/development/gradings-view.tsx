import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { SummaryTable } from "@/components/platform/summary-table";
import type { GradingSessionRow } from "@academorix/api";
import { useAthleteGradings, useGradingReadiness, useGradings } from "@academorix/api/react";
import { sport, type Id } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { DrawerSection } from "../drawer";
import { formatDate } from "../format";
import { PageShell } from "../layout";
import { ErrorNote } from "../ui";
import { GradingOutcomeChip, GradingStatusChip, STATUS_LABEL, useGradedTeams } from "./grading-kit";
import { PickSelect } from "./kit";

/*
 * Development → Gradings (row 2.34)
 *   /development/gradings              gradings (all teams, or one) · "ready to grade" for a team
 *   /development/gradings/new          plan a grading (drawer flow)
 *   /development/gradings/:gradingId   enter students, record results, complete / cancel (drawer)
 * Only sports whose card has an ordered grade (`gradeLadder`) can be graded. A pass moves the
 * card to the next grade with no stripes and issues the grading certificate; it is final, so
 * it asks first. The server decides who may run a grading (`canManage`).
 */

// --- list ----------------------------------------------------------------------------------------

export function GradingsView() {
  const t = useT();
  const navigate = useNavigate();
  const { teams, graded } = useGradedTeams();
  const [teamId, setTeamId] = useState<string>("all");
  const q = useGradings(teamId === "all" ? undefined : { teamId: teamId as Id<"team"> });
  const rows = q.data ?? [];
  const list = useResource({ noun: "grading", plural: "gradings", module: "M11", list: q });
  const figure = (v: number) => (q.data ? v : q.isPending ? undefined : null);

  const columns: readonly ResourceColumn<GradingSessionRow>[] = [
    {
      id: "title",
      header: t("console.gradings.col.grading"),
      isPrimary: true,
      minWidth: 200,
      value: (s) => s.title,
      cell: (s) => (
        <span>
          <span className="font-semibold">{s.title}</span>
          <span className="type-small block text-muted">
            {s.teamName} · {sport(s.sportKey).name}
          </span>
        </span>
      ),
    },
    {
      id: "heldOn",
      header: t("console.gradings.col.date"),
      sortable: true,
      value: (s) => s.heldOn,
      cell: (s) => <span className="type-data">{formatDate(s.heldOn)}</span>,
    },
    {
      id: "students",
      header: t("console.gradings.col.students"),
      align: "end",
      value: (s) => s.tally.candidates,
    },
    {
      id: "passed",
      header: t("console.gradings.col.passed"),
      align: "end",
      value: (s) => s.tally.passed,
    },
    {
      id: "status",
      header: t("console.gradings.col.status"),
      card: "status",
      value: (s) => t(STATUS_LABEL[s.status]),
      cell: (s) => <GradingStatusChip status={s.status} />,
    },
  ];

  return (
    <PageShell
      actions={
        graded.length ? (
          <Button onPress={() => void navigate("new")}>
            <Plus aria-hidden className="size-4" />
            {t("console.gradings.new")}
          </Button>
        ) : undefined
      }
      description={t("console.gradings.description")}
      title={t("console.gradings.title")}
      variant="list"
    >
      <div className="space-y-5">
        <KpiStrip label={t("console.gradings.figures")}>
          <MetricKpi
            label={t("console.gradings.kpi.planned")}
            value={figure(rows.filter((s) => s.status === "planned").length)}
          />
          <MetricKpi
            label={t("console.gradings.kpi.students")}
            value={figure(rows.reduce((n, s) => n + s.tally.candidates, 0))}
          />
          <MetricKpi
            label={t("console.gradings.kpi.passed")}
            value={figure(rows.reduce((n, s) => n + s.tally.passed, 0))}
          />
        </KpiStrip>
        <PickSelect
          label={t("console.gradings.team")}
          options={[{ id: "all", label: t("console.gradings.allTeams") }, ...graded]}
          value={teamId}
          onChange={setTeamId}
        />
        {teamId !== "all" ? <ReadyToGrade teamId={teamId as Id<"team">} /> : null}
        <PageState
          error={q.error}
          isPending={q.isPending || teams.isPending}
          label={t("console.gradings.loading")}
          onRetry={() => void q.refetch()}
        >
          {rows.length === 0 ? (
            <Card>
              <EmptyState
                pictogram="exam"
                title={t("console.gradings.empty")}
                why={
                  graded.length
                    ? t("console.gradings.emptyWhy")
                    : t("console.gradings.noGradedTeams")
                }
              />
            </Card>
          ) : (
            <ResourceTable
              ariaLabel={t("console.gradings.title")}
              columns={columns}
              csvFilename="gradings"
              empty={{ title: t("console.gradings.empty") }}
              getRowId={(s) => s.id}
              initialSort={{ column: "heldOn", direction: "descending" }}
              resource={list}
              // No selection (ACA-1221): a grading is opened and recorded one at a time.
              selectable={false}
              onView={(s) => void navigate(s.id)}
            />
          )}
        </PageState>
      </div>
    </PageShell>
  );
}

/** The team's students and where they stand — who is ready for the next grade. */
function ReadyToGrade({ teamId }: { teamId: Id<"team"> }) {
  const t = useT();
  const q = useGradingReadiness(teamId);
  return (
    <PageState
      error={q.error}
      isPending={q.isPending}
      label={t("console.gradings.loadingReady")}
      rows={3}
      onRetry={() => void q.refetch()}
    >
      {q.data ? <ReadyToGradeBody data={q.data} /> : null}
    </PageState>
  );
}

function ReadyToGradeBody({
  data,
}: {
  data: NonNullable<ReturnType<typeof useGradingReadiness>["data"]>;
}) {
  const t = useT();
  const ready = data.students.filter((s) => s.readyToGrade);
  return (
    <Card className="space-y-3 p-4">
      <p className="font-semibold">{t("console.gradings.readyTitle", { count: ready.length })}</p>
      {data.students.length === 0 ? (
        <p className="type-small text-muted">{t("console.gradings.noStudents")}</p>
      ) : (
        <SummaryTable
          caption={t("console.gradings.readyTitle", { count: ready.length })}
          columns={[
            {
              id: "name",
              header: t("console.gradings.col.student"),
              cell: (s) => <span className="font-semibold">{s.athleteName}</span>,
            },
            {
              id: "grade",
              header: t("console.gradings.col.grade"),
              cell: (s) =>
                s.grade
                  ? t("console.gradings.gradeStripes", {
                      grade: s.grade,
                      stripes: s.stripes,
                      max: s.maxStripes,
                    })
                  : "—",
            },
            {
              id: "next",
              header: t("console.gradings.col.next"),
              cell: (s) => s.next ?? "—",
            },
            {
              id: "state",
              header: t("console.gradings.col.state"),
              cell: (s) =>
                s.inSessionId ? (
                  <span className="type-small">{t("console.gradings.entered")}</span>
                ) : s.readyToGrade ? (
                  <Chip color="success" size="sm" variant="soft">
                    <Chip.Label>{t("console.gradings.ready")}</Chip.Label>
                  </Chip>
                ) : (
                  <span className="type-small text-muted">{s.blocker ?? "—"}</span>
                ),
            },
          ]}
          getRowId={(s) => s.enrollmentId}
          rows={data.students}
        />
      )}
    </Card>
  );
}

/** An athlete's gradings (newest first) — shown on their development page. Empty → nothing. */
export function GradingHistory({ athleteId }: { athleteId: Id<"athlete"> }) {
  const t = useT();
  const q = useAthleteGradings(athleteId);
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data || q.data.length === 0) return null;
  return (
    <DrawerSection title={t("console.gradings.history")}>
      <SummaryTable
        caption={t("console.gradings.history")}
        columns={[
          {
            id: "date",
            header: t("console.gradings.col.date"),
            cell: (g) => <span className="type-data">{formatDate(g.heldOn)}</span>,
          },
          { id: "title", header: t("console.gradings.col.grading"), cell: (g) => g.title },
          {
            id: "grade",
            header: t("console.gradings.col.grade"),
            cell: (g) => (g.toGrade ? `${g.fromGrade} → ${g.toGrade}` : g.fromGrade),
          },
          {
            id: "result",
            header: t("console.gradings.col.result"),
            cell: (g) => <GradingOutcomeChip outcome={g.outcome} />,
          },
          { id: "note", header: t("console.gradings.note"), cell: (g) => g.note ?? "" },
        ]}
        getRowId={(g) => g.candidateId}
        rows={q.data}
      />
    </DrawerSection>
  );
}

export { GradingCreateRoute } from "./grading-plan";
export { GradingDetailRoute } from "./grading-record";
export { GradingOutcomeChip, GradingStatusChip } from "./grading-kit";
